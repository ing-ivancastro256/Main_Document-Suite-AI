'use client';

import * as React from 'react';
import {
  Ban,
  BookOpen,
  Check,
  CheckSquare,
  Copy,
  FileText,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Save,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { TranslatedTextRenderer } from '@/components/views/document/TranslatedTextRenderer';
import { useApp } from '@/components/providers/AppProviders';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import {
  FieldLabel,
  SelectInput,
  TextArea,
  TextInput,
} from '@/components/ui/FormControls';
import { StatusBadge, type StatusTone } from '@/components/ui/StatusBadge';
import { getEnabledModels, getReadyTextProviders } from '@/lib/ai/provider-filters';
import { readDocumentFile } from '@/lib/documents/file-reader';
import { cleanStoredDocumentPages } from '@/lib/documents/page-cleaner';
import { recordAppError } from '@/lib/errors/error-logger';
import { resolvePromptForFunction } from '@/lib/prompts-library/function-bindings';
import { getRepository } from '@/lib/repositories';
import {
  applyOriginalTermParens,
  cleanPageArtifactsFromText,
  computeCostUsd,
  estimateTranslationCost,
  findInconsistentGlossaryTerms,
  findMatchingGlossaryTermsForText,
  getFullSectionText,
  getSectionMetrics,
  groupParagraphsIntoBlocks,
  mergeCrossPageParagraphPair,
  removeSelectedTextFromParagraph,
  replaceSelectedTextInParagraph,
  shouldMergeCrossPageParagraphs,
  splitIntoParagraphs,
  stripInlineMarkdown,
  detectSelectionRemovalScope,
  type SelectionRemovalScope,
} from '@/lib/translation/text-utils';
import type {
  AIProviderConfig,
  DocumentAnalysis,
  DocumentPage,
  DocumentRecord,
  DocumentSection,
  Glossary,
  GlossaryTerm,
  ProviderId,
  TranslationBlock,
  TranslationJob,
  TranslationJobStatus,
  TranslationVersion,
} from '@/lib/types/domain';
import {
  cn,
  formatNumber,
  formatUsd,
  generateId,
  parseJsonResponseSafely,
  TARGET_LANGUAGES,
} from '@/lib/utils';

const JOB_STATUS_META: Record<
  TranslationJobStatus,
  { label: string; tone: StatusTone }
> = {
  idle: { label: 'Sin iniciar', tone: 'neutral' },
  running: { label: 'Traduciendo', tone: 'info' },
  paused: { label: 'Pausado', tone: 'warning' },
  completed: { label: 'Completado', tone: 'success' },
  error: { label: 'Con error', tone: 'error' },
  budget_stopped: { label: 'Detenido por tope', tone: 'warning' },
};

type TranslationMode = 'chapters' | 'pages';

function resolveModelLabel(
  providers: AIProviderConfig[],
  providerId: ProviderId,
  modelId: string
): string {
  return (
    providers
      .find((p) => p.id === providerId)
      ?.models.find((m) => m.id === modelId)?.label ?? modelId
  );
}

interface ParagraphPointer {
  block: TranslationBlock;
  paraIndexInBlock: number;
  text: string;
}

interface SelectionCorrectionState {
  openSeq: number;
  sectionId: string;
  paraIndex: number;
  visibleOffset: number;
  selectedText: string;
  draftText: string;
  initialIsWide: boolean;
  top: number;
  left: number;
}

function getSectionParagraphPointers(
  secBlocks: TranslationBlock[]
): ParagraphPointer[] {
  const pointers: ParagraphPointer[] = [];
  const sorted = secBlocks.slice().sort((a, b) => a.blockIndex - b.blockIndex);
  for (const blk of sorted) {
    for (let idx = 0; idx < blk.translatedParagraphs.length; idx += 1) {
      const text = (blk.translatedParagraphs[idx] ?? '').trim();
      if (!text) continue;
      pointers.push({ block: blk, paraIndexInBlock: idx, text });
    }
  }
  return pointers;
}

function getSectionTranslatedText(secBlocks: TranslationBlock[]): string {
  return getSectionParagraphPointers(secBlocks)
    .map((p) => p.text)
    .join('\n\n');
}

function computeTextareaRows(text: string): number {
  if (!text) return 8;
  const lines = text.split('\n');
  let visualLines = 0;
  for (const line of lines) {
    visualLines += Math.max(1, Math.ceil(line.length / 86));
  }
  return Math.min(24, Math.max(8, visualLines + 1));
}

function computeCorrectionRows(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 2;
  const lines = trimmed.split('\n');
  if (lines.length === 1 && trimmed.length <= 45) return 2;
  if (lines.length === 1 && trimmed.length <= 110) return 3;
  let visualLines = 0;
  for (const line of lines) {
    visualLines += Math.max(1, Math.ceil(line.length / 54));
  }
  return Math.min(7, Math.max(4, visualLines + 1));
}

export function TranslateTab({
  document: docRecord,
  analysis = null,
  sections,
  providers,
  glossaries,
  activeJob,
  blocks,
  onUpdated,
  onGoToExport,
}: {
  document: DocumentRecord;
  analysis?: DocumentAnalysis | null;
  sections: DocumentSection[];
  providers: AIProviderConfig[];
  glossaries: Glossary[];
  activeJob: TranslationJob | null;
  blocks: TranslationBlock[];
  onUpdated: () => Promise<void>;
  onGoToExport: () => void;
}) {
  const { preferences, notify, navigate } = useApp();

  const textProviders = React.useMemo(
    () => getReadyTextProviders(providers),
    [providers]
  );

  const [targetLanguage, setTargetLanguage] = React.useState<string>(
    () =>
      activeJob?.targetLanguage ??
      docRecord.targetLanguage ??
      preferences.defaultTargetLanguage
  );
  const [selectedProviderId, setSelectedProviderId] = React.useState<ProviderId | ''>(
    () => {
      if (
        activeJob?.providerId &&
        textProviders.some((p) => p.id === activeJob.providerId)
      ) {
        return activeJob.providerId;
      }
      return textProviders[0]?.id ?? '';
    }
  );
  const activeProvider = React.useMemo(
    () =>
      textProviders.find((p) => p.id === selectedProviderId) ??
      textProviders[0] ??
      null,
    [textProviders, selectedProviderId]
  );

  const availableModels = React.useMemo(
    () => (activeProvider ? getEnabledModels(activeProvider) : []),
    [activeProvider]
  );

  const [selectedModelId, setSelectedModelId] = React.useState<string>(
    () =>
      activeJob?.modelId ??
      activeProvider?.defaultModelId ??
      availableModels[0]?.id ??
      ''
  );

  const effectiveModelId = React.useMemo(() => {
    if (!activeProvider || availableModels.length === 0) return '';
    if (availableModels.some((m) => m.id === selectedModelId)) {
      return selectedModelId;
    }
    const def = availableModels.find((m) => m.id === activeProvider.defaultModelId);
    return def?.id ?? availableModels[0]?.id ?? '';
  }, [activeProvider, availableModels, selectedModelId]);

  const hasReadyAI = Boolean(activeProvider && effectiveModelId);

  const [selectedGlossaryId, setSelectedGlossaryId] = React.useState<string>(
    () => activeJob?.glossaryId ?? ''
  );
  const [maxCostUsd, setMaxCostUsd] = React.useState<string>(() =>
    String(activeJob?.maxCostUsd ?? preferences.defaultMaxCostUsd)
  );

  const [glossaryTerms, setGlossaryTerms] = React.useState<GlossaryTerm[]>([]);
  React.useEffect(() => {
    let mounted = true;
    if (!selectedGlossaryId) {
      Promise.resolve().then(() => {
        if (mounted) setGlossaryTerms([]);
      });
      return () => {
        mounted = false;
      };
    }
    getRepository()
      .listGlossaryTerms(selectedGlossaryId)
      .then((list) => {
        if (mounted) setGlossaryTerms(list);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [selectedGlossaryId]);

  const [running, setRunning] = React.useState(false);
  const [translatingSectionId, setTranslatingSectionId] = React.useState<string | null>(
    null
  );
  const stopRequestedRef = React.useRef(false);
  const [confirmRestartOpen, setConfirmRestartOpen] = React.useState(false);

  const [translationMode, setTranslationMode] =
    React.useState<TranslationMode>('chapters');
  const [pageFrom, setPageFrom] = React.useState<number>(1);
  const [pageTo, setPageTo] = React.useState<number>(() =>
    Math.max(1, docRecord.pageCount)
  );

  // Inline "Ver" state, copy feedback, manual edit toggle & selection correction popup
  const [expandedSectionIds, setExpandedSectionIds] = React.useState<Set<string>>(
    () => new Set()
  );
  const [editingSectionIds, setEditingSectionIds] = React.useState<Set<string>>(
    () => new Set()
  );
  const [copiedSectionId, setCopiedSectionId] = React.useState<string | null>(null);
  const [draftsBySection, setDraftsBySection] = React.useState<Record<string, string>>(
    {}
  );
  const [savingSectionId, setSavingSectionId] = React.useState<string | null>(null);
  const [showOriginalTerms, setShowOriginalTerms] = React.useState<boolean>(false);
  const [reextractingPdf, setReextractingPdf] = React.useState(false);
  const reextractInputRef = React.useRef<HTMLInputElement>(null);
  const [selectionPopup, setSelectionPopup] =
    React.useState<SelectionCorrectionState | null>(null);
  const [deleteSelectionConfirm, setDeleteSelectionConfirm] = React.useState<{
    popup: SelectionCorrectionState;
    scope: SelectionRemovalScope;
  } | null>(null);
  const [applyingCorrection, setApplyingCorrection] = React.useState(false);
  const correctionTextareaRef = React.useRef<HTMLTextAreaElement>(null);
  const popupOpenSeqRef = React.useRef(0);
  const selectionOpenSeq = selectionPopup?.openSeq ?? 0;

  React.useEffect(() => {
    if (selectionOpenSeq <= 0) return undefined;
    const id = window.setTimeout(() => {
      const el = correctionTextareaRef.current;
      if (!el) return;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    }, 10);
    return () => window.clearTimeout(id);
  }, [selectionOpenSeq]);

  const modelRate = React.useMemo(
    () => activeProvider?.models.find((m) => m.id === effectiveModelId),
    [activeProvider, effectiveModelId]
  );

  const estimate = React.useMemo(
    () =>
      estimateTranslationCost({
        pages: docRecord.pages,
        sections,
        modelRate,
      }),
    [docRecord.pages, sections, modelRate]
  );

  const orderedSections = React.useMemo(
    () => [...sections].sort((a, b) => a.order - b.order),
    [sections]
  );

  const sectionMetricsMap = React.useMemo(() => {
    const map = new Map<
      string,
      { pageSpan: number; wordCount: number; charCount: number }
    >();
    for (const sec of orderedSections) {
      map.set(sec.id, getSectionMetrics(docRecord.pages, sec, orderedSections));
    }
    return map;
  }, [docRecord.pages, orderedSections]);

  const saveVersionSnapshot = async (
    section: DocumentSection,
    sectionBlocks: TranslationBlock[],
    job: TranslationJob,
    note?: string
  ) => {
    const repo = getRepository();
    const existingVersions = await repo.listVersions(docRecord.id);
    const sectionVersions = existingVersions.filter(
      (v) => v.sectionId === section.id
    );
    const nextVersionNumber =
      sectionVersions.reduce((max, v) => Math.max(max, v.versionNumber), 0) + 1;

    const paragraphs = sectionBlocks
      .slice()
      .sort((a, b) => a.blockIndex - b.blockIndex)
      .flatMap((blk) =>
        blk.sourceParagraphs.map((src, idx) => ({
          source: src,
          translated: blk.translatedParagraphs[idx] ?? '',
        }))
      );

    const versionCost = sectionBlocks.reduce((acc, b) => acc + (b.costUsd || 0), 0);
    const version: TranslationVersion = {
      id: generateId(),
      documentId: docRecord.id,
      sectionId: section.id,
      sectionTitle: section.title,
      versionNumber: nextVersionNumber,
      targetLanguage: job.targetLanguage,
      providerId: job.providerId,
      modelId: job.modelId,
      requestedModelId: job.requestedModelId,
      fallbackTriggered: job.fallbackTriggered,
      fallbackReason: job.fallbackReason,
      glossaryId: job.glossaryId,
      paragraphs,
      costUsd: versionCost,
      createdAt: new Date().toISOString(),
      note,
    };
    await repo.saveVersion(version);
  };

  const executeJobBlocks = async (
    jobToRun: TranslationJob,
    initialBlocks: TranslationBlock[]
  ) => {
    if (!activeProvider || !effectiveModelId) {
      notify({
        tone: 'error',
        title: 'Selecciona un proveedor y modelo válido.',
      });
      return;
    }

    stopRequestedRef.current = false;
    setRunning(true);
    const repo = getRepository();

    let workingJob: TranslationJob = {
      ...jobToRun,
      status: 'running',
      targetLanguage,
      providerId: activeProvider.id,
      modelId: effectiveModelId,
      requestedModelId: jobToRun.requestedModelId ?? effectiveModelId,
      glossaryId: selectedGlossaryId || undefined,
      maxCostUsd: Math.max(0, Number(maxCostUsd) || 0),
      lastError: undefined,
      updatedAt: new Date().toISOString(),
    };
    await repo.saveTranslationJob(workingJob);
    await repo.saveDocument({
      ...docRecord,
      targetLanguage,
      status: 'translating',
      updatedAt: workingJob.updatedAt,
    });
    await onUpdated();

    let workingBlocks = [...initialBlocks].sort((a, b) => a.blockIndex - b.blockIndex);
    const cap = workingJob.maxCostUsd ?? 0;
    let currentRunModelId = effectiveModelId;
    let fallbackNotifiedInRun = Boolean(workingJob.fallbackTriggered);

    try {
      const translationPromptRecord = await resolvePromptForFunction(
        'doc-translation'
      ).catch(() => undefined);

      for (let i = 0; i < workingBlocks.length; i += 1) {
        const blk = workingBlocks[i];
        if (blk.status === 'completed') continue;

        if (stopRequestedRef.current) {
          workingJob = {
            ...workingJob,
            status: 'paused',
            updatedAt: new Date().toISOString(),
          };
          await repo.saveTranslationJob(workingJob);
          await onUpdated();
          notify({
            tone: 'warning',
            title: 'Traducción pausada',
            description: 'Puedes reanudar desde el siguiente capítulo pendiente.',
          });
          setRunning(false);
          return;
        }

        if (cap > 0 && workingJob.actualCostUsd >= cap) {
          workingJob = {
            ...workingJob,
            status: 'budget_stopped',
            updatedAt: new Date().toISOString(),
          };
          await repo.saveTranslationJob(workingJob);
          await onUpdated();
          notify({
            tone: 'warning',
            title: 'Tope máximo de costo alcanzado',
            description: `La traducción se detuvo al alcanzar ${formatUsd(workingJob.actualCostUsd)}.`,
          });
          setRunning(false);
          return;
        }

        const sectionObj = sections.find((s) => s.id === blk.sectionId);
        const prevBlock = i > 0 ? workingBlocks[i - 1] : undefined;
        let previousBlockTail =
          prevBlock && prevBlock.sectionId === blk.sectionId
            ? prevBlock.translatedParagraphs.join(' ').slice(-180)
            : undefined;
        if (
          !previousBlockTail &&
          sectionObj &&
          sectionObj.startPage > 1 &&
          blk.blockIndex === 0
        ) {
          const firstParaPlain = stripInlineMarkdown(
            blk.sourceParagraphs[0] ?? ''
          ).trim();
          if (/^[\p{Ll},;:)\]}»”]/u.test(firstParaPlain)) {
            const cleanedAll = cleanStoredDocumentPages(docRecord.pages);
            const prevDocPage = cleanedAll.find(
              (p) => p.pageNumber === sectionObj.startPage - 1
            );
            if (prevDocPage?.text) {
              previousBlockTail = cleanPageArtifactsFromText(prevDocPage.text)
                .slice(-220)
                .trim();
            }
          }
        }

        const blockSourceText = blk.sourceParagraphs.join('\n\n');
        const matchingTerms = findMatchingGlossaryTermsForText(
          blockSourceText,
          glossaryTerms
        );

        const res = await fetch('/api/ai/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            providerId: activeProvider.id,
            modelId: currentRunModelId,
            apiKey: activeProvider.apiKey,
            targetLanguage: workingJob.targetLanguage,
            sectionTitle: sectionObj?.title,
            sectionLevel: sectionObj?.level ?? 1,
            paragraphs: blk.sourceParagraphs,
            glossaryTerms: matchingTerms,
            previousBlockTail,
            customPromptTemplate: translationPromptRecord?.content || undefined,
          }),
        });

        const data = await parseJsonResponseSafely<{
          error?: string;
          translatedParagraphs?: string[];
          tokensIn?: number;
          tokensOut?: number;
          warning?: boolean;
          requestedModelId?: string;
          usedModelId?: string;
          fallbackTriggered?: boolean;
          fallbackReason?: string;
        }>(res);

        if (!res.ok || !data.translatedParagraphs) {
          const errorMsg = data.error || 'Error al traducir el capítulo.';
          const failedBlock: TranslationBlock = {
            ...blk,
            status: 'error',
            updatedAt: new Date().toISOString(),
          };
          workingBlocks = workingBlocks.map((item, idx) =>
            idx === i ? failedBlock : item
          );
          await repo.saveTranslationBlock(failedBlock);

          workingJob = {
            ...workingJob,
            status: 'error',
            lastError: errorMsg,
            updatedAt: new Date().toISOString(),
          };
          await repo.saveTranslationJob(workingJob);
          await onUpdated();
          throw Object.assign(new Error(errorMsg), { httpStatus: res.status });
        }

        if (data.fallbackTriggered && data.usedModelId) {
          currentRunModelId = data.usedModelId;
          if (!fallbackNotifiedInRun) {
            fallbackNotifiedInRun = true;
            const fallbackLabel = resolveModelLabel(
              providers,
              activeProvider.id,
              data.usedModelId
            );
            notify({
              tone: 'warning',
              title: `Respaldo automático: ${fallbackLabel}`,
              description:
                data.fallbackReason ||
                `La traducción continuará automáticamente con ${fallbackLabel}.`,
            });
          }
        }

        const effectiveRate =
          activeProvider.models.find((m) => m.id === (data.usedModelId || currentRunModelId)) ??
          modelRate;

        const tokensIn = data.tokensIn ?? 0;
        const tokensOut = data.tokensOut ?? 0;
        const blockCost = computeCostUsd(tokensIn, tokensOut, effectiveRate);
        const inconsistentTerms = findInconsistentGlossaryTerms(
          blk.sourceParagraphs,
          data.translatedParagraphs,
          matchingTerms
        );
        const now = new Date().toISOString();

        const updatedBlock: TranslationBlock = {
          ...blk,
          translatedParagraphs: data.translatedParagraphs,
          status: 'completed',
          warning: Boolean(data.warning),
          inconsistentTerms:
            inconsistentTerms.length > 0 ? inconsistentTerms : undefined,
          tokensIn,
          tokensOut,
          costUsd: blockCost,
          updatedAt: now,
        };

        workingBlocks = workingBlocks.map((item, idx) =>
          idx === i ? updatedBlock : item
        );
        await repo.saveTranslationBlock(updatedBlock);

        const completedCount = workingBlocks.filter(
          (b) => b.status === 'completed'
        ).length;

        workingJob = {
          ...workingJob,
          modelId: data.usedModelId || currentRunModelId,
          fallbackTriggered: Boolean(
            workingJob.fallbackTriggered || data.fallbackTriggered
          ),
          fallbackReason: data.fallbackReason || workingJob.fallbackReason,
          completedBlocks: completedCount,
          totalTokensIn: workingJob.totalTokensIn + tokensIn,
          totalTokensOut: workingJob.totalTokensOut + tokensOut,
          actualCostUsd: Number((workingJob.actualCostUsd + blockCost).toFixed(6)),
          updatedAt: now,
        };
        await repo.saveTranslationJob(workingJob);

        // Check if this section just completed all its parts
        const secBlocks = workingBlocks.filter((b) => b.sectionId === blk.sectionId);
        const sectionDone = secBlocks.every((b) => b.status === 'completed');
        if (sectionDone && sectionObj) {
          await repo.updateSection({
            ...sectionObj,
            isTranslated: true,
            skipTranslation: false,
          });
          await saveVersionSnapshot(
            sectionObj,
            secBlocks,
            workingJob,
            'Traducción automática por capítulo'
          );
          setDraftsBySection((prev) => {
            if (!(sectionObj.id in prev)) return prev;
            const next = { ...prev };
            delete next[sectionObj.id];
            return next;
          });
        }

        await onUpdated();
      }

      const doneAt = new Date().toISOString();
      workingJob = {
        ...workingJob,
        status: 'completed',
        completedAt: doneAt,
        updatedAt: doneAt,
      };
      await repo.saveTranslationJob(workingJob);
      const allSectionsResolved =
        orderedSections.length === 0 ||
        orderedSections.every((s) => {
          if (s.skipTranslation) return true;
          const sb = workingBlocks.filter((b) => b.sectionId === s.id);
          return sb.length > 0 && sb.every((b) => b.status === 'completed');
        });
      await repo.saveDocument({
        ...docRecord,
        targetLanguage,
        status: allSectionsResolved ? 'completed' : 'translating',
        updatedAt: doneAt,
      });
      await repo.addActivity({
        id: generateId(),
        action: 'translate',
        entityType: 'document',
        entityId: docRecord.id,
        title: `Traducción completada: ${docRecord.title}`,
        detail: `${workingJob.completedBlocks} capítulos/piezas al ${workingJob.targetLanguage}`,
        costUsd: workingJob.actualCostUsd,
        createdAt: doneAt,
      });

      await onUpdated();
      notify({
        tone: 'success',
        title: 'Traducción completada',
        description: `Costo acumulado: ${formatUsd(workingJob.actualCostUsd)}.`,
      });
    } catch (err) {
      const httpStatus = (err as { httpStatus?: number } | null)?.httpStatus;
      const entry = await recordAppError({
        module: 'Traducción',
        action: `Traducir "${docRecord.title}"`,
        error: err,
        requestedModelId: workingJob.requestedModelId ?? effectiveModelId,
        usedModelId: currentRunModelId,
        httpStatus,
      });
      notify({
        tone: 'error',
        title: `Traducción interrumpida (${entry.code})`,
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setRunning(false);
    }
  };

  const toggleChapterSelected = async (sec: DocumentSection) => {
    await getRepository().updateSection({
      ...sec,
      selectedForTranslation: !sec.selectedForTranslation,
    });
    await onUpdated();
  };

  const selectChaptersOnly = async () => {
    const repo = getRepository();
    const updated = sections.map((s) => ({
      ...s,
      selectedForTranslation: s.skipTranslation
        ? false
        : s.type === 'capitulo' || s.type === 'anexo' || s.type === 'otro',
    }));
    await repo.saveSections(updated);
    await onUpdated();
  };

  const selectAllChapters = async (selected: boolean) => {
    const repo = getRepository();
    const updated = sections.map((s) => ({
      ...s,
      selectedForTranslation: selected && !s.skipTranslation,
    }));
    await repo.saveSections(updated);
    await onUpdated();
  };

  const handleToggleSkipTranslation = async (sec: DocumentSection) => {
    if (running) return;
    const repo = getRepository();
    const nextSkip = !sec.skipTranslation;
    const updatedSec: DocumentSection = {
      ...sec,
      skipTranslation: nextSkip,
      selectedForTranslation: nextSkip ? false : sec.selectedForTranslation,
    };
    await repo.updateSection(updatedSec);

    const updatedSectionsList = orderedSections.map((s) =>
      s.id === sec.id ? updatedSec : s
    );
    const allResolved =
      updatedSectionsList.length > 0 &&
      updatedSectionsList.every((s) => {
        if (s.skipTranslation) return true;
        const sb = blocks.filter((b) => b.sectionId === s.id);
        return sb.length > 0 && sb.every((b) => b.status === 'completed');
      });
    const hasAnyCompletedBlock = blocks.some((b) => b.status === 'completed');
    const nextDocStatus = allResolved
      ? 'completed'
      : hasAnyCompletedBlock
      ? 'translating'
      : 'analyzed';

    await repo.saveDocument({
      ...docRecord,
      status: nextDocStatus,
      updatedAt: new Date().toISOString(),
    });
    await onUpdated();

    notify({
      tone: nextSkip ? 'info' : 'success',
      title: nextSkip ? 'Marcado como No traducir' : 'Pieza restaurada a Pendiente',
      description: nextSkip
        ? `"${sec.title}" cuenta como terminado y ya está disponible en Exportar.`
        : `"${sec.title}" volvió a Pendiente por si deseas traducirlo.`,
    });
  };

  const handleTranslateSingleChapter = async (sec: DocumentSection) => {
    if (!activeProvider || !effectiveModelId) {
      notify({ tone: 'error', title: 'Configura un proveedor activo primero.' });
      return;
    }

    const rawText = getFullSectionText(docRecord.pages, sec, orderedSections);
    const paragraphs = splitIntoParagraphs(rawText);
    const grouped = groupParagraphsIntoBlocks(paragraphs, 12000);
    if (grouped.length === 0) {
      notify({
        tone: 'warning',
        title: `La pieza "${sec.title}" no contiene párrafos traducibles.`,
        description:
          'Si es portada, contraportada o una sección con solo gráficos, pulsa «No traducir» para completarla y pasarla a Exportar.',
      });
      return;
    }

    setTranslatingSectionId(sec.id);
    try {
      const repo = getRepository();
      const now = new Date().toISOString();
      const jobId = activeJob?.id ?? generateId();

      const preservedOtherBlocks = blocks
        .filter((b) => b.sectionId !== sec.id)
        .sort((a, b) => a.blockIndex - b.blockIndex);

      const chapterPendingBlocks: TranslationBlock[] = grouped.map((grp, idx) => ({
        id: generateId(),
        jobId,
        documentId: docRecord.id,
        sectionId: sec.id,
        blockIndex: idx,
        sourceParagraphs: grp,
        translatedParagraphs: grp.map(() => ''),
        status: 'pending',
        tokensIn: 0,
        tokensOut: 0,
        costUsd: 0,
        updatedAt: now,
      }));

      const combinedBlocks = [...preservedOtherBlocks, ...chapterPendingBlocks].map(
        (b, idx) => ({ ...b, jobId, blockIndex: idx })
      );

      const completedCount = combinedBlocks.filter(
        (b) => b.status === 'completed'
      ).length;

      const jobRecord: TranslationJob = {
        id: jobId,
        documentId: docRecord.id,
        targetLanguage,
        providerId: activeProvider.id,
        modelId: effectiveModelId,
        requestedModelId: activeJob?.requestedModelId ?? effectiveModelId,
        fallbackTriggered: activeJob?.fallbackTriggered,
        fallbackReason: activeJob?.fallbackReason,
        glossaryId: selectedGlossaryId || undefined,
        maxCostUsd: Math.max(0, Number(maxCostUsd) || 0),
        status: 'idle',
        totalBlocks: combinedBlocks.length,
        completedBlocks: completedCount,
        totalTokensIn: activeJob?.totalTokensIn ?? 0,
        totalTokensOut: activeJob?.totalTokensOut ?? 0,
        actualCostUsd: activeJob?.actualCostUsd ?? 0,
        estimatedCostUsd: estimate.estimatedCostUsd,
        startedAt: activeJob?.startedAt ?? now,
        updatedAt: now,
      };

      if (!sec.selectedForTranslation || sec.isTranslated || sec.skipTranslation) {
        await repo.updateSection({
          ...sec,
          selectedForTranslation: true,
          isTranslated: false,
          skipTranslation: false,
        });
      }

      await repo.deleteTranslationDataByDocument(docRecord.id);
      await repo.saveTranslationJob(jobRecord);
      await repo.saveTranslationBlocks(combinedBlocks);
      await onUpdated();
      await executeJobBlocks(jobRecord, combinedBlocks);
    } finally {
      setTranslatingSectionId(null);
    }
  };

  const handleStartByPages = async () => {
    if (!activeProvider || !effectiveModelId) {
      notify({ tone: 'error', title: 'Configura un proveedor activo primero.' });
      return;
    }

    const startP = Math.max(1, Math.min(docRecord.pageCount, pageFrom));
    const endP = Math.max(startP, Math.min(docRecord.pageCount, pageTo));
    const targetPages = cleanStoredDocumentPages(docRecord.pages).filter(
      (p) => p.pageNumber >= startP && p.pageNumber <= endP
    );

    const repo = getRepository();
    const now = new Date().toISOString();

    let workingSections = [...sections];
    if (workingSections.length === 0) {
      const pageSections: DocumentSection[] = targetPages.map((p, idx) => {
        const words = p.text ? p.text.split(/\s+/).filter(Boolean).length : 0;
        return {
          id: generateId(),
          documentId: docRecord.id,
          order: idx + 1,
          title: `Página ${p.pageNumber}`,
          startPage: p.pageNumber,
          endPage: p.pageNumber,
          level: 1,
          type: 'otro',
          selectedForTranslation: true,
          isTranslated: false,
          wordCount: words,
        };
      });
      await repo.saveSections(pageSections);
      workingSections = pageSections;
    }

    await repo.deleteTranslationDataByDocument(docRecord.id);
    setDraftsBySection({});

    const jobId = generateId();
    const pendingBlocks: TranslationBlock[] = [];
    let globalIndex = 0;

    const preparedPages: Array<{
      page: DocumentPage;
      matchingSection: DocumentSection;
      paragraphs: string[];
    }> = [];

    for (const page of targetPages) {
      const matchingSection =
        workingSections.find(
          (s) =>
            page.pageNumber >= s.startPage && page.pageNumber <= s.endPage
        ) ?? workingSections[0];
      if (!matchingSection) continue;
      const cleanedPageText = cleanPageArtifactsFromText(page.text);
      const paragraphs = splitIntoParagraphs(cleanedPageText);
      if (paragraphs.length === 0) continue;

      if (preparedPages.length > 0) {
        const prevEntry = preparedPages[preparedPages.length - 1];
        const prevLast = prevEntry.paragraphs[prevEntry.paragraphs.length - 1];
        if (
          prevEntry.page.pageNumber + 1 === page.pageNumber &&
          shouldMergeCrossPageParagraphs(prevLast, paragraphs[0])
        ) {
          prevEntry.paragraphs[prevEntry.paragraphs.length - 1] =
            mergeCrossPageParagraphPair(prevLast, paragraphs[0]);
          paragraphs.shift();
        }
      }

      if (paragraphs.length > 0) {
        preparedPages.push({ page, matchingSection, paragraphs });
      }
    }

    for (const entry of preparedPages) {
      const grouped = groupParagraphsIntoBlocks(entry.paragraphs, 12000);
      for (const grp of grouped) {
        pendingBlocks.push({
          id: generateId(),
          jobId,
          documentId: docRecord.id,
          sectionId: entry.matchingSection.id,
          blockIndex: globalIndex,
          sourceParagraphs: grp,
          translatedParagraphs: grp.map(() => ''),
          status: 'pending',
          tokensIn: 0,
          tokensOut: 0,
          costUsd: 0,
          updatedAt: now,
        });
        globalIndex += 1;
      }
    }

    if (pendingBlocks.length === 0) {
      notify({
        tone: 'warning',
        title: 'Las páginas seleccionadas no contienen texto traducible.',
      });
      return;
    }

    const newJob: TranslationJob = {
      id: jobId,
      documentId: docRecord.id,
      targetLanguage,
      providerId: activeProvider.id,
      modelId: effectiveModelId,
      glossaryId: selectedGlossaryId || undefined,
      maxCostUsd: Math.max(0, Number(maxCostUsd) || 0),
      status: 'idle',
      totalBlocks: pendingBlocks.length,
      completedBlocks: 0,
      totalTokensIn: 0,
      totalTokensOut: 0,
      actualCostUsd: 0,
      estimatedCostUsd: estimate.estimatedCostUsd,
      startedAt: now,
      updatedAt: now,
    };

    await repo.saveTranslationJob(newJob);
    await repo.saveTranslationBlocks(pendingBlocks);
    await onUpdated();
    await executeJobBlocks(newJob, pendingBlocks);
  };

  const handleStartFresh = async () => {
    setConfirmRestartOpen(false);
    if (translationMode === 'pages') {
      await handleStartByPages();
      return;
    }

    if (!activeProvider || !effectiveModelId) {
      notify({ tone: 'error', title: 'Configura un proveedor activo primero.' });
      return;
    }

    const selectedSections = orderedSections.filter(
      (s) => s.selectedForTranslation && !s.skipTranslation
    );
    if (selectedSections.length === 0) {
      notify({
        tone: 'warning',
        title: 'Selecciona al menos un capítulo para traducir.',
      });
      return;
    }

    const repo = getRepository();
    await repo.deleteTranslationDataByDocument(docRecord.id);
    setDraftsBySection({});

    const jobId = generateId();
    const now = new Date().toISOString();
    const pendingBlocks: TranslationBlock[] = [];
    let globalIndex = 0;

    for (const sec of selectedSections) {
      const rawText = getFullSectionText(docRecord.pages, sec, orderedSections);
      const paragraphs = splitIntoParagraphs(rawText);
      const grouped = groupParagraphsIntoBlocks(paragraphs, 12000);
      for (const grp of grouped) {
        pendingBlocks.push({
          id: generateId(),
          jobId,
          documentId: docRecord.id,
          sectionId: sec.id,
          blockIndex: globalIndex,
          sourceParagraphs: grp,
          translatedParagraphs: grp.map(() => ''),
          status: 'pending',
          tokensIn: 0,
          tokensOut: 0,
          costUsd: 0,
          updatedAt: now,
        });
        globalIndex += 1;
      }
      if (sec.isTranslated) {
        await repo.updateSection({ ...sec, isTranslated: false });
      }
    }

    if (pendingBlocks.length === 0) {
      notify({
        tone: 'warning',
        title: 'Los capítulos seleccionados no contienen párrafos traducibles.',
      });
      return;
    }

    const newJob: TranslationJob = {
      id: jobId,
      documentId: docRecord.id,
      targetLanguage,
      providerId: activeProvider.id,
      modelId: effectiveModelId,
      glossaryId: selectedGlossaryId || undefined,
      maxCostUsd: Math.max(0, Number(maxCostUsd) || 0),
      status: 'idle',
      totalBlocks: pendingBlocks.length,
      completedBlocks: 0,
      totalTokensIn: 0,
      totalTokensOut: 0,
      actualCostUsd: 0,
      estimatedCostUsd: estimate.estimatedCostUsd,
      startedAt: now,
      updatedAt: now,
    };

    await repo.saveTranslationJob(newJob);
    await repo.saveTranslationBlocks(pendingBlocks);
    await onUpdated();
    await executeJobBlocks(newJob, pendingBlocks);
  };

  const handleResume = async () => {
    if (!activeJob) return;
    await executeJobBlocks(activeJob, blocks);
  };

  const handleRequestPause = () => {
    stopRequestedRef.current = true;
    notify({
      tone: 'info',
      title: 'Deteniendo al terminar el capítulo actual...',
    });
  };

  const toggleViewSection = (sectionId: string) => {
    setExpandedSectionIds((prev) => {
      const next = new Set(prev);
      if (next.has(sectionId)) {
        next.delete(sectionId);
      } else {
        next.add(sectionId);
      }
      return next;
    });
    setSelectionPopup((curr) => (curr?.sectionId === sectionId ? null : curr));
  };

  const toggleEditSection = (sectionId: string) => {
    setSelectionPopup(null);
    setEditingSectionIds((prev) => {
      const next = new Set(prev);
      if (next.has(sectionId)) {
        next.delete(sectionId);
      } else {
        next.add(sectionId);
      }
      return next;
    });
  };

  const handleTextSelectionMouseUp = (sectionId: string) => {
    if (deleteSelectionConfirm) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;

    const range = sel.getRangeAt(0);
    const rawSelection = sel.toString();
    const selectedText = rawSelection.trim();
    if (!selectedText) return;

    const resolveParaElement = (node: Node | null): HTMLElement | null => {
      if (!node) return null;
      const el =
        node.nodeType === Node.TEXT_NODE
          ? node.parentElement
          : (node as HTMLElement);
      return el?.closest<HTMLElement>('[data-para-index]') ?? null;
    };

    const startPara = resolveParaElement(range.startContainer);
    let endPara = resolveParaElement(range.endContainer);

    if (
      startPara &&
      (!endPara || (endPara !== startPara && range.endOffset === 0))
    ) {
      if (
        (endPara && endPara !== startPara && range.endOffset === 0) ||
        (!endPara &&
          range.endContainer.nodeType === Node.ELEMENT_NODE &&
          (range.endContainer as HTMLElement).contains(startPara))
      ) {
        endPara = startPara;
      }
    }

    if (!startPara || startPara !== endPara) return;

    const paraSectionId = startPara.getAttribute('data-section-id');
    if (paraSectionId && paraSectionId !== sectionId) return;

    const paraIdxAttr = startPara.getAttribute('data-para-index');
    if (paraIdxAttr === null) return;
    const paraIndex = Number(paraIdxAttr);
    if (!Number.isInteger(paraIndex) || paraIndex < 0) return;

    let visibleOffset = 0;
    try {
      const preRange = document.createRange();
      preRange.selectNodeContents(startPara);
      preRange.setEnd(range.startContainer, range.startOffset);
      const leadWhitespace = rawSelection.length - rawSelection.trimStart().length;
      visibleOffset = Math.max(0, preRange.toString().length + leadWhitespace);
    } catch {
      visibleOffset = 0;
    }

    const rect = range.getBoundingClientRect();
    const isLongSelection = selectedText.length > 100 || selectedText.includes('\n');
    const popupWidth = isLongSelection ? 460 : 340;
    const popupHeight = isLongSelection ? 260 : 190;
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const top =
      spaceBelow >= popupHeight || rect.top < popupHeight + 16
        ? Math.min(
            window.innerHeight - popupHeight - 12,
            Math.max(12, rect.bottom + 8)
          )
        : Math.max(12, rect.top - popupHeight - 8);
    const left = Math.min(
      window.innerWidth - popupWidth - 12,
      Math.max(12, rect.left)
    );

    popupOpenSeqRef.current += 1;
    setSelectionPopup({
      openSeq: popupOpenSeqRef.current,
      sectionId,
      paraIndex,
      visibleOffset,
      selectedText,
      draftText: selectedText,
      initialIsWide: isLongSelection,
      top,
      left,
    });
  };

  const handleApplySelectionCorrection = async () => {
    if (!selectionPopup || applyingCorrection) return;
    const cleanReplacement = selectionPopup.draftText.trim();
    if (!cleanReplacement) {
      notify({
        tone: 'warning',
        title: 'No puedes dejar la selección vacía.',
        description: 'Escribe el texto corregido o pulsa Cancelar.',
      });
      correctionTextareaRef.current?.focus();
      return;
    }

    const secBlocks = blocks
      .filter((b) => b.sectionId === selectionPopup.sectionId)
      .sort((a, b) => a.blockIndex - b.blockIndex);
    const pointers = getSectionParagraphPointers(secBlocks);
    const target = pointers[selectionPopup.paraIndex];
    if (!target) {
      notify({
        tone: 'warning',
        title: 'No se encontró el párrafo a corregir.',
        description: 'Usa "Editar texto" para modificarlo manualmente.',
      });
      return;
    }

    const originalParagraph =
      target.block.translatedParagraphs[target.paraIndexInBlock] ?? '';
    const updatedParagraph = replaceSelectedTextInParagraph(
      originalParagraph,
      selectionPopup.selectedText,
      cleanReplacement,
      {
        showOriginalTerms,
        preferredVisibleOffset: selectionPopup.visibleOffset,
      }
    );

    if (updatedParagraph === null) {
      notify({
        tone: 'warning',
        title: 'No se pudo localizar la selección exacta en el párrafo.',
        description: 'Puedes usar "Editar texto" para modificarlo manualmente.',
      });
      return;
    }

    setApplyingCorrection(true);
    try {
      const nextParagraphs = [...target.block.translatedParagraphs];
      nextParagraphs[target.paraIndexInBlock] = updatedParagraph;

      const matchingTerms = findMatchingGlossaryTermsForText(
        target.block.sourceParagraphs.join('\n\n'),
        glossaryTerms
      );
      const inconsistentTerms = findInconsistentGlossaryTerms(
        target.block.sourceParagraphs,
        nextParagraphs,
        matchingTerms
      );

      await getRepository().saveTranslationBlock({
        ...target.block,
        translatedParagraphs: nextParagraphs,
        inconsistentTerms:
          inconsistentTerms.length > 0 ? inconsistentTerms : undefined,
        updatedAt: new Date().toISOString(),
      });

      setDraftsBySection((prev) => {
        if (!(selectionPopup.sectionId in prev)) return prev;
        const next = { ...prev };
        delete next[selectionPopup.sectionId];
        return next;
      });
      window.getSelection()?.removeAllRanges();
      setSelectionPopup(null);
      await onUpdated();
      notify({ tone: 'success', title: 'Corrección aplicada' });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo guardar la corrección',
        description:
          err instanceof Error ? err.message : 'Error al escribir en la base local.',
      });
    } finally {
      setApplyingCorrection(false);
    }
  };

  const handleRequestDeleteSelection = () => {
    if (!selectionPopup || applyingCorrection) return;
    const secBlocks = blocks
      .filter((b) => b.sectionId === selectionPopup.sectionId)
      .sort((a, b) => a.blockIndex - b.blockIndex);
    const pointers = getSectionParagraphPointers(secBlocks);
    const target = pointers[selectionPopup.paraIndex];
    if (!target) {
      notify({
        tone: 'warning',
        title: 'No se encontró el párrafo a eliminar.',
        description: 'Usa "Editar texto" para modificarlo manualmente.',
      });
      return;
    }

    const originalParagraph =
      target.block.translatedParagraphs[target.paraIndexInBlock] ?? '';
    const scope = detectSelectionRemovalScope(
      originalParagraph,
      selectionPopup.selectedText,
      {
        showOriginalTerms,
        preferredVisibleOffset: selectionPopup.visibleOffset,
      }
    );

    if (!scope) {
      notify({
        tone: 'warning',
        title: 'No se pudo localizar la selección exacta en el párrafo.',
        description: 'Puedes usar "Editar texto" para eliminarla manualmente.',
      });
      return;
    }

    setDeleteSelectionConfirm({ popup: selectionPopup, scope });
  };

  const handleConfirmDeleteSelection = async () => {
    if (!deleteSelectionConfirm || applyingCorrection) return;
    const { popup } = deleteSelectionConfirm;

    const secBlocks = blocks
      .filter((b) => b.sectionId === popup.sectionId)
      .sort((a, b) => a.blockIndex - b.blockIndex);
    const pointers = getSectionParagraphPointers(secBlocks);
    const target = pointers[popup.paraIndex];
    if (!target) {
      setDeleteSelectionConfirm(null);
      notify({
        tone: 'warning',
        title: 'No se encontró el párrafo a eliminar.',
        description: 'Usa "Editar texto" para modificarlo manualmente.',
      });
      return;
    }

    const originalParagraph =
      target.block.translatedParagraphs[target.paraIndexInBlock] ?? '';
    const removal = removeSelectedTextFromParagraph(
      originalParagraph,
      popup.selectedText,
      {
        showOriginalTerms,
        preferredVisibleOffset: popup.visibleOffset,
      }
    );

    if (!removal) {
      setDeleteSelectionConfirm(null);
      notify({
        tone: 'warning',
        title: 'No se pudo localizar la selección exacta en el párrafo.',
        description: 'Puedes usar "Editar texto" para eliminarla manualmente.',
      });
      return;
    }

    setApplyingCorrection(true);
    try {
      let nextTranslated: string[];
      let nextSource: string[];

      if (removal.removeEntireParagraph) {
        nextTranslated = target.block.translatedParagraphs.filter(
          (_, idx) => idx !== target.paraIndexInBlock
        );
        nextSource =
          nextTranslated.length === 0
            ? []
            : target.block.sourceParagraphs.length > target.paraIndexInBlock
            ? target.block.sourceParagraphs.filter(
                (_, idx) => idx !== target.paraIndexInBlock
              )
            : [...target.block.sourceParagraphs];
      } else {
        nextTranslated = [...target.block.translatedParagraphs];
        nextTranslated[target.paraIndexInBlock] = removal.updatedParagraph;
        nextSource = target.block.sourceParagraphs;
      }

      const matchingTerms = findMatchingGlossaryTermsForText(
        nextSource.join('\n\n'),
        glossaryTerms
      );
      const inconsistentTerms = findInconsistentGlossaryTerms(
        nextSource,
        nextTranslated,
        matchingTerms
      );

      await getRepository().saveTranslationBlock({
        ...target.block,
        sourceParagraphs: nextSource,
        translatedParagraphs: nextTranslated,
        inconsistentTerms:
          inconsistentTerms.length > 0 ? inconsistentTerms : undefined,
        updatedAt: new Date().toISOString(),
      });

      setDraftsBySection((prev) => {
        if (!(popup.sectionId in prev)) return prev;
        const next = { ...prev };
        delete next[popup.sectionId];
        return next;
      });
      window.getSelection()?.removeAllRanges();
      setDeleteSelectionConfirm(null);
      setSelectionPopup(null);
      await onUpdated();

      const deletedTitle =
        removal.scope === 'paragraph'
          ? 'Párrafo eliminado'
          : removal.scope === 'line'
          ? 'Línea eliminada'
          : 'Selección eliminada';
      notify({ tone: 'success', title: deletedTitle });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo eliminar la selección',
        description:
          err instanceof Error ? err.message : 'Error al escribir en la base local.',
      });
    } finally {
      setApplyingCorrection(false);
    }
  };

  const handleCopySection = async (sectionId: string, text: string) => {
    const outputText = applyOriginalTermParens(text, showOriginalTerms).trim();
    if (!outputText) return;
    try {
      await navigator.clipboard.writeText(outputText);
      setCopiedSectionId(sectionId);
      setTimeout(() => {
        setCopiedSectionId((curr) => (curr === sectionId ? null : curr));
      }, 2000);
      notify({ tone: 'success', title: 'Traducción copiada al portapapeles' });
    } catch {
      notify({ tone: 'error', title: 'No se pudo copiar al portapapeles' });
    }
  };

  const handleDeleteSectionTranslation = async (sec: DocumentSection) => {
    if (running) return;
    const repo = getRepository();
    const now = new Date().toISOString();
    const remainingBlocks = blocks
      .filter((b) => b.sectionId !== sec.id)
      .sort((a, b) => a.blockIndex - b.blockIndex)
      .map((b, idx) => ({ ...b, blockIndex: idx }));

    await repo.deleteTranslationDataByDocument(docRecord.id);

    if (remainingBlocks.length > 0 && activeJob) {
      const completedCount = remainingBlocks.filter(
        (b) => b.status === 'completed'
      ).length;
      const nextStatus: TranslationJobStatus =
        completedCount === remainingBlocks.length ? 'completed' : 'idle';
      await repo.saveTranslationJob({
        ...activeJob,
        status: nextStatus,
        totalBlocks: remainingBlocks.length,
        completedBlocks: completedCount,
        updatedAt: now,
      });
      await repo.saveTranslationBlocks(remainingBlocks);
    } else {
      await repo.saveDocument({
        ...docRecord,
        status: sections.length > 0 ? 'analyzed' : 'uploaded',
        updatedAt: now,
      });
    }

    await repo.updateSection({ ...sec, isTranslated: false });

    setExpandedSectionIds((prev) => {
      if (!prev.has(sec.id)) return prev;
      const next = new Set(prev);
      next.delete(sec.id);
      return next;
    });
    setEditingSectionIds((prev) => {
      if (!prev.has(sec.id)) return prev;
      const next = new Set(prev);
      next.delete(sec.id);
      return next;
    });
    setDraftsBySection((prev) => {
      if (!(sec.id in prev)) return prev;
      const next = { ...prev };
      delete next[sec.id];
      return next;
    });
    setSelectionPopup((curr) => (curr?.sectionId === sec.id ? null : curr));

    await onUpdated();
    notify({
      tone: 'info',
      title: 'Traducción eliminada',
      description: `"${sec.title}" volvió a Pendiente sin alterar los capítulos.`,
    });
  };

  const handleReextractPdfFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setReextractingPdf(true);
    try {
      const parsed = await readDocumentFile(file);
      const repo = getRepository();
      await repo.saveDocument({
        ...docRecord,
        pages: parsed.pages,
        pageCount: parsed.pageCount,
        coverDataUrl: parsed.coverDataUrl ?? docRecord.coverDataUrl,
        updatedAt: new Date().toISOString(),
      });
      await onUpdated();
      notify({
        tone: 'success',
        title: 'Formato e imágenes actualizados',
        description:
          'Se reextrajeron negritas, cursivas y marcadores [Imagen N]. Pulsa Traducir o Retraducir para aplicarlos.',
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo reextraer el PDF',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setReextractingPdf(false);
    }
  };

  const discardSectionDraft = (sectionId: string) => {
    setDraftsBySection((prev) => {
      const next = { ...prev };
      delete next[sectionId];
      return next;
    });
  };

  const handleSaveSectionText = async (
    sec: DocumentSection,
    secBlocks: TranslationBlock[]
  ) => {
    const draft = draftsBySection[sec.id];
    if (draft === undefined || secBlocks.length === 0) return;

    setSavingSectionId(sec.id);
    try {
      const repo = getRepository();
      const sorted = secBlocks.slice().sort((a, b) => a.blockIndex - b.blockIndex);
      const editedParagraphs = splitIntoParagraphs(draft);
      const now = new Date().toISOString();

      if (sorted.length === 1) {
        const blk = sorted[0];
        const matchingTerms = findMatchingGlossaryTermsForText(
          blk.sourceParagraphs.join('\n\n'),
          glossaryTerms
        );
        const inconsistentTerms = findInconsistentGlossaryTerms(
          blk.sourceParagraphs,
          editedParagraphs,
          matchingTerms
        );
        await repo.saveTranslationBlock({
          ...blk,
          translatedParagraphs: editedParagraphs,
          inconsistentTerms:
            inconsistentTerms.length > 0 ? inconsistentTerms : undefined,
          updatedAt: now,
        });
      } else {
        let cursor = 0;
        for (let idx = 0; idx < sorted.length; idx += 1) {
          const blk = sorted[idx];
          const isLast = idx === sorted.length - 1;
          const slice = isLast
            ? editedParagraphs.slice(cursor)
            : editedParagraphs.slice(cursor, cursor + blk.sourceParagraphs.length);
          cursor += blk.sourceParagraphs.length;

          const matchingTerms = findMatchingGlossaryTermsForText(
            blk.sourceParagraphs.join('\n\n'),
            glossaryTerms
          );
          const inconsistentTerms = findInconsistentGlossaryTerms(
            blk.sourceParagraphs,
            slice,
            matchingTerms
          );
          await repo.saveTranslationBlock({
            ...blk,
            translatedParagraphs: slice,
            inconsistentTerms:
              inconsistentTerms.length > 0 ? inconsistentTerms : undefined,
            updatedAt: now,
          });
        }
      }

      discardSectionDraft(sec.id);
      setEditingSectionIds((prev) => {
        if (!prev.has(sec.id)) return prev;
        const next = new Set(prev);
        next.delete(sec.id);
        return next;
      });
      await onUpdated();
      notify({ tone: 'success', title: 'Cambios guardados' });
    } finally {
      setSavingSectionId(null);
    }
  };

  const completedBlocksCount = blocks.filter((b) => b.status === 'completed').length;
  const hasPendingBlocks = blocks.some((b) => b.status !== 'completed');
  const jobMeta = activeJob ? JOB_STATUS_META[activeJob.status] : null;
  const translatedSectionIds = React.useMemo(() => {
    const ids = new Set<string>();
    for (const sec of orderedSections) {
      const sb = blocks.filter((b) => b.sectionId === sec.id);
      if (sb.length > 0 && sb.every((b) => b.status === 'completed')) {
        ids.add(sec.id);
      }
    }
    return ids;
  }, [orderedSections, blocks]);
  const skippedSectionIds = React.useMemo(
    () =>
      new Set(
        orderedSections
          .filter((s) => Boolean(s.skipTranslation) && !translatedSectionIds.has(s.id))
          .map((s) => s.id)
      ),
    [orderedSections, translatedSectionIds]
  );
  const resolvedSectionsCount =
    translatedSectionIds.size + skippedSectionIds.size;
  const totalSectionsCount = orderedSections.length;
  const sectionsProgressPct =
    totalSectionsCount > 0
      ? Math.round((resolvedSectionsCount / totalSectionsCount) * 100)
      : 0;
  const blockProgressPct =
    activeJob && activeJob.totalBlocks > 0
      ? Math.round((completedBlocksCount / activeJob.totalBlocks) * 100)
      : 0;
  const progressPct =
    translationMode === 'chapters' && totalSectionsCount > 0
      ? sectionsProgressPct
      : blockProgressPct;
  const pdfNeedsStyleRefresh = React.useMemo(() => {
    if (docRecord.fileType !== 'pdf') return false;
    const joined = docRecord.pages.map((p) => p.text).join('\n');
    return !/\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[Imagen\s+\d+/i.test(joined);
  }, [docRecord.fileType, docRecord.pages]);

  return (
    <div className="space-y-6">
      <input
        ref={reextractInputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={(e) => void handleReextractPdfFile(e)}
      />
      {pdfNeedsStyleRefresh && (
        <AlertBanner
          tone="info"
          title="Este PDF se cargó antes de la detección de negritas, cursivas e imágenes"
          action={
            <Button
              size="sm"
              variant="secondary"
              loading={reextractingPdf}
              disabled={running}
              onClick={() => reextractInputRef.current?.click()}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Reextraer PDF</span>
            </Button>
          }
        >
          Selecciona el mismo archivo PDF para actualizar sus negritas, cursivas y marcadores{' '}
          <code>[Imagen N]</code> sin perder tus capítulos ni secciones.
        </AlertBanner>
      )}
      {/* Configuration & Cost Estimator Card */}
      <Card>
        <CardHeader className="flex-wrap">
          <div>
            <h2 className="text-base font-medium text-[var(--text)]">
              Configuración de traducción por capítulos
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Traduce capítulo por capítulo según el índice del documento (o por rango de páginas opcional).
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex rounded-[6px] border border-[var(--border)] p-0.5 bg-[var(--surface-secondary)]">
              <button
                type="button"
                disabled={running}
                onClick={() => setTranslationMode('chapters')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] text-xs font-medium cursor-pointer disabled:opacity-50 ${
                  translationMode === 'chapters'
                    ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Por capítulos</span>
              </button>
              <button
                type="button"
                disabled={running}
                onClick={() => setTranslationMode('pages')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] text-xs font-medium cursor-pointer disabled:opacity-50 ${
                  translationMode === 'pages'
                    ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Por páginas (opcional)</span>
              </button>
            </div>
            {jobMeta && <StatusBadge tone={jobMeta.tone} label={jobMeta.label} />}
          </div>
        </CardHeader>
        <CardBody className="space-y-4">
          {!hasReadyAI && (
            <AlertBanner
              tone="warning"
              title="No hay proveedores ni modelos activos y verificados"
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
              Para ejecutar traducciones con IA, ve a Configuración &gt; Proveedores de IA,
              verifica la conexión con &laquo;Probar conexión&raquo; y activa al menos un proveedor
              y un modelo.
            </AlertBanner>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <FieldLabel htmlFor="tr-lang">Idioma destino</FieldLabel>
              <SelectInput
                id="tr-lang"
                value={targetLanguage}
                onChange={(e) => setTargetLanguage(e.target.value)}
                disabled={running}
              >
                {TARGET_LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </SelectInput>
            </div>
            <div>
              <FieldLabel htmlFor="tr-provider">Proveedor</FieldLabel>
              <SelectInput
                id="tr-provider"
                value={activeProvider?.id ?? ''}
                onChange={(e) => setSelectedProviderId(e.target.value as ProviderId)}
                disabled={running || textProviders.length === 0}
              >
                {textProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </SelectInput>
            </div>
            <div>
              <FieldLabel htmlFor="tr-model">Modelo</FieldLabel>
              <SelectInput
                id="tr-model"
                value={effectiveModelId}
                onChange={(e) => setSelectedModelId(e.target.value)}
                disabled={running || availableModels.length === 0}
              >
                {availableModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </SelectInput>
            </div>
            <div>
              <FieldLabel htmlFor="tr-glossary">Glosario (opcional)</FieldLabel>
              <SelectInput
                id="tr-glossary"
                value={selectedGlossaryId}
                onChange={(e) => setSelectedGlossaryId(e.target.value)}
                disabled={running}
              >
                <option value="">Sin glosario</option>
                {glossaries.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.sourceLanguage} → {g.targetLanguage})
                  </option>
                ))}
              </SelectInput>
            </div>
          </div>

          {translationMode === 'pages' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-3 rounded-[6px] bg-[var(--surface-secondary)] border border-[var(--border)]">
              <div>
                <FieldLabel htmlFor="tr-page-from">Desde página</FieldLabel>
                <TextInput
                  id="tr-page-from"
                  type="number"
                  min={1}
                  max={docRecord.pageCount}
                  value={pageFrom}
                  onChange={(e) => setPageFrom(Math.max(1, Number(e.target.value) || 1))}
                  disabled={running}
                  className="tabular-nums"
                />
              </div>
              <div>
                <FieldLabel htmlFor="tr-page-to">Hasta página (máx. {docRecord.pageCount})</FieldLabel>
                <TextInput
                  id="tr-page-to"
                  type="number"
                  min={1}
                  max={docRecord.pageCount}
                  value={pageTo}
                  onChange={(e) =>
                    setPageTo(Math.min(docRecord.pageCount, Math.max(1, Number(e.target.value) || 1)))
                  }
                  disabled={running}
                  className="tabular-nums"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 pt-2 border-t border-[var(--border)] items-end">
            <div>
              <FieldLabel htmlFor="tr-cap">Tope de costo (USD, 0 = sin límite)</FieldLabel>
              <TextInput
                id="tr-cap"
                type="number"
                step="0.25"
                min="0"
                value={maxCostUsd}
                onChange={(e) => setMaxCostUsd(e.target.value)}
                disabled={running}
                className="tabular-nums"
              />
            </div>

            <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-4 p-3 rounded-[6px] bg-[var(--surface-secondary)] border border-[var(--border)] text-xs">
              <div className="space-y-0.5 tabular-nums">
                <p className="text-[var(--text-muted)]">
                  {translationMode === 'chapters' ? (
                    <>
                      Capítulos seleccionados:{' '}
                      <strong className="text-[var(--text)]">
                        {estimate.selectedSectionsCount}
                      </strong>{' '}
                      · ~
                      {formatNumber(estimate.estimatedTokensIn + estimate.estimatedTokensOut)}{' '}
                      tokens
                    </>
                  ) : (
                    <>
                      Modo por páginas: rango{' '}
                      <strong className="text-[var(--text)]">
                        {pageFrom}–{Math.max(pageFrom, pageTo)}
                      </strong>{' '}
                      de {docRecord.pageCount} páginas
                    </>
                  )}
                </p>
                <p className="text-[var(--text-muted)]">
                  Costo estimado:{' '}
                  <strong className="text-[var(--text)] font-mono-code">
                    {formatUsd(estimate.estimatedCostUsd)}
                  </strong>
                  {activeJob && (
                    <>
                      {' · '}Gastado actual:{' '}
                      <strong className="text-[var(--text)] font-mono-code">
                        {formatUsd(activeJob.actualCostUsd)}
                      </strong>
                    </>
                  )}
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {running ? (
                  <Button variant="danger" onClick={handleRequestPause}>
                    <Pause className="w-4 h-4" />
                    <span>Pausar al terminar</span>
                  </Button>
                ) : (
                  <>
                    {activeJob && hasPendingBlocks && (
                      <Button variant="primary" onClick={handleResume} disabled={!hasReadyAI}>
                        <Play className="w-4 h-4" />
                        <span>
                          Reanudar ({completedBlocksCount}/{activeJob.totalBlocks})
                        </span>
                      </Button>
                    )}
                    <Button
                      variant={activeJob && hasPendingBlocks ? 'secondary' : 'primary'}
                      onClick={() => {
                        if (activeJob && blocks.length > 0) {
                          setConfirmRestartOpen(true);
                        } else {
                          void handleStartFresh();
                        }
                      }}
                      disabled={
                        !hasReadyAI ||
                        (translationMode === 'chapters' &&
                          estimate.selectedSectionsCount === 0)
                      }
                    >
                      {activeJob ? (
                        <>
                          <RotateCcw className="w-4 h-4" />
                          <span>
                            {translationMode === 'pages'
                              ? 'Traducir rango de páginas'
                              : 'Traducir capítulos seleccionados'}
                          </span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-4 h-4" />
                          <span>
                            {translationMode === 'pages'
                              ? 'Iniciar por páginas'
                              : 'Traducir por capítulos'}
                          </span>
                        </>
                      )}
                    </Button>
                    {(completedBlocksCount > 0 || skippedSectionIds.size > 0) && (
                      <Button variant="secondary" onClick={onGoToExport}>
                        Ir a Exportar
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>

          {(activeJob || (translationMode === 'chapters' && resolvedSectionsCount > 0)) && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)] tabular-nums flex-wrap gap-2">
                <span>
                  {translationMode === 'chapters' && totalSectionsCount > 0 ? (
                    <>
                      Avance total: {resolvedSectionsCount} de {totalSectionsCount} piezas (
                      {progressPct}%)
                      {skippedSectionIds.size > 0 && (
                        <>
                          {' · '}
                          {translatedSectionIds.size} traducidas ·{' '}
                          {skippedSectionIds.size} sin traducción
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      Progreso: {completedBlocksCount} de {activeJob?.totalBlocks ?? 0} ({progressPct}%)
                    </>
                  )}
                  {activeJob && (
                    <>
                      {' · '}Modelo usado:{' '}
                      <strong className="text-[var(--text)]">
                        {resolveModelLabel(providers, activeJob.providerId, activeJob.modelId)}
                      </strong>
                    </>
                  )}
                </span>
                {activeJob && (
                  <span>
                    Tokens: {formatNumber(activeJob.totalTokensIn)} entrada /{' '}
                    {formatNumber(activeJob.totalTokensOut)} salida
                  </span>
                )}
              </div>
              <div className="h-2 w-full rounded-full bg-[var(--surface-neutral-muted)] overflow-hidden">
                <div
                  className="h-full bg-[var(--primary)] transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              {activeJob && activeJob.fallbackTriggered && (
                <AlertBanner
                  tone="info"
                  title={`Traducción completada con ${resolveModelLabel(
                    providers,
                    activeJob.providerId,
                    activeJob.modelId
                  )}`}
                >
                  {activeJob.fallbackReason ||
                    `Se cambió automáticamente a ${resolveModelLabel(
                      providers,
                      activeJob.providerId,
                      activeJob.modelId
                    )} por disponibilidad del modelo elegido.`}
                </AlertBanner>
              )}
              {activeJob && activeJob.lastError && (
                <AlertBanner tone="error" title="Último error registrado">
                  {activeJob.lastError}
                </AlertBanner>
              )}
            </div>
          )}
        </CardBody>
      </Card>

      {/* Chapter-by-Chapter Table / Grid (Default Mode) */}
      {translationMode === 'chapters' && (
        <Card>
          <CardHeader className="flex-wrap">
            <div>
              <h3 className="text-base font-medium text-[var(--text)]">
                Capítulos del índice ({sections.length})
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Elige capítulos para traducir en lote o pulsa &laquo;Traducir&raquo; en
                uno individual sin perder los demás capítulos ya traducidos.
              </p>
            </div>
            {sections.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={running}
                  onClick={() => void selectChaptersOnly()}
                >
                  Solo capítulos y anexos
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={running}
                  onClick={() => void selectAllChapters(true)}
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  <span>Todos</span>
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={running}
                  onClick={() => void selectAllChapters(false)}
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Ninguno</span>
                </Button>
              </div>
            )}
          </CardHeader>
          <CardBody className="p-0">
            {sections.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <p className="text-sm text-[var(--text-muted)]">
                  {analysis
                    ? 'El índice está listo en 1. Análisis. Ve al final del Índice del libro y pulsa «Ir a Traducir por capítulos» para cargar los capítulos aquí.'
                    : 'Aún no hay capítulos cargados para este documento. Ejecuta «Analizar estructura» en 1. Análisis y luego pulsa «Ir a Traducir por capítulos».'}
                </p>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setTranslationMode('pages')}
                >
                  Cambiar a modo Por páginas
                </Button>
              </div>
            ) : (
              <div>
                {/* Options Strip: Original Term Parentheses Toggle */}
                <div className="flex items-center justify-between gap-3 px-4 py-2 border-b border-[var(--border)] bg-[var(--surface)] flex-wrap">
                  <label className="inline-flex items-center gap-2 text-xs text-[var(--text)] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={showOriginalTerms}
                      onChange={(e) => setShowOriginalTerms(e.target.checked)}
                      className="rounded border-[var(--border)] cursor-pointer"
                    />
                    <span>Mostrar paréntesis de significado (término en inglés)</span>
                  </label>
                </div>

                {/* Table Header Row: PIEZA | ESTADO | Actions */}
                <div className="hidden sm:grid sm:grid-cols-[minmax(0,1fr)_140px_auto] items-center gap-4 px-4 py-2.5 border-b border-[var(--border)] bg-[var(--surface-secondary)]/50 text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                  <div className="pl-7">PIEZA</div>
                  <div>ESTADO</div>
                  <div className="text-right min-w-[232px]" aria-hidden="true" />
                </div>

                <div className="divide-y divide-[var(--border)]">
                  {orderedSections.map((sec) => {
                    const secBlocks = blocks
                      .filter((b) => b.sectionId === sec.id)
                      .sort((a, b) => a.blockIndex - b.blockIndex);
                    const secCompletedCount = secBlocks.filter(
                      (b) => b.status === 'completed'
                    ).length;
                    const secDone =
                      secBlocks.length > 0 && secCompletedCount === secBlocks.length;
                    const isSkipped = Boolean(sec.skipTranslation) && !secDone;
                    const secParagraphPointers = secDone
                      ? getSectionParagraphPointers(secBlocks)
                      : [];
                    const secParagraphs = secParagraphPointers.map((p) => p.text);
                    const translatedText = secParagraphs.join('\n\n');
                    const isViewing = expandedSectionIds.has(sec.id);
                    const isEditingRaw = editingSectionIds.has(sec.id);
                    const isTranslatingThis = running && translatingSectionId === sec.id;
                    const metrics = sectionMetricsMap.get(sec.id) ?? {
                      pageSpan: Math.max(1, sec.endPage - sec.startPage + 1),
                      wordCount: sec.wordCount || 0,
                      charCount: 0,
                    };

                    const currentDraft = draftsBySection[sec.id] ?? translatedText;
                    const isDirty =
                      sec.id in draftsBySection &&
                      draftsBySection[sec.id] !== translatedText;

                    return (
                      <div key={sec.id} className="transition-colors">
                        <div className="px-4 py-3 grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_140px_auto] items-center gap-3 sm:gap-4 hover:bg-[var(--surface-secondary)]/50">
                          {/* PIEZA */}
                          <div className="flex items-start gap-3 min-w-0">
                            <input
                              type="checkbox"
                              checked={sec.selectedForTranslation && !isSkipped}
                              disabled={running || isSkipped}
                              title={
                                isSkipped
                                  ? 'Marcada como No traducir (pulsa Restaurar para incluir en lotes)'
                                  : undefined
                              }
                              onChange={() => void toggleChapterSelected(sec)}
                              aria-label={`Seleccionar capítulo ${sec.title}`}
                              className="mt-1 rounded border-[var(--border)] cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                            />
                            <div
                              className={cn(
                                'min-w-0 flex-1',
                                (sec.level ?? 1) === 2 && 'pl-3',
                                (sec.level ?? 1) === 3 && 'pl-6',
                                (sec.level ?? 1) === 4 && 'pl-9'
                              )}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  title={`Cabecera asignada en Análisis: H${sec.level ?? 1}`}
                                  className={cn(
                                    'inline-flex items-center px-1.5 py-0.5 text-[11px] font-mono-code font-semibold rounded-[4px] border shrink-0',
                                    (sec.level ?? 1) === 1
                                      ? 'border-[var(--primary)]/30 bg-[var(--active-bg)] text-[var(--active-text)]'
                                      : 'border-[var(--border)] bg-[var(--surface-secondary)] text-[var(--text-muted)]'
                                  )}
                                >
                                  H{sec.level ?? 1}
                                </span>
                                <p
                                  className={cn(
                                    'text-sm truncate text-[var(--text)]',
                                    (sec.level ?? 1) === 1 ? 'font-semibold' : 'font-medium'
                                  )}
                                >
                                  {sec.title}
                                </p>
                              </div>
                              <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                                {sec.type} · {metrics.pageSpan}{' '}
                                {metrics.pageSpan === 1 ? 'pág.' : 'págs.'} ·{' '}
                                {formatNumber(metrics.wordCount)} palabras ·{' '}
                                {formatNumber(metrics.charCount)} caracteres
                              </p>
                            </div>
                          </div>

                          {/* ESTADO */}
                          <div className="pl-7 sm:pl-0">
                            {secDone ? (
                              <span className="text-xs font-medium text-[var(--success-text)] whitespace-nowrap">
                                Traducida
                              </span>
                            ) : isSkipped ? (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--info-text)] whitespace-nowrap">
                                <Ban className="w-3.5 h-3.5 shrink-0" />
                                <span>Sin traducción</span>
                              </span>
                            ) : secCompletedCount > 0 ? (
                              <span className="text-xs font-medium text-[var(--warning-text)] tabular-nums whitespace-nowrap">
                                {secCompletedCount}/{secBlocks.length}
                              </span>
                            ) : (
                              <span className="text-xs text-[var(--text-muted)] whitespace-nowrap">
                                Pendiente
                              </span>
                            )}
                          </div>

                          {/* ACTIONS */}
                          <div className="flex items-center justify-end gap-2 shrink-0 min-w-[232px] flex-wrap sm:flex-nowrap">
                            {secDone ? (
                              <>
                                <Button
                                  size="sm"
                                  variant="primary"
                                  loading={isTranslatingThis}
                                  disabled={running || !hasReadyAI}
                                  onClick={() => void handleTranslateSingleChapter(sec)}
                                >
                                  <Sparkles className="w-3.5 h-3.5" />
                                  <span>Retraducir</span>
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  aria-expanded={isViewing}
                                  onClick={() => toggleViewSection(sec.id)}
                                  className={cn(
                                    isViewing &&
                                      'bg-[var(--active-bg)] text-[var(--active-text)] border-[var(--primary)]'
                                  )}
                                >
                                  <span>Ver</span>
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  className="w-9 px-0"
                                  onClick={() =>
                                    void handleCopySection(sec.id, currentDraft)
                                  }
                                  aria-label={`Copiar traducción de ${sec.title}`}
                                  title="Copiar traducción"
                                >
                                  {copiedSectionId === sec.id ? (
                                    <Check className="w-3.5 h-3.5 text-[var(--success-text)]" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="w-9 px-0 text-[var(--text-muted)] hover:text-[var(--danger)]"
                                  disabled={running}
                                  onClick={() =>
                                    void handleDeleteSectionTranslation(sec)
                                  }
                                  aria-label={`Eliminar traducción de ${sec.title}`}
                                  title="Eliminar traducción de este capítulo"
                                >
                                  <X className="w-4 h-4" />
                                </Button>
                              </>
                            ) : isSkipped ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={running}
                                onClick={() => void handleToggleSkipTranslation(sec)}
                                title="Restaurar pieza a Pendiente por si deseas traducirla"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Restaurar</span>
                              </Button>
                            ) : (
                              <>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={running}
                                  onClick={() => void handleToggleSkipTranslation(sec)}
                                  title="Marcar como No traducir (portada, gráficos, etc.) y pasar directo a Exportar"
                                >
                                  <Ban className="w-3.5 h-3.5" />
                                  <span>No traducir</span>
                                </Button>
                                <Button
                                  size="sm"
                                  variant="primary"
                                  loading={isTranslatingThis}
                                  disabled={running || !hasReadyAI}
                                  onClick={() => void handleTranslateSingleChapter(sec)}
                                >
                                  <Sparkles className="w-3.5 h-3.5" />
                                  <span>Traducir</span>
                                </Button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Inline "Ver" formatted reader directly below the row */}
                        {secDone && isViewing && (
                          <div className="px-4 pb-4 pt-1">
                            <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface)] shadow-xs">
                              <div className="flex items-center justify-end px-4 py-1.5 border-b border-[var(--border)] bg-[var(--surface-secondary)]/40">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2 text-[11px]"
                                  onClick={() => toggleEditSection(sec.id)}
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>{isEditingRaw ? 'Ver formateado' : 'Editar texto'}</span>
                                </Button>
                              </div>

                              <div className="max-h-[540px] overflow-y-auto px-6 py-5">
                                {isEditingRaw ? (
                                  <>
                                    <textarea
                                      aria-label={`Traducción de ${sec.title}`}
                                      rows={computeTextareaRows(currentDraft)}
                                      value={currentDraft}
                                      onChange={(e) =>
                                        setDraftsBySection((prev) => ({
                                          ...prev,
                                          [sec.id]: e.target.value,
                                        }))
                                      }
                                      className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-[14px] leading-[1.68] font-sans text-[var(--text)] focus:outline-none focus:border-[var(--primary)] resize-y"
                                    />
                                    {isDirty && (
                                      <div className="mt-2.5 flex items-center justify-end gap-2">
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          onClick={() => discardSectionDraft(sec.id)}
                                        >
                                          Descartar
                                        </Button>
                                        <Button
                                          size="sm"
                                          variant="primary"
                                          loading={savingSectionId === sec.id}
                                          onClick={() =>
                                            void handleSaveSectionText(sec, secBlocks)
                                          }
                                        >
                                          <Save className="w-3.5 h-3.5" />
                                          <span>Guardar cambios</span>
                                        </Button>
                                      </div>
                                    )}
                                  </>
                                ) : (
                                  <TranslatedTextRenderer
                                    paragraphs={secParagraphs.map((p) =>
                                      applyOriginalTermParens(p, showOriginalTerms)
                                    )}
                                    sectionId={sec.id}
                                    rootHeadingLevel={
                                      !sec.splitGroupId ? (sec.level ?? 1) : undefined
                                    }
                                    onMouseUp={() => handleTextSelectionMouseUp(sec.id)}
                                  />
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </CardBody>
        </Card>
      )}

      {/* Continuous Reader for optional Page-Range Mode */}
      {translationMode === 'pages' && blocks.length > 0 && (
        <div className="space-y-4">
          {orderedSections
            .filter((sec) => blocks.some((b) => b.sectionId === sec.id))
            .map((sec) => {
              const secBlocks = blocks
                .filter((b) => b.sectionId === sec.id)
                .sort((a, b) => a.blockIndex - b.blockIndex);
              const secDone =
                secBlocks.length > 0 &&
                secBlocks.every((b) => b.status === 'completed');
              const secParagraphs = getSectionParagraphPointers(secBlocks).map(
                (p) => p.text
              );
              const translatedText = secParagraphs.join('\n\n');
              const isEditingRaw = editingSectionIds.has(sec.id);
              const currentDraft = draftsBySection[sec.id] ?? translatedText;
              const isDirty =
                sec.id in draftsBySection &&
                draftsBySection[sec.id] !== translatedText;

              return (
                <Card key={sec.id}>
                  <CardHeader className="flex-wrap">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex items-center px-1.5 py-0.5 text-[11px] font-mono-code font-semibold rounded-[4px] border border-[var(--border)] bg-[var(--surface-secondary)] text-[var(--text-muted)] shrink-0">
                        H{sec.level ?? 1}
                      </span>
                      <h3 className="text-base font-medium text-[var(--text)]">
                        {sec.title}
                      </h3>
                      <span
                        className={cn(
                          'text-xs font-medium',
                          secDone
                            ? 'text-[var(--success-text)]'
                            : 'text-[var(--text-muted)]'
                        )}
                      >
                        {secDone ? 'Traducida' : 'Pendiente'}
                      </span>
                    </div>
                    {secDone && (
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => toggleEditSection(sec.id)}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>{isEditingRaw ? 'Ver formateado' : 'Editar texto'}</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          className="w-9 px-0"
                          onClick={() =>
                            void handleCopySection(sec.id, currentDraft)
                          }
                          aria-label={`Copiar traducción de ${sec.title}`}
                          title="Copiar traducción"
                        >
                          {copiedSectionId === sec.id ? (
                            <Check className="w-3.5 h-3.5 text-[var(--success-text)]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </Button>
                      </div>
                    )}
                  </CardHeader>
                  <CardBody>
                    {isEditingRaw || !secDone ? (
                      <>
                        <textarea
                          aria-label={`Traducción de ${sec.title}`}
                          rows={computeTextareaRows(currentDraft)}
                          value={currentDraft}
                          onChange={(e) =>
                            setDraftsBySection((prev) => ({
                              ...prev,
                              [sec.id]: e.target.value,
                            }))
                          }
                          placeholder="Pendiente de traducir..."
                          className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-5 py-4 text-[14px] leading-[1.68] font-sans text-[var(--text)] focus:outline-none focus:border-[var(--primary)] resize-y"
                        />
                        {isDirty && (
                          <div className="mt-2 flex items-center justify-end gap-2">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => discardSectionDraft(sec.id)}
                            >
                              Descartar
                            </Button>
                            <Button
                              size="sm"
                              variant="primary"
                              loading={savingSectionId === sec.id}
                              onClick={() =>
                                void handleSaveSectionText(sec, secBlocks)
                              }
                            >
                              <Save className="w-3.5 h-3.5" />
                              <span>Guardar cambios</span>
                            </Button>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface)] max-h-[540px] overflow-y-auto px-6 py-5">
                        <TranslatedTextRenderer
                          paragraphs={secParagraphs.map((p) =>
                            applyOriginalTermParens(p, showOriginalTerms)
                          )}
                          sectionId={sec.id}
                          onMouseUp={() => handleTextSelectionMouseUp(sec.id)}
                        />
                      </div>
                    )}
                  </CardBody>
                </Card>
              );
            })}
        </div>
      )}

      {/* Floating "Corregir selección" card/popup */}
      {selectionPopup && (
        <div
          key={selectionPopup.openSeq}
          role="dialog"
          aria-label="Corregir selección"
          style={{ top: selectionPopup.top, left: selectionPopup.left }}
          onMouseUp={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setSelectionPopup(null);
            }
          }}
          className={cn(
            'fixed z-50 max-w-[calc(100vw-2rem)] rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3.5 shadow-lg',
            selectionPopup.initialIsWide ? 'w-[460px]' : 'w-[340px]'
          )}
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-xs font-semibold text-[var(--text)]">
              Corregir selección
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleRequestDeleteSelection}
                disabled={applyingCorrection}
                aria-label="Eliminar todo el texto seleccionado"
                title="Eliminar toda la línea o párrafo seleccionado"
                className="inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 text-[11px] font-medium text-[var(--danger)] hover:bg-[var(--danger)]/10 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3 h-3" />
                <span>Eliminar todo</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectionPopup(null)}
                aria-label="Cerrar corrección"
                className="p-0.5 rounded-[4px] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-secondary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <TextArea
            ref={correctionTextareaRef}
            autoFocus
            rows={computeCorrectionRows(selectionPopup.draftText)}
            value={selectionPopup.draftText}
            onChange={(e) => {
              const nextVal = e.target.value;
              setSelectionPopup((curr) =>
                curr ? { ...curr, draftText: nextVal } : null
              );
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void handleApplySelectionCorrection();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setSelectionPopup(null);
              }
            }}
            aria-label="Texto corregido"
            className="text-[13.5px] leading-[1.55] font-sans resize-y min-h-[54px]"
          />
          {!selectionPopup.draftText.trim() && (
            <p className="mt-1.5 text-[11px] font-medium text-[var(--danger)]">
              El texto no puede quedar vacío. Escribe una corrección o pulsa Cancelar.
            </p>
          )}
          <div className="mt-2.5 flex items-center justify-end gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={applyingCorrection}
              onClick={() => setSelectionPopup(null)}
            >
              Cancelar
            </Button>
            <Button
              size="sm"
              variant="primary"
              loading={applyingCorrection}
              disabled={applyingCorrection || !selectionPopup.draftText.trim()}
              onClick={() => void handleApplySelectionCorrection()}
            >
              Corregir
            </Button>
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmRestartOpen}
        title="Iniciar nueva traducción"
        description="Ya existe una traducción activa para este documento. Iniciar una nueva traducción reemplazará las traducciones actuales del trabajo activo (las versiones guardadas previamente se conservan)."
        confirmLabel="Reiniciar y traducir"
        danger
        onConfirm={handleStartFresh}
        onCancel={() => setConfirmRestartOpen(false)}
      />

      <ConfirmModal
        open={Boolean(deleteSelectionConfirm)}
        title={
          deleteSelectionConfirm?.scope === 'paragraph'
            ? 'Eliminar párrafo'
            : deleteSelectionConfirm?.scope === 'line'
            ? 'Eliminar línea'
            : 'Eliminar selección'
        }
        description={(() => {
          if (!deleteSelectionConfirm) return '';
          const rawPreview = deleteSelectionConfirm.popup.selectedText
            .replace(/\s+/g, ' ')
            .trim();
          const preview =
            rawPreview.length > 120
              ? `${rawPreview.slice(0, 120)}...`
              : rawPreview;
          if (deleteSelectionConfirm.scope === 'paragraph') {
            return `¿Estás seguro de que quieres eliminar este párrafo ("${preview}")? Las líneas y párrafos de abajo se correrán hacia arriba para no dejar huecos.`;
          }
          if (deleteSelectionConfirm.scope === 'line') {
            return `¿Estás seguro de que quieres eliminar esta línea ("${preview}")? Las líneas de abajo se correrán hacia arriba para no dejar huecos.`;
          }
          return `¿Estás seguro de que quieres eliminar esta selección ("${preview}")? El texto siguiente se ajustará hacia arriba sin dejar espacios extra.`;
        })()}
        confirmLabel="Sí, eliminar"
        cancelLabel="Cancelar"
        danger
        loading={applyingCorrection}
        onConfirm={() => void handleConfirmDeleteSelection()}
        onCancel={() => {
          if (!applyingCorrection) setDeleteSelectionConfirm(null);
        }}
      />
    </div>
  );
}
