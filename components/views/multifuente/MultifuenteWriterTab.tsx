'use client';

import * as React from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Eye,
  FilePenLine,
  Image as ImageIcon,
  Play,
  Sparkles,
  Square,
  Wand2,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { SelectInput, TextArea } from '@/components/ui/FormControls';
import { MultifuenteChapterPreview } from '@/components/views/multifuente/MultifuenteChapterPreview';
import { countWords } from '@/lib/guion-yt/processing';
import {
  invokeMultifuenteJsonPrompt,
  invokeMultifuenteStreamPrompt,
} from '@/lib/multifuente/client-ai';
import {
  buildSourcesContextForChapter,
  getEffectiveChapterMarkdown,
  getNextImageNumberForChapter,
  groupIndexNodesIntoChapters,
  splitChapterAndImageBank,
  splitPolishAndNotes,
} from '@/lib/multifuente/processing';
import type {
  MultifuenteChapterDraft,
  MultifuenteCoverPromptResult,
  MultifuenteProject,
} from '@/lib/multifuente/types';
import type { AIProviderConfig } from '@/lib/types/domain';
import { cn, formatNumber } from '@/lib/utils';

interface RawCoverPromptJson {
  primaryPrompt?: string;
  alternativePrompt?: string;
  paletteSuggestion?: string;
  typographyLayoutNote?: string;
}

const CHAPTER_STATUS_LABEL: Record<MultifuenteChapterDraft['status'], string> = {
  pending: 'Pendiente',
  drafting: 'Redactando…',
  drafted: 'Borrador listo',
  polished: 'Pulido',
  needs_update: 'Índice modificado',
  error: 'Error',
};

