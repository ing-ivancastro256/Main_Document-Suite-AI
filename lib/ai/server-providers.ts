import { GoogleGenAI, Type, type Schema } from '@google/genai';
import type { ProviderId } from '@/lib/types/domain';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.1-flash-lite';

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
  requestedModelId: string;
  usedModelId: string;
  fallbackTriggered: boolean;
  fallbackReason?: string;
}

export const GeminiSchemaType = Type;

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

function getGeminiDisplayName(modelId: string): string {
  switch (modelId.trim()) {
    case 'gemini-3.1-flash-lite':
      return 'Gemini 3.1 Flash Lite';
    case 'gemini-3.5-flash-lite':
      return 'Gemini 3.5 Flash Lite';
    case 'gemini-4-hydrogen':
      return 'Gemini 4 Hydrogen';
    case 'gemini-4-neon':
      return 'Gemini 4 Neon';
    default:
      return modelId;
  }
}

function getGeminiFallbackCandidates(requestedModelId: string): string[] {
  const trimmed = requestedModelId.trim();
  const baseOrder =
    trimmed === 'gemini-3.1-flash-lite'
      ? ['gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-4-neon']
      : trimmed === 'gemini-3.5-flash-lite'
        ? ['gemini-3.1-flash-lite', 'gemini-4-hydrogen', 'gemini-4-neon']
        : trimmed === 'gemini-4-hydrogen'
          ? ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-4-neon']
          : [
              'gemini-3.5-flash-lite',
              'gemini-3.1-flash-lite',
              'gemini-4-hydrogen',
              'gemini-4-neon',
            ];
  return baseOrder.filter((id) => id !== trimmed);
}

function shouldAutoFallbackGemini(
  providerId: ProviderId,
  err: unknown
): boolean {
  if (providerId !== 'gemini') return false;
  if (isAuthOrMissingKeyError(err)) return false;
  return true;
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

function parseRetryDelayMs(err: unknown, defaultMs: number): number {
  const raw = err instanceof Error ? err.message : String(err);
  const match = raw.match(/retry in\s+(\d+(?:\.\d+)?)s/i);
  if (match) {
    const secs = Number(match[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(5500, Math.max(1500, Math.ceil(secs * 1000)));
    }
  }
  return defaultMs;
}

function summarizeFallbackReason(
  err: unknown,
  requestedModelId: string,
  fallbackModelId: string
): string {
  const raw = err instanceof Error ? err.message : String(err);
  const fallbackLabel = getGeminiDisplayName(fallbackModelId);
  if (isOverloaded503Error(err)) {
    return `El modelo ${requestedModelId} tuvo saturación temporal (503). Se completó automáticamente con ${fallbackLabel}.`;
  }
  if (isRateLimitError(err)) {
    return `El modelo ${requestedModelId} alcanzó límite de demanda/cuota (429). Se completó automáticamente con ${fallbackLabel}.`;
  }
  if (raw.includes('404') || raw.includes('NOT_FOUND')) {
    return `El modelo ${requestedModelId} no estuvo disponible (404). Se completó automáticamente con ${fallbackLabel}.`;
  }
  return `El modelo ${requestedModelId} falló al responder. Se completó automáticamente con ${fallbackLabel}.`;
}

function summarizeModelFailureShort(modelId: string, err: unknown): string {
  const label = getGeminiDisplayName(modelId);
  if (isOverloaded503Error(err)) {
    return `${label}: saturación temporal (503)`;
  }
  if (isDailyQuotaExhaustedError(err)) {
    return `${label}: cuota diaria gratuita agotada (429)`;
  }
  if (isRateLimitError(err)) {
    return `${label}: límite temporal de solicitudes (429)`;
  }
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('404') || raw.includes('NOT_FOUND')) {
    return `${label}: no disponible (404)`;
  }
  return `${label}: error temporal`;
}

function attachStatusCode(error: Error, statusCode: number): Error {
  return Object.assign(error, { statusCode });
}

function isRetryableError(err: unknown): { retryable: boolean; delayMs: number } {
  if (isDailyQuotaExhaustedError(err)) {
    // Daily quota won't recover in 2 seconds; jump straight to the next fallback model.
    return { retryable: false, delayMs: 0 };
  }
  if (isRateLimitError(err)) {
    return { retryable: true, delayMs: parseRetryDelayMs(err, 2800) };
  }
  if (isOverloaded503Error(err)) {
    return { retryable: true, delayMs: 1800 };
  }
  return { retryable: false, delayMs: 0 };
}

function formatProviderError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err);
  if (isOverloaded503Error(err)) {
    return attachStatusCode(
      new Error(
        'El modelo seleccionado está experimentando alta demanda temporal (503). Vuelve a intentarlo en unos segundos o prueba otro modelo en el selector.'
      ),
      503
    );
  }
  if (isDailyQuotaExhaustedError(err)) {
    return attachStatusCode(
      new Error(
        'Se alcanzó el límite diario gratuito (429) de la llave API actual. Configura tu propia llave API de Google Gemini en Configuración > Proveedores de IA o cambia a otro modelo disponible.'
      ),
      429
    );
  }
  if (isRateLimitError(err)) {
    return attachStatusCode(
      new Error(
        'Se alcanzó el límite temporal de solicitudes por minuto (429). Espera unos segundos y vuelve a intentarlo.'
      ),
      429
    );
  }
  if (isAuthOrMissingKeyError(err)) {
    return attachStatusCode(
      new Error(
        'La llave API fue rechazada por el proveedor. Verifica la llave configurada en Configuración > Proveedores de IA.'
      ),
      401
    );
  }
  if (raw.includes('404') || raw.includes('NOT_FOUND')) {
    return attachStatusCode(
      new Error(
        'El modelo seleccionado no está disponible o su identificador es inválido. Selecciona otro modelo en Configuración.'
      ),
      404
    );
  }
  return err instanceof Error ? err : new Error(raw);
}

