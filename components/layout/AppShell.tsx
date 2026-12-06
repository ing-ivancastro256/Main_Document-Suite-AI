'use client';

import * as React from 'react';
import { AppLink } from '@/components/ui/AppLink';
import {
  BookText,
  Captions,
  ChevronDown,
  ChevronRight,
  FileVideo,
  FlaskConical,
  Home,
  Languages,
  Layers,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Palette,
  Search,
  Settings,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';
import {
  DEFAULT_GUION_YT_MODULE_TITLE,
  GUION_YT_MODULE_TITLE_EVENT,
  loadGuionYtModuleTitle,
} from '@/lib/guion-yt/config';
import { cn } from '@/lib/utils';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  matchPrefix?: string;
}

const PRIMARY_NAV_ITEMS: NavItem[] = [
  { href: '/', label: 'Inicio', icon: Home },
  { href: '/buscador', label: 'Buscador', icon: Search, matchPrefix: '/buscador' },
  { href: '/traducir', label: 'Traducir documento', icon: Languages, matchPrefix: '/traducir' },
  { href: '/reingenieria', label: 'Reingeniería persuasiva', icon: FlaskConical, matchPrefix: '/reingenieria' },
  { href: '/branding', label: 'Extractor de Branding', icon: Palette, matchPrefix: '/branding' },
  { href: '/guion-yt', label: DEFAULT_GUION_YT_MODULE_TITLE, icon: FileVideo, matchPrefix: '/guion-yt' },
  { href: '/extractor-yt', label: 'Extractor YT Contenido', icon: Captions, matchPrefix: '/extractor-yt' },
  { href: '/pdf-multifuente', label: 'PDF multifuentes', icon: Layers, matchPrefix: '/pdf-multifuente' },
];

const PROMPT_SUB_ITEMS: NavItem[] = [
  { href: '/biblioteca-prompts', label: 'Biblioteca de prompts', icon: BookText, matchPrefix: '/biblioteca-prompts' },
  { href: '/prompts-activos', label: 'Prompts por función', icon: SlidersHorizontal, matchPrefix: '/prompts-activos' },
];

