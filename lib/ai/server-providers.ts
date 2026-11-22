import { GoogleGenAI, Type, type Schema } from '@google/genai';
import type { ProviderId } from '@/lib/types/domain';

export interface ModelInvocationRequest {
  providerId: ProviderId;
  modelId: string;
  apiKey?: string;
  prompt: string;
  systemInstruction?: string;
  jsonSchema?: Schema;
}

export interface ModelInvocationResult {
  text: string;
  tokensIn: number;
  tokensOut: number;
}

export const GeminiSchemaType = Type;

function isRetryableError(err: unknown): { retryable: boolean; delayMs: number } {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  if (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  ) {
    return { retryable: true, delayMs: 5000 };
  }
  if (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    lower.includes('high demand') ||
    lower.includes('overloaded')
  ) {
    return { retryable: true, delayMs: 2500 };
  }
  return { retryable: false, delayMs: 0 };
}

function formatProviderError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.toLowerCase().includes('high demand')) {
    return new Error(
      'El modelo seleccionado está experimentando alta demanda temporal (503). Vuelve a intentarlo en unos segundos o cambia temporalmente a otro modelo (por ejemplo, Gemini 3.1 Flash Lite).'
    );
  }
  if (raw.includes('API_KEY_INVALID') || raw.includes('401') || raw.includes('403')) {
    return new Error(
      'La llave API fue rechazada por el proveedor. Verifica la llave configurada en Configuración > Proveedores de IA.'
    );
  }
  if (raw.includes('404') || raw.includes('NOT_FOUND')) {
    return new Error(
      'El modelo seleccionado no está disponible o su identificador es inválido. Selecciona otro modelo en Configuración.'
    );
  }
  return err instanceof Error ? err : new Error(raw);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function invokeWithRateLimitRetry(
  req: ModelInvocationRequest,
  maxAttempts = 3
): Promise<ModelInvocationResult> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await invokeTextModel(req);
    } catch (err) {
      lastError = err;
      const check = isRetryableError(err);
      if (check.retryable && attempt < maxAttempts) {
        await sleep(check.delayMs);
        continue;
      }
      throw formatProviderError(err);
    }
  }
  throw formatProviderError(lastError);
}

export async function invokeTextModel(
  req: ModelInvocationRequest
): Promise<ModelInvocationResult> {
  const modelId = req.modelId?.trim();
  if (!modelId) {
    throw new Error('Debes seleccionar un modelo válido en Configuración.');
  }

  if (req.providerId === 'imagen') {
    throw new Error('El proveedor de imágenes no está habilitado para tareas de texto en el MVP.');
  }

  if (req.providerId === 'gemini') {
    const effectiveKey = (req.apiKey?.trim() || process.env.GEMINI_API_KEY || '').trim();
    if (!effectiveKey) {
      throw new Error(
        'Falta la llave API de Gemini. Configúrala en Configuración > Proveedores de IA o mediante la variable de entorno del servidor.'
      );
    }

    const ai = new GoogleGenAI({
      apiKey: effectiveKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const config: {
      systemInstruction?: string;
      responseMimeType?: string;
      responseSchema?: Schema;
    } = {};

    if (req.systemInstruction) {
      config.systemInstruction = req.systemInstruction;
    }
    if (req.jsonSchema) {
      config.responseMimeType = 'application/json';
      config.responseSchema = req.jsonSchema;
    }

    const response = await ai.models.generateContent({
      model: modelId,
      contents: req.prompt,
      config: Object.keys(config).length > 0 ? config : undefined,
    });

    const text = (response.text ?? '').trim();
    const tokensIn =
      response.usageMetadata?.promptTokenCount ?? Math.ceil(req.prompt.length / 4);
    const tokensOut =
      response.usageMetadata?.candidatesTokenCount ?? Math.ceil(text.length / 4);

    return { text, tokensIn, tokensOut };
  }

  const key = req.apiKey?.trim();
  if (!key) {
    throw new Error(`Falta la llave API para el proveedor ${req.providerId}.`);
  }

  if (req.providerId === 'anthropic') {
    const systemPrompt = req.jsonSchema
      ? `${req.systemInstruction ?? ''}\nResponde exclusivamente con un JSON válido, sin texto adicional ni bloques markdown.`.trim()
      : req.systemInstruction;

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: modelId,
        max_tokens: 4096,
        ...(systemPrompt ? { system: systemPrompt } : {}),
        messages: [{ role: 'user', content: req.prompt }],
      }),
    });

    const payload = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
      error?: { message?: string };
    };

    if (!res.ok) {
      throw new Error(payload.error?.message || `Error Anthropic (${res.status})`);
    }

    const text =
      payload.content
        ?.filter((c) => c.type === 'text')
        .map((c) => c.text ?? '')
        .join('')
        .trim() ?? '';

    return {
      text,
      tokensIn: payload.usage?.input_tokens ?? Math.ceil(req.prompt.length / 4),
      tokensOut: payload.usage?.output_tokens ?? Math.ceil(text.length / 4),
    };
  }

  const endpoint =
    req.providerId === 'deepseek'
      ? 'https://api.deepseek.com/chat/completions'
      : 'https://api.openai.com/v1/chat/completions';

  const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
  if (req.systemInstruction) {
    messages.push({ role: 'system', content: req.systemInstruction });
  }
  messages.push({ role: 'user', content: req.prompt });

  const body: Record<string, unknown> = {
    model: modelId,
    messages,
  };
  if (req.jsonSchema) {
    body.response_format = { type: 'json_object' };
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify(body),
  });

  const payload = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
    error?: { message?: string };
  };

  if (!res.ok) {
    throw new Error(payload.error?.message || `Error de proveedor (${res.status})`);
  }

  const text = payload.choices?.[0]?.message?.content?.trim() ?? '';
  return {
    text,
    tokensIn: payload.usage?.prompt_tokens ?? Math.ceil(req.prompt.length / 4),
    tokensOut: payload.usage?.completion_tokens ?? Math.ceil(text.length / 4),
  };
}

