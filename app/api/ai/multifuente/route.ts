import { GoogleGenAI } from '@google/genai';
import { NextRequest, NextResponse } from 'next/server';
import { invokeWithRateLimitRetry } from '@/lib/ai/server-providers';
import type { ProviderId } from '@/lib/types/domain';

interface MultifuenteApiRequest {
  mode: 'json' | 'stream';
  providerId: ProviderId;
  modelId: string;
  apiKey?: string;
  systemInstruction: string;
  userMessage: string;
}

function tryParseJsonCandidate(candidate: string): unknown | null {
  try {
    return JSON.parse(candidate);
  } catch {
    const repaired = candidate
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
    try {
      return JSON.parse(repaired);
    } catch {
      return null;
    }
  }
}

function extractJsonObject(raw: string): Record<string, unknown> {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  const direct = tryParseJsonCandidate(cleaned);
  if (direct && typeof direct === 'object' && !Array.isArray(direct)) {
    return direct as Record<string, unknown>;
  }

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const sliced = tryParseJsonCandidate(cleaned.slice(firstBrace, lastBrace + 1));
    if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
      return sliced as Record<string, unknown>;
    }
  }

  throw Object.assign(
    new Error('La respuesta del modelo no devolvió un JSON estructurado válido.'),
    { statusCode: 502 }
  );
}

function getGeminiFallbackCandidates(requestedModelId: string): string[] {
  const trimmed = requestedModelId.trim();
  const baseOrder = [
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-4-hydrogen',
    'gemini-4-neon',
  ];
  return baseOrder.filter((id) => id !== trimmed);
}

function isAuthOrMissingKeyError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  return (
    msg.includes('API_KEY_INVALID') ||
    msg.includes('401') ||
    msg.includes('403') ||
    lower.includes('falta la llave api') ||
    lower.includes('llave api fue rechazada') ||
    lower.includes('api key not valid')
  );
}

