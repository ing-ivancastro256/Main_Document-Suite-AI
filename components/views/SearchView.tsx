'use client';

import * as React from 'react';
import {
  BookmarkPlus,
  BookOpen,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  Layers,
  Megaphone,
  MessageSquare,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useApp } from '@/components/providers/AppProviders';
import { AppLink } from '@/components/ui/AppLink';
import { SearchVerticalFilters } from '@/components/views/search/SearchVerticalFilters';
import { getEnabledModels, getReadyTextProviders } from '@/lib/ai/provider-filters';
import { getCachedSnapshot, getRepository } from '@/lib/repositories';
import { optimizeSearchQueryWithAi } from '@/lib/search/client-ai';
import { buildGoogleSearchOutput, VERTICAL_LABELS } from '@/lib/search/query-builder';
import {
  clearSearchHistory,
  deleteSearchHistoryItem,
  deleteSearchPreset,
  listSearchHistory,
  listSearchPresets,
  recordSearchHistory,
  restoreStarterPresets,
  saveSearchPreset,
} from '@/lib/search/storage';
import {
  createDefaultSearchConfig,
  type SearchAiSuggestion,
  type SearchHistoryRecord,
  type SearchPresetRecord,
  type SearchQueryConfig,
  type SearchVertical,
} from '@/lib/search/types';
import type { AIProviderConfig } from '@/lib/types/domain';
import { cn, formatDateTime } from '@/lib/utils';

const VERTICAL_TABS: Array<{
  id: SearchVertical;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'web', label: 'Todo (Web)', icon: Globe },
  { id: 'images', label: 'Imágenes', icon: ImageIcon },
  { id: 'videos', label: 'Videos', icon: Video },
  { id: 'docs', label: 'Documentos', icon: FileText },
  { id: 'saas', label: 'SaaS y Apps', icon: Layers },
  { id: 'copywriting', label: 'Copy & Funnels', icon: Megaphone },
  { id: 'communities', label: 'Comunidades', icon: MessageSquare },
  { id: 'academic', label: 'Estudios y Libros', icon: BookOpen },
];