const SETTINGS_NAV_ITEM: NavItem = {
  href: '/configuracion',
  label: 'Configuración',
  icon: Settings,
  matchPrefix: '/configuracion',
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const { preferences, toggleTheme, toggleSidebar, currentHref } = useApp();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [guionYtTitle, setGuionYtTitle] = React.useState(DEFAULT_GUION_YT_MODULE_TITLE);

  const pathname = React.useMemo(() => {
    const q = currentHref.indexOf('?');
    return (q >= 0 ? currentHref.slice(0, q) : currentHref) || '/';
  }, [currentHref]);

  const isOnPromptRoute =
    pathname.startsWith('/biblioteca-prompts') ||
    pathname.startsWith('/prompts-activos');

  const [promptsMenuOpen, setPromptsMenuOpen] = React.useState<boolean>(
    () => isOnPromptRoute
  );

  React.useEffect(() => {
    if (!isOnPromptRoute) return;
    let active = true;
    Promise.resolve().then(() => {
      if (active) setPromptsMenuOpen(true);
    });
    return () => {
      active = false;
    };
  }, [isOnPromptRoute]);

  React.useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) setGuionYtTitle(loadGuionYtModuleTitle());
    });
    const handler = (e: Event) => {
      const next = (e as CustomEvent<string>).detail;
      if (next) setGuionYtTitle(next);
    };
    window.addEventListener(GUION_YT_MODULE_TITLE_EVENT, handler);
    return () => {
      active = false;
      window.removeEventListener(GUION_YT_MODULE_TITLE_EVENT, handler);
    };
  }, []);

  const primaryItems = React.useMemo(
    () =>
      PRIMARY_NAV_ITEMS.map((item) =>
        item.href === '/guion-yt' ? { ...item, label: guionYtTitle } : item
      ),
    [guionYtTitle]
  );

  const collapsed = preferences.sidebarCollapsed;
  const isDark = preferences.theme === 'dark';

  const isActive = (item: NavItem) => {
    if (item.href === '/') return pathname === '/';
    if (item.href === '/traducir') {
      return (
        pathname.startsWith('/traducir') ||
        pathname.startsWith('/proyectos') ||
        pathname.startsWith('/biblioteca') ||
        pathname.startsWith('/glosarios') ||
        pathname.startsWith('/documentos')
      );
    }
    if (item.href === '/configuracion') {
      return pathname === '/configuracion' || pathname === '/actividad';
    }
    return (
      pathname === item.href ||
      (item.matchPrefix ? pathname.startsWith(item.matchPrefix) : false)
    );
  };

  const renderDesktopNavLink = (item: NavItem, nested = false) => {
    const Icon = item.icon;
    const active = isActive(item);
    return (
      <AppLink
        key={item.href}
        href={item.href}
        title={collapsed ? item.label : undefined}
        className={cn(
          'flex items-center gap-3 rounded-[6px] font-medium transition-colors whitespace-nowrap',
          nested ? 'h-9 text-[13px]' : 'h-10 text-sm',
          collapsed ? 'justify-center px-0' : nested ? 'pl-8 pr-3' : 'px-3',
          active
            ? 'bg-[var(--active-bg)] text-[var(--active-text)]'
            : 'text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface)]'
        )}
      >
        <Icon className="w-4 h-4 shrink-0" />
        {!collapsed && <span className="truncate">{item.label}</span>}
      </AppLink>
    );
  };

  return (
    <div className="min-h-screen flex bg-[var(--bg-app)] text-[var(--text)]">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden md:flex flex-col shrink-0 border-r border-[var(--border)] bg-[var(--surface-secondary)] transition-[width] duration-150',
          collapsed ? 'w-[60px]' : 'w-[256px]'
        )}
      >
        <div
          className={cn(
            'h-14 flex items-center border-b border-[var(--border)] px-3',
            collapsed ? 'justify-center' : 'justify-between'
          )}
        >
          {!collapsed && (
            <AppLink
              href="/"
              className="text-sm font-medium tracking-tight text-[var(--text)] whitespace-nowrap shrink-0"
            >
              Document Suite AI
            </AppLink>
          )}
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={collapsed ? 'Expandir barra lateral' : 'Colapsar barra lateral'}
            title={collapsed ? 'Expandir barra lateral' : 'Colapsar barra lateral'}
            className="p-1.5 rounded-[6px] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface)] cursor-pointer"
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        <nav aria-label="Navegación principal" className="flex-1 px-2.5 py-2.5 space-y-1 overflow-y-auto">
          {primaryItems.map((item) => renderDesktopNavLink(item))}

          {/* Collapsible Gestión de prompts group */}
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => {
                if (collapsed) {
                  toggleSidebar();
                  setPromptsMenuOpen(true);
                } else {
                  setPromptsMenuOpen((prev) => !prev);
                }
              }}
              aria-expanded={!collapsed && promptsMenuOpen}
              title={collapsed ? 'Gestión de prompts' : undefined}
              className={cn(
                'w-full flex items-center justify-between rounded-[6px] h-10 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap',
                collapsed ? 'justify-center px-0' : 'px-3',
                isOnPromptRoute && !promptsMenuOpen
                  ? 'bg-[var(--active-bg)] text-[var(--active-text)]'
                  : isOnPromptRoute
                    ? 'text-[var(--text)] bg-[var(--surface)]/60'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface)]'
              )}
            >
              <span className="flex items-center gap-3 min-w-0">
                <BookText className="w-4 h-4 shrink-0" />
                {!collapsed && <span className="truncate">Gestión de prompts</span>}
              </span>
              {!collapsed &&
                (promptsMenuOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                ))}
            </button>

            {!collapsed && promptsMenuOpen && (
              <div className="space-y-0.5">
                {PROMPT_SUB_ITEMS.map((sub) => renderDesktopNavLink(sub, true))}
              </div>
            )}
          </div>

          {renderDesktopNavLink(SETTINGS_NAV_ITEM)}
        </nav>

        <div className="p-2.5 border-t border-[var(--border)]">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
            title={isDark ? 'Tema claro' : 'Tema oscuro'}
            className={cn(
              'w-full flex items-center gap-3 h-10 rounded-[6px] text-sm font-medium text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface)] transition-colors cursor-pointer whitespace-nowrap',
              collapsed ? 'justify-center px-0' : 'px-3'
            )}
          >
            {isDark ? <Sun className="w-4 h-4 shrink-0" /> : <Moon className="w-4 h-4 shrink-0" />}
            {!collapsed && <span>{isDark ? 'Tema claro' : 'Tema oscuro'}</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Header + Drawer */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="md:hidden h-14 flex items-center justify-between gap-3 px-4 border-b border-[var(--border)] bg-[var(--surface)] sticky top-0 z-30">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Abrir menú"
              className="p-2 -ml-2 rounded-[6px] text-[var(--text)] hover:bg-[var(--surface-secondary)] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <AppLink href="/" className="text-sm font-medium text-[var(--text)] whitespace-nowrap">
              Document Suite AI
            </AppLink>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Cambiar tema"
              className="p-2 rounded-[6px] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-secondary)] cursor-pointer"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {mobileOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            <div
              className="fixed inset-0 bg-black/50"
              onClick={() => setMobileOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative w-64 max-w-[80vw] bg-[var(--surface)] border-r border-[var(--border)] flex flex-col h-full z-10">
              <div className="h-14 px-4 flex items-center justify-between border-b border-[var(--border)]">
                <span className="text-sm font-medium text-[var(--text)]">
                  Document Suite AI
                </span>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Cerrar menú"
                  className="p-1.5 rounded-[6px] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
                {primaryItems.map((item) => {
                  const Icon = item.icon;
                  const active = isActive(item);
                  return (
                    <AppLink
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={cn(
                        'flex items-center gap-3 h-11 px-3 rounded-[6px] text-sm font-medium transition-colors',
                        active
                          ? 'bg-[var(--active-bg)] text-[var(--active-text)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-secondary)]'
                      )}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </AppLink>
                  );
                })}

                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => setPromptsMenuOpen((prev) => !prev)}
                    aria-expanded={promptsMenuOpen}
                    className={cn(
                      'w-full flex items-center justify-between h-11 px-3 rounded-[6px] text-sm font-medium transition-colors cursor-pointer',
                      isOnPromptRoute && !promptsMenuOpen
                        ? 'bg-[var(--active-bg)] text-[var(--active-text)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-secondary)]'
                    )}
                  >
                    <span className="flex items-center gap-3">
                      <BookText className="w-4 h-4 shrink-0" />
                      <span>Gestión de prompts</span>
                    </span>
                    {promptsMenuOpen ? (
                      <ChevronDown className="w-4 h-4 shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 shrink-0" />
                    )}
                  </button>
                  {promptsMenuOpen && (
                    <div className="space-y-0.5">
                      {PROMPT_SUB_ITEMS.map((sub) => {
                        const SubIcon = sub.icon;
                        const active = isActive(sub);
                        return (
                          <AppLink
                            key={sub.href}
                            href={sub.href}
                            onClick={() => setMobileOpen(false)}
                            className={cn(
                              'flex items-center gap-3 h-10 pl-8 pr-3 rounded-[6px] text-[13px] font-medium transition-colors',
                              active
                                ? 'bg-[var(--active-bg)] text-[var(--active-text)]'
                                : 'text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-secondary)]'
                            )}
                          >
                            <SubIcon className="w-4 h-4 shrink-0" />
                            <span>{sub.label}</span>
                          </AppLink>
                        );
                      })}
                    </div>
                  )}
                </div>

                {(() => {
                  const Icon = SETTINGS_NAV_ITEM.icon;
                  const active = isActive(SETTINGS_NAV_ITEM);
                  return (
                    <AppLink
                      href={SETTINGS_NAV_ITEM.href}
                      onClick={() => setMobileOpen(false)}
                      className={cn(
                        'flex items-center gap-3 h-11 px-3 rounded-[6px] text-sm font-medium transition-colors',
                        active
                          ? 'bg-[var(--active-bg)] text-[var(--active-text)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-secondary)]'
                      )}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{SETTINGS_NAV_ITEM.label}</span>
                    </AppLink>
                  );
                })()}
              </nav>
            </aside>
          </div>
        )}

        <main className="flex-1 min-w-0">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
