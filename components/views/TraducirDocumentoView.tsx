'use client';

import * as React from 'react';
import {
  BookMarked,
  Files,
  FolderKanban,
  Languages,
  Plus,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { GlossariesView } from '@/components/views/GlossariesView';
import { LibraryView } from '@/components/views/LibraryView';
import { ProjectsView } from '@/components/views/ProjectsView';
import { Button } from '@/components/ui/Button';
import { getCachedSnapshot, getRepository } from '@/lib/repositories';
import { cn, formatNumber } from '@/lib/utils';

export type TraducirHubTab = 'proyectos' | 'biblioteca' | 'glosarios';

interface TraducirDocumentoViewProps {
  initialTab?: TraducirHubTab;
  initialProjectId?: string;
  initialOpenNewProject?: boolean;
}

export function TraducirDocumentoView({
  initialTab = 'proyectos',
  initialProjectId = '',
  initialOpenNewProject = false,
}: TraducirDocumentoViewProps) {
  const initialSnap = React.useMemo(() => getCachedSnapshot(), []);
  const [activeTab, setActiveTab] = React.useState<TraducirHubTab>(initialTab);
  const [selectedProjectId, setSelectedProjectId] =
    React.useState<string>(initialProjectId);
  const [newProjectSeq, setNewProjectSeq] = React.useState<number>(
    initialOpenNewProject ? 1 : 0
  );
  const [counts, setCounts] = React.useState({
    projects: initialSnap.projects?.length ?? 0,
    documents: initialSnap.documents?.length ?? 0,
    glossaries: initialSnap.glossaries?.length ?? 0,
  });

  React.useEffect(() => {
    let mounted = true;
    const repo = getRepository();
    Promise.all([
      repo.listProjects(),
      repo.listDocuments(),
      repo.listGlossaries(),
    ])
      .then(([projs, docs, glos]) => {
        if (!mounted) return;
        setCounts({
          projects: projs.length,
          documents: docs.length,
          glossaries: glos.length,
        });
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [activeTab]);

  const handleOpenNewProject = () => {
    setActiveTab('proyectos');
    setNewProjectSeq((c) => c + 1);
  };

  return (
    <div>
      <PageHeader
        title="Traducir documento"
        subtitle="Crea un nuevo proyecto de traducción o gestiona tus proyectos, biblioteca de documentos y glosarios desde un solo lugar."
        breadcrumbs={[{ label: 'Inicio', href: '/' }, { label: 'Traducir documento' }]}
        actions={
          <Button variant="primary" onClick={handleOpenNewProject}>
            <Plus className="w-4 h-4" />
            <span>Nuevo proyecto</span>
          </Button>
        }
      />

      {/* 3 Unified Hub Cards: Nuevo proyecto / Proyectos, Biblioteca y Glosarios */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <div
          role="button"
          tabIndex={0}
          onClick={() => setActiveTab('proyectos')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setActiveTab('proyectos');
            }
          }}
          className={cn(
            'rounded-[8px] border p-4 text-left transition-colors cursor-pointer flex flex-col justify-between gap-3',
            activeTab === 'proyectos'
              ? 'bg-[var(--active-bg)]/55 border-[var(--primary)]'
              : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--border-hover)]'
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                <FolderKanban className="w-4 h-4 text-[var(--primary)] shrink-0" />
                <span>Proyectos</span>
              </div>
              <p className="text-xs text-[var(--text-muted)] mt-1 leading-relaxed">
                Crea un proyecto nuevo con tu documento para ir directo a Análisis, Traducir y Exportar.
              </p>
            </div>
            <span className="text-lg font-semibold tabular-nums text-[var(--text)] shrink-0">
              {formatNumber(counts.projects)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border)]/70">
            <span className="text-xs font-medium text-[var(--primary)]">
              {activeTab === 'proyectos' ? 'Viendo proyectos' : 'Abrir proyectos'}
            </span>
            <Button
              type="button"
              size="sm"
              variant="brand"
              onClick={(e) => {
                e.stopPropagation();
                handleOpenNewProject();
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nuevo proyecto</span>
            </Button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setSelectedProjectId('');
            setActiveTab('biblioteca');
          }}
          className={cn(
            'rounded-[8px] border p-4 text-left transition-colors cursor-pointer flex flex-col justify-between gap-3',
            activeTab === 'biblioteca'
              ? 'bg-[var(--active-bg)]/55 border-[var(--primary)]'
              : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--border-hover)]'
          )}
        >
          <div className="flex items-start justify-between gap-3 w-full">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                <Files className="w-4 h-4 text-[var(--primary)] shrink-0" />
                <span>Biblioteca</span>
              </div>
              <p className="text-xs text-[var(--text-muted)] mt-1 leading-relaxed">
                Todos tus documentos de traducción con acceso rápido a su análisis, capítulos y exportación.
              </p>
            </div>
            <span className="text-lg font-semibold tabular-nums text-[var(--text)] shrink-0">
              {formatNumber(counts.documents)}
            </span>
          </div>
          <div className="pt-2 border-t border-[var(--border)]/70 w-full flex items-center justify-between text-xs font-medium text-[var(--primary)]">
            <span>
              {activeTab === 'biblioteca' ? 'Viendo biblioteca' : 'Ver documentos'}
            </span>
            <Languages className="w-3.5 h-3.5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('glosarios')}
          className={cn(
            'rounded-[8px] border p-4 text-left transition-colors cursor-pointer flex flex-col justify-between gap-3',
            activeTab === 'glosarios'
              ? 'bg-[var(--active-bg)]/55 border-[var(--primary)]'
              : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--border-hover)]'
          )}
        >
          <div className="flex items-start justify-between gap-3 w-full">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                <BookMarked className="w-4 h-4 text-[var(--primary)] shrink-0" />
                <span>Glosarios</span>
              </div>
              <p className="text-xs text-[var(--text-muted)] mt-1 leading-relaxed">
                Glosarios de traducción y términos clave para mantener consistencia editorial.
              </p>
            </div>
            <span className="text-lg font-semibold tabular-nums text-[var(--text)] shrink-0">
              {formatNumber(counts.glossaries)}
            </span>
          </div>
          <div className="pt-2 border-t border-[var(--border)]/70 w-full flex items-center justify-between text-xs font-medium text-[var(--primary)]">
            <span>
              {activeTab === 'glosarios' ? 'Viendo glosarios' : 'Gestionar glosarios'}
            </span>
            <BookMarked className="w-3.5 h-3.5" />
          </div>
        </button>
      </div>

      {/* Active Sub-View */}
      {activeTab === 'proyectos' && (
        <ProjectsView
          key={`proj-${newProjectSeq}`}
          embedded
          defaultFormOpen={newProjectSeq > 0}
          onOpenProjectDocs={(projId) => {
            setSelectedProjectId(projId);
            setActiveTab('biblioteca');
          }}
        />
      )}

      {activeTab === 'biblioteca' && (
        <LibraryView
          key={`lib-${selectedProjectId || 'all'}`}
          embedded
          initialProjectId={selectedProjectId}
        />
      )}

      {activeTab === 'glosarios' && <GlossariesView embedded />}
    </div>
  );
}