function buildFallbackChainFailureError(
  attempts: Array<{ modelId: string; err: unknown }>
): Error {
  const allDaily429 = attempts.every((a) => isDailyQuotaExhaustedError(a.err));
  const any503 = attempts.some((a) => isOverloaded503Error(a.err));
  const any429 = attempts.some((a) => isRateLimitError(a.err));
  const summaryList = attempts
    .map((a) => summarizeModelFailureShort(a.modelId, a.err))
    .join(' · ');

  if (allDaily429) {
    return attachStatusCode(
      new Error(
        `Se agotó la cuota diaria gratuita (429) en los modelos de respaldo (${summaryList}). Configura tu propia llave API de Gemini en Configuración > Proveedores de IA.`
      ),
      429
    );
  }

  if (any503) {
    return attachStatusCode(
      new Error(
        `Los servidores de Gemini están con alta demanda temporal (503) y los respaldos automáticos tampoco pudieron completar la solicitud (${summaryList}). Espera unos segundos y vuelve a intentarlo.`
      ),
      503
    );
  }

  if (any429) {
    return attachStatusCode(
      new Error(
        `Se alcanzó el límite temporal de demanda/cuota (429) en los modelos intentados (${summaryList}). Espera unos segundos o configura tu propia llave API en Configuración.`
      ),
      429
    );
  }

  const last = attempts[attempts.length - 1];
  return formatProviderError(last?.err ?? new Error('No se pudo completar la solicitud de IA.'));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runTextWithRetry(
  req: ModelInvocationRequest,
  maxAttempts: number
): Promise<{ text: string; tokensIn: number; tokensOut: number }> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await invokeRawTextModel(req);
    } catch (err) {
      lastError = err;
      const check = isRetryableError(err);
      if (check.retryable && attempt < maxAttempts) {
        await sleep(check.delayMs);
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

export async function invokeWithRateLimitRetry(
  req: ModelInvocationRequest,
  maxAttempts = 3
): Promise<ModelInvocationResult> {
  const requestedModelId = req.modelId?.trim() || DEFAULT_GEMINI_MODEL;
  const primaryAttempts =
    req.providerId === 'gemini' ? Math.min(maxAttempts, 2) : maxAttempts;
  const startedAt = Date.now();
  const fallbackBudgetMs = 24_000;

  try {
    const res = await runTextWithRetry(
      { ...req, modelId: requestedModelId },
      primaryAttempts
    );
    return {
      ...res,
      requestedModelId,
      usedModelId: requestedModelId,
      fallbackTriggered: false,
    };
  } catch (primaryErr) {
    if (shouldAutoFallbackGemini(req.providerId, primaryErr)) {
      const candidates = getGeminiFallbackCandidates(requestedModelId);
      const attempts: Array<{ modelId: string; err: unknown }> = [
        { modelId: requestedModelId, err: primaryErr },
      ];
      for (const fallbackModelId of candidates) {
        if (attempts.length > 1 && Date.now() - startedAt > fallbackBudgetMs) {
          break;
        }
        try {
          const fallbackRes = await runTextWithRetry(
            { ...req, modelId: fallbackModelId },
            1
          );
          return {
            ...fallbackRes,
            requestedModelId,
            usedModelId: fallbackModelId,
            fallbackTriggered: true,
            fallbackReason: summarizeFallbackReason(
              primaryErr,
              requestedModelId,
              fallbackModelId
            ),
          };
        } catch (candidateErr) {
          attempts.push({ modelId: fallbackModelId, err: candidateErr });
          if (isAuthOrMissingKeyError(candidateErr)) {
            throw formatProviderError(candidateErr);
          }
        }
      }
      throw buildFallbackChainFailureError(attempts);
    }
    throw formatProviderError(primaryErr);
  }
}

async function invokeRawTextModel(
  req: ModelInvocationRequest
): Promise<{ text: string; tokensIn: number; tokensOut: number }> {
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
      maxOutputTokens?: number;
    } = {};

    if (req.systemInstruction) {
      config.systemInstruction = req.systemInstruction;
    } else if (req.jsonSchema) {
      config.systemInstruction =
        'Responde exclusivamente con un objeto JSON válido que cumpla el esquema solicitado. No devuelvas HTML ni texto adicional.';
    }
    if (req.jsonSchema) {
      config.responseMimeType = 'application/json';
      config.responseSchema = req.jsonSchema;
      config.maxOutputTokens = 8192;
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

export async function invokeTextModel(
  req: ModelInvocationRequest
): Promise<ModelInvocationResult> {
  const res = await invokeRawTextModel(req);
  return {
    ...res,
    requestedModelId: req.modelId,
    usedModelId: req.modelId,
    fallbackTriggered: false,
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
  providerId?: ProviderId;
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

async function runGeminiBrandingStep1Model(
  ai: GoogleGenAI,
  req: BrandingStep1Request,
  modelId: string,
  maxAttempts: number
): Promise<{ text: string; tokensIn: number; tokensOut: number }> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const config: Record<string, unknown> = {
        systemInstruction: req.systemInstruction,
        maxOutputTokens: 16384,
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
      throw err;
    }
  }
  throw lastError;
}

async function runExternalBrandingStep1(
  providerId: Exclude<ProviderId, 'gemini' | 'imagen'>,
  req: BrandingStep1Request
): Promise<ModelInvocationResult> {
  const key = req.apiKey?.trim();
  if (!key) {
    throw new Error(`Falta la llave API para el proveedor ${providerId}.`);
  }
  const modelId = req.modelId.trim();
  const hasImage = req.parts.some((p) => Boolean(p.inlineData));
  const jsonSystem = `${req.systemInstruction}\n\nIMPORTANTE: Responde ÚNICAMENTE con un objeto JSON válido que cumpla exactamente el esquema descrito en las instrucciones, sin texto adicional ni bloques markdown.`;

  if (providerId === 'anthropic') {
    const contentBlocks: Array<Record<string, unknown>> = [];
    for (const part of req.parts) {
      if (part.inlineData) {
        contentBlocks.push({
          type: 'image',
          source: {
            type: 'base64',
            media_type: part.inlineData.mimeType,
            data: part.inlineData.data,
          },
        });
      } else if (part.text) {
        contentBlocks.push({ type: 'text', text: part.text });
      }
    }

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: modelId,
        max_tokens: 8192,
        system: jsonSystem,
        messages: [{ role: 'user', content: contentBlocks }],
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
      tokensIn: payload.usage?.input_tokens ?? 0,
      tokensOut: payload.usage?.output_tokens ?? Math.ceil(text.length / 4),
      requestedModelId: modelId,
      usedModelId: modelId,
      fallbackTriggered: false,
    };
  }

  if (providerId === 'deepseek' && hasImage) {
    throw new Error(
      'El proveedor DeepSeek solo soporta fuentes HTML/texto en el Extractor de branding. Para imágenes o portadas PDF usa Gemini, Claude o OpenAI.'
    );
  }

  const endpoint =
    providerId === 'deepseek'
      ? 'https://api.deepseek.com/chat/completions'
      : 'https://api.openai.com/v1/chat/completions';

  const userContent: Array<Record<string, unknown>> = [];
  for (const part of req.parts) {
    if (part.inlineData) {
      userContent.push({
        type: 'image_url',
        image_url: {
          url: `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`,
        },
      });
    } else if (part.text) {
      userContent.push({ type: 'text', text: part.text });
    }
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: modelId,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: jsonSystem },
        {
          role: 'user',
          content:
            hasImage
              ? userContent
              : req.parts
                  .map((p) => p.text ?? '')
                  .filter(Boolean)
                  .join('\n\n'),
        },
      ],
    }),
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
    tokensIn: payload.usage?.prompt_tokens ?? 0,
    tokensOut: payload.usage?.completion_tokens ?? Math.ceil(text.length / 4),
    requestedModelId: modelId,
    usedModelId: modelId,
    fallbackTriggered: false,
  };
}

