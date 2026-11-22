'use client';

import * as React from 'react';
import { AppLink } from '@/components/ui/AppLink';
import {
  Activity,
  BookMarked,
  FilePlus2,
  Files,
  FolderKanban,
  GitCompare,
  Home,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Palette,
  Settings,
  Sun,
  Wrench,
  X,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';
import { cn } from '@/lib/utils';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  matchPrefix?: string;
}

const NAV_ITEMS: NavItem[] = [
  { href: '/', label: 'Inicio', icon: Home },
  { href: '/proyectos', label: 'Proyectos', icon: FolderKanban, matchPrefix: '/proyectos' },
  { href: '/biblioteca', label: 'Biblioteca', icon: Files, matchPrefix: '/biblioteca' },
  { href: '/glosarios', label: 'Glosarios', icon: BookMarked, matchPrefix: '/glosarios' },
  { href: '/versiones', label: 'Versiones', icon: GitCompare, matchPrefix: '/versiones' },
  { href: '/utilidades', label: 'Utilidades PDF', icon: Wrench, matchPrefix: '/utilidades' },
  { href: '/branding', label: 'Extractor de branding', icon: Palette, matchPrefix: '/branding' },
  { href: '/actividad', label: 'Actividad', icon: Activity, matchPrefix: '/actividad' },
  { href: '/configuracion', label: 'Configuración', icon: Settings, matchPrefix: '/configuracion' },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { preferences, toggleTheme, toggleSidebar, currentHref } = useApp();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  const collapsed = preferences.sidebarCollapsed;
  const isDark = preferences.theme === 'dark';
  const pathname = React.useMemo(() => {
    const q = currentHref.indexOf('?');
    return (q >= 0 ? currentHref.slice(0, q) : currentHref) || '/';
  }, [currentHref]);

  const isActive = (item: NavItem) => {
    if (item.href === '/') return pathname === '/';
    return pathname === item.href || (item.matchPrefix ? pathname.startsWith(item.matchPrefix) : false);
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

        <div className="p-2.5">
          <AppLink
            href="/documentos/subir"
            title="Subir documento"
            className={cn(
              'flex items-center justify-center gap-2 h-10 rounded-[6px] bg-[var(--brand)] text-[var(--brand-text)] hover:opacity-90 text-sm font-medium transition-opacity whitespace-nowrap',
              collapsed ? 'px-0' : 'px-3'
            )}
          >
            <FilePlus2 className="w-4 h-4 shrink-0" />
            {!collapsed && <span>Subir documento</span>}
          </AppLink>
        </div>

        <nav aria-label="Navegación principal" className="flex-1 px-2.5 py-1 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isActive(item);
            return (
              <AppLink
                key={item.href}
                href={item.href}
                title={collapsed ? item.label : undefined}
                className={cn(
                  'flex items-center gap-3 h-10 rounded-[6px] text-sm font-medium transition-colors whitespace-nowrap',
                  collapsed ? 'justify-center px-0' : 'px-3',
                  active
                    ? 'bg-[var(--active-bg)] text-[var(--active-text)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface)]'
                )}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </AppLink>
            );
          })}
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
            <AppLink
              href="/documentos/subir"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[6px] bg-[var(--brand)] text-[var(--brand-text)] text-xs font-medium whitespace-nowrap"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>Subir</span>
            </AppLink>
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
                {NAV_ITEMS.map((item) => {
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
