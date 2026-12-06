'use client';

import * as React from 'react';
import {
  ArrowUpRight,
  BookText,
  Copy,
  Eye,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { useApp } from '@/components/providers/AppProviders';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { AppLink } from '@/components/ui/AppLink';
import { Button } from '@/components/ui/Button';
import { Card, CardBody } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { FieldLabel, SelectInput, TextInput } from '@/components/ui/FormControls';
import { countWords } from '@/lib/guion-yt/processing';
import {
  AI_FUNCTION_DEFINITIONS,
  loadFunctionBindings,
  resetAllFunctionBindings,
  resetFunctionBinding,
  resolvePromptRecordWithBinding,
  saveFunctionBinding,
  type AIFunctionBindingsMap,
  type AIFunctionDefinition,
  type ResolvedFunctionPrompt,
} from '@/lib/prompts-library/function-bindings';
import { listPrompts } from '@/lib/prompts-library/storage';
import type { AIFunctionId, PromptLibraryRecord } from '@/lib/prompts-library/types';
import { formatDateTime } from '@/lib/utils';

interface PreviewState {
  def: AIFunctionDefinition;
  resolved: ResolvedFunctionPrompt;
}

export function FunctionPromptsView() {
  const { notify, navigate } = useApp();

  const [prompts, setPrompts] = React.useState<PromptLibraryRecord[]>([]);
  const [bindings, setBindings] = React.useState<AIFunctionBindingsMap>({});
  const [loading, setLoading] = React.useState(true);
  const [search, setSearch] = React.useState('');
  const [moduleFilter, setModuleFilter] = React.useState('todos');
  const [preview, setPreview] = React.useState<PreviewState | null>(null);

  React.useEffect(() => {
    let active = true;
    listPrompts()
      .then((list) => {
        if (!active) return;
        setPrompts(list);
        setBindings(loadFunctionBindings());
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setLoading(false);
        notify({
          tone: 'error',
          title: 'No se pudieron cargar los prompts',
          description:
            err instanceof Error
              ? err.message
              : 'Verifica la Biblioteca de prompts e intenta nuevamente.',
        });
      });
    return () => {
      active = false;
    };
  }, [notify]);

  const moduleOptions = React.useMemo(() => {
    const seen = new Set<string>();
    for (const def of AI_FUNCTION_DEFINITIONS) {
      seen.add(def.moduleName);
    }
    return Array.from(seen);
  }, []);

  const filteredDefinitions = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return AI_FUNCTION_DEFINITIONS.filter((def) => {
      if (moduleFilter !== 'todos' && def.moduleName !== moduleFilter) {
        return false;
      }
      if (!q) return true;
      const resolved = resolvePromptRecordWithBinding(def, prompts, bindings[def.id]);
      return (
        def.name.toLowerCase().includes(q) ||
        def.moduleName.toLowerCase().includes(q) ||
        def.description.toLowerCase().includes(q) ||
        (resolved?.prompt.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [search, moduleFilter, prompts, bindings]);

  const hasAnyCustomBinding = React.useMemo(
    () => Object.keys(bindings).length > 0,
    [bindings]
  );

  const handleSelectPrompt = (
    def: AIFunctionDefinition,
    newPromptId: string
  ) => {
    const chosen = prompts.find((p) => p.id === newPromptId);
    if (!chosen) return;

    if (chosen.slug === def.defaultPromptSlug) {
      const next = resetFunctionBinding(def.id);
      setBindings(next);
      notify({
        tone: 'success',
        title: 'Prompt asignado',
        description: `${def.name} usará "${chosen.name}" en su última versión actual.`,
      });
      return;
    }

    const next = saveFunctionBinding(def.id, chosen.id, 'latest');
    setBindings(next);
    notify({
      tone: 'success',
      title: 'Prompt actualizado para la función',
      description: `${def.name} ahora ejecuta "${chosen.name}" (${chosen.versionLabel}).`,
    });
  };

  const handleSelectVersion = (
    def: AIFunctionDefinition,
    currentPrompt: PromptLibraryRecord,
    rawVersion: string
  ) => {
    const versionSelection: 'latest' | number =
      rawVersion === 'latest' ? 'latest' : Number(rawVersion);

    const isDefaultPrompt = currentPrompt.slug === def.defaultPromptSlug;
    if (isDefaultPrompt && versionSelection === 'latest') {
      const next = resetFunctionBinding(def.id);
      setBindings(next);
      notify({
        tone: 'success',
        title: 'Versión actualizada',
        description: `${def.name} usará siempre la última versión actual de "${currentPrompt.name}".`,
      });
      return;
    }

    const next = saveFunctionBinding(def.id, currentPrompt.id, versionSelection);
    setBindings(next);

    const chosenLabel =
      versionSelection === 'latest'
        ? `última versión actual (${currentPrompt.versionLabel})`
        : (() => {
            const snap = currentPrompt.versions.find(
              (v) => v.versionNumber === versionSelection
            );
            return snap
              ? `versión ${snap.versionLabel} (#${snap.versionNumber})`
              : `versión #${versionSelection}`;
          })();

    notify({
      tone: 'success',
      title: 'Versión en operación actualizada',
      description: `${def.name} ejecutará ${chosenLabel}.`,
    });
  };

  const handleResetSingle = (def: AIFunctionDefinition) => {
    const next = resetFunctionBinding(def.id);
    setBindings(next);
    notify({
      tone: 'info',
      title: 'Asignación restaurada',
      description: `${def.name} volvió a su prompt predeterminado y última versión.`,
    });
  };

  const handleResetAll = () => {
    const next = resetAllFunctionBindings();
    setBindings(next);
    notify({
      tone: 'info',
      title: 'Todas las funciones restauradas',
      description:
        'Cada función de IA volvió a su prompt predeterminado en la última versión.',
    });
  };

  const handleCopyPrompt = async (text: string, title: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify({
        tone: 'success',
        title: 'Copiado al portapapeles',
        description: title,
      });
    } catch {
      notify({
        tone: 'error',
        title: 'No se pudo copiar',
        description: 'Tu navegador bloqueó el acceso al portapapeles.',
      });
    }
  };

  const isCustomBinding = (functionId: AIFunctionId): boolean =>
    Boolean(bindings[functionId]);

  return (
    <div>
      <PageHeader
        title="Prompts por función"
        subtitle="Elige qué prompt y qué versión exacta ejecuta cada operación con IA en todo el software."
        breadcrumbs={[
          { label: 'Inicio', href: '/' },
          { label: 'Biblioteca de prompts', href: '/biblioteca-prompts' },
          { label: 'Prompts por función' },
        ]}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {hasAnyCustomBinding && (
              <Button variant="secondary" onClick={handleResetAll}>
                <RotateCcw className="w-4 h-4" />
                Restaurar predeterminados
              </Button>
            )}
            <Button
              variant="brand"
              onClick={() => navigate('/biblioteca-prompts')}
            >
              <BookText className="w-4 h-4" />
              Abrir Biblioteca de prompts
            </Button>
          </div>
        }
      />

      <AlertBanner tone="info" className="mb-5">
        Aquí decides qué prompt de la biblioteca —y qué versión puntual de su
        historial— está funcionando en cada herramienta con IA. Si editas o
        duplicas un prompt en{' '}
        <AppLink
          href="/biblioteca-prompts"
          className="font-medium underline underline-offset-2"
        >
          Biblioteca de prompts
        </AppLink>
        , puedes seleccionarlo o fijar una versión anterior aquí sin perder el
        historial.
      </AlertBanner>

      {/* Filtros */}
      <Card className="mb-5">
        <CardBody className="p-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-8">
              <FieldLabel htmlFor="fn-prompt-search">
                Buscar función o prompt activo
              </FieldLabel>
              <div className="relative">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <TextInput
                  id="fn-prompt-search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Nombre de la función, módulo o prompt asignado..."
                  className="pl-9"
                />
              </div>
            </div>

            <div className="md:col-span-4">
              <FieldLabel htmlFor="fn-module-filter">Módulo</FieldLabel>
              <SelectInput
                id="fn-module-filter"
                value={moduleFilter}
                onChange={(e) => setModuleFilter(e.target.value)}
              >
                <option value="todos">Todos los módulos</option>
                {moduleOptions.map((mod) => (
                  <option key={mod} value={mod}>
                    {mod}
                  </option>
                ))}
              </SelectInput>
            </div>
          </div>
        </CardBody>
      </Card>

      {loading ? (
        <Card>
          <CardBody className="py-12 text-center text-sm text-[var(--text-muted)]">
            Cargando funciones de IA y prompts disponibles…
          </CardBody>
        </Card>
      ) : filteredDefinitions.length === 0 ? (
        <EmptyState
          icon={SlidersHorizontal}
          title="No hay funciones que coincidan"
          description="Ajusta el filtro o limpia la búsqueda para ver todas las operaciones con IA."
          action={
            <Button
              variant="secondary"
              onClick={() => {
                setSearch('');
                setModuleFilter('todos');
              }}
            >
              Limpiar filtros
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {filteredDefinitions.map((def) => {
            const binding = bindings[def.id];
            const resolved = resolvePromptRecordWithBinding(def, prompts, binding);
            const selectedPrompt = resolved?.prompt;
            const versionValue =
              binding && typeof binding.versionSelection === 'number'
                ? String(binding.versionSelection)
                : 'latest';

            const recommendedPrompts = prompts.filter(
              (p) => p.category === def.recommendedCategory
            );
            const otherPrompts = prompts.filter(
              (p) => p.category !== def.recommendedCategory
            );

            const customized = isCustomBinding(def.id);

            return (
              <Card key={def.id}>
                <CardBody className="p-4 sm:p-5">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                    {/* Columna 1: Información de la función */}
                    <div className="lg:col-span-5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <AppLink
                          href={def.moduleHref}
                          className="text-xs font-medium text-[var(--primary)] hover:underline inline-flex items-center gap-1"
                        >
                          <span>{def.moduleName}</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </AppLink>
                        {resolved && (
                          <span className="text-xs text-[var(--text-muted)] tabular-nums">
                            · En uso: {resolved.versionLabel} (#{resolved.versionNumber}) ·{' '}
                            {countWords(resolved.content).toLocaleString()} palabras
                          </span>
                        )}
                      </div>

                      <h2 className="mt-1 text-base font-medium text-[var(--text)]">
                        {def.name}
                      </h2>

                      <p className="mt-1 text-xs text-[var(--text-muted)] leading-relaxed">
                        {def.description}
                      </p>

                      {resolved && (resolved.isPinnedVersion || !resolved.isDefaultPrompt) && (
                        <p className="mt-1.5 text-xs text-[var(--primary)] font-medium tabular-nums">
                          {!resolved.isDefaultPrompt && 'Prompt alternativo asignado'}
                          {!resolved.isDefaultPrompt && resolved.isPinnedVersion && ' · '}
                          {resolved.isPinnedVersion &&
                            `Versión fijada manualmente en #${resolved.versionNumber}`}
                        </p>
                      )}
                    </div>

                    {/* Columna 2: Selector de Prompt */}
                    <div className="lg:col-span-3">
                      <FieldLabel htmlFor={`prompt-select-${def.id}`}>
                        Prompt asignado
                      </FieldLabel>
                      <SelectInput
                        id={`prompt-select-${def.id}`}
                        value={selectedPrompt?.id ?? ''}
                        disabled={prompts.length === 0}
                        onChange={(e) => handleSelectPrompt(def, e.target.value)}
                      >
                        {recommendedPrompts.length > 0 && (
                          <optgroup label={`De ${def.recommendedCategory}`}>
                            {recommendedPrompts.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                                {p.slug === def.defaultPromptSlug
                                  ? ' (Predeterminado)'
                                  : ''}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {otherPrompts.length > 0 && (
                          <optgroup label="Otros prompts de la biblioteca">
                            {otherPrompts.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.category})
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </SelectInput>
                    </div>

                    {/* Columna 3: Selector de Versión */}
                    <div className="lg:col-span-2">
                      <FieldLabel htmlFor={`version-select-${def.id}`}>
                        Versión activa
                      </FieldLabel>
                      <SelectInput
                        id={`version-select-${def.id}`}
                        value={versionValue}
                        disabled={!selectedPrompt}
                        onChange={(e) => {
                          if (!selectedPrompt) return;
                          handleSelectVersion(def, selectedPrompt, e.target.value);
                        }}
                      >
                        {selectedPrompt && (
                          <>
                            <option value="latest">
                              Última ({selectedPrompt.versionLabel} · #
                              {selectedPrompt.versionNumber})
                            </option>
                            {selectedPrompt.versions.map((ver) => (
                              <option
                                key={`${ver.versionNumber}-${ver.savedAt}`}
                                value={String(ver.versionNumber)}
                              >
                                {ver.versionLabel} (#{ver.versionNumber})
                                {ver.versionNumber === selectedPrompt.versionNumber
                                  ? ' · Actual'
                                  : ''}
                              </option>
                            ))}
                          </>
                        )}
                      </SelectInput>
                    </div>

                    {/* Columna 4: Acciones */}
                    <div className="lg:col-span-2 flex lg:flex-col items-stretch sm:items-center lg:items-end justify-end gap-2 lg:pt-6">
                      {resolved && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setPreview({ def, resolved })}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Ver activo
                        </Button>
                      )}
                      {customized && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleResetSingle(def)}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Restaurar
                        </Button>
                      )}
                    </div>
                  </div>
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}

      {/* Modal vista previa del prompt exactamente resuelto */}
      {preview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-[8px] bg-[var(--surface)] border border-[var(--border)] shadow-xl">
            <div className="px-5 py-4 border-b border-[var(--border)] flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[var(--primary)]">
                  {preview.def.moduleName} · {preview.def.name}
                </p>
                <h2 className="text-base font-medium text-[var(--text)] mt-0.5">
                  {preview.resolved.prompt.name}
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                  Versión activa en ejecución: {preview.resolved.versionLabel} (#
                  {preview.resolved.versionNumber}) ·{' '}
                  {countWords(preview.resolved.content).toLocaleString()} palabras ·
                  Actualizado: {formatDateTime(preview.resolved.prompt.updatedAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="p-1.5 rounded-[6px] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-secondary)] cursor-pointer"
                aria-label="Cerrar vista previa"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              <pre className="p-4 rounded-[6px] bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-mono-code whitespace-pre-wrap leading-relaxed text-[var(--text)]">
                {preview.resolved.content}
              </pre>
            </div>

            <div className="px-5 py-3.5 border-t border-[var(--border)] flex items-center justify-between gap-2 flex-wrap">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setPreview(null);
                  navigate('/biblioteca-prompts');
                }}
              >
                <BookText className="w-3.5 h-3.5" />
                Editar o versionar en Biblioteca
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    handleCopyPrompt(
                      preview.resolved.content,
                      `${preview.resolved.prompt.name} (${preview.resolved.versionLabel})`
                    )
                  }
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copiar texto
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setPreview(null)}
                >
                  Cerrar
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