export async function invokeGeminiBrandingStep1(
  req: BrandingStep1Request,
  maxAttempts = 3
): Promise<ModelInvocationResult> {
  const providerId: ProviderId = req.providerId ?? 'gemini';
  if (providerId === 'imagen') {
    throw new Error('El proveedor de imágenes no está habilitado para extracción de branding.');
  }
  if (providerId !== 'gemini') {
    return runExternalBrandingStep1(providerId, req);
  }

  const requestedModelId = req.modelId?.trim() || DEFAULT_GEMINI_MODEL;
  const ai = createGeminiClient(req.apiKey);
  const primaryAttempts = Math.min(maxAttempts, 2);

  try {
    const res = await runGeminiBrandingStep1Model(
      ai,
      req,
      requestedModelId,
      primaryAttempts
    );
    return {
      ...res,
      requestedModelId,
      usedModelId: requestedModelId,
      fallbackTriggered: false,
    };
  } catch (primaryErr) {
    if (shouldAutoFallbackGemini('gemini', primaryErr)) {
      const candidates = getGeminiFallbackCandidates(requestedModelId);
      const attempts: Array<{ modelId: string; err: unknown }> = [
        { modelId: requestedModelId, err: primaryErr },
      ];
      for (const fallbackModelId of candidates) {
        try {
          const fallbackRes = await runGeminiBrandingStep1Model(
            ai,
            req,
            fallbackModelId,
            Math.min(maxAttempts, 2)
          );
          return {
            ...fallbackRes,
            requestedModelId,
            usedModelId: fallbackModelId,
            fallbackTriggered: true,
            fallbackReason: summarizeFallbackReason(
              primaryErr,
              requestedModelId,
              fallbackModelId
            ),
          };
        } catch (candidateErr) {
          attempts.push({ modelId: fallbackModelId, err: candidateErr });
          if (isAuthOrMissingKeyError(candidateErr)) {
            throw formatProviderError(candidateErr);
          }
        }
      }
      throw buildFallbackChainFailureError(attempts);
    }
    throw formatProviderError(primaryErr);
  }
}