export function MultifuenteWriterTab({
  project,
  activeProvider,
  effectiveModelId,
  onUpdateProject,
  onGoToExport,
}: {
  project: MultifuenteProject;
  activeProvider: AIProviderConfig | null;
  effectiveModelId: string;
  onUpdateProject: (
    updater: (prev: MultifuenteProject) => MultifuenteProject
  ) => Promise<MultifuenteProject>;
  onGoToExport: () => void;
}) {
  const { notify } = useApp();

  const [selectedChapterId, setSelectedChapterId] = React.useState<string>(
    () => project.chapters[0]?.chapterNodeId ?? ''
  );
  const [rightPanelMode, setRightPanelMode] = React.useState<'ver' | 'edit' | 'visuales'>('ver');
  const [polishGoal, setPolishGoal] = React.useState<
    'Fluidez editorial y continuidad' | 'Ritmo persuasivo de respuesta directa'
  >('Fluidez editorial y continuidad');
  const [isRunning, setIsRunning] = React.useState(false);
  const [progressText, setProgressText] = React.useState('');
  const [generatingCover, setGeneratingCover] = React.useState(false);
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);
  const [highlightedImageMarker, setHighlightedImageMarker] = React.useState<number | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);

  const effectiveSelectedId = React.useMemo(() => {
    if (project.chapters.some((c) => c.chapterNodeId === selectedChapterId)) {
      return selectedChapterId;
    }
    return project.chapters[0]?.chapterNodeId ?? '';
  }, [project.chapters, selectedChapterId]);

  const activeChapter = React.useMemo(
    () => project.chapters.find((c) => c.chapterNodeId === effectiveSelectedId) ?? null,
    [project.chapters, effectiveSelectedId]
  );

  const chapterGroups = React.useMemo(
    () =>
      groupIndexNodesIntoChapters(
        project.indexNodes,
        project.sources.map((s) => s.code)
      ),
    [project.indexNodes, project.sources]
  );

  const masterOutlineText = React.useMemo(
    () =>
      [...project.indexNodes]
        .sort((a, b) => a.order - b.order)
        .map((n) => `${'  '.repeat(n.level - 1)}- [H${n.level}] ${n.title}`)
        .join('\n'),
    [project.indexNodes]
  );

  const handleCopy = async (key: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 1800);
      notify({ tone: 'success', title: 'Copiado', description: label });
    } catch {
      notify({ tone: 'error', title: 'No se pudo copiar al portapapeles' });
    }
  };

  const draftSingleChapter = async (
    targetChapter: MultifuenteChapterDraft,
    latestProjectSnapshot: MultifuenteProject,
    signal: AbortSignal
  ): Promise<MultifuenteProject> => {
    if (!activeProvider || !effectiveModelId) {
      throw new Error('Activa y verifica un proveedor de IA en Configuración.');
    }

    const groupSpec = chapterGroups.find(
      (g) => g.chapterNode.id === targetChapter.chapterNodeId
    );
    const chapterSpecJson = JSON.stringify(
      {
        order: targetChapter.order,
        chapterTitle: targetChapter.title,
        editorialGoal: targetChapter.editorialGoal,
        subheadings: (groupSpec?.children ?? []).map((c) => ({
          level: c.level,
          title: c.title,
          editorialGoal: c.editorialGoal,
        })),
      },
      null,
      2
    );

    const prevChaptersSummary = latestProjectSnapshot.chapters
      .filter((c) => c.order < targetChapter.order)
      .map((c) => {
        const body = getEffectiveChapterMarkdown(c);
        if (!body) return `Cap ${c.order}: ${c.title} (aún pendiente)`;
        const snippet = body.slice(0, 320).replace(/\s+/g, ' ');
        return `Cap ${c.order} (${c.title}): ${snippet}...`;
      })
      .join('\n');

    const keywordsText = [
      targetChapter.title,
      targetChapter.editorialGoal,
      ...(groupSpec?.children.map((c) => c.title) ?? []),
    ].join(' ');

    const assignedSourcesExcerpts = buildSourcesContextForChapter(
      latestProjectSnapshot.sources,
      targetChapter.sourceCodes,
      keywordsText
    );

    const nextImageNumber = getNextImageNumberForChapter(
      latestProjectSnapshot.chapters,
      targetChapter.chapterNodeId
    );

    await onUpdateProject((prev) => ({
      ...prev,
      chapters: prev.chapters.map((c) =>
        c.chapterNodeId === targetChapter.chapterNodeId
          ? { ...c, status: 'drafting', errorMessage: undefined }
          : c
      ),
    }));

    setProgressText(`Redactando Capítulo ${targetChapter.order}: ${targetChapter.title}…`);

    const streamRes = await invokeMultifuenteStreamPrompt({
      functionId: 'multifuente-chapter-writer',
      providerId: activeProvider.id,
      modelId: effectiveModelId,
      apiKey: activeProvider.apiKey,
      signal,
      vars: {
        book_title: latestProjectSnapshot.title,
        target_language: latestProjectSnapshot.targetLanguage || 'Español',
        editorial_style: latestProjectSnapshot.editorialStyle,
        master_index_outline: masterOutlineText,
        chapter_spec_json: chapterSpecJson,
        previous_chapters_summary:
          prevChaptersSummary || 'Este es el primer capítulo del libro.',
        allow_ai_enrichment: targetChapter.allowAiEnrichment
          ? 'allow_enrichment'
          : 'strict_sources',
        assigned_sources_excerpts: assignedSourcesExcerpts,
        next_image_number: nextImageNumber,
      },
      userInstructionPrefix: `Redacta el Capítulo ${targetChapter.order} ("${targetChapter.title}") completo siguiendo exactamente el Índice Maestro y generando los marcadores desde [Imagen ${nextImageNumber}].`,
      onProgress: (words) => {
        setProgressText(
          `Redactando Capítulo ${targetChapter.order}… (${formatNumber(words)} palabras)`
        );
      },
    });

    const parsed = splitChapterAndImageBank(streamRes.text, nextImageNumber);
    const words = countWords(parsed.markdownBody);

    return onUpdateProject((prev) => ({
      ...prev,
      chapters: prev.chapters.map((c) =>
        c.chapterNodeId === targetChapter.chapterNodeId
          ? {
              ...c,
              status: 'drafted',
              markdownBody: parsed.markdownBody,
              polishedMarkdownBody: '',
              polishNotes: '',
              imagePrompts: parsed.imagePrompts,
              wordCount: words,
              charCount: parsed.markdownBody.length,
              tokensUsed: streamRes.tokensIn + streamRes.tokensOut,
              errorMessage: undefined,
              updatedAt: new Date().toISOString(),
            }
          : c
      ),
    }));
  };

  const handleRunSingleChapter = async () => {
    if (!activeChapter || isRunning) return;
    setIsRunning(true);
    const controller = new AbortController();
    abortRef.current = controller;
    setSelectedChapterId(activeChapter.chapterNodeId);

    try {
      await draftSingleChapter(activeChapter, project, controller.signal);
      notify({
        tone: 'success',
        title: `Capítulo ${activeChapter.order} redactado`,
        description: 'Texto guardado y prompts de imagen separados en el banco visual.',
      });
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      const msg = isAbort
        ? 'Redacción detenida por el usuario.'
        : err instanceof Error
          ? err.message
          : 'No se pudo redactar el capítulo.';
      await onUpdateProject((prev) => ({
        ...prev,
        chapters: prev.chapters.map((c) =>
          c.chapterNodeId === activeChapter.chapterNodeId
            ? {
                ...c,
                status: getEffectiveChapterMarkdown(c) ? 'drafted' : 'error',
                errorMessage: isAbort ? undefined : msg,
              }
            : c
        ),
      }));
      notify({
        tone: isAbort ? 'info' : 'error',
        title: isAbort ? 'Generación detenida' : 'Error al redactar capítulo',
        description: isAbort ? undefined : msg,
      });
    } finally {
      setIsRunning(false);
      setProgressText('');
      abortRef.current = null;
    }
  };

  const handleRunAllPending = async () => {
    const queue = project.chapters.filter(
      (c) => c.status === 'pending' || c.status === 'needs_update' || c.status === 'error'
    );
    if (queue.length === 0 || isRunning) return;

    setIsRunning(true);
    const controller = new AbortController();
    abortRef.current = controller;
    let currentProj = project;
    let completed = 0;

    try {
      for (const ch of queue) {
        if (controller.signal.aborted) break;
        setSelectedChapterId(ch.chapterNodeId);
        currentProj = await draftSingleChapter(ch, currentProj, controller.signal);
        completed += 1;
      }
      notify({
        tone: 'success',
        title: `Redacción por lotes completada (${completed}/${queue.length})`,
      });
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      notify({
        tone: isAbort ? 'info' : 'error',
        title: isAbort
          ? `Lote detenido (${completed} completados)`
          : 'Se detuvo la redacción por lotes',
        description: isAbort ? undefined : err instanceof Error ? err.message : undefined,
      });
    } finally {
      setIsRunning(false);
      setProgressText('');
      abortRef.current = null;
    }
  };

  const handlePolishChapter = async () => {
    if (!activeChapter || isRunning || !activeProvider || !effectiveModelId) return;
    const baseMd = getEffectiveChapterMarkdown(activeChapter);
    if (!baseMd) return;

    setIsRunning(true);
    setProgressText(`Puliendo Capítulo ${activeChapter.order}…`);
    const controller = new AbortController();
    abortRef.current = controller;

    const prevCh = project.chapters.find((c) => c.order === activeChapter.order - 1);
    const prevEnding = prevCh ? getEffectiveChapterMarkdown(prevCh).slice(-600) : '';

    try {
      const res = await invokeMultifuenteStreamPrompt({
        functionId: 'multifuente-editorial-polisher',
        providerId: activeProvider.id,
        modelId: effectiveModelId,
        apiKey: activeProvider.apiKey,
        signal: controller.signal,
        vars: {
          book_title: project.title,
          target_language: project.targetLanguage || 'Español',
          polish_mode: polishGoal,
          previous_chapter_ending: prevEnding || 'Inicio del libro.',
          chapter_markdown: baseMd,
        },
        userInstructionPrefix: `Pule editorialmente el Capítulo ${activeChapter.order} conservando H1/H2/H3 y marcadores [Imagen N].`,
        onProgress: (words) => {
          setProgressText(`Puliendo Capítulo ${activeChapter.order}… (${formatNumber(words)} palabras)`);
        },
      });

      const { polishedMarkdownBody, polishNotes } = splitPolishAndNotes(res.text);
      const words = countWords(polishedMarkdownBody);

      await onUpdateProject((prev) => ({
        ...prev,
        chapters: prev.chapters.map((c) =>
          c.chapterNodeId === activeChapter.chapterNodeId
            ? {
                ...c,
                status: 'polished',
                polishedMarkdownBody,
                polishNotes,
                wordCount: words,
                charCount: polishedMarkdownBody.length,
                tokensUsed: c.tokensUsed + res.tokensIn + res.tokensOut,
                updatedAt: new Date().toISOString(),
              }
            : c
        ),
      }));

      notify({
        tone: 'success',
        title: `Capítulo ${activeChapter.order} pulido`,
      });
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      notify({
        tone: isAbort ? 'info' : 'error',
        title: isAbort ? 'Pulido cancelado' : 'No se pudo pulir el capítulo',
        description: isAbort ? undefined : err instanceof Error ? err.message : undefined,
      });
    } finally {
      setIsRunning(false);
      setProgressText('');
      abortRef.current = null;
    }
  };

  const handleGenerateCoverPrompt = async () => {
    if (!activeProvider || !effectiveModelId || generatingCover) return;
    setGeneratingCover(true);
    try {
      const res = await invokeMultifuenteJsonPrompt<RawCoverPromptJson>({
        functionId: 'multifuente-cover-prompt',
        providerId: activeProvider.id,
        modelId: effectiveModelId,
        apiKey: activeProvider.apiKey,
        vars: {
          book_title: project.title,
          book_subtitle: project.subtitle || 'Guía práctica multifuente',
          book_promise: project.editorialAngle || project.topic || project.title,
          target_audience: project.targetAudience || 'Emprendedores y profesionales digitales',
          editorial_style: project.editorialStyle,
          master_toc_summary: masterOutlineText,
        },
        userInstructionPrefix: 'Genera la dirección visual y los prompts de portada en formato JSON.',
      });

      const coverPrompt: MultifuenteCoverPromptResult = {
        primaryPrompt: res.data.primaryPrompt?.trim() || '',
        alternativePrompt: res.data.alternativePrompt?.trim() || '',
        paletteSuggestion: res.data.paletteSuggestion?.trim() || '',
        typographyLayoutNote: res.data.typographyLayoutNote?.trim() || '',
        generatedAt: new Date().toISOString(),
        modelId: res.usedModelId,
      };

      await onUpdateProject((prev) => ({
        ...prev,
        coverPrompt,
      }));
      setRightPanelMode('visuales');
      notify({
        tone: 'success',
        title: 'Prompt de portada generado',
        description: 'Disponible en la pestaña Prompts de Imágenes y Portada.',
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo generar el prompt de portada',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setGeneratingCover(false);
    }
  };

  if (project.chapters.length === 0) {
    return (
      <AlertBanner tone="info" title="Índice aún no aprobado">
        Ve primero a la Pestaña 2 (<strong>Índice Maestro</strong>), revisa o sube tus capítulos y pulsa <strong>Aprobar índice definitivo y redactar</strong>.
      </AlertBanner>
    );
  }

  const pendingCount = project.chapters.filter(
    (c) => c.status === 'pending' || c.status === 'needs_update' || c.status === 'error'
  ).length;
  const completedChapters = project.chapters.filter((c) =>
    Boolean(getEffectiveChapterMarkdown(c))
  ).length;
  const totalBookWords = project.chapters.reduce((sum, c) => sum + c.wordCount, 0);

  const activeMarkdown = activeChapter ? getEffectiveChapterMarkdown(activeChapter) : '';

  return (
    <div className="space-y-4">
      {/* Barra de control superior */}
      <Card>
        <CardBody className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-sm font-medium text-[var(--text)]">
              Redacción por capítulos · {completedChapters} de {project.chapters.length} redactados
            </p>
            <p className="text-xs text-[var(--text-muted)] tabular-nums">
              Total acumulado: {formatNumber(totalBookWords)} palabras (~
              {Math.max(1, Math.ceil(totalBookWords / 320))} páginas estimadas)
              {progressText ? ` · ${progressText}` : ''}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <label className="inline-flex items-center gap-2 text-xs text-[var(--text)] px-2.5 py-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={project.globalAllowAiEnrichment}
                onChange={(e) => {
                  const next = e.target.checked;
                  void onUpdateProject((prev) => ({
                    ...prev,
                    globalAllowAiEnrichment: next,
                    chapters: prev.chapters.map((c) =>
                      c.status === 'pending' ? { ...c, allowAiEnrichment: next } : c
                    ),
                  }));
                }}
              />
              <span>Permitir ampliación con IA (global)</span>
            </label>

            {isRunning ? (
              <Button
                size="sm"
                variant="danger"
                onClick={() => abortRef.current?.abort()}
              >
                <Square className="w-3.5 h-3.5" />
                Detener
              </Button>
            ) : (
              pendingCount > 0 && (
                <Button
                  size="sm"
                  variant="primary"
                  disabled={!activeProvider || !effectiveModelId}
                  onClick={() => void handleRunAllPending()}
                >
                  <Play className="w-3.5 h-3.5" />
                  Redactar pendientes ({pendingCount})
                </Button>
              )
            )}

            <Button
              size="sm"
              variant="secondary"
              loading={generatingCover}
              disabled={!activeProvider || !effectiveModelId}
              onClick={() => void handleGenerateCoverPrompt()}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              {project.coverPrompt ? 'Regenerar portada' : 'Generar prompt portada'}
            </Button>

            {completedChapters > 0 && (
              <Button size="sm" variant="brand" onClick={onGoToExport}>
                <span>Exportar libro</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>
        </CardBody>
      </Card>

      {/* Split 2 columnas de escritorio */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Columna izquierda: Cola de capítulos */}
        <div className="lg:col-span-4 space-y-2.5">
          {project.chapters.map((ch) => {
            const isSelected = ch.chapterNodeId === effectiveSelectedId;
            return (
              <div
                key={ch.chapterNodeId}
                onClick={() => setSelectedChapterId(ch.chapterNodeId)}
                className={cn(
                  'rounded-[8px] border p-3.5 cursor-pointer transition-colors',
                  isSelected
                    ? 'border-[var(--primary)] bg-[var(--active-bg)]/35'
                    : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-hover)]'
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs text-[var(--text-muted)] tabular-nums">
                      Capítulo {ch.order} · {ch.sourceCodes.join(', ')} ·{' '}
                      <span
                        className={cn(
                          'font-medium',
                          ch.status === 'polished' || ch.status === 'drafted'
                            ? 'text-[var(--success-text)]'
                            : ch.status === 'error'
                              ? 'text-[var(--danger)]'
                              : 'text-[var(--text-muted)]'
                        )}
                      >
                        {CHAPTER_STATUS_LABEL[ch.status]}
                      </span>
                    </p>
                    <h3 className="text-sm font-medium text-[var(--text)] mt-0.5 leading-snug">
                      {ch.title}
                    </h3>
                  </div>
                </div>

                <div className="mt-2 flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
                  <span>
                    {formatNumber(ch.wordCount)} palabras · {formatNumber(ch.charCount)} car.
                  </span>
                  <span>
                    {ch.imagePrompts.length}{' '}
                    {ch.imagePrompts.length === 1 ? 'imagen' : 'imágenes'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Columna derecha: Vista Ver / Editor / Banco de Prompts */}
        <div className="lg:col-span-8">
          {activeChapter && (
            <Card>
              <CardHeader>
                <div className="min-w-0">
                  <p className="text-xs text-[var(--text-muted)] tabular-nums">
                    Capítulo {activeChapter.order} · Fuentes asignadas:{' '}
                    {activeChapter.sourceCodes.join(', ') || 'Todas'}
                  </p>
                  <h2 className="text-base font-medium text-[var(--text)] truncate mt-0.5">
                    {activeChapter.title}
                  </h2>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] cursor-pointer mr-1">
                    <input
                      type="checkbox"
                      checked={activeChapter.allowAiEnrichment}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        void onUpdateProject((prev) => ({
                          ...prev,
                          chapters: prev.chapters.map((c) =>
                            c.chapterNodeId === activeChapter.chapterNodeId
                              ? { ...c, allowAiEnrichment: checked }
                              : c
                          ),
                        }));
                      }}
                    />
                    <span>Ampliar con IA</span>
                  </label>

                  <Button
                    size="sm"
                    variant="primary"
                    disabled={isRunning || !activeProvider || !effectiveModelId}
                    onClick={() => void handleRunSingleChapter()}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {activeMarkdown ? 'Re-redactar' : 'Redactar capítulo'}
                  </Button>
                </div>
              </CardHeader>

              {/* Sub-barra de modos + Pulido opcional */}
              <div className="px-5 py-2.5 border-b border-[var(--border)] bg-[var(--surface-secondary)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-1 p-0.5 rounded-[6px] bg-[var(--surface)] border border-[var(--border)]">
                  <button
                    type="button"
                    onClick={() => setRightPanelMode('ver')}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-[4px] cursor-pointer whitespace-nowrap',
                      rightPanelMode === 'ver'
                        ? 'bg-[var(--active-bg)] text-[var(--active-text)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    )}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Ver (H1 18px)
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightPanelMode('edit')}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-[4px] cursor-pointer whitespace-nowrap',
                      rightPanelMode === 'edit'
                        ? 'bg-[var(--active-bg)] text-[var(--active-text)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    )}
                  >
                    <FilePenLine className="w-3.5 h-3.5" />
                    Editar texto
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightPanelMode('visuales')}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-[4px] cursor-pointer whitespace-nowrap',
                      rightPanelMode === 'visuales'
                        ? 'bg-[var(--active-bg)] text-[var(--active-text)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    )}
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    Prompts Imágenes & Portada ({activeChapter.imagePrompts.length})
                  </button>
                </div>

                {activeMarkdown && (
                  <div className="flex items-center gap-2">
                    <SelectInput
                      value={polishGoal}
                      onChange={(e) =>
                        setPolishGoal(
                          e.target.value as
                            | 'Fluidez editorial y continuidad'
                            | 'Ritmo persuasivo de respuesta directa'
                        )
                      }
                      className="h-8 text-xs py-0"
                    >
                      <option value="Fluidez editorial y continuidad">
                        Fluidez y continuidad
                      </option>
                      <option value="Ritmo persuasivo de respuesta directa">
                        Pulido persuasivo directo
                      </option>
                    </SelectInput>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={isRunning || !activeProvider || !effectiveModelId}
                      onClick={() => void handlePolishChapter()}
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      Pulir (Prompt 4)
                    </Button>
                  </div>
                )}
              </div>

              <CardBody className="p-5">
                {activeChapter.errorMessage && (
                  <AlertBanner tone="error" className="mb-4">
                    {activeChapter.errorMessage}
                  </AlertBanner>
                )}

                {rightPanelMode === 'ver' && (
                  <div className="space-y-4">
                    <MultifuenteChapterPreview
                      content={activeMarkdown}
                      imagePrompts={activeChapter.imagePrompts}
                      onSelectImageMarker={(num) => {
                        setHighlightedImageMarker(num);
                        setRightPanelMode('visuales');
                      }}
                    />

                    {activeChapter.polishNotes && (
                      <div className="p-3.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] text-xs text-[var(--text-muted)]">
                        <p className="font-semibold text-[var(--text)] mb-1">
                          Notas del pulido editorial
                        </p>
                        <p className="whitespace-pre-line">{activeChapter.polishNotes}</p>
                      </div>
                    )}
                  </div>
                )}

                {rightPanelMode === 'edit' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                      <span>
                        Edita directamente el Markdown (# H1, ## H2, ### H3). Los cambios se guardan automáticamente.
                      </span>
                      <span className="tabular-nums">
                        {formatNumber(countWords(activeMarkdown))} palabras
                      </span>
                    </div>
                    <TextArea
                      rows={20}
                      value={activeMarkdown}
                      onChange={(e) => {
                        const val = e.target.value;
                        const w = countWords(val);
                        void onUpdateProject((prev) => ({
                          ...prev,
                          chapters: prev.chapters.map((c) =>
                            c.chapterNodeId === activeChapter.chapterNodeId
                              ? {
                                  ...c,
                                  ...(c.polishedMarkdownBody
                                    ? { polishedMarkdownBody: val }
                                    : { markdownBody: val }),
                                  wordCount: w,
                                  charCount: val.length,
                                  updatedAt: new Date().toISOString(),
                                }
                              : c
                          ),
                        }));
                      }}
                      className="font-mono-code text-xs leading-relaxed"
                    />
                  </div>
                )}

                {rightPanelMode === 'visuales' && (
                  <div className="space-y-5">
                    {/* Prompt de Portada */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold text-[var(--text)]">
                            Prompt de Portada del Libro (Prompt 5)
                          </h3>
                          <p className="text-xs text-[var(--text-muted)]">
                            Separado del texto para que generes la portada externamente y luego la insertes al maquetar.
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={generatingCover}
                          disabled={!activeProvider || !effectiveModelId}
                          onClick={() => void handleGenerateCoverPrompt()}
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          {project.coverPrompt ? 'Regenerar' : 'Generar'}
                        </Button>
                      </div>

                      {project.coverPrompt ? (
                        <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] p-4 space-y-3">
                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-xs font-semibold text-[var(--text)]">
                                Prompt principal de portada
                              </span>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  void handleCopy(
                                    'cover-main',
                                    project.coverPrompt!.primaryPrompt,
                                    'Prompt principal de portada'
                                  )
                                }
                              >
                                {copiedKey === 'cover-main' ? (
                                  <Check className="w-3.5 h-3.5 text-[var(--success-text)]" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                                Copiar
                              </Button>
                            </div>
                            <p className="text-xs text-[var(--text)] leading-relaxed">
                              {project.coverPrompt.primaryPrompt}
                            </p>
                          </div>

                          {project.coverPrompt.alternativePrompt && (
                            <div className="pt-2 border-t border-[var(--border)]">
                              <div className="flex items-center justify-between mb-1">
                                <span className="text-xs font-semibold text-[var(--text)]">
                                  Variante alternativa
                                </span>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() =>
                                    void handleCopy(
                                      'cover-alt',
                                      project.coverPrompt!.alternativePrompt,
                                      'Variante alternativa de portada'
                                    )
                                  }
                                >
                                  {copiedKey === 'cover-alt' ? (
                                    <Check className="w-3.5 h-3.5 text-[var(--success-text)]" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                  Copiar
                                </Button>
                              </div>
                              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                                {project.coverPrompt.alternativePrompt}
                              </p>
                            </div>
                          )}

                          {(project.coverPrompt.paletteSuggestion ||
                            project.coverPrompt.typographyLayoutNote) && (
                            <div className="pt-2 border-t border-[var(--border)] text-xs text-[var(--text-muted)] space-y-1">
                              {project.coverPrompt.paletteSuggestion && (
                                <p>
                                  <strong className="text-[var(--text)]">Paleta:</strong>{' '}
                                  {project.coverPrompt.paletteSuggestion}
                                </p>
                              )}
                              {project.coverPrompt.typographyLayoutNote && (
                                <p>
                                  <strong className="text-[var(--text)]">Tipografía:</strong>{' '}
                                  {project.coverPrompt.typographyLayoutNote}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-[var(--text-muted)] italic">
                          Aún no generaste el prompt de portada. Pulsa «Generar» arriba.
                        </p>
                      )}
                    </div>

                    {/* Banco de imágenes del capítulo actual */}
                    <div className="pt-4 border-t border-[var(--border)] space-y-2.5">
                      <div>
                        <h3 className="text-sm font-semibold text-[var(--text)]">
                          Prompts de Imágenes del Capítulo {activeChapter.order}
                        </h3>
                        <p className="text-xs text-[var(--text-muted)]">
                          Cada prompt corresponde exactamente a su marcador limpio [Imagen N] dentro del capítulo.
                        </p>
                      </div>

                      {activeChapter.imagePrompts.length === 0 ? (
                        <p className="text-xs text-[var(--text-muted)] italic">
                          No hay prompts de imágenes en este capítulo todavía. Redacta el capítulo para generarlos automáticamente.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {activeChapter.imagePrompts.map((img) => {
                            const key = `img-${img.id}`;
                            const isHighlighted =
                              highlightedImageMarker === img.markerNumber;
                            return (
                              <div
                                key={img.id}
                                className={cn(
                                  'rounded-[6px] border p-3.5 space-y-1.5',
                                  isHighlighted
                                    ? 'border-[var(--primary)] bg-[var(--active-bg)]/35'
                                    : 'border-[var(--border)] bg-[var(--surface-secondary)]'
                                )}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <p className="text-xs font-semibold text-[var(--text)]">
                                    [Imagen {img.markerNumber}] · {img.anchorHeading}
                                  </p>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() =>
                                      void handleCopy(
                                        key,
                                        img.imagePrompt,
                                        `Prompt Imagen ${img.markerNumber}`
                                      )
                                    }
                                  >
                                    {copiedKey === key ? (
                                      <Check className="w-3.5 h-3.5 text-[var(--success-text)]" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                    Copiar prompt
                                  </Button>
                                </div>
                                <p className="text-xs text-[var(--text-muted)]">
                                  {img.visualConcept}
                                </p>
                                <p className="text-xs text-[var(--text)] leading-relaxed pt-1">
                                  {img.imagePrompt}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </CardBody>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