export function SearchView() {
  const { notify } = useApp();

  const [config, setConfig] = React.useState<SearchQueryConfig>(() =>
    createDefaultSearchConfig()
  );
  const [operatorsOpen, setOperatorsOpen] = React.useState(false);

  // Providers & AI Assistant
  const [providers, setProviders] = React.useState<AIProviderConfig[]>(
    () => getCachedSnapshot().providers ?? []
  );
  const [geminiEnvReady, setGeminiEnvReady] = React.useState(false);
  const [aiGoalInput, setAiGoalInput] = React.useState('');
  const [aiPanelOpen, setAiPanelOpen] = React.useState(false);
  const [aiLoading, setAiLoading] = React.useState(false);
  const [lastAiSuggestion, setLastAiSuggestion] =
    React.useState<SearchAiSuggestion | null>(null);

  // Presets & History
  const [presets, setPresets] = React.useState<SearchPresetRecord[]>([]);
  const [history, setHistory] = React.useState<SearchHistoryRecord[]>([]);
  const [savedTab, setSavedTab] = React.useState<'presets' | 'history'>('presets');
  const [savedFilterText, setSavedFilterText] = React.useState('');

  // Save Preset Modal
  const [saveModalOpen, setSaveModalOpen] = React.useState(false);
  const [presetName, setPresetName] = React.useState('');
  const [presetDesc, setPresetDesc] = React.useState('');
  const [savingPreset, setSavingPreset] = React.useState(false);

  const launchAnchorRef = React.useRef<HTMLAnchorElement | null>(null);

  React.useEffect(() => {
    let active = true;
    Promise.all([
      listSearchPresets(),
      listSearchHistory(),
      getRepository().listProviders(),
      fetch('/api/ai/status')
        .then((r) => (r.ok ? r.json() : { geminiEnvConfigured: false }))
        .catch(() => ({ geminiEnvConfigured: false })),
    ])
      .then(([loadedPresets, loadedHistory, loadedProviders, status]) => {
        if (!active) return;
        setPresets(loadedPresets);
        setHistory(loadedHistory);
        setProviders(loadedProviders);
        setGeminiEnvReady(Boolean(status?.geminiEnvConfigured));
      })
      .catch(() => {
        // Non-blocking initial load
      });

    return () => {
      active = false;
    };
  }, []);

  const readyProviders = React.useMemo(
    () => getReadyTextProviders(providers),
    [providers]
  );

  const activeAiTarget = React.useMemo(() => {
    if (readyProviders.length > 0) {
      const p = readyProviders[0];
      const models = getEnabledModels(p);
      const modelId =
        models.find((m) => m.id === p.defaultModelId)?.id ??
        models[0]?.id ??
        'gemini-4-hydrogen';
      return {
        providerId: p.id,
        modelId,
        apiKey: p.apiKey,
      };
    }
    if (geminiEnvReady) {
      return {
        providerId: 'gemini' as const,
        modelId: 'gemini-4-hydrogen',
        apiKey: undefined,
      };
    }
    return null;
  }, [readyProviders, geminiEnvReady]);

  const built = React.useMemo(() => buildGoogleSearchOutput(config), [config]);

  const handleRecordLaunch = React.useCallback(async () => {
    if (!built.hasSearchContent) return;
    try {
      await recordSearchHistory({
        summaryLabel: built.summaryLabel,
        builtQuery: built.builtQuery,
        targetUrl: built.targetUrl,
        config,
      });
      const updated = await listSearchHistory();
      setHistory(updated);
    } catch {
      // Ignore history write error on navigation
    }
  }, [built, config]);

  const handleSearchFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!built.hasSearchContent) {
      notify({
        tone: 'warning',
        title: 'Escribe qué deseas buscar',
        description:
          'Ingresa palabras clave o completa algún operador/filtro antes de abrir Google.',
      });
      return;
    }
    void handleRecordLaunch();
    launchAnchorRef.current?.click();
  };

  const handleCopyText = async (text: string, title: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      notify({
        tone: 'success',
        title,
        description: text.slice(0, 110),
      });
    } catch {
      notify({
        tone: 'error',
        title: 'No se pudo copiar al portapapeles',
      });
    }
  };

  const handleRunAiOptimize = async () => {
    const goal = (aiGoalInput.trim() || config.query.trim()).trim();
    if (!goal) {
      setAiPanelOpen(true);
      notify({
        tone: 'warning',
        title: 'Describe lo que necesitas encontrar',
        description:
          'Escribe una idea en la barra de búsqueda o en el asistente IA para generar los operadores.',
      });
      return;
    }

    if (!activeAiTarget) {
      notify({
        tone: 'warning',
        title: 'Configura un proveedor de IA',
        description:
          'Activa un proveedor de texto en Configuración para usar el optimizador IA. El constructor manual sigue funcionando al instante.',
      });
      return;
    }

    setAiLoading(true);
    try {
      const langLabel =
        config.language === 'en'
          ? 'Inglés'
          : config.language === 'pt'
            ? 'Portugués'
            : 'Español';

      const { suggestion, promptName } = await optimizeSearchQueryWithAi({
        userGoal: goal,
        activeVertical: config.vertical,
        preferredLanguage: langLabel,
        providerId: activeAiTarget.providerId,
        modelId: activeAiTarget.modelId,
        apiKey: activeAiTarget.apiKey,
      });

      setConfig((prev) => {
        const nextVertical = suggestion.suggestedVertical || prev.vertical;
        return {
          ...prev,
          vertical: nextVertical,
          query: suggestion.query || prev.query,
          exactPhrase: suggestion.exactPhrase,
          anyWords: suggestion.anyWords,
          excludeWords: suggestion.excludeWords,
          siteFilter: suggestion.siteFilter,
          inurlFilter: suggestion.inurlFilter,
          intitleFilter: suggestion.intitleFilter,
          filetypeFilter: suggestion.filetypeFilter,
          timeRange: suggestion.timeRange || prev.timeRange,
          images: {
            ...prev.images,
            rights:
              suggestion.imageRights && suggestion.imageRights !== 'any'
                ? suggestion.imageRights
                : prev.images.rights,
            format:
              suggestion.imageFormat && suggestion.imageFormat !== 'any'
                ? suggestion.imageFormat
                : prev.images.format,
          },
          docs:
            nextVertical === 'docs' && suggestion.filetypeFilter
              ? {
                  ...prev.docs,
                  format:
                    (['pdf', 'docx', 'xlsx', 'pptx', 'csv', 'epub', 'txt'].includes(
                      suggestion.filetypeFilter.toLowerCase()
                    )
                      ? suggestion.filetypeFilter.toLowerCase()
                      : prev.docs.format) as typeof prev.docs.format,
                }
              : prev.docs,
        };
      });

      setLastAiSuggestion(suggestion);
      setOperatorsOpen(true);
      notify({
        tone: 'success',
        title: 'Búsqueda optimizada',
        description: `Se aplicaron operadores usando "${promptName}".`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo optimizar la búsqueda',
        description:
          err instanceof Error ? err.message : 'Intenta nuevamente en unos segundos.',
      });
    } finally {
      setAiLoading(false);
    }
  };

  const handleSavePresetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!presetName.trim()) {
      notify({
        tone: 'warning',
        title: 'Nombre requerido',
        description: 'Ponle un nombre corto a esta receta para reconocerla rápido.',
      });
      return;
    }
    setSavingPreset(true);
    try {
      await saveSearchPreset({
        name: presetName,
        description:
          presetDesc.trim() || `${built.modeLabel} · ${built.summaryLabel}`,
        config,
      });
      const updated = await listSearchPresets();
      setPresets(updated);
      setSaveModalOpen(false);
      setPresetName('');
      setPresetDesc('');
      setSavedTab('presets');
      notify({
        tone: 'success',
        title: 'Receta guardada',
        description: 'Ya puedes cargarla en un clic desde Recetas favoritas.',
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo guardar la receta',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingPreset(false);
    }
  };

  const handleApplyPreset = (preset: SearchPresetRecord) => {
    setConfig(createDefaultSearchConfig(preset.config));
    setLastAiSuggestion(null);
    notify({
      tone: 'info',
      title: `Receta cargada: ${preset.name}`,
      description: 'Ajusta tu palabra clave y pulsa Buscar en Google.',
    });
  };

  const handleApplyHistory = (entry: SearchHistoryRecord) => {
    setConfig(createDefaultSearchConfig(entry.config));
    setLastAiSuggestion(null);
  };

  const handleDeletePreset = async (id: string) => {
    await deleteSearchPreset(id);
    setPresets(await listSearchPresets());
  };

  const handleRestoreStarters = async () => {
    const updated = await restoreStarterPresets();
    setPresets(updated);
    notify({
      tone: 'success',
      title: 'Recetas iniciales restauradas',
    });
  };

  const handleDeleteHistory = async (id: string) => {
    await deleteSearchHistoryItem(id);
    setHistory(await listSearchHistory());
  };

  const handleClearHistory = async () => {
    await clearSearchHistory();
    setHistory([]);
    notify({
      tone: 'info',
      title: 'Historial limpiado',
    });
  };

  const filteredPresets = React.useMemo(() => {
    const q = savedFilterText.trim().toLowerCase();
    if (!q) return presets;
    return presets.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        VERTICAL_LABELS[p.vertical].toLowerCase().includes(q)
    );
  }, [presets, savedFilterText]);

  const filteredHistory = React.useMemo(() => {
    const q = savedFilterText.trim().toLowerCase();
    if (!q) return history;
    return history.filter(
      (h) =>
        h.summaryLabel.toLowerCase().includes(q) ||
        h.builtQuery.toLowerCase().includes(q) ||
        VERTICAL_LABELS[h.vertical].toLowerCase().includes(q)
    );
  }, [history, savedFilterText]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-6"
    >
      {/* Pure White Google-Style Search Canvas */}
      <section className="rounded-[12px] bg-white text-slate-900 border border-slate-200 px-4 py-6 sm:px-8 sm:py-8">
        {/* Quiet top utility bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <span>Constructor avanzado de Google Search</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {presets.length} recetas · {history.length} en historial
            </span>
          </div>
          <AppLink
            href="/prompts-activos"
            className="text-blue-700 hover:underline font-medium whitespace-nowrap"
          >
            Editar prompt del asistente IA
          </AppLink>
        </div>

        {/* Centered Google-inspired Wordmark & Main Search Bar */}
        <div className="max-w-[780px] mx-auto pt-8 pb-6 text-center">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 select-none">
            <span>Document Suite </span>
            <span className="text-blue-600">Search</span>
            <span className="text-teal-700"> AI</span>
          </h1>
          <p className="mt-2 text-sm text-slate-600 max-w-xl mx-auto">
            Configura filtros visuales, operadores avanzados y colecciones para investigación, copywriting, imágenes y documentos; abre la búsqueda exacta en Google en una pestaña nueva.
          </p>

          <form onSubmit={handleSearchFormSubmit} className="mt-6 space-y-3">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 rounded-[10px] border border-slate-300 bg-white px-3 py-2 focus-within:border-blue-600 focus-within:ring-4 focus-within:ring-blue-600/10 transition-all">
              <div className="flex items-center gap-2.5 flex-1 min-w-0">
                <Search className="w-5 h-5 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={config.query}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, query: e.target.value }))
                  }
                  placeholder="Escribe qué quieres buscar (ej. embudos de venta SaaS, fotos oficina minimalista...)"
                  aria-label="Términos de búsqueda principales"
                  className="w-full h-9 bg-transparent text-base text-slate-900 placeholder:text-slate-400 focus:outline-none"
                />
                {config.query && (
                  <button
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({ ...prev, query: '' }))
                    }
                    aria-label="Limpiar texto de búsqueda"
                    className="p-1.5 rounded-[6px] text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0 justify-end">
                <button
                  type="button"
                  onClick={() => setAiPanelOpen((v) => !v)}
                  className={cn(
                    'h-10 px-3.5 rounded-[6px] border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0',
                    aiPanelOpen
                      ? 'bg-teal-50 border-teal-300 text-teal-800'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  )}
                >
                  <Sparkles className="w-3.5 h-3.5 text-teal-700" />
                  Asistente IA
                </button>

                {built.hasSearchContent ? (
                  <a
                    href={built.targetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      void handleRecordLaunch();
                    }}
                    className="h-10 px-5 rounded-[6px] bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Buscar en Google</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                ) : (
                  <button
                    type="submit"
                    className="h-10 px-5 rounded-[6px] bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span>Buscar en Google</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Hidden anchor triggered cleanly on Enter key submit without window.open */}
            <a
              ref={launchAnchorRef}
              href={built.targetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden"
              tabIndex={-1}
              aria-hidden="true"
            >
              Abrir en Google
            </a>

            {/* Optional Natural-Language AI Query Assistant Drawer */}
            {aiPanelOpen && (
              <div className="text-left rounded-[8px] border border-teal-200 bg-teal-50/50 p-3.5 space-y-2.5">
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="text"
                    value={aiGoalInput}
                    onChange={(e) => setAiGoalInput(e.target.value)}
                    placeholder="Describe tu objetivo en tus palabras: ej. quiero PDFs recientes de funnels B2B sin Pinterest"
                    className="flex-1 h-10 px-3 rounded-[6px] bg-white border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-600"
                  />
                  <button
                    type="button"
                    onClick={() => void handleRunAiOptimize()}
                    disabled={aiLoading}
                    className="h-10 px-4 rounded-[6px] bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {aiLoading ? 'Generando filtros…' : 'Optimizar con IA'}
                  </button>
                </div>

                {lastAiSuggestion && (
                  <div className="text-xs text-slate-700 space-y-1.5 pt-1">
                    {lastAiSuggestion.explanationEs && (
                      <p>{lastAiSuggestion.explanationEs}</p>
                    )}
                    {lastAiSuggestion.englishAlternative && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-slate-500">Variante sugerida en inglés:</span>
                        <code className="font-mono text-slate-900 bg-white px-2 py-0.5 rounded border border-slate-200">
                          {lastAiSuggestion.englishAlternative}
                        </code>
                        <button
                          type="button"
                          onClick={() =>
                            setConfig((prev) => ({
                              ...prev,
                              query: lastAiSuggestion.englishAlternative,
                              language: 'en',
                            }))
                          }
                          className="text-blue-700 hover:underline font-medium cursor-pointer"
                        >
                          Usar variante en inglés
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </form>
        </div>

        {/* Vertical Mode Segmented Tabs */}
        <div
          role="tablist"
          aria-label="Modos de búsqueda"
          className="flex items-center gap-1.5 overflow-x-auto pb-2 border-b border-slate-200"
        >
          {VERTICAL_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = config.vertical === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() =>
                  setConfig((prev) => ({ ...prev, vertical: tab.id }))
                }
                className={cn(
                  'h-10 px-3.5 rounded-[6px] text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0',
                  active
                    ? 'bg-blue-50 text-blue-700 border border-blue-200'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent'
                )}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Dynamic Vertical & Operator Filters */}
        <div className="pt-5">
          <SearchVerticalFilters
            config={config}
            onChange={setConfig}
            operatorsOpen={operatorsOpen}
            onToggleOperators={() => setOperatorsOpen((v) => !v)}
            onResetFilters={() => {
              setConfig((prev) =>
                createDefaultSearchConfig({
                  vertical: prev.vertical,
                  query: prev.query,
                })
              );
              setLastAiSuggestion(null);
            }}
          />
        </div>

        {/* Live Query Preview & Actions */}
        <div className="mt-5 rounded-[8px] border border-slate-200 bg-slate-50 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-slate-600 flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-slate-800">
                Vista previa exacta de la consulta
              </span>
              <span aria-hidden="true">·</span>
              <span>Modo: {built.modeLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {built.activeFiltersCount}{' '}
                {built.activeFiltersCount === 1 ? 'filtro activo' : 'filtros activos'}
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={!built.builtQuery}
                onClick={() =>
                  void handleCopyText(built.builtQuery, 'Consulta copiada')
                }
                className="h-8 px-3 rounded-[6px] border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                Copiar consulta
              </button>
              <button
                type="button"
                disabled={!built.hasSearchContent}
                onClick={() =>
                  void handleCopyText(built.targetUrl, 'Enlace de Google copiado')
                }
                className="h-8 px-3 rounded-[6px] border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Copiar URL
              </button>
              <button
                type="button"
                onClick={() => {
                  setPresetName(built.summaryLabel);
                  setPresetDesc('');
                  setSaveModalOpen(true);
                }}
                className="h-8 px-3 rounded-[6px] border border-blue-200 bg-blue-50 text-xs font-medium text-blue-700 hover:bg-blue-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                Guardar receta
              </button>
            </div>
          </div>

          <div className="rounded-[6px] bg-white border border-slate-200 px-3 py-2.5 font-mono text-xs text-slate-800 break-all leading-relaxed">
            {built.builtQuery || (
              <span className="text-slate-400">
                Escribe tus palabras clave o activa un filtro para ver la consulta generada aquí…
              </span>
            )}
          </div>
          {built.tbsParam && (
            <p className="text-[11px] font-mono text-slate-500 break-all">
              Parámetros Google (tbs): {built.tbsParam}
            </p>
          )}
        </div>
      </section>

      {/* Saved Recipes & Search History Section */}
      <section className="rounded-[12px] bg-white text-slate-900 border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSavedTab('presets')}
              className={cn(
                'h-9 px-3.5 rounded-[6px] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap',
                savedTab === 'presets'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              )}
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              Recetas favoritas ({presets.length})
            </button>
            <button
              type="button"
              onClick={() => setSavedTab('history')}
              className={cn(
                'h-9 px-3.5 rounded-[6px] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap',
                savedTab === 'history'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              )}
            >
              <Clock className="w-3.5 h-3.5" />
              Historial reciente ({history.length})
            </button>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={savedFilterText}
              onChange={(e) => setSavedFilterText(e.target.value)}
              placeholder="Filtrar recetas o historial…"
              className="h-9 px-3 rounded-[6px] bg-white border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 w-full sm:w-56"
            />
            {savedTab === 'presets' ? (
              <button
                type="button"
                onClick={() => void handleRestoreStarters()}
                className="h-9 px-3 rounded-[6px] border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restaurar base
              </button>
            ) : (
              history.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleClearHistory()}
                  className="h-9 px-3 rounded-[6px] border border-red-200 bg-red-50 text-xs font-medium text-red-700 hover:bg-red-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Limpiar historial
                </button>
              )
            )}
          </div>
        </div>

        {savedTab === 'presets' ? (
          filteredPresets.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              No hay recetas que coincidan con tu filtro.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {filteredPresets.map((preset) => {
                const preview = buildGoogleSearchOutput(preset.config);
                return (
                  <div
                    key={preset.id}
                    className="rounded-[8px] border border-slate-200 bg-white p-4 flex flex-col justify-between gap-3 hover:border-slate-300 transition-colors"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900 leading-snug">
                          {preset.name}
                        </h3>
                        <button
                          type="button"
                          onClick={() => void handleDeletePreset(preset.id)}
                          aria-label={`Eliminar receta ${preset.name}`}
                          className="p-1 rounded text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {VERTICAL_LABELS[preset.vertical]} ·{' '}
                        {preset.isStarter ? 'Plantilla base' : 'Personalizada'}
                      </p>
                      <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                        {preset.description}
                      </p>
                    </div>

                    <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleApplyPreset(preset)}
                        className="h-8 px-3 rounded-[6px] bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                      >
                        Cargar filtros
                      </button>
                      <a
                        href={preview.targetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-8 px-2.5 rounded-[6px] border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        Abrir
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : filteredHistory.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            Aún no hay búsquedas registradas. Cada vez que pulses &ldquo;Buscar en Google&rdquo;, se guardará aquí para que puedas repetirla o ajustarla.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-3">Búsqueda / Consulta</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Modo</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Fecha</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">
                    Acciones
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredHistory.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 max-w-md">
                      <p className="font-medium text-slate-900 truncate">
                        {item.summaryLabel}
                      </p>
                      <p className="text-xs font-mono text-slate-500 truncate mt-0.5">
                        {item.builtQuery}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-600 whitespace-nowrap">
                      {VERTICAL_LABELS[item.vertical]}
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {formatDateTime(item.executedAt)}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleApplyHistory(item)}
                          className="h-8 px-2.5 rounded-[6px] border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          Cargar
                        </button>
                        <a
                          href={item.targetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-8 px-2.5 rounded-[6px] bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center gap-1"
                        >
                          Abrir
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleDeleteHistory(item.id)}
                          aria-label="Eliminar entrada de historial"
                          className="p-1.5 rounded text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal Guardar Receta Favorita */}
      {saveModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-[10px] bg-white text-slate-900 border border-slate-200 shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Guardar receta favorita
              </h2>
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                aria-label="Cerrar"
                className="p-1.5 rounded text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSavePresetSubmit} className="p-5 space-y-4">
              <div>
                <label
                  htmlFor="preset-name"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Nombre de la receta *
                </label>
                <input
                  id="preset-name"
                  type="text"
                  required
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder="Ej. Reportes PDF de funnels últimos 6 meses"
                  className="w-full h-10 px-3 rounded-[6px] bg-white border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label
                  htmlFor="preset-desc"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Descripción breve (opcional)
                </label>
                <textarea
                  id="preset-desc"
                  rows={2}
                  value={presetDesc}
                  onChange={(e) => setPresetDesc(e.target.value)}
                  placeholder="Para qué sirve esta búsqueda o qué resultados suele traer..."
                  className="w-full px-3 py-2 rounded-[6px] bg-white border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSaveModalOpen(false)}
                  className="h-9 px-4 rounded-[6px] border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingPreset}
                  className="h-9 px-4 rounded-[6px] bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer disabled:opacity-60"
                >
                  {savingPreset ? 'Guardando…' : 'Guardar receta'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </motion.div>
  );
}