async function runStreamBrandingStep2(
  ai: GoogleGenAI,
  params: {
    modelId: string;
    systemInstruction: string;
    userMessage: string;
    onChunk: (delta: string) => void;
    signal?: AbortSignal;
  }
): Promise<{ finishReason: string; truncated: boolean; emittedAnyChunk: boolean }> {
  let emittedAnyChunk = false;
  let lastError: unknown;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    emittedAnyChunk = false;
    try {
      const stream = await ai.models.generateContentStream({
        model: params.modelId,
        contents: params.userMessage,
        config: {
          systemInstruction: params.systemInstruction,
          maxOutputTokens: 16384,
          abortSignal: params.signal,
        },
      });

      let finishReason = 'STOP';
      for await (const chunk of stream) {
        if (params.signal?.aborted) {
          break;
        }
        const delta = chunk.text ?? '';
        if (delta) {
          emittedAnyChunk = true;
          params.onChunk(delta);
        }
        const chunkReason = chunk.candidates?.[0]?.finishReason;
        if (chunkReason) {
          finishReason = String(chunkReason);
        }
      }

      const truncated =
        finishReason === 'MAX_TOKENS' || finishReason === 'LENGTH';
      return { finishReason, truncated, emittedAnyChunk };
    } catch (err) {
      lastError = err;
      const check = isRetryableError(err);
      if (
        check.retryable &&
        attempt < 2 &&
        !emittedAnyChunk &&
        !params.signal?.aborted
      ) {
        await sleep(check.delayMs);
        continue;
      }
      throw Object.assign(err instanceof Error ? err : new Error(String(err)), {
        emittedAnyChunk,
      });
    }
  }

  throw lastError;
}