async function streamGeminiRun(params: {
  apiKey: string;
  modelId: string;
  systemInstruction: string;
  userMessage: string;
  signal: AbortSignal;
  onDelta: (delta: string) => void;
}) {
  const ai = new GoogleGenAI({
    apiKey: params.apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const runSingle = async (targetModelId: string) => {
    let emittedAny = false;
    let finishReason = 'STOP';
    let tokensIn = Math.ceil(params.userMessage.length / 4);
    let tokensOut = 0;

    try {
      const stream = await ai.models.generateContentStream({
        model: targetModelId,
        contents: params.userMessage,
        config: {
          systemInstruction: params.systemInstruction,
          maxOutputTokens: 32768,
          abortSignal: params.signal,
        },
      });

      for await (const chunk of stream) {
        if (params.signal.aborted) break;
        const delta = chunk.text ?? '';
        if (delta) {
          emittedAny = true;
          params.onDelta(delta);
        }
        const reason = chunk.candidates?.[0]?.finishReason;
        if (reason) finishReason = String(reason);
        if (chunk.usageMetadata?.promptTokenCount) {
          tokensIn = chunk.usageMetadata.promptTokenCount;
        }
        if (chunk.usageMetadata?.candidatesTokenCount) {
          tokensOut = chunk.usageMetadata.candidatesTokenCount;
        }
      }

      return {
        finishReason,
        truncated: finishReason === 'MAX_TOKENS' || finishReason === 'LENGTH',
        tokensIn,
        tokensOut,
      };
    } catch (err) {
      throw Object.assign(err instanceof Error ? err : new Error(String(err)), {
        emittedAny,
      });
    }
  };

  try {
    const res = await runSingle(params.modelId);
    return {
      ...res,
      requestedModelId: params.modelId,
      usedModelId: params.modelId,
      fallbackTriggered: false,
    };
  } catch (primaryErr) {
    const emittedBeforeErr = Boolean(
      (primaryErr as { emittedAny?: boolean } | null)?.emittedAny
    );
    if (
      !emittedBeforeErr &&
      !params.signal.aborted &&
      !isAuthOrMissingKeyError(primaryErr)
    ) {
      const candidates = getGeminiFallbackCandidates(params.modelId).slice(0, 2);
      for (const fallbackModelId of candidates) {
        try {
          const fbRes = await runSingle(fallbackModelId);
          return {
            ...fbRes,
            requestedModelId: params.modelId,
            usedModelId: fallbackModelId,
            fallbackTriggered: true,
            fallbackReason: `El modelo ${params.modelId} no pudo responder; se completó automáticamente con ${fallbackModelId}.`,
          };
        } catch (candidateErr) {
          const emittedInFallback = Boolean(
            (candidateErr as { emittedAny?: boolean } | null)?.emittedAny
          );
          if (emittedInFallback || isAuthOrMissingKeyError(candidateErr)) {
            throw candidateErr;
          }
        }
      }
    }
    throw primaryErr;
  }
}

async function streamAnthropicRun(params: {
  apiKey: string;
  modelId: string;
  systemInstruction: string;
  userMessage: string;
  signal: AbortSignal;
  onDelta: (delta: string) => void;
}) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal: params.signal,
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': params.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: params.modelId,
      max_tokens: 16384,
      stream: true,
      system: params.systemInstruction,
      messages: [{ role: 'user', content: params.userMessage }],
    }),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text();
    throw new Error(errText || `Error de Anthropic (HTTP ${res.status}).`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finishReason = 'end_turn';
  let tokensIn = Math.ceil(params.userMessage.length / 4);
  let tokensOut = 0;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith('data:')) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') continue;
      try {
        const evt = JSON.parse(dataStr) as {
          type?: string;
          message?: { usage?: { input_tokens?: number } };
          delta?: { text?: string; stop_reason?: string };
          usage?: { output_tokens?: number };
          error?: { message?: string };
        };
        if (evt.type === 'error') {
          throw new Error(evt.error?.message || 'Error en transmisión de Anthropic.');
        }
        if (evt.type === 'message_start' && evt.message?.usage?.input_tokens) {
          tokensIn = evt.message.usage.input_tokens;
        }
        if (evt.type === 'content_block_delta' && evt.delta?.text) {
          params.onDelta(evt.delta.text);
        } else if (evt.type === 'message_delta') {
          if (evt.delta?.stop_reason) finishReason = evt.delta.stop_reason;
          if (evt.usage?.output_tokens) tokensOut = evt.usage.output_tokens;
        }
      } catch (err) {
        if (err instanceof Error && err.message.includes('Anthropic')) throw err;
      }
    }
  }

  return {
    finishReason,
    truncated: finishReason === 'max_tokens',
    tokensIn,
    tokensOut,
    requestedModelId: params.modelId,
    usedModelId: params.modelId,
    fallbackTriggered: false,
  };
}