export interface BrandingStep1Part {
  text?: string;
  inlineData?: {
    mimeType: string;
    data: string;
  };
}

export interface BrandingStep1Request {
  modelId: string;
  apiKey?: string;
  systemInstruction: string;
  parts: BrandingStep1Part[];
  jsonSchema?: Schema;
  useUrlContext?: boolean;
}

function createGeminiClient(apiKey?: string): GoogleGenAI {
  const effectiveKey = (apiKey?.trim() || process.env.GEMINI_API_KEY || '').trim();
  if (!effectiveKey) {
    throw new Error(
      'Falta la llave API de Gemini. Configúrala en Configuración > Proveedores de IA o mediante la variable de entorno del servidor.'
    );
  }
  return new GoogleGenAI({
    apiKey: effectiveKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function invokeGeminiBrandingStep1(
  req: BrandingStep1Request,
  maxAttempts = 3
): Promise<ModelInvocationResult> {
  const modelId = req.modelId?.trim();
  if (!modelId) {
    throw new Error('Debes seleccionar un modelo de Gemini válido en Configuración.');
  }

  const ai = createGeminiClient(req.apiKey);
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const config: Record<string, unknown> = {
        systemInstruction: req.systemInstruction,
      };
      if (req.useUrlContext) {
        config.tools = [{ urlContext: {} }];
      } else if (req.jsonSchema) {
        config.responseMimeType = 'application/json';
        config.responseSchema = req.jsonSchema;
      }

      const response = await ai.models.generateContent({
        model: modelId,
        contents: { parts: req.parts },
        config,
      });

      const text = (response.text ?? '').trim();
      return {
        text,
        tokensIn: response.usageMetadata?.promptTokenCount ?? 0,
        tokensOut: response.usageMetadata?.candidatesTokenCount ?? Math.ceil(text.length / 4),
      };
    } catch (err) {
      lastError = err;
      const check = isRetryableError(err);
      if (check.retryable && attempt < maxAttempts) {
        await sleep(check.delayMs);
        continue;
      }
      throw formatProviderError(err);
    }
  }

  throw formatProviderError(lastError);
}

export async function streamGeminiBrandingStep2(params: {
  modelId: string;
  apiKey?: string;
  systemInstruction: string;
  userMessage: string;
  onChunk: (delta: string) => void;
  signal?: AbortSignal;
}): Promise<{ finishReason: string; truncated: boolean }> {
  const modelId = params.modelId?.trim();
  if (!modelId) {
    throw new Error('Debes seleccionar un modelo de Gemini válido en Configuración.');
  }

  const ai = createGeminiClient(params.apiKey);
  let lastError: unknown;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const stream = await ai.models.generateContentStream({
        model: modelId,
        contents: params.userMessage,
        config: {
          systemInstruction: params.systemInstruction,
          maxOutputTokens: 16384,
        },
      });

      let finishReason = 'STOP';
      for await (const chunk of stream) {
        if (params.signal?.aborted) {
          break;
        }
        const delta = chunk.text ?? '';
        if (delta) {
          params.onChunk(delta);
        }
        const chunkReason = chunk.candidates?.[0]?.finishReason;
        if (chunkReason) {
          finishReason = String(chunkReason);
        }
      }

      const truncated =
        finishReason === 'MAX_TOKENS' || finishReason === 'LENGTH';
      return { finishReason, truncated };
    } catch (err) {
      lastError = err;
      const check = isRetryableError(err);
      if (check.retryable && attempt < 2 && !params.signal?.aborted) {
        await sleep(check.delayMs);
        continue;
      }
      throw formatProviderError(err);
    }
  }

  throw formatProviderError(lastError);
}

