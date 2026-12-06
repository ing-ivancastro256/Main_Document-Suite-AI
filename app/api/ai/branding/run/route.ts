import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import {
  streamBrandingUnified,
  type BrandingStep1Part,
} from '@/lib/ai/server-providers';
import type {
  BrandingDestination,
  BrandingSourceType,
  DominantColor,
  HtmlTechnicalDigest,
  WcagContrastPair,
} from '@/lib/branding/types';
import type { ProviderId } from '@/lib/types/domain';

const DESTINATION_PROMPT_LABELS: Record<BrandingDestination, string> = {
  'App móvil': 'app móvil',
  SaaS: 'SaaS',
  Landing: 'landing',
  'Carta de ventas': 'carta de ventas',
  'Portada de libro o reporte': 'portada de libro/reporte',
  Redes: 'redes (reel, historia, post)',
};

let cachedDefaultPrompt: string | null = null;

async function loadDefaultUnifiedBrandingPrompt(): Promise<string> {
  if (cachedDefaultPrompt) return cachedDefaultPrompt;
  const filePath = path.join(
    process.cwd(),
    'public',
    'assets',
    'aistudio',
    'extractor-de-branding-prompt__251126_c55c7c75.md'
  );
  const raw = await readFile(filePath, 'utf8');
  cachedDefaultPrompt = raw.trim();
  return cachedDefaultPrompt;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      providerId?: ProviderId;
      modelId?: string;
      apiKey?: string;
      projectName?: string;
      destinations?: BrandingDestination[];
      sourceType?: BrandingSourceType;
      digest?: HtmlTechnicalDigest | null;
      imageBase64?: string;
      imageMimeType?: string;
      dominantColors?: DominantColor[];
      url?: string;
      precomputedContrasts?: WcagContrastPair[];
      previousMarkdown?: string;
      partialMarkdown?: string;
      customSystemPrompt?: string;
    };

    const providerId: ProviderId = body.providerId ?? 'gemini';
    const modelId = body.modelId?.trim() || 'gemini-3.1-flash-lite';
    const projectName = body.projectName?.trim() || 'Proyecto';
    const destinations = Array.isArray(body.destinations) ? body.destinations : [];
    const sourceType = body.sourceType;

    if (destinations.length === 0) {
      return NextResponse.json(
        { error: 'Selecciona al menos un destino antes de generar el documento.' },
        { status: 400 }
      );
    }

    if (!sourceType) {
      return NextResponse.json(
        { error: 'Falta especificar el tipo de fuente visual.' },
        { status: 400 }
      );
    }

    const systemInstruction =
      body.customSystemPrompt?.trim() || (await loadDefaultUnifiedBrandingPrompt());

    const destList = destinations
      .map((d) => DESTINATION_PROMPT_LABELS[d] ?? d)
      .join(' · ');

    const contrastSection =
      Array.isArray(body.precomputedContrasts) && body.precomputedContrasts.length > 0
        ? `\n\nRATIOS WCAG PRECALCULADOS EN CÓDIGO (fórmula real sobre los HEX detectados; úsalos como referencia exacta donde corresponda):\n${body.precomputedContrasts
            .slice(0, 14)
            .map(
              (c) =>
                `- ${c.fgHex} sobre ${c.bgHex} = ${c.ratio.toFixed(2)}:1 (${c.mode}, AA normal: ${c.passNormalAA ? 'Sí' : 'No'}, AA grande: ${c.passLargeAA ? 'Sí' : 'No'})`
            )
            .join('\n')}`
        : '';

    const parts: BrandingStep1Part[] = [];
    let useUrlContext = false;

    if (body.previousMarkdown?.trim()) {
      const digestExtra = body.digest
        ? `\n\nRESUMEN TÉCNICO HTML ORIGINAL DE LA FUENTE:\n${JSON.stringify(body.digest, null, 2)}`
        : '';
      parts.push({
        text: `NOMBRE DEL PROYECTO: ${projectName}
DESTINO SOLICITADO (NUEVA VERSIÓN): ${destList}
FUENTE ORIGINAL (${sourceType}): Reutiliza el análisis visual ya extraído abajo (manteniendo exactamente los datos E reales y ajustando las propuestas P al nuevo destino, sin repetir explicaciones fuera del documento).${contrastSection}${digestExtra}

ANÁLISIS / DOCUMENTO PREVIO DE LA MISMA FUENTE:
${body.previousMarkdown}`,
      });
    } else if (sourceType === 'html') {
      if (!body.digest) {
        return NextResponse.json(
          { error: 'No se recibió el resumen técnico del archivo HTML.' },
          { status: 400 }
        );
      }
      parts.push({
        text: `NOMBRE DEL PROYECTO: ${projectName}
DESTINO: ${destList}
FUENTE: Archivo HTML guardado (${body.digest.archivo}). Datos base64 eliminados; abajo tienes las variables CSS, frecuencias reales de colores, tipografías, radios, sombras, medidas y clases extraídas del HTML/CSS.${contrastSection}

RESUMEN TÉCNICO DEL HTML:
${JSON.stringify(body.digest, null, 2)}`,
      });
    } else if (sourceType === 'imagen' || sourceType === 'portada') {
      if (!body.imageBase64 || !body.imageMimeType) {
        return NextResponse.json(
          { error: 'No se recibió la imagen procesada para analizar.' },
          { status: 400 }
        );
      }
      parts.push({
        inlineData: {
          mimeType: body.imageMimeType,
          data: body.imageBase64,
        },
      });
      const dominantSummary =
        Array.isArray(body.dominantColors) && body.dominantColors.length > 0
          ? `\nColores dominantes detectados por cuantización de píxeles (referencia aproximada en HEX): ${JSON.stringify(
              body.dominantColors
            )}`
          : '';
      parts.push({
        text: `NOMBRE DEL PROYECTO: ${projectName}
DESTINO: ${destList}
FUENTE: ${sourceType === 'portada' ? 'Portada de PDF/reporte o libro (imagen adjunta, analiza solo la portada).' : 'Imagen de referencia (adjunta).'}${dominantSummary}${contrastSection}`,
      });
    } else if (sourceType === 'url') {
      const targetUrl = body.url?.trim() ?? '';
      if (!/^https?:\/\/.+/i.test(targetUrl)) {
        return NextResponse.json(
          { error: 'Ingresa una URL válida que empiece por https:// o http://.' },
          { status: 400 }
        );
      }
      useUrlContext = providerId === 'gemini';
      parts.push({
        text: `NOMBRE DEL PROYECTO: ${projectName}
DESTINO: ${destList}
FUENTE: URL ${targetUrl}
Analiza la identidad visual y estilos reales de esta URL. Si la URL se carga con JavaScript o no expone su CSS y no puedes obtener la paleta o tipografías reales, dímelo claramente según tus instrucciones en lugar de inventar valores.`,
      });
    }

    if (body.partialMarkdown?.trim()) {
      parts.push({
        text: `CONTINUACIÓN SOLICITADA:
La respuesta anterior se cortó por límite de longitud. Ya escribiste exactamente esto:
--- INICIO TEXTO YA ESCRITO ---
${body.partialMarkdown}
--- FIN TEXTO YA ESCRITO ---

Continúa escribiendo EXACTAMENTE desde el punto donde se interrumpió, sin repetir encabezados ni contenido previo, hasta completar el documento Markdown.`,
      });
    }

    const encoder = new TextEncoder();
    const abortSignal = req.signal;

    const stream = new ReadableStream({
      async start(controller) {
        let closed = false;
        const writeEvent = (payload: Record<string, unknown>) => {
          if (closed || abortSignal.aborted) return;
          try {
            controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
          } catch {
            closed = true;
          }
        };

        writeEvent({ type: 'start' });
        const keepAliveTimer = setInterval(() => {
          writeEvent({ type: 'ping' });
        }, 4000);

        try {
          const result = await streamBrandingUnified({
            providerId,
            modelId,
            apiKey: body.apiKey,
            systemInstruction,
            parts,
            useUrlContext,
            signal: abortSignal,
            onChunk: (delta) => {
              writeEvent({ type: 'delta', text: delta });
            },
          });

          writeEvent({
            type: 'done',
            finishReason: result.finishReason,
            truncated: result.truncated,
            requestedModelId: result.requestedModelId,
            usedModelId: result.usedModelId,
            fallbackTriggered: result.fallbackTriggered,
            fallbackReason: result.fallbackReason,
          });
        } catch (err) {
          if (
            abortSignal.aborted ||
            (err instanceof Error && err.name === 'AbortError')
          ) {
            writeEvent({
              type: 'error',
              error: 'Operación cancelada por el usuario.',
            });
          } else {
            const message =
              err instanceof Error
                ? err.message
                : 'Error al analizar y generar el documento branding.md.';
            writeEvent({ type: 'error', error: message });
          }
        } finally {
          clearInterval(keepAliveTimer);
          if (!closed) {
            closed = true;
            try {
              controller.close();
            } catch {
              // ignore already closed
            }
          }
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Error inesperado al iniciar la extracción de branding.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