async function streamExternalBrandingStep2(
  providerId: Exclude<ProviderId, 'gemini' | 'imagen'>,
  params: {
    modelId: string;
    apiKey?: string;
    systemInstruction: string;
    userMessage: string;
    onChunk: (delta: string) => void;
    signal?: AbortSignal;
  }
): Promise<{
  finishReason: string;
  truncated: boolean;
  requestedModelId: string;
  usedModelId: string;
  fallbackTriggered: boolean;
  fallbackReason?: string;
}> {
  const key = params.apiKey?.trim();
  if (!key) {
    throw new Error(`Falta la llave API para el proveedor ${providerId}.`);
  }
  const modelId = params.modelId.trim();

  if (providerId === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: params.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: modelId,
        max_tokens: 16384,
        stream: true,
        system: params.systemInstruction,
        messages: [{ role: 'user', content: params.userMessage }],
      }),
    });

    if (!res.ok || !res.body) {
      const errText = await res.text();
      const trimmed = errText.trim();
      if (trimmed.startsWith('<')) {
        throw new Error(`El servidor de Anthropic devolvió una respuesta HTML inesperada (HTTP ${res.status}).`);
      }
      throw new Error(trimmed || `Error Anthropic (${res.status})`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finishReason = 'STOP';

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
            delta?: { text?: string; stop_reason?: string };
            error?: { message?: string };
          };
          if (evt.type === 'error') {
            throw new Error(evt.error?.message || 'Error en transmisión de Anthropic.');
          }
          if (evt.type === 'content_block_delta' && evt.delta?.text) {
            params.onChunk(evt.delta.text);
          } else if (evt.type === 'message_delta' && evt.delta?.stop_reason) {
            finishReason = evt.delta.stop_reason;
          }
        } catch (parseErr) {
          if (parseErr instanceof Error && !(parseErr instanceof SyntaxError)) {
            throw parseErr;
          }
        }
      }
    }

    const truncated = finishReason === 'max_tokens';
    return {
      finishReason,
      truncated,
      requestedModelId: modelId,
      usedModelId: modelId,
      fallbackTriggered: false,
    };
  }

  const endpoint =
    providerId === 'deepseek'
      ? 'https://api.deepseek.com/chat/completions'
      : 'https://api.openai.com/v1/chat/completions';

  const res = await fetch(endpoint, {
    method: 'POST',
    signal: params.signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: modelId,
      stream: true,
      messages: [
        { role: 'system', content: params.systemInstruction },
        { role: 'user', content: params.userMessage },
      ],
    }),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text();
    const trimmed = errText.trim();
    if (trimmed.startsWith('<')) {
      throw new Error(
        `El servidor de ${providerId === 'deepseek' ? 'DeepSeek' : 'OpenAI'} devolvió una respuesta HTML inesperada (HTTP ${res.status}).`
      );
    }
    throw new Error(trimmed || `Error de proveedor (${res.status})`);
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
          params.onChunk(choice.delta.content);
        }
        if (choice?.finish_reason) {
          finishReason = choice.finish_reason;
        }
      } catch (parseErr) {
        if (parseErr instanceof Error && !(parseErr instanceof SyntaxError)) {
          throw parseErr;
        }
      }
    }
  }

  const truncated = finishReason === 'length';
  return {
    finishReason,
    truncated,
    requestedModelId: modelId,
    usedModelId: modelId,
    fallbackTriggered: false,
  };
}