async function streamOpenAiCompatibleRun(params: {
  providerId: 'openai' | 'deepseek';
  apiKey: string;
  modelId: string;
  systemInstruction: string;
  userMessage: string;
  signal: AbortSignal;
  onDelta: (delta: string) => void;
}) {
  const endpoint =
    params.providerId === 'deepseek'
      ? 'https://api.deepseek.com/chat/completions'
      : 'https://api.openai.com/v1/chat/completions';

  const requestBody: Record<string, unknown> = {
    model: params.modelId,
    stream: true,
    messages: [
      { role: 'system', content: params.systemInstruction },
      { role: 'user', content: params.userMessage },
    ],
  };
  if (params.providerId === 'deepseek') {
    requestBody.max_tokens = 8192;
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    signal: params.signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.apiKey}`,
    },
    body: JSON.stringify(requestBody),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text();
    throw new Error(errText || `Error del proveedor (HTTP ${res.status}).`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finishReason = 'stop';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith('data:')) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') continue;
      try {
        const evt = JSON.parse(dataStr) as {
          choices?: Array<{
            delta?: { content?: string };
            finish_reason?: string | null;
          }>;
          error?: { message?: string };
        };
        if (evt.error?.message) throw new Error(evt.error.message);
        const choice = evt.choices?.[0];
        if (choice?.delta?.content) params.onDelta(choice.delta.content);
        if (choice?.finish_reason) finishReason = choice.finish_reason;
      } catch (err) {
        if (err instanceof Error && !(err instanceof SyntaxError)) throw err;
      }
    }
  }

  return {
    finishReason,
    truncated: finishReason === 'length',
    tokensIn: Math.ceil(params.userMessage.length / 4),
    tokensOut: 0,
    requestedModelId: params.modelId,
    usedModelId: params.modelId,
    fallbackTriggered: false,
  };
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Partial<MultifuenteApiRequest>;
    const mode = body.mode ?? 'json';
    const providerId = body.providerId;
    const modelId = body.modelId?.trim() ?? '';
    const systemInstruction = body.systemInstruction?.trim() ?? '';
    const userMessage = body.userMessage?.trim() ?? '';

    if (!providerId || !modelId) {
      return NextResponse.json(
        { error: 'Debes seleccionar un proveedor y modelo activos.' },
        { status: 400 }
      );
    }
    if (!systemInstruction || !userMessage) {
      return NextResponse.json(
        { error: 'Faltan instrucciones o datos de entrada para procesar.' },
        { status: 400 }
      );
    }
    if (providerId === 'imagen') {
      return NextResponse.json(
        { error: 'El proveedor de imágenes no es válido para procesamiento de texto.' },
        { status: 400 }
      );
    }

    if (mode === 'json') {
      const result = await invokeWithRateLimitRetry({
        providerId,
        modelId,
        apiKey: body.apiKey,
        systemInstruction,
        prompt: userMessage,
      });

      const data = extractJsonObject(result.text);
      return NextResponse.json({
        data,
        tokensIn: result.tokensIn,
        tokensOut: result.tokensOut,
        requestedModelId: result.requestedModelId,
        usedModelId: result.usedModelId,
        fallbackTriggered: result.fallbackTriggered,
        fallbackReason: result.fallbackReason,
      });
    }

    const effectiveKey =
      providerId === 'gemini'
        ? (body.apiKey?.trim() || process.env.GEMINI_API_KEY || '').trim()
        : (body.apiKey?.trim() ?? '');

    if (!effectiveKey) {
      return NextResponse.json(
        {
          error:
            providerId === 'gemini'
              ? 'Falta la llave API de Gemini. Configúrala en Configuración > Proveedores de IA.'
              : `Falta la llave API para el proveedor ${providerId}.`,
        },
        { status: 400 }
      );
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

        let fullText = '';
        const onDelta = (delta: string) => {
          fullText += delta;
          writeEvent({ type: 'delta', text: delta });
        };

        try {
          const result =
            providerId === 'gemini'
              ? await streamGeminiRun({
                  apiKey: effectiveKey,
                  modelId,
                  systemInstruction,
                  userMessage,
                  signal: abortSignal,
                  onDelta,
                })
              : providerId === 'anthropic'
                ? await streamAnthropicRun({
                    apiKey: effectiveKey,
                    modelId,
                    systemInstruction,
                    userMessage,
                    signal: abortSignal,
                    onDelta,
                  })
                : await streamOpenAiCompatibleRun({
                    providerId,
                    apiKey: effectiveKey,
                    modelId,
                    systemInstruction,
                    userMessage,
                    signal: abortSignal,
                    onDelta,
                  });

          const finalTokensOut =
            result.tokensOut > 0
              ? result.tokensOut
              : Math.ceil(fullText.trim().length / 4);

          writeEvent({
            type: 'done',
            finishReason: result.finishReason,
            truncated: result.truncated,
            tokensIn: result.tokensIn,
            tokensOut: finalTokensOut,
            requestedModelId: result.requestedModelId,
            usedModelId: result.usedModelId,
            fallbackTriggered: result.fallbackTriggered,
            fallbackReason: 'fallbackReason' in result ? result.fallbackReason : undefined,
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
            writeEvent({
              type: 'error',
              error:
                err instanceof Error
                  ? err.message
                  : 'No se pudo completar la solicitud del modelo.',
            });
          }
        } finally {
          clearInterval(keepAliveTimer);
          if (!closed) {
            closed = true;
            controller.close();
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
    const statusCode =
      (err as { statusCode?: number } | null)?.statusCode ?? 500;
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Error inesperado al ejecutar el servicio de PDF multifuente.',
      },
      { status: statusCode }
    );
  }
}
