import { GoogleGenAI } from '@google/genai';
import { NextRequest, NextResponse } from 'next/server';
import type { ProviderId } from '@/lib/types/domain';

interface GuionYtApiRequest {
  providerId: ProviderId;
  modelId: string;
  apiKey?: string;
  systemInstruction: string;
  userMessage: string;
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

function isDailyQuotaExhaustedError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  return (
    lower.includes('per day') ||
    lower.includes('free_tier_requests') ||
    lower.includes('generate_content_free_tier_requests') ||
    /retry in \d+h/i.test(raw)
  );
}

function isRateLimitError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  return (
    raw.includes('429') ||
    raw.includes('RESOURCE_EXHAUSTED') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('quota')
  );
}

function isOverloaded503Error(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  return (
    raw.includes('503') ||
    raw.includes('UNAVAILABLE') ||
    lower.includes('high demand') ||
    lower.includes('overloaded')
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

function formatReadableError(err: unknown): { message: string; status: number } {
  const raw = err instanceof Error ? err.message : String(err);
  if (isOverloaded503Error(err)) {
    return {
      status: 503,
      message:
        'El modelo seleccionado experimenta alta demanda temporal (503). Vuelve a intentarlo en unos segundos o cambia a otro modelo.',
    };
  }
  if (isDailyQuotaExhaustedError(err)) {
    return {
      status: 429,
      message:
        'Se alcanzó el límite diario gratuito (429) de la llave API actual. Configura tu propia llave en Configuración o cambia de proveedor.',
    };
  }
  if (isRateLimitError(err)) {
    return {
      status: 429,
      message:
        'Se alcanzó el límite temporal de solicitudes por minuto (429). Espera unos segundos y reintenta.',
    };
  }
  if (isAuthOrMissingKeyError(err)) {
    return {
      status: 401,
      message:
        'La llave API fue rechazada por el proveedor. Verifica la clave en Configuración > Proveedores de IA.',
    };
  }
  if (raw.includes('404') || raw.includes('NOT_FOUND')) {
    return {
      status: 404,
      message:
        'El modelo seleccionado no está disponible o su identificador es inválido.',
    };
  }
  return { status: 500, message: raw || 'Error desconocido al invocar el modelo.' };
}

function extractUpstreamErrorMessage(rawText: string, status: number, providerName: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return `Error de ${providerName} (HTTP ${status}).`;
  }
  try {
    const parsed = JSON.parse(trimmed) as { error?: { message?: string }; message?: string };
    return parsed.error?.message || parsed.message || `Error de ${providerName} (HTTP ${status}).`;
  } catch {
    if (trimmed.startsWith('<')) {
      return `El servidor de ${providerName} devolvió una respuesta HTML inesperada (HTTP ${status}).`;
    }
    return trimmed.slice(0, 300);
  }
}

interface StreamRunResult {
  finishReason: string;
  truncated: boolean;
  tokensIn: number;
  tokensOut: number;
  requestedModelId: string;
  usedModelId: string;
  fallbackTriggered: boolean;
  fallbackReason?: string;
}

async function streamGeminiRun(params: {
  apiKey: string;
  modelId: string;
  systemInstruction: string;
  userMessage: string;
  signal: AbortSignal;
  onDelta: (delta: string) => void;
}): Promise<StreamRunResult> {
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
        if (reason) {
          finishReason = String(reason);
        }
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
            throw new Error(formatReadableError(candidateErr).message);
          }
        }
      }
    }
    throw new Error(formatReadableError(primaryErr).message);
  }
}

async function streamAnthropicRun(params: {
  apiKey: string;
  modelId: string;
  systemInstruction: string;
  userMessage: string;
  signal: AbortSignal;
  onDelta: (delta: string) => void;
}): Promise<StreamRunResult> {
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
    throw new Error(extractUpstreamErrorMessage(errText, res.status, 'Anthropic'));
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
      } catch (parseErr) {
        if (parseErr instanceof Error && parseErr.message.includes('Anthropic')) {
          throw parseErr;
        }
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
}): Promise<StreamRunResult> {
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
    throw new Error(
      extractUpstreamErrorMessage(
        errText,
        res.status,
        params.providerId === 'deepseek' ? 'DeepSeek' : 'OpenAI'
      )
    );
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
        if (evt.error?.message) {
          throw new Error(evt.error.message);
        }
        const choice = evt.choices?.[0];
        if (choice?.delta?.content) {
          params.onDelta(choice.delta.content);
        }
        if (choice?.finish_reason) {
          finishReason = choice.finish_reason;
        }
      } catch (err) {
        if (err instanceof Error && !(err instanceof SyntaxError)) {
          throw err;
        }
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
    const body = (await req.json()) as Partial<GuionYtApiRequest>;
    const providerId = body.providerId;
    const modelId = body.modelId?.trim() ?? '';
    const systemInstruction = body.systemInstruction?.trim() ?? '';
    const userMessage = body.userMessage?.trim() ?? '';

    if (!providerId || !modelId) {
      return NextResponse.json(
        { error: 'Debes seleccionar un proveedor y un modelo activos.' },
        { status: 400 }
      );
    }
    if (!systemInstruction) {
      return NextResponse.json(
        { error: 'Falta el prompt del sistema desde la Biblioteca de prompts.' },
        { status: 400 }
      );
    }
    if (!userMessage) {
      return NextResponse.json(
        { error: 'El mensaje de entrada está vacío.' },
        { status: 400 }
      );
    }
    if (providerId === 'imagen') {
      return NextResponse.json(
        { error: 'El proveedor de imágenes no es válido para procesamiento de texto.' },
        { status: 400 }
      );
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

        // Envío inmediato + keep-alive periódico para evitar timeouts HTTP 502/504 en proxies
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
          let result: StreamRunResult;
          if (providerId === 'gemini') {
            result = await streamGeminiRun({
              apiKey: effectiveKey,
              modelId,
              systemInstruction,
              userMessage,
              signal: abortSignal,
              onDelta,
            });
          } else if (providerId === 'anthropic') {
            result = await streamAnthropicRun({
              apiKey: effectiveKey,
              modelId,
              systemInstruction,
              userMessage,
              signal: abortSignal,
              onDelta,
            });
          } else {
            result = await streamOpenAiCompatibleRun({
              providerId,
              apiKey: effectiveKey,
              modelId,
              systemInstruction,
              userMessage,
              signal: abortSignal,
              onDelta,
            });
          }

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
            const msg =
              err instanceof Error
                ? err.message
                : 'No se pudo completar la solicitud del modelo.';
            writeEvent({ type: 'error', error: msg });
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
    const formatted = formatReadableError(err);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status }
    );
  }
}
