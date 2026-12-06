import { countWords } from '@/lib/guion-yt/processing';
import {
  MULTIFUENTE_CHAPTER_WRITER_TEMPLATE,
  MULTIFUENTE_COVER_PROMPT_TEMPLATE,
  MULTIFUENTE_EDITORIAL_POLISHER_TEMPLATE,
  MULTIFUENTE_MASTER_INDEX_TEMPLATE,
  MULTIFUENTE_SOURCE_ANALYZER_TEMPLATE,
  renderMultifuenteTemplate,
} from '@/lib/prompts/multifuente-prompts';
import { resolvePromptForFunction } from '@/lib/prompts-library/function-bindings';
import type { AIFunctionId } from '@/lib/prompts-library/types';
import type { ProviderId } from '@/lib/types/domain';
import { parseJsonResponseSafely } from '@/lib/utils';

export interface MultifuenteJsonCallResult<T> {
  data: T;
  tokensIn: number;
  tokensOut: number;
  usedModelId: string;
  promptName: string;
}

export interface MultifuenteStreamCallResult {
  text: string;
  tokensIn: number;
  tokensOut: number;
  usedModelId: string;
  truncated: boolean;
  promptName: string;
}

const FALLBACK_TEMPLATES: Partial<Record<AIFunctionId, { name: string; content: string }>> = {
  'multifuente-source-analyzer': {
    name: 'Prompt 1 — Analizador por Fuente',
    content: MULTIFUENTE_SOURCE_ANALYZER_TEMPLATE,
  },
  'multifuente-master-index': {
    name: 'Prompt 2 — Arquitecto de Índice Único',
    content: MULTIFUENTE_MASTER_INDEX_TEMPLATE,
  },
  'multifuente-chapter-writer': {
    name: 'Prompt 3 — Redactor de Capítulo e Imágenes',
    content: MULTIFUENTE_CHAPTER_WRITER_TEMPLATE,
  },
  'multifuente-editorial-polisher': {
    name: 'Prompt 4 — Pulidor Editorial y de Continuidad',
    content: MULTIFUENTE_EDITORIAL_POLISHER_TEMPLATE,
  },
  'multifuente-cover-prompt': {
    name: 'Prompt 5 — Director de Portada',
    content: MULTIFUENTE_COVER_PROMPT_TEMPLATE,
  },
};

export async function resolveMultifuentePrompt(functionId: AIFunctionId): Promise<{
  name: string;
  content: string;
}> {
  try {
    const resolved = await resolvePromptForFunction(functionId);
    if (resolved?.content?.trim()) {
      return {
        name: resolved.prompt.name,
        content: resolved.content,
      };
    }
  } catch {
    // fallback below
  }
  const fb = FALLBACK_TEMPLATES[functionId];
  if (!fb) {
    throw new Error(`No se encontró el prompt configurado para ${functionId}.`);
  }
  return fb;
}

export async function invokeMultifuenteJsonPrompt<T>(params: {
  functionId: AIFunctionId;
  providerId: ProviderId;
  modelId: string;
  apiKey?: string;
  vars: Record<string, string | number>;
  userInstructionPrefix: string;
  signal?: AbortSignal;
}): Promise<MultifuenteJsonCallResult<T>> {
  const promptRecord = await resolveMultifuentePrompt(params.functionId);
  const renderedSystem = renderMultifuenteTemplate(promptRecord.content, params.vars);

  const res = await fetch('/api/ai/multifuente', {
    method: 'POST',
    signal: params.signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: 'json',
      providerId: params.providerId,
      modelId: params.modelId,
      apiKey: params.apiKey,
      systemInstruction: renderedSystem,
      userMessage: params.userInstructionPrefix,
    }),
  });

  const payload = await parseJsonResponseSafely<{
    data?: T;
    error?: string;
    tokensIn?: number;
    tokensOut?: number;
    usedModelId?: string;
  }>(res);

  if (!res.ok || !payload.data) {
    throw new Error(payload.error || `Error del servidor (${res.status}).`);
  }

  return {
    data: payload.data,
    tokensIn: payload.tokensIn ?? 0,
    tokensOut: payload.tokensOut ?? 0,
    usedModelId: payload.usedModelId || params.modelId,
    promptName: promptRecord.name,
  };
}

export async function invokeMultifuenteStreamPrompt(params: {
  functionId: AIFunctionId;
  providerId: ProviderId;
  modelId: string;
  apiKey?: string;
  vars: Record<string, string | number>;
  userInstructionPrefix: string;
  signal: AbortSignal;
  onProgress?: (wordsCount: number, partialText: string) => void;
}): Promise<MultifuenteStreamCallResult> {
  const promptRecord = await resolveMultifuentePrompt(params.functionId);
  const renderedSystem = renderMultifuenteTemplate(promptRecord.content, params.vars);

  const res = await fetch('/api/ai/multifuente', {
    method: 'POST',
    signal: params.signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: 'stream',
      providerId: params.providerId,
      modelId: params.modelId,
      apiKey: params.apiKey,
      systemInstruction: renderedSystem,
      userMessage: params.userInstructionPrefix,
    }),
  });

  const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
  if (!contentType.includes('application/x-ndjson') || !res.body) {
    const errPayload = await parseJsonResponseSafely<{ error?: string }>(res);
    throw new Error(errPayload.error || `Error del servidor (${res.status}).`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulatedText = '';
  let lastWordReport = 0;
  let doneMeta: {
    truncated?: boolean;
    tokensIn?: number;
    tokensOut?: number;
    usedModelId?: string;
  } | null = null;

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line) return;
    let evt: Record<string, unknown>;
    try {
      evt = JSON.parse(line) as Record<string, unknown>;
    } catch {
      return;
    }

    if (evt.type === 'delta' && typeof evt.text === 'string') {
      accumulatedText += evt.text;
      if (params.onProgress) {
        const wordsNow = countWords(accumulatedText);
        if (wordsNow - lastWordReport >= 20) {
          lastWordReport = wordsNow;
          params.onProgress(wordsNow, accumulatedText);
        }
      }
    } else if (evt.type === 'error') {
      throw new Error(
        typeof evt.error === 'string' && evt.error
          ? evt.error
          : 'Error durante la generación.'
      );
    } else if (evt.type === 'done') {
      doneMeta = {
        truncated: Boolean(evt.truncated),
        tokensIn: typeof evt.tokensIn === 'number' ? evt.tokensIn : 0,
        tokensOut: typeof evt.tokensOut === 'number' ? evt.tokensOut : 0,
        usedModelId:
          typeof evt.usedModelId === 'string' ? evt.usedModelId : params.modelId,
      };
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const l of lines) {
      processLine(l);
    }
  }
  if (buffer.trim()) {
    processLine(buffer);
  }

  const finalText = accumulatedText.trim();
  if (!doneMeta || !finalText) {
    throw new Error('La generación se interrumpió o devolvió una respuesta vacía.');
  }

  const meta = doneMeta as {
    truncated?: boolean;
    tokensIn?: number;
    tokensOut?: number;
    usedModelId?: string;
  };

  return {
    text: finalText,
    tokensIn: meta.tokensIn ?? 0,
    tokensOut: meta.tokensOut ?? Math.ceil(finalText.length / 4),
    usedModelId: meta.usedModelId ?? params.modelId,
    truncated: Boolean(meta.truncated),
    promptName: promptRecord.name,
  };
}