export async function streamGeminiBrandingStep2(params: {
  providerId?: ProviderId;
  modelId: string;
  apiKey?: string;
  systemInstruction: string;
  userMessage: string;
  onChunk: (delta: string) => void;
  signal?: AbortSignal;
}): Promise<{
  finishReason: string;
  truncated: boolean;
  requestedModelId: string;
  usedModelId: string;
  fallbackTriggered: boolean;
  fallbackReason?: string;
}> {
  const providerId: ProviderId = params.providerId ?? 'gemini';
  if (providerId === 'imagen') {
    throw new Error('El proveedor de imágenes no está habilitado para generar branding.');
  }
  if (providerId !== 'gemini') {
    return streamExternalBrandingStep2(providerId, params);
  }

  const requestedModelId = params.modelId?.trim() || DEFAULT_GEMINI_MODEL;
  const ai = createGeminiClient(params.apiKey);

  try {
    const res = await runStreamBrandingStep2(ai, {
      modelId: requestedModelId,
      systemInstruction: params.systemInstruction,
      userMessage: params.userMessage,
      onChunk: params.onChunk,
      signal: params.signal,
    });
    return {
      finishReason: res.finishReason,
      truncated: res.truncated,
      requestedModelId,
      usedModelId: requestedModelId,
      fallbackTriggered: false,
    };
  } catch (primaryErr) {
    const emittedBeforeErr = Boolean(
      (primaryErr as { emittedAnyChunk?: boolean } | null)?.emittedAnyChunk
    );
    if (
      !emittedBeforeErr &&
      !params.signal?.aborted &&
      shouldAutoFallbackGemini('gemini', primaryErr)
    ) {
      const candidates = getGeminiFallbackCandidates(requestedModelId);
      const attempts: Array<{ modelId: string; err: unknown }> = [
        { modelId: requestedModelId, err: primaryErr },
      ];
      for (const fallbackModelId of candidates) {
        try {
          const fallbackRes = await runStreamBrandingStep2(ai, {
            modelId: fallbackModelId,
            systemInstruction: params.systemInstruction,
            userMessage: params.userMessage,
            onChunk: params.onChunk,
            signal: params.signal,
          });
          return {
            finishReason: fallbackRes.finishReason,
            truncated: fallbackRes.truncated,
            requestedModelId,
            usedModelId: fallbackModelId,
            fallbackTriggered: true,
            fallbackReason: summarizeFallbackReason(
              primaryErr,
              requestedModelId,
              fallbackModelId
            ),
          };
        } catch (candidateErr) {
          attempts.push({ modelId: fallbackModelId, err: candidateErr });
          const emittedInFallback = Boolean(
            (candidateErr as { emittedAnyChunk?: boolean } | null)?.emittedAnyChunk
          );
          if (emittedInFallback || isAuthOrMissingKeyError(candidateErr)) {
            throw formatProviderError(candidateErr);
          }
        }
      }
      throw buildFallbackChainFailureError(attempts);
    }
    throw formatProviderError(primaryErr);
  }
}

