import type { ProviderId } from '@/lib/types/domain';

export const DEFAULT_GUION_YT_MODULE_TITLE = 'Script YouTube';
export const GUION_YT_MODULE_TITLE_STORAGE_KEY = 'docsuite_guion_yt_module_title_v1';
export const GUION_YT_MODULE_TITLE_EVENT = 'docsuite:guion-yt-title-changed';

// Límites de advertencia automática de longitud en Persuader (Prompt 2.2)
export const PERSUADER_MIN_WORD_RATIO = 0.95;
export const PERSUADER_MAX_WORD_RATIO = 1.25;

// Tamaño máximo permitido de archivo de entrada (15 MB)
export const MAX_TRANSCRIPT_FILE_BYTES = 15 * 1024 * 1024;

export interface ModelChunkBudget {
  safeMaxWords: number;
  safeMaxChars: number;
  label: string;
}

export function getChunkBudgetForModel(
  providerId?: ProviderId | string,
  modelId?: string
): ModelChunkBudget {
  const id = (modelId ?? '').toLowerCase();

  if (providerId === 'deepseek' || id.includes('deepseek')) {
    return {
      safeMaxWords: 1500,
      safeMaxChars: 10000,
      label: 'DeepSeek (~1,500 palabras por bloque)',
    };
  }

  if (providerId === 'openai' || id.includes('gpt-') || id.startsWith('o')) {
    return {
      safeMaxWords: 2000,
      safeMaxChars: 13500,
      label: 'OpenAI (~2,000 palabras por bloque)',
    };
  }

  if (providerId === 'anthropic' || id.includes('claude')) {
    return {
      safeMaxWords: 2000,
      safeMaxChars: 13500,
      label: 'Anthropic (~2,000 palabras por bloque)',
    };
  }

  // Gemini (por defecto): bloques ágiles para evitar latencia excesiva en Refiner/Persuader
  return {
    safeMaxWords: 2200,
    safeMaxChars: 14500,
    label: 'Gemini (~2,200 palabras por bloque)',
  };
}

export function loadGuionYtModuleTitle(): string {
  if (typeof window === 'undefined') return DEFAULT_GUION_YT_MODULE_TITLE;
  const saved = window.localStorage.getItem(GUION_YT_MODULE_TITLE_STORAGE_KEY)?.trim();
  if (!saved || saved === 'Guión YT a PDF') return DEFAULT_GUION_YT_MODULE_TITLE;
  return saved;
}

export function saveGuionYtModuleTitle(nextTitle: string): string {
  const clean = nextTitle.trim() || DEFAULT_GUION_YT_MODULE_TITLE;
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(GUION_YT_MODULE_TITLE_STORAGE_KEY, clean);
    window.dispatchEvent(new CustomEvent(GUION_YT_MODULE_TITLE_EVENT, { detail: clean }));
  }
  return clean;
}
