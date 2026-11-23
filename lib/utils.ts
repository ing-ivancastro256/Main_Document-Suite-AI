import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return 'No configurada (usa variable de entorno si aplica)';
  if (trimmed.length <= 4) return '••••';
  return `${'•'.repeat(Math.min(12, trimmed.length - 4))}${trimmed.slice(-4)}`;
}

export function formatDateShort(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('es-ES').format(value);
}

export function formatUsd(amount: number): string {
  if (!Number.isFinite(amount)) return '$0.00';
  if (amount > 0 && amount < 0.01) {
    return `$${amount.toFixed(4)}`;
  }
  return `$${amount.toFixed(2)}`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value < 10 && idx > 0 ? value.toFixed(1) : Math.round(value)} ${units[idx]}`;
}

export function daysSince(iso: string | undefined, referenceMs: number): number | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return null;
  return Math.max(0, Math.floor((referenceMs - ts) / (1000 * 60 * 60 * 24)));
}

export const TARGET_LANGUAGES = [
  'Español',
  'Inglés',
  'Francés',
  'Portugués',
  'Alemán',
  'Italiano',
  'Japonés',
] as const;

export const SOURCE_LANGUAGES = [
  'Inglés',
  'Español',
  'Francés',
  'Portugués',
  'Alemán',
  'Italiano',
  'Japonés',
  'Otro',
] as const;

export async function parseJsonResponseSafely<T>(res: Response): Promise<T> {
  const rawText = await res.text();
  const trimmed = rawText.trim();

  if (!trimmed) {
    if (!res.ok) {
      throw Object.assign(
        new Error(`El servidor respondió vacío (HTTP ${res.status}).`),
        { httpStatus: res.status }
      );
    }
    return {} as T;
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    if (trimmed.startsWith('<')) {
      const isTimeoutOrGateway =
        res.status === 502 ||
        res.status === 503 ||
        res.status === 504 ||
        res.status === 500;
      const msg = isTimeoutOrGateway
        ? `El servidor tardó demasiado o estuvo saturado temporalmente (HTTP ${res.status}) al procesar la solicitud. Vuelve a intentarlo en unos segundos.`
        : `El servidor devolvió una respuesta HTML inesperada (HTTP ${res.status}) en lugar de JSON.`;
      throw Object.assign(new Error(msg), {
        httpStatus: res.status || 502,
        isHtmlResponse: true,
      });
    }
    throw Object.assign(
      new Error(`La respuesta del servidor no tiene formato JSON válido (HTTP ${res.status}).`),
      { httpStatus: res.status }
    );
  }
}
