import type { UIPreferences } from '@/lib/types/domain';

const PREFS_KEY = 'document_suite_ai_preferences_v1';

export const DEFAULT_PREFERENCES: UIPreferences = {
  theme: 'light',
  sidebarCollapsed: false,
  defaultTargetLanguage: 'Español',
  defaultMaxCostUsd: 5.0,
};

export function loadUIPreferences(): UIPreferences {
  if (typeof window === 'undefined') {
    return DEFAULT_PREFERENCES;
  }
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<UIPreferences>;
    return {
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      sidebarCollapsed: Boolean(parsed.sidebarCollapsed),
      defaultTargetLanguage:
        typeof parsed.defaultTargetLanguage === 'string' && parsed.defaultTargetLanguage.trim()
          ? parsed.defaultTargetLanguage
          : DEFAULT_PREFERENCES.defaultTargetLanguage,
      defaultMaxCostUsd:
        typeof parsed.defaultMaxCostUsd === 'number' && parsed.defaultMaxCostUsd >= 0
          ? parsed.defaultMaxCostUsd
          : DEFAULT_PREFERENCES.defaultMaxCostUsd,
      lastBackupAt: typeof parsed.lastBackupAt === 'string' ? parsed.lastBackupAt : undefined,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function saveUIPreferences(prefs: UIPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore quota errors in restricted environments
  }
}
