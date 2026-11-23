import { getRepository } from '@/lib/repositories';
import type { ErrorLogEntry } from '@/lib/types/domain';
import { generateId } from '@/lib/utils';

export interface RecordErrorInput {
  module: string;
  action: string;
  error: unknown;
  requestedModelId?: string;
  usedModelId?: string;
  httpStatus?: number;
  fallbackCodePrefix?: string;
}

function shortSuffix(): string {
  return Math.random().toString(36).slice(2, 6).toUpperCase();
}

export function classifyErrorCode(params: {
  message: string;
  httpStatus?: number;
  fallbackPrefix?: string;
}): string {
  const { message, httpStatus, fallbackPrefix } = params;
  const lower = message.toLowerCase();
  const suffix = shortSuffix();

  if (httpStatus === 503 || lower.includes('503') || lower.includes('alta demanda') || lower.includes('unavailable') || lower.includes('overloaded')) {
    return `ERR-AI-503-${suffix}`;
  }
  if (httpStatus === 429 || lower.includes('429') || lower.includes('cuota') || lower.includes('resource_exhausted') || lower.includes('rate limit')) {
    return `ERR-AI-429-${suffix}`;
  }
  if (httpStatus === 401 || httpStatus === 403 || lower.includes('llave api') || lower.includes('api key') || lower.includes('api_key_invalid')) {
    return `ERR-AI-AUTH-${suffix}`;
  }
  if (httpStatus === 404 || lower.includes('404') || lower.includes('not_found')) {
    return `ERR-AI-404-${suffix}`;
  }
  if (lower.includes('json') || lower.includes('esquema') || lower.includes('formato HEX')) {
    return `ERR-AI-JSON-${suffix}`;
  }
  if (lower.includes('indexeddb') || lower.includes('almacenamiento local') || lower.includes('quota')) {
    return `ERR-IDB-SPACE-${suffix}`;
  }
  if (lower.includes('pdf') || lower.includes('docx') || lower.includes('epub') || lower.includes('archivo') || lower.includes('escaneado')) {
    return `ERR-DOC-PARSE-${suffix}`;
  }
  if (lower.includes('network') || lower.includes('failed to fetch') || lower.includes('sin conexión')) {
    return `ERR-NET-CONN-${suffix}`;
  }
  if (fallbackPrefix) {
    return `${fallbackPrefix}-${suffix}`;
  }
  return `ERR-APP-GEN-${suffix}`;
}

export async function recordAppError(input: RecordErrorInput): Promise<ErrorLogEntry> {
  const rawMessage =
    input.error instanceof Error
      ? input.error.message
      : typeof input.error === 'string'
        ? input.error
        : 'Error inesperado en la aplicación.';

  const stack =
    input.error instanceof Error && input.error.stack
      ? `\n\nStack:\n${input.error.stack}`
      : '';

  const code = classifyErrorCode({
    message: rawMessage,
    httpStatus: input.httpStatus,
    fallbackPrefix: input.fallbackCodePrefix,
  });

  const entry: ErrorLogEntry = {
    id: generateId(),
    code,
    module: input.module,
    action: input.action,
    summary: rawMessage.split('\n')[0].slice(0, 220),
    detail: `${rawMessage}${stack}`,
    requestedModelId: input.requestedModelId,
    usedModelId: input.usedModelId,
    httpStatus: input.httpStatus,
    createdAt: new Date().toISOString(),
  };

  try {
    await getRepository().addErrorLog(entry);
  } catch {
    // Never mask the original failure if logging to IndexedDB fails
  }

  return entry;
}

export function formatErrorReportForAI(entry: ErrorLogEntry): string {
  const lines = [
    `=== REPORTE DE ERROR (${entry.code}) ===`,
    `Fecha: ${entry.createdAt}`,
    `Módulo: ${entry.module}`,
    `Acción: ${entry.action}`,
  ];
  if (entry.httpStatus) lines.push(`Estado HTTP: ${entry.httpStatus}`);
  if (entry.requestedModelId) lines.push(`Modelo solicitado: ${entry.requestedModelId}`);
  if (entry.usedModelId) lines.push(`Modelo ejecutado/fallback: ${entry.usedModelId}`);
  lines.push(`Resumen: ${entry.summary}`);
  lines.push('', 'Detalle técnico:', entry.detail);
  return lines.join('\n');
}
