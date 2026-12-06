import { NextRequest, NextResponse } from 'next/server';
import {
  streamBrandingUnified,
  type BrandingStep1Part,
} from '@/lib/ai/server-providers';
import { REINGENIERIA_MASTER_PROMPT_TEMPLATE } from '@/lib/prompts/reingenieria-prompts';
import {
  REENGINEERING_PIECE_LABELS,
  REENGINEERING_PIECE_OPTIONS,
  type ReengineeringPieceType,
  type ReengineeringSourceMode,
} from '@/lib/reingenieria/types';
import type { ProviderId } from '@/lib/types/domain';

const STRUCTURED_APPEND_GUIDE = `

---
INSTRUCCIÓN COMPLEMENTARIA DE FORMATO PARA EL TABLERO:
Además de seguir íntegramente tu prompt principal arriba definido, al final de tu informe incluye exactamente un bloque \`\`\`json ... \`\`\` con esta estructura resumida para alimentar el tablero interactivo (sin omitir ninguna sección de tu informe en Markdown):
\`\`\`json
{
  "resumenEjecutivo": "string",
  "cabecera": { "titularPrincipal": "string", "subtitular": "string", "promesaCentral": "string", "analisis": "string" },
  "lead": { "tipoDeLead": "string", "ganchoInicial": "string", "ideaDominante": "string", "analisis": "string" },
  "cuerpo": { "estructuraNarrativa": "string", "bloquesArgumentales": ["string"], "transicionesClave": "string" },
  "mecanismos": { "mecanismoProblema": "string", "mecanismoSolucion": "string", "nombreMecanismoUnico": "string", "porQueFunciona": "string" },
  "oferta": { "propuestaValor": "string", "componentesStack": ["string"], "precioYAnclaje": "string", "bonos": ["string"], "garantia": "string", "urgenciaEscasez": "string" },
  "clienteIdeal": { "perfilAvatar": "string", "nivelConsciencia": "string", "sofisticacionMercado": "string", "creenciasPrevias": "string" },
  "historias": { "historiaPrincipal": "string", "microHistorias": ["string"], "funcionPersuasiva": "string" },
  "psicologia": { "dolores": ["string"], "problemas": ["string"], "suenos": ["string"], "deseos": ["string"] },
  "matriz": [{ "promesa": "string", "prueba": "string", "objecion": "string", "respuesta": "string" }],
  "swipeAccionable": [{ "titulo": "string", "categoria": "string", "ejemploDetectado": "string", "formulaReutilizable": "string", "swipeAdaptable": "string" }],
  "hallazgosCriticos": ["string"]
}
\`\`\``;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      providerId?: ProviderId;
      modelId?: string;
      apiKey?: string;
      name?: string;
      pieceType?: ReengineeringPieceType;
      sourceMode?: ReengineeringSourceMode;
      sourceLabel?: string;
      copyText?: string;
      url?: string;
      useUrlContext?: boolean;
      customSystemPrompt?: string;
      partialMarkdown?: string;
    };

    const providerId: ProviderId = body.providerId ?? 'gemini';
    const modelId = body.modelId?.trim() || 'gemini-3.1-flash-lite';
    const pieceType: ReengineeringPieceType = body.pieceType ?? 'sales-letter';
    const pieceOption =
      REENGINEERING_PIECE_OPTIONS.find((p) => p.id === pieceType) ??
      REENGINEERING_PIECE_OPTIONS[0];
    const pieceLabel = REENGINEERING_PIECE_LABELS[pieceType] ?? 'Carta de ventas';

    const copyText = body.copyText?.trim() ?? '';
    const url = body.url?.trim() ?? '';

    if (!copyText && !url) {
      return NextResponse.json(
        { error: 'Ingresa una URL, sube un archivo o pega el texto de la pieza antes de analizar.' },
        { status: 400 }
      );
    }

    const basePrompt =
      body.customSystemPrompt?.trim() || REINGENIERIA_MASTER_PROMPT_TEMPLATE;
    const systemInstruction = basePrompt.includes('"swipeAccionable"')
      ? basePrompt
      : `${basePrompt}${STRUCTURED_APPEND_GUIDE}`;

    const clippedCopy =
      copyText.length > 110000
        ? `${copyText.slice(0, 110000)}\n\n[... Contenido recortado a 110,000 caracteres para respetar límites de contexto ...]`
        : copyText;

    const parts: BrandingStep1Part[] = [
      {
        text: `NOMBRE ASIGNADO A LA PIEZA: ${body.name?.trim() || 'Sin nombre'}
TIPO DE PIEZA DE COPY: ${pieceLabel}
ENFOQUE ESPECÍFICO PARA ESTE TIPO DE PIEZA: ${pieceOption.focusNotes}
ORIGEN (${body.sourceMode ?? 'text'}): ${body.sourceLabel || url || 'Texto directo'}
${
  clippedCopy
    ? `\n--- INICIO DEL COPY REAL A ANALIZAR ---\n${clippedCopy}\n--- FIN DEL COPY REAL ---`
    : `\nURL A ANALIZAR MEDIANTE CONTEXTO WEB: ${url}\nExtrae y disecciona únicamente el copy real accesible de esa URL. Si la URL está bloqueada o vacía por JavaScript y no puedes leer su contenido real, indícalo claramente al inicio en lugar de inventar copy.`
}`,
      },
    ];

    if (body.partialMarkdown?.trim()) {
      parts.push({
        text: `CONTINUACIÓN SOLICITADA:
La respuesta anterior se cortó por límite de tokens. Ya generaste exactamente esto:
--- INICIO TEXTO YA GENERADO ---
${body.partialMarkdown}
--- FIN TEXTO YA GENERADO ---

Continúa escribiendo EXACTAMENTE desde el punto en que se cortó, completando las secciones faltantes y el bloque \`\`\`json ... \`\`\` final sin repetir contenido previo.`,
      });
    }

    const encoder = new TextEncoder();
    const useUrlContext =
      Boolean(body.useUrlContext) && providerId === 'gemini' && Boolean(url);

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const sendEvent = (payload: Record<string, unknown>) => {
          try {
            controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
          } catch {
            // Stream closed by client
          }
        };

        sendEvent({ type: 'start' });
        const keepAlive = setInterval(() => {
          sendEvent({ type: 'ping' });
        }, 12000);

        try {
          const result = await streamBrandingUnified({
            providerId,
            modelId,
            apiKey: body.apiKey,
            systemInstruction,
            parts,
            useUrlContext,
            signal: req.signal,
            onChunk: (delta) => {
              sendEvent({ type: 'delta', text: delta });
            },
          });

          sendEvent({
            type: 'done',
            finishReason: result.finishReason,
            truncated: result.truncated,
            requestedModelId: result.requestedModelId,
            usedModelId: result.usedModelId,
            fallbackTriggered: result.fallbackTriggered,
            fallbackReason: result.fallbackReason,
          });
        } catch (err) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Ocurrió un error al ejecutar la Reingeniería de copy.';
          sendEvent({ type: 'error', error: msg });
        } finally {
          clearInterval(keepAlive);
          try {
            controller.close();
          } catch {
            // Ignore double close
          }
        }
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'Error inesperado al iniciar el análisis de Reingeniería.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
