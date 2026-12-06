'use client';

import * as React from 'react';
import {
  BookOpen,
  Download,
  Files,
  FolderPlus,
  Layers,
  ListTree,
  SlidersHorizontal,
} from 'lucide-react';
import { motion } from 'motion/react';
import { PageHeader } from '@/components/layout/PageHeader';
import { useApp } from '@/components/providers/AppProviders';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { AppLink } from '@/components/ui/AppLink';
import { Button } from '@/components/ui/Button';
import { Card, CardBody } from '@/components/ui/Card';
import { FieldLabel, SelectInput, TextInput } from '@/components/ui/FormControls';
import { MultifuenteExportTab } from '@/components/views/multifuente/MultifuenteExportTab';
import { MultifuenteIndexTab } from '@/components/views/multifuente/MultifuenteIndexTab';
import { MultifuenteSourcesTab } from '@/components/views/multifuente/MultifuenteSourcesTab';
import { MultifuenteWriterTab } from '@/components/views/multifuente/MultifuenteWriterTab';
import { getEnabledModels, getReadyTextProviders } from '@/lib/ai/provider-filters';
import { getEffectiveChapterMarkdown } from '@/lib/multifuente/processing';
import {
  deleteMultifuenteProject,
  listMultifuenteProjects,
  saveMultifuenteProject,
} from '@/lib/multifuente/storage';
import type {
  MultifuenteProject,
  MultifuenteTabId,
} from '@/lib/multifuente/types';
import { getCachedSnapshot, getRepository } from '@/lib/repositories';
import type { AIProviderConfig, ProviderId } from '@/lib/types/domain';
import { cn, generateId } from '@/lib/utils';

