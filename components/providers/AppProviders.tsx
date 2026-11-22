'use client';

import * as React from 'react';
import { usePathname } from 'next/navigation';
import { CheckCircle2, AlertCircle, Info, AlertTriangle, X } from 'lucide-react';
import { warmRepositoryCache } from '@/lib/repositories';
import {
  DEFAULT_PREFERENCES,
  loadUIPreferences,
  saveUIPreferences,
} from '@/lib/repositories/preferences';
import type { UIPreferences } from '@/lib/types/domain';
import { cn, generateId } from '@/lib/utils';

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

interface ToastItem {
  id: string;
  tone: ToastTone;
  title: string;
  description?: string;
}

interface AppContextValue {
  preferences: UIPreferences;
  updatePreferences: (patch: Partial<UIPreferences>) => void;
  toggleTheme: () => void;
  toggleSidebar: () => void;
  notify: (toast: Omit<ToastItem, 'id'>) => void;
  currentHref: string;
  navigate: (href: string) => void;
  geminiEnvConfigured: boolean;
}

const AppContext = React.createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = React.useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp debe utilizarse dentro de AppProviders.');
  }
  return ctx;
}

const toastToneStyles: Record<ToastTone, string> = {
  info: 'bg-[var(--surface)] border-[var(--border)] text-[var(--text)]',
  success: 'bg-[var(--success-bg)] border-transparent text-[var(--success-text)]',
  warning: 'bg-[var(--warning-bg)] border-transparent text-[var(--warning-text)]',
  error: 'bg-[var(--error-bg)] border-transparent text-[var(--error-text)]',
};

const toastIcons: Record<ToastTone, React.ComponentType<{ className?: string }>> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
};

export function AppProviders({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [currentHref, setCurrentHref] = React.useState<string>(pathname || '/');
  const [preferences, setPreferences] = React.useState<UIPreferences>(DEFAULT_PREFERENCES);
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const [geminiEnvConfigured, setGeminiEnvConfigured] = React.useState(false);

  React.useEffect(() => {
    let active = true;

    const handlePopState = () => {
      const next = `${window.location.pathname}${window.location.search}`;
      setCurrentHref(next || '/');
    };
    window.addEventListener('popstate', handlePopState);

    // Sync query params & UI preferences after hydration
    Promise.resolve().then(() => {
      if (!active) return;
      const fullHref = `${window.location.pathname}${window.location.search}`;
      setCurrentHref((prev) => (fullHref && fullHref !== prev ? fullHref : prev));
      const loaded = loadUIPreferences();
      setPreferences(loaded);
      document.documentElement.classList.toggle('dark', loaded.theme === 'dark');
    });

    // 3. Pre-warm IndexedDB in-memory cache and server AI env status once
    void warmRepositoryCache();
    fetch('/api/ai/status')
      .then((r) => r.json() as Promise<{ geminiEnvConfigured?: boolean }>)
      .then((status) => {
        if (active) setGeminiEnvConfigured(Boolean(status.geminiEnvConfigured));
      })
      .catch(() => {});

    return () => {
      active = false;
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const navigate = React.useCallback((href: string) => {
    const normalized = href.startsWith('/') ? href : `/${href}`;
    setCurrentHref(normalized);
    if (typeof window !== 'undefined') {
      const currentFull = `${window.location.pathname}${window.location.search}`;
      if (currentFull !== normalized) {
        window.history.pushState(null, '', normalized);
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const updatePreferences = React.useCallback((patch: Partial<UIPreferences>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...patch };
      saveUIPreferences(next);
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('dark', next.theme === 'dark');
      }
      return next;
    });
  }, []);

  const toggleTheme = React.useCallback(() => {
    setPreferences((prev) => {
      const nextTheme: UIPreferences['theme'] = prev.theme === 'dark' ? 'light' : 'dark';
      const next = { ...prev, theme: nextTheme };
      saveUIPreferences(next);
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('dark', nextTheme === 'dark');
      }
      return next;
    });
  }, []);

  const toggleSidebar = React.useCallback(() => {
    setPreferences((prev) => {
      const next = { ...prev, sidebarCollapsed: !prev.sidebarCollapsed };
      saveUIPreferences(next);
      return next;
    });
  }, []);

  const dismissToast = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = React.useCallback((toast: Omit<ToastItem, 'id'>) => {
    const id = generateId();
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const value = React.useMemo<AppContextValue>(
    () => ({
      preferences,
      updatePreferences,
      toggleTheme,
      toggleSidebar,
      notify,
      currentHref,
      navigate,
      geminiEnvConfigured,
    }),
    [
      preferences,
      updatePreferences,
      toggleTheme,
      toggleSidebar,
      notify,
      currentHref,
      navigate,
      geminiEnvConfigured,
    ]
  );

  return (
    <AppContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-full max-w-sm pointer-events-none px-4 sm:px-0"
      >
        {toasts.map((toast) => {
          const Icon = toastIcons[toast.tone];
          return (
            <div
              key={toast.id}
              className={cn(
                'pointer-events-auto rounded-[8px] border px-4 py-3 shadow-md flex items-start justify-between gap-3',
                toastToneStyles[toast.tone]
              )}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <Icon className="w-4 h-4 mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-medium leading-snug">{toast.title}</p>
                  {toast.description && (
                    <p className="text-xs opacity-90 mt-0.5 leading-relaxed">
                      {toast.description}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Cerrar notificación"
                className="p-0.5 rounded hover:opacity-75 shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          );
        })}
      </div>
    </AppContext.Provider>
  );
}
