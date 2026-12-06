import { NextRequest, NextResponse } from 'next/server';
import { streamGeminiBrandingStep2 } from '@/lib/ai/server-providers';
import {
  buildStep2UserMessage,
  getSectionsForDestinations,
  STEP2_GENERATION_PROMPT,
} from '@/lib/branding/prompts-matrix';
import type {
  BrandingDestination,
  BrandingExtractionJSON,
  WcagContrastPair,
} from '@/lib/branding/types';

import type { ProviderId } from '@/lib/types/domain';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      providerId?: ProviderId;
      modelId?: string;
      apiKey?: string;
      projectName?: string;
      destinations?: BrandingDestination[];
      extraction?: BrandingExtractionJSON;
      contrasts?: WcagContrastPair[];
      partialMarkdown?: string;
      customSystemPrompt?: string;
    };

    const providerId: ProviderId = body.providerId ?? 'gemini';
    const modelId = body.modelId?.trim() || 'gemini-3.1-flash-lite';
    const projectName = body.projectName?.trim() || 'Proyecto';
    const destinations = Array.isArray(body.destinations) ? body.destinations : [];

    if (destinations.length === 0) {
      return NextResponse.json(
        { error: 'Selecciona al menos un destino antes de generar el documento.' },
        { status: 400 }
      );
    }
    if (!body.extraction) {
      return NextResponse.json(
        { error: 'Falta el JSON de extracción del paso 1.' },
        { status: 400 }
      );
    }

    const sections = getSectionsForDestinations(destinations);
    let userMessage = buildStep2UserMessage({
      projectName,
      destinations,
      sections,
      contrasts: Array.isArray(body.contrasts) ? body.contrasts : [],
      extractionJson: body.extraction,
    });

    if (body.partialMarkdown && body.partialMarkdown.trim()) {
      userMessage = `${userMessage}

CONTINUACIÓN SOLICITADA:
La generación anterior se cortó por límite de salida. Ya tienes escrito exactamente lo siguiente:
--- INICIO TEXTO YA ESCRITO ---
${body.partialMarkdown}
--- FIN TEXTO YA ESCRITO ---

Continúa escribiendo EXACTAMENTE desde el punto donde se interrumpió, sin repetir encabezados ni contenido ya generado, hasta completar todas las secciones pendientes y el bloque final de JSON válido.`;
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

        // Envío inmediato + keep-alive cada 4s para evitar cortes o HTML 502/504 de proxy
        writeEvent({ type: 'start' });
        const keepAliveTimer = setInterval(() => {
          writeEvent({ type: 'ping' });
        }, 4000);

        try {
          const result = await streamGeminiBrandingStep2({
            providerId,
            modelId,
            apiKey: body.apiKey,
            systemInstruction:
              body.customSystemPrompt?.trim() || STEP2_GENERATION_PROMPT,
            userMessage,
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
                : 'Error al generar el documento Markdown de branding.';
            writeEvent({ type: 'error', error: message });
          }
        } finally {
          clearInterval(keepAliveTimer);
          if (!closed) {
            closed = true;
            try {
              controller.close();
            } catch {
              // ignore already closed stream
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
        : 'Error inesperado al preparar la generación de branding.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