function createEmptyMultifuenteProject(overrides?: Partial<MultifuenteProject>): MultifuenteProject {
  const now = new Date().toISOString();
  return {
    id: generateId(),
    title: overrides?.title?.trim() || 'Nuevo libro multifuente',
    subtitle: overrides?.subtitle?.trim() || '',
    topic: overrides?.topic?.trim() || '',
    targetAudience: overrides?.targetAudience?.trim() || '',
    targetPages: overrides?.targetPages?.trim() || '30 a 45 páginas',
    editorialStyle: overrides?.editorialStyle ?? 'Respuesta directa y persuasivo',
    targetLanguage: overrides?.targetLanguage?.trim() || 'Español latinoamericano',
    editorialAngle: '',
    providerId: overrides?.providerId,
    modelId: overrides?.modelId,
    indexBuildMode: 'auto_from_sources',
    userOutlineDraft: '',
    indexApproved: false,
    globalAllowAiEnrichment: false,
    sources: [],
    indexNodes: [],
    chapters: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function MultifuenteView() {
  const { notify, navigate } = useApp();

  const [providers, setProviders] = React.useState<AIProviderConfig[]>(
    () => getCachedSnapshot().providers ?? []
  );
  const [projects, setProjects] = React.useState<MultifuenteProject[]>([]);
  const [activeProjectId, setActiveProjectId] = React.useState<string>('');
  const [activeTab, setActiveTab] = React.useState<MultifuenteTabId>('fuentes');
  const [loading, setLoading] = React.useState(true);

  // Modal nuevo proyecto
  const [newProjectModalOpen, setNewProjectModalOpen] = React.useState(false);
  const [newTitle, setNewTitle] = React.useState('');
  const [newTopic, setNewTopic] = React.useState('');
  const [newAudience, setNewAudience] = React.useState('');
  const [newLang, setNewLang] = React.useState('Español latinoamericano');

  const readyProviders = React.useMemo(
    () => getReadyTextProviders(providers),
    [providers]
  );

  React.useEffect(() => {
    let active = true;
    Promise.all([listMultifuenteProjects(), getRepository().listProviders()])
      .then(async ([loadedProjects, loadedProviders]) => {
        if (!active) return;
        setProviders(loadedProviders);
        if (loadedProjects.length > 0) {
          setProjects(loadedProjects);
          setActiveProjectId(loadedProjects[0].id);
        } else {
          const initial = createEmptyMultifuenteProject();
          await saveMultifuenteProject(initial);
          if (!active) return;
          setProjects([initial]);
          setActiveProjectId(initial.id);
        }
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setLoading(false);
        notify({
          tone: 'error',
          title: 'Error al inicializar PDF multifuente',
          description: err instanceof Error ? err.message : undefined,
        });
      });

    return () => {
      active = false;
    };
  }, [notify]);

  const activeProject = React.useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0] ?? null,
    [projects, activeProjectId]
  );

  const selectedProviderId = activeProject?.providerId;
  const selectedModelId = activeProject?.modelId;

  const activeProvider = React.useMemo(() => {
    if (readyProviders.length === 0) return null;
    if (selectedProviderId) {
      const match = readyProviders.find((p) => p.id === selectedProviderId);
      if (match) return match;
    }
    return readyProviders[0];
  }, [readyProviders, selectedProviderId]);

  const availableModels = React.useMemo(
    () => (activeProvider ? getEnabledModels(activeProvider) : []),
    [activeProvider]
  );

  const effectiveModelId = React.useMemo(() => {
    if (!activeProvider || availableModels.length === 0) return '';
    if (
      selectedModelId &&
      availableModels.some((m) => m.id === selectedModelId)
    ) {
      return selectedModelId;
    }
    if (availableModels.some((m) => m.id === activeProvider.defaultModelId)) {
      return activeProvider.defaultModelId;
    }
    return availableModels[0]?.id ?? '';
  }, [activeProvider, availableModels, selectedModelId]);

  const projectRef = React.useRef<MultifuenteProject | null>(activeProject);
  React.useEffect(() => {
    projectRef.current = activeProject;
  }, [activeProject]);

  const updateActiveProject = React.useCallback(
    async (
      updater: (prev: MultifuenteProject) => MultifuenteProject
    ): Promise<MultifuenteProject> => {
      const base = projectRef.current ?? activeProject;
      if (!base) {
        throw new Error('No hay proyecto activo.');
      }
      const next: MultifuenteProject = {
        ...updater(base),
        updatedAt: new Date().toISOString(),
      };
      projectRef.current = next;
      setProjects((prevList) => {
        const exists = prevList.some((p) => p.id === next.id);
        const mapped = exists
          ? prevList.map((p) => (p.id === next.id ? next : p))
          : [next, ...prevList];
        return [...mapped].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      });
      await saveMultifuenteProject(next);
      return next;
    },
    [activeProject]
  );

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const fresh = createEmptyMultifuenteProject({
      title: newTitle || 'Nuevo libro multifuente',
      topic: newTopic,
      targetAudience: newAudience,
      targetLanguage: newLang,
      providerId: activeProvider?.id,
      modelId: effectiveModelId || undefined,
    });
    await saveMultifuenteProject(fresh);
    setProjects((prev) => [fresh, ...prev]);
    setActiveProjectId(fresh.id);
    setActiveTab('fuentes');
    setNewTitle('');
    setNewTopic('');
    setNewAudience('');
    setNewProjectModalOpen(false);
    notify({
      tone: 'success',
      title: 'Proyecto creado',
      description: fresh.title,
    });
  };

  const handleDuplicateProject = async (source: MultifuenteProject) => {
    const now = new Date().toISOString();
    const copy: MultifuenteProject = {
      ...source,
      id: generateId(),
      title: `${source.title} (Copia)`,
      createdAt: now,
      updatedAt: now,
    };
    await saveMultifuenteProject(copy);
    setProjects((prev) => [copy, ...prev]);
    setActiveProjectId(copy.id);
    notify({
      tone: 'success',
      title: 'Proyecto duplicado',
      description: copy.title,
    });
  };

  const handleDeleteProject = async (projectId: string) => {
    await deleteMultifuenteProject(projectId);
    const remaining = projects.filter((p) => p.id !== projectId);
    if (remaining.length === 0) {
      const fresh = createEmptyMultifuenteProject();
      await saveMultifuenteProject(fresh);
      setProjects([fresh]);
      setActiveProjectId(fresh.id);
      setActiveTab('fuentes');
    } else {
      setProjects(remaining);
      if (activeProjectId === projectId) {
        setActiveProjectId(remaining[0].id);
      }
    }
    notify({ tone: 'info', title: 'Proyecto eliminado' });
  };

  if (loading || !activeProject) {
    return (
      <Card>
        <CardBody className="py-12 text-center text-sm text-[var(--text-muted)]">
          Cargando espacio de trabajo PDF multifuente…
        </CardBody>
      </Card>
    );
  }

  const analyzedSourcesCount = activeProject.sources.filter((s) => Boolean(s.analysis)).length;
  const draftedChaptersCount = activeProject.chapters.filter((c) =>
    Boolean(getEffectiveChapterMarkdown(c))
  ).length;

  const tabs: Array<{
    id: MultifuenteTabId;
    label: string;
    meta: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'fuentes',
      label: '1. Fuentes y Análisis',
      meta: `${analyzedSourcesCount}/${activeProject.sources.length}`,
      icon: Files,
    },
    {
      id: 'indice',
      label: '2. Índice Maestro',
      meta: activeProject.indexApproved
        ? 'Aprobado'
        : `${activeProject.indexNodes.filter((n) => n.level === 1).length} caps.`,
      icon: ListTree,
    },
    {
      id: 'redaccion',
      label: '3. Redacción e Imágenes',
      meta: `${draftedChaptersCount}/${activeProject.chapters.length}`,
      icon: BookOpen,
    },
    {
      id: 'exportar',
      label: '4. Exportar y Archivo',
      meta: `${projects.length} proy.`,
      icon: Download,
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="PDF multifuente"
        subtitle="Combina 2 o más fuentes en un libro o reporte original: analiza cada fuente, define tu Índice Maestro y redacta capítulo por capítulo."
        breadcrumbs={[
          { label: 'Inicio', href: '/' },
          { label: 'PDF multifuente' },
        ]}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <AppLink
              href="/prompts-activos"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-secondary)] whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Prompts por función (5)
            </AppLink>
            <Button
              size="sm"
              variant="brand"
              onClick={() => setNewProjectModalOpen(true)}
            >
              <FolderPlus className="w-4 h-4" />
              Nuevo proyecto
            </Button>
          </div>
        }
      />

      {readyProviders.length === 0 && (
        <AlertBanner
          tone="warning"
          title="Sin proveedor de IA activo y verificado"
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => navigate('/configuracion')}
            >
              Ir a Configuración
            </Button>
          }
        >
          Activa y verifica un proveedor de IA en Configuración &gt; Proveedores de IA para analizar fuentes, construir índices y redactar capítulos.
        </AlertBanner>
      )}

      {/* Cabecera de proyecto + selector de modelo + pestañas guiadas */}
      <Card>
        <CardBody className="p-4 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5">
              <FieldLabel htmlFor="mf-active-project">Proyecto activo</FieldLabel>
              <SelectInput
                id="mf-active-project"
                value={activeProject.id}
                onChange={(e) => {
                  setActiveProjectId(e.target.value);
                  setActiveTab('fuentes');
                }}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title || 'Proyecto sin título'} ({p.sources.length} fuentes)
                  </option>
                ))}
              </SelectInput>
            </div>

            <div className="md:col-span-3">
              <FieldLabel htmlFor="mf-provider">Proveedor de IA</FieldLabel>
              <SelectInput
                id="mf-provider"
                value={activeProvider?.id ?? ''}
                disabled={readyProviders.length === 0}
                onChange={(e) => {
                  const nextProvId = e.target.value as ProviderId;
                  const prov = readyProviders.find((p) => p.id === nextProvId);
                  const models = prov ? getEnabledModels(prov) : [];
                  void updateActiveProject((prev) => ({
                    ...prev,
                    providerId: nextProvId,
                    modelId: prov?.defaultModelId || models[0]?.id,
                  }));
                }}
              >
                {readyProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </SelectInput>
            </div>

            <div className="md:col-span-4">
              <FieldLabel htmlFor="mf-model">Modelo</FieldLabel>
              <SelectInput
                id="mf-model"
                value={effectiveModelId}
                disabled={availableModels.length === 0}
                onChange={(e) => {
                  const modelId = e.target.value;
                  void updateActiveProject((prev) => ({
                    ...prev,
                    providerId: activeProvider?.id,
                    modelId,
                  }));
                }}
              >
                {availableModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} ({m.id})
                  </option>
                ))}
              </SelectInput>
            </div>
          </div>

          {/* 4 Pestañas guiadas */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 pt-2 border-t border-[var(--border)]">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    'flex items-center justify-between gap-2 px-3 py-2.5 rounded-[6px] border text-left transition-colors cursor-pointer',
                    isActive
                      ? 'border-[var(--primary)] bg-[var(--active-bg)] text-[var(--active-text)]'
                      : 'border-[var(--border)] bg-[var(--surface-secondary)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--border-hover)]'
                  )}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="text-xs font-medium truncate">{tab.label}</span>
                  </span>
                  <span className="text-[11px] tabular-nums shrink-0 opacity-85">
                    {tab.meta}
                  </span>
                </button>
              );
            })}
          </div>
        </CardBody>
      </Card>

      {/* Contenido de pestaña activa */}
      <motion.div
        key={`${activeProject.id}-${activeTab}`}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16 }}
      >
        {activeTab === 'fuentes' && (
          <MultifuenteSourcesTab
            project={activeProject}
            activeProvider={activeProvider}
            effectiveModelId={effectiveModelId}
            onUpdateProject={updateActiveProject}
            onGoToIndex={() => setActiveTab('indice')}
          />
        )}

        {activeTab === 'indice' && (
          <MultifuenteIndexTab
            project={activeProject}
            activeProvider={activeProvider}
            effectiveModelId={effectiveModelId}
            onUpdateProject={updateActiveProject}
            onGoToWriter={() => setActiveTab('redaccion')}
          />
        )}

        {activeTab === 'redaccion' && (
          <MultifuenteWriterTab
            project={activeProject}
            activeProvider={activeProvider}
            effectiveModelId={effectiveModelId}
            onUpdateProject={updateActiveProject}
            onGoToExport={() => setActiveTab('exportar')}
          />
        )}

        {activeTab === 'exportar' && (
          <MultifuenteExportTab
            project={activeProject}
            allProjects={projects}
            onSelectProject={(id) => {
              setActiveProjectId(id);
              setActiveTab('fuentes');
            }}
            onDuplicateProject={handleDuplicateProject}
            onDeleteProject={handleDeleteProject}
          />
        )}
      </motion.div>

      {/* Modal Nuevo Proyecto */}
      {newProjectModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateProject}
            className="w-full max-w-lg rounded-[8px] bg-[var(--surface)] border border-[var(--border)] shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[var(--border)] flex items-center gap-2">
              <Layers className="w-4 h-4 text-[var(--primary)]" />
              <h2 className="text-base font-medium text-[var(--text)]">
                Nuevo proyecto PDF multifuente
              </h2>
            </div>

            <div className="p-5 space-y-4">
              <div>
                <FieldLabel htmlFor="new-mf-title">Título provisional</FieldLabel>
                <TextInput
                  id="new-mf-title"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Ej. Guía Definitiva de Tráfico Orgánico"
                  autoFocus
                />
              </div>
              <div>
                <FieldLabel htmlFor="new-mf-topic">Tema u objetivo del libro</FieldLabel>
                <TextInput
                  id="new-mf-topic"
                  value={newTopic}
                  onChange={(e) => setNewTopic(e.target.value)}
                  placeholder="De qué trata y qué problema resuelve"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <FieldLabel htmlFor="new-mf-audience">Audiencia</FieldLabel>
                  <TextInput
                    id="new-mf-audience"
                    value={newAudience}
                    onChange={(e) => setNewAudience(e.target.value)}
                    placeholder="Emprendedores, agencias..."
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="new-mf-lang">Idioma</FieldLabel>
                  <TextInput
                    id="new-mf-lang"
                    value={newLang}
                    onChange={(e) => setNewLang(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-[var(--border)] flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setNewProjectModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" variant="brand">
                Crear proyecto
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