export async function streamBrandingUnified(params: {
  providerId?: ProviderId;
  modelId: string;
  apiKey?: string;
  systemInstruction: string;
  parts: BrandingStep1Part[];
  useUrlContext?: boolean;
  onChunk: (delta: string) => void;
  signal?: AbortSignal;
}): Promise<{
  finishReason: string;
  truncated: boolean;
  requestedModelId: string;
  usedModelId: string;
  fallbackTriggered: boolean;
  fallbackReason?: string;
}> {
  const providerId: ProviderId = params.providerId ?? 'gemini';
  if (providerId === 'imagen') {
    throw new Error('El proveedor de imágenes no está habilitado para extracción de branding.');
  }

  const hasImage = params.parts.some((p) => Boolean(p.inlineData));
  const textCombined = params.parts
    .map((p) => p.text ?? '')
    .filter(Boolean)
    .join('\n\n');

  if (providerId !== 'gemini') {
    const key = params.apiKey?.trim();
    if (!key) {
      throw new Error(`Falta la llave API para el proveedor ${providerId}.`);
    }
    const modelId = params.modelId.trim();

    if (providerId === 'anthropic') {
      const contentBlocks: Array<Record<string, unknown>> = [];
      for (const part of params.parts) {
        if (part.inlineData) {
          contentBlocks.push({
            type: 'image',
            source: {
              type: 'base64',
              media_type: part.inlineData.mimeType,
              data: part.inlineData.data,
            },
          });
        } else if (part.text) {
          contentBlocks.push({ type: 'text', text: part.text });
        }
      }

      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: params.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: modelId,
          max_tokens: 16384,
          stream: true,
          system: params.systemInstruction,
          messages: [{ role: 'user', content: contentBlocks }],
        }),
      });

      if (!res.ok || !res.body) {
        const errText = await res.text();
        const trimmed = errText.trim();
        if (trimmed.startsWith('<')) {
          throw new Error(`El servidor de Anthropic devolvió una respuesta HTML inesperada (HTTP ${res.status}).`);
        }
        throw new Error(trimmed || `Error Anthropic (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finishReason = 'STOP';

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
              delta?: { text?: string; stop_reason?: string };
              error?: { message?: string };
            };
            if (evt.type === 'error') {
              throw new Error(evt.error?.message || 'Error en transmisión de Anthropic.');
            }
            if (evt.type === 'content_block_delta' && evt.delta?.text) {
              params.onChunk(evt.delta.text);
            } else if (evt.type === 'message_delta' && evt.delta?.stop_reason) {
              finishReason = evt.delta.stop_reason;
            }
          } catch (parseErr) {
            if (parseErr instanceof Error && !(parseErr instanceof SyntaxError)) {
              throw parseErr;
            }
          }
        }
      }

      return {
        finishReason,
        truncated: finishReason === 'max_tokens',
        requestedModelId: modelId,
        usedModelId: modelId,
        fallbackTriggered: false,
      };
    }

    if (providerId === 'deepseek' && hasImage) {
      throw new Error(
        'DeepSeek solo soporta fuentes HTML/texto en el Extractor de branding. Para imágenes o portadas PDF usa Gemini, Claude o OpenAI.'
      );
    }

    const endpoint =
      providerId === 'deepseek'
        ? 'https://api.deepseek.com/chat/completions'
        : 'https://api.openai.com/v1/chat/completions';

    const userContent: Array<Record<string, unknown>> = [];
    for (const part of params.parts) {
      if (part.inlineData) {
        userContent.push({
          type: 'image_url',
          image_url: {
            url: `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`,
          },
        });
      } else if (part.text) {
        userContent.push({ type: 'text', text: part.text });
      }
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      signal: params.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: modelId,
        stream: true,
        messages: [
          { role: 'system', content: params.systemInstruction },
          { role: 'user', content: hasImage ? userContent : textCombined },
        ],
      }),
    });

    if (!res.ok || !res.body) {
      const errText = await res.text();
      const trimmed = errText.trim();
      if (trimmed.startsWith('<')) {
        throw new Error(
          `El servidor de ${providerId === 'deepseek' ? 'DeepSeek' : 'OpenAI'} devolvió una respuesta HTML inesperada (HTTP ${res.status}).`
        );
      }
      throw new Error(trimmed || `Error de proveedor (${res.status})`);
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
            params.onChunk(choice.delta.content);
          }
          if (choice?.finish_reason) {
            finishReason = choice.finish_reason;
          }
        } catch (parseErr) {
          if (parseErr instanceof Error && !(parseErr instanceof SyntaxError)) {
            throw parseErr;
          }
        }
      }
    }

    return {
      finishReason,
      truncated: finishReason === 'length',
      requestedModelId: modelId,
      usedModelId: modelId,
      fallbackTriggered: false,
    };
  }

  const requestedModelId = params.modelId?.trim() || DEFAULT_GEMINI_MODEL;
  const ai = createGeminiClient(params.apiKey);

  const runGeminiSingle = async (targetModelId: string) => {
    let emittedAnyChunk = false;
    let lastError: unknown;

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      emittedAnyChunk = false;
      try {
        const config: Record<string, unknown> = {
          systemInstruction: params.systemInstruction,
          maxOutputTokens: 16384,
          abortSignal: params.signal,
        };
        if (params.useUrlContext) {
          config.tools = [{ urlContext: {} }];
        }

        const stream = await ai.models.generateContentStream({
          model: targetModelId,
          contents: { parts: params.parts },
          config,
        });

        let finishReason = 'STOP';
        for await (const chunk of stream) {
          if (params.signal?.aborted) break;
          const delta = chunk.text ?? '';
          if (delta) {
            emittedAnyChunk = true;
            params.onChunk(delta);
          }
          const chunkReason = chunk.candidates?.[0]?.finishReason;
          if (chunkReason) {
            finishReason = String(chunkReason);
          }
        }

        return {
          finishReason,
          truncated: finishReason === 'MAX_TOKENS' || finishReason === 'LENGTH',
          emittedAnyChunk,
        };
      } catch (err) {
        lastError = err;
        const check = isRetryableError(err);
        if (
          check.retryable &&
          attempt < 2 &&
          !emittedAnyChunk &&
          !params.signal?.aborted
        ) {
          await sleep(check.delayMs);
          continue;
        }
        throw Object.assign(err instanceof Error ? err : new Error(String(err)), {
          emittedAnyChunk,
        });
      }
    }
    throw lastError;
  };

  try {
    const res = await runGeminiSingle(requestedModelId);
    return {
      finishReason: res.finishReason,
      truncated: res.truncated,
      requestedModelId,
      usedModelId: requestedModelId,
      fallbackTriggered: false,
    };
  } catch (primaryErr) {
    const emittedBeforeErr = Boolean(
      (primaryErr as { emittedAnyChunk?: boolean } | null)?.emittedAnyChunk
    );
    if (
      !emittedBeforeErr &&
      !params.signal?.aborted &&
      shouldAutoFallbackGemini('gemini', primaryErr)
    ) {
      const candidates = getGeminiFallbackCandidates(requestedModelId);
      const attempts: Array<{ modelId: string; err: unknown }> = [
        { modelId: requestedModelId, err: primaryErr },
      ];
      for (const fallbackModelId of candidates) {
        try {
          const fallbackRes = await runGeminiSingle(fallbackModelId);
          return {
            finishReason: fallbackRes.finishReason,
            truncated: fallbackRes.truncated,
            requestedModelId,
            usedModelId: fallbackModelId,
            fallbackTriggered: true,
            fallbackReason: summarizeFallbackReason(
              primaryErr,
              requestedModelId,
              fallbackModelId
            ),
          };
        } catch (candidateErr) {
          attempts.push({ modelId: fallbackModelId, err: candidateErr });
          const emittedInFallback = Boolean(
            (candidateErr as { emittedAnyChunk?: boolean } | null)?.emittedAnyChunk
          );
          if (emittedInFallback || isAuthOrMissingKeyError(candidateErr)) {
            throw formatProviderError(candidateErr);
          }
        }
      }
      throw buildFallbackChainFailureError(attempts);
    }
    throw formatProviderError(primaryErr);
  }
}



