'use client';

import * as React from 'react';
import { AppLink } from '@/components/ui/AppLink';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  CheckSquare,
  FileText,
  GitCompare,
  Pause,
  Play,
  RotateCcw,
  Save,
  Sparkles,
  Square,
  Wand2,
} from 'lucide-react';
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
import { recordAppError } from '@/lib/errors/error-logger';
import { getRepository } from '@/lib/repositories';
import {
  computeCostUsd,
  estimateTranslationCost,
  findInconsistentGlossaryTerms,
  findMatchingGlossaryTermsForText,
  getFullSectionText,
  groupParagraphsIntoBlocks,
  splitIntoParagraphs,
} from '@/lib/translation/text-utils';
import type {
  AIProviderConfig,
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

interface CorrectionState {
  blockId: string;
  paragraphIndex: number;
  selectedFragment: string;
  sourceParagraph: string;
  draftTranslation: string;
}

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

export function TranslateTab({
  document: docRecord,
  sections,
  providers,
  glossaries,
  activeJob,
  blocks,
  onUpdated,
  onGoToExport,
}: {
  document: DocumentRecord;
  sections: DocumentSection[];
  providers: AIProviderConfig[];
  glossaries: Glossary[];
  activeJob: TranslationJob | null;
  blocks: TranslationBlock[];
  onUpdated: () => Promise<void>;
  onGoToExport: () => void;
}) {
  const { preferences, notify } = useApp();

  const textProviders = React.useMemo(
    () => providers.filter((p) => p.kind === 'text' && p.enabled),
    [providers]
  );

  const [targetLanguage, setTargetLanguage] = React.useState<string>(
    () =>
      activeJob?.targetLanguage ??
      docRecord.targetLanguage ??
      preferences.defaultTargetLanguage
  );
  const [selectedProviderId, setSelectedProviderId] = React.useState<ProviderId>(
    () => activeJob?.providerId ?? textProviders[0]?.id ?? 'gemini'
  );
  const activeProvider = React.useMemo(
    () =>
      textProviders.find((p) => p.id === selectedProviderId) ??
      textProviders[0] ??
      providers.find((p) => p.id === 'gemini'),
    [textProviders, selectedProviderId, providers]
  );

  const [selectedModelId, setSelectedModelId] = React.useState<string>(
    () => activeJob?.modelId ?? activeProvider?.defaultModelId ?? activeProvider?.models[0]?.id ?? ''
  );

  const effectiveModelId = React.useMemo(() => {
    if (!activeProvider) return '';
    if (activeProvider.models.some((m) => m.id === selectedModelId)) {
      return selectedModelId;
    }
    return activeProvider.defaultModelId || activeProvider.models[0]?.id || '';
  }, [activeProvider, selectedModelId]);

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
  const stopRequestedRef = React.useRef(false);
  const [confirmRestartOpen, setConfirmRestartOpen] = React.useState(false);

  // Translation mode: chapter-by-chapter (default) vs optional page-range mode
  const [translationMode, setTranslationMode] =
    React.useState<TranslationMode>('chapters');
  const [pageFrom, setPageFrom] = React.useState<number>(1);
  const [pageTo, setPageTo] = React.useState<number>(() =>
    Math.max(1, docRecord.pageCount)
  );

  // Manual correction popover state
  const [correction, setCorrection] = React.useState<CorrectionState | null>(null);
  const [retranslatingParagraph, setRetranslatingParagraph] = React.useState(false);
  const [savingCorrection, setSavingCorrection] = React.useState(false);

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
            description: 'Puedes reanudar desde el siguiente bloque pendiente.',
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

        const prevBlock = i > 0 ? workingBlocks[i - 1] : undefined;
        const previousBlockTail =
          prevBlock && prevBlock.sectionId === blk.sectionId
            ? prevBlock.translatedParagraphs.join(' ').slice(-180)
            : undefined;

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
            paragraphs: blk.sourceParagraphs,
            glossaryTerms: matchingTerms,
            previousBlockTail,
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
          const errorMsg = data.error || 'Error al traducir el bloque.';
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

        // Check if this section just completed all its blocks
        const secBlocks = workingBlocks.filter((b) => b.sectionId === blk.sectionId);
        const sectionDone = secBlocks.every((b) => b.status === 'completed');
        if (sectionDone) {
          const sectionObj = sections.find((s) => s.id === blk.sectionId);
          if (sectionObj) {
            await repo.updateSection({ ...sectionObj, isTranslated: true });
            await saveVersionSnapshot(
              sectionObj,
              secBlocks,
              workingJob,
              'Traducción automática por bloques'
            );
          }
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
      await repo.saveDocument({
        ...docRecord,
        targetLanguage,
        status: 'completed',
        updatedAt: doneAt,
      });
      await repo.addActivity({
        id: generateId(),
        action: 'translate',
        entityType: 'document',
        entityId: docRecord.id,
        title: `Traducción completada: ${docRecord.title}`,
        detail: `${workingJob.completedBlocks} bloques al ${workingJob.targetLanguage}`,
        costUsd: workingJob.actualCostUsd,
        createdAt: doneAt,
      });

      await onUpdated();
      notify({
        tone: 'success',
        title: 'Traducción completada',
        description: `Se tradujeron ${workingJob.completedBlocks} bloques (${formatUsd(workingJob.actualCostUsd)}).`,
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
      selectedForTranslation:
        s.type === 'capitulo' || s.type === 'anexo' || s.type === 'otro',
    }));
    await repo.saveSections(updated);
    await onUpdated();
  };

  const selectAllChapters = async (selected: boolean) => {
    const repo = getRepository();
    const updated = sections.map((s) => ({
      ...s,
      selectedForTranslation: selected,
    }));
    await repo.saveSections(updated);
    await onUpdated();
  };

  const handleTranslateSingleChapter = async (sec: DocumentSection) => {
    if (!activeProvider || !effectiveModelId) {
      notify({ tone: 'error', title: 'Configura un proveedor activo primero.' });
      return;
    }

    const rawText = getFullSectionText(docRecord.pages, sec);
    const paragraphs = splitIntoParagraphs(rawText);
    const grouped = groupParagraphsIntoBlocks(paragraphs, 3500);
    if (grouped.length === 0) {
      notify({
        tone: 'warning',
        title: `El capítulo "${sec.title}" no contiene párrafos traducibles.`,
      });
      return;
    }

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

    if (!sec.selectedForTranslation || sec.isTranslated) {
      await repo.updateSection({
        ...sec,
        selectedForTranslation: true,
        isTranslated: false,
      });
    }

    await repo.deleteTranslationDataByDocument(docRecord.id);
    await repo.saveTranslationJob(jobRecord);
    await repo.saveTranslationBlocks(combinedBlocks);
    await onUpdated();
    await executeJobBlocks(jobRecord, combinedBlocks);
  };

  const handleStartByPages = async () => {
    if (!activeProvider || !effectiveModelId) {
      notify({ tone: 'error', title: 'Configura un proveedor activo primero.' });
      return;
    }

    const startP = Math.max(1, Math.min(docRecord.pageCount, pageFrom));
    const endP = Math.max(startP, Math.min(docRecord.pageCount, pageTo));
    const targetPages = docRecord.pages.filter(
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

    const jobId = generateId();
    const pendingBlocks: TranslationBlock[] = [];
    let globalIndex = 0;

    for (const page of targetPages) {
      const matchingSection =
        workingSections.find(
          (s) =>
            page.pageNumber >= s.startPage && page.pageNumber <= s.endPage
        ) ?? workingSections[0];
      if (!matchingSection) continue;
      const paragraphs = splitIntoParagraphs(page.text);
      const grouped = groupParagraphsIntoBlocks(paragraphs, 3500);
      for (const grp of grouped) {
        pendingBlocks.push({
          id: generateId(),
          jobId,
          documentId: docRecord.id,
          sectionId: matchingSection.id,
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

    const selectedSections = sections
      .filter((s) => s.selectedForTranslation)
      .sort((a, b) => a.order - b.order);
    if (selectedSections.length === 0) {
      notify({
        tone: 'warning',
        title: 'Selecciona al menos un capítulo para traducir.',
      });
      return;
    }

    const repo = getRepository();
    await repo.deleteTranslationDataByDocument(docRecord.id);

    const jobId = generateId();
    const now = new Date().toISOString();
    const pendingBlocks: TranslationBlock[] = [];
    let globalIndex = 0;

    for (const sec of selectedSections) {
      const rawText = getFullSectionText(docRecord.pages, sec);
      const paragraphs = splitIntoParagraphs(rawText);
      const grouped = groupParagraphsIntoBlocks(paragraphs, 3500);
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
      title: 'Deteniendo al terminar el bloque actual...',
    });
  };

  const openParagraphCorrection = (
    block: TranslationBlock,
    paragraphIndex: number,
    selectedFragment?: string
  ) => {
    setCorrection({
      blockId: block.id,
      paragraphIndex,
      selectedFragment: selectedFragment?.trim() || '',
      sourceParagraph: block.sourceParagraphs[paragraphIndex] ?? '',
      draftTranslation: block.translatedParagraphs[paragraphIndex] ?? '',
    });
  };

  const handleSelectionCapture = (
    block: TranslationBlock,
    paragraphIndex: number
  ) => {
    if (typeof window === 'undefined') return;
    const sel = window.getSelection()?.toString().trim() ?? '';
    if (sel.length >= 2) {
      openParagraphCorrection(block, paragraphIndex, sel);
    }
  };

  const handleRetranslateParagraphWithAI = async () => {
    if (!correction || !activeProvider || !effectiveModelId) return;
    setRetranslatingParagraph(true);
    try {
      const matchingTerms = findMatchingGlossaryTermsForText(
        correction.sourceParagraph,
        glossaryTerms
      );
      const res = await fetch('/api/ai/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerId: activeProvider.id,
          modelId: effectiveModelId,
          apiKey: activeProvider.apiKey,
          targetLanguage,
          paragraphs: [correction.sourceParagraph],
          glossaryTerms: matchingTerms,
        }),
      });
      const data = await parseJsonResponseSafely<{
        error?: string;
        translatedParagraphs?: string[];
      }>(res);
      if (!res.ok || !data.translatedParagraphs?.[0]) {
        throw new Error(data.error || 'No se pudo re-traducir el párrafo.');
      }
      setCorrection((prev) =>
        prev
          ? { ...prev, draftTranslation: data.translatedParagraphs![0] }
          : null
      );
      notify({ tone: 'success', title: 'Nueva propuesta generada con IA' });
    } catch (err) {
      const entry = await recordAppError({
        module: 'Traducción',
        action: 'Re-traducir párrafo con IA',
        error: err,
        requestedModelId: effectiveModelId,
      });
      notify({
        tone: 'error',
        title: `Error al re-traducir (${entry.code})`,
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setRetranslatingParagraph(false);
    }
  };

  const handleSaveCorrection = async () => {
    if (!correction) return;
    const targetBlock = blocks.find((b) => b.id === correction.blockId);
    if (!targetBlock) return;
    setSavingCorrection(true);
    try {
      const repo = getRepository();
      const updatedParagraphs = targetBlock.translatedParagraphs.map((p, idx) =>
        idx === correction.paragraphIndex ? correction.draftTranslation : p
      );
      const matchingTerms = findMatchingGlossaryTermsForText(
        targetBlock.sourceParagraphs.join('\n\n'),
        glossaryTerms
      );
      const inconsistentTerms = findInconsistentGlossaryTerms(
        targetBlock.sourceParagraphs,
        updatedParagraphs,
        matchingTerms
      );
      const updatedBlock: TranslationBlock = {
        ...targetBlock,
        translatedParagraphs: updatedParagraphs,
        inconsistentTerms:
          inconsistentTerms.length > 0 ? inconsistentTerms : undefined,
        updatedAt: new Date().toISOString(),
      };
      await repo.saveTranslationBlock(updatedBlock);
      setCorrection(null);
      await onUpdated();
      notify({ tone: 'success', title: 'Corrección guardada' });
    } finally {
      setSavingCorrection(false);
    }
  };

  const handleSaveSectionVersionManual = async (section: DocumentSection) => {
    if (!activeJob) return;
    const secBlocks = blocks.filter(
      (b) => b.sectionId === section.id && b.status === 'completed'
    );
    if (secBlocks.length === 0) return;
    await saveVersionSnapshot(section, secBlocks, activeJob, 'Guardado manual');
    notify({
      tone: 'success',
      title: `Versión guardada para "${section.title}"`,
    });
  };

  const completedBlocksCount = blocks.filter((b) => b.status === 'completed').length;
  const hasPendingBlocks = blocks.some((b) => b.status !== 'completed');
  const jobMeta = activeJob ? JOB_STATUS_META[activeJob.status] : null;
  const progressPct =
    activeJob && activeJob.totalBlocks > 0
      ? Math.round((completedBlocksCount / activeJob.totalBlocks) * 100)
      : 0;

  return (
    <div className="space-y-6">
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
                disabled={running}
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
                disabled={running}
              >
                {(activeProvider?.models ?? []).map((m) => (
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
                      · <strong className="text-[var(--text)]">{estimate.estimatedBlocks}</strong>{' '}
                      bloques · ~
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
                    <span>Pausar al terminar bloque</span>
                  </Button>
                ) : (
                  <>
                    {activeJob && hasPendingBlocks && (
                      <Button variant="primary" onClick={handleResume}>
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
                        translationMode === 'chapters' &&
                        estimate.selectedSectionsCount === 0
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
                    {completedBlocksCount > 0 && (
                      <Button variant="secondary" onClick={onGoToExport}>
                        Ir a Exportar
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>

          {activeJob && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)] tabular-nums flex-wrap gap-2">
                <span>
                  Progreso: {completedBlocksCount} de {activeJob.totalBlocks} bloques ({progressPct}%) ·{' '}
                  Modelo usado:{' '}
                  <strong className="text-[var(--text)]">
                    {resolveModelLabel(providers, activeJob.providerId, activeJob.modelId)}
                  </strong>
                </span>
                <span>
                  Tokens: {formatNumber(activeJob.totalTokensIn)} entrada /{' '}
                  {formatNumber(activeJob.totalTokensOut)} salida
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-[var(--surface-neutral-muted)] overflow-hidden">
                <div
                  className="h-full bg-[var(--primary)] transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              {activeJob.fallbackTriggered && (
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
              {activeJob.lastError && (
                <AlertBanner tone="error" title="Último error registrado">
                  {activeJob.lastError}
                </AlertBanner>
              )}
            </div>
          )}
        </CardBody>
      </Card>

      {/* Chapter-by-Chapter Selector Card (Default Mode) */}
      {translationMode === 'chapters' && (
        <Card>
          <CardHeader className="flex-wrap">
            <div>
              <h3 className="text-base font-medium text-[var(--text)]">
                Capítulos del índice ({sections.length})
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Elige capítulos para traducir en lote o pulsa &ldquo;Traducir capítulo&rdquo; en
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
                  Aún no hay capítulos analizados para este documento. Ejecuta{' '}
                  <strong>Analizar estructura</strong> en la pestaña{' '}
                  <strong>1. Análisis</strong> o usa el modo opcional{' '}
                  <strong>Por páginas</strong>.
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
              <div className="divide-y divide-[var(--border)]">
                {sections
                  .slice()
                  .sort((a, b) => a.order - b.order)
                  .map((sec) => {
                    const secBlocks = blocks.filter((b) => b.sectionId === sec.id);
                    const secCompletedCount = secBlocks.filter(
                      (b) => b.status === 'completed'
                    ).length;
                    const secDone =
                      (secBlocks.length > 0 &&
                        secCompletedCount === secBlocks.length) ||
                      sec.isTranslated;
                    return (
                      <div
                        key={sec.id}
                        className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[var(--surface-secondary)]/60 transition-colors"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <input
                            type="checkbox"
                            checked={sec.selectedForTranslation}
                            disabled={running}
                            onChange={() => void toggleChapterSelected(sec)}
                            aria-label={`Seleccionar capítulo ${sec.title}`}
                            className="mt-1 rounded border-[var(--border)] cursor-pointer"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-mono-code text-[var(--text-muted)] tabular-nums">
                                #{sec.order}
                              </span>
                              <span className="text-sm font-medium text-[var(--text)] truncate">
                                {sec.title}
                              </span>
                              {secDone ? (
                                <StatusBadge tone="success" label="Traducido" />
                              ) : secCompletedCount > 0 ? (
                                <StatusBadge
                                  tone="warning"
                                  label={`${secCompletedCount}/${secBlocks.length} bloques`}
                                />
                              ) : (
                                <StatusBadge tone="neutral" label="Pendiente" />
                              )}
                            </div>
                            <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                              ~{formatNumber(sec.wordCount)} palabras · Referencia págs.{' '}
                              {sec.startPage}–{sec.endPage}
                            </p>
                          </div>
                        </div>

                        <Button
                          size="sm"
                          variant={secDone ? 'secondary' : 'primary'}
                          disabled={running}
                          onClick={() => void handleTranslateSingleChapter(sec)}
                          className="shrink-0"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>
                            {secDone ? 'Re-traducir capítulo' : 'Traducir capítulo'}
                          </span>
                        </Button>
                      </div>
                    );
                  })}
              </div>
            )}
          </CardBody>
        </Card>
      )}

      {/* Manual Correction Popover / Drawer Card */}
      {correction && (
        <Card className="border-[var(--primary)]">
          <CardHeader>
            <div>
              <h3 className="text-sm font-medium text-[var(--text)]">
                Corregir la selección
              </h3>
              {correction.selectedFragment && (
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Fragmento seleccionado: &ldquo;{correction.selectedFragment}&rdquo;
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                loading={retranslatingParagraph}
                onClick={handleRetranslateParagraphWithAI}
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>Re-traducir párrafo con IA</span>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setCorrection(null)}
              >
                Cerrar
              </Button>
            </div>
          </CardHeader>
          <CardBody className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <FieldLabel>Texto original</FieldLabel>
              <div className="p-3 rounded-[6px] bg-[var(--surface-secondary)] border border-[var(--border)] text-sm text-[var(--text)] whitespace-pre-wrap leading-relaxed max-h-56 overflow-y-auto">
                {correction.sourceParagraph}
              </div>
            </div>
            <div>
              <FieldLabel htmlFor="corr-draft">Traducción editable</FieldLabel>
              <TextArea
                id="corr-draft"
                rows={6}
                value={correction.draftTranslation}
                onChange={(e) =>
                  setCorrection((prev) =>
                    prev ? { ...prev, draftTranslation: e.target.value } : null
                  )
                }
              />
              <div className="mt-3 flex justify-end">
                <Button
                  size="sm"
                  variant="primary"
                  loading={savingCorrection}
                  onClick={handleSaveCorrection}
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Guardar corrección</span>
                </Button>
              </div>
            </div>
          </CardBody>
        </Card>
      )}

      {/* Bilingual Side-by-Side Viewer */}
      {blocks.length > 0 && (
        <div className="space-y-4">
          {sections
            .filter((sec) => blocks.some((b) => b.sectionId === sec.id))
            .map((sec) => {
              const secBlocks = blocks
                .filter((b) => b.sectionId === sec.id)
                .sort((a, b) => a.blockIndex - b.blockIndex);
              const secCompleted = secBlocks.every((b) => b.status === 'completed');

              return (
                <Card key={sec.id}>
                  <CardHeader className="flex-wrap">
                    <div className="flex items-center gap-2.5">
                      <h3 className="text-base font-medium text-[var(--text)]">
                        {sec.title}
                      </h3>
                      {secCompleted && (
                        <StatusBadge tone="success" label="Sección completa" />
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {secCompleted && (
                        <>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => handleSaveSectionVersionManual(sec)}
                          >
                            <Save className="w-3.5 h-3.5" />
                            <span>Guardar versión</span>
                          </Button>
                          <AppLink
                            href={`/versiones?documentId=${encodeURIComponent(docRecord.id)}&sectionId=${encodeURIComponent(sec.id)}`}
                          >
                            <Button size="sm" variant="ghost">
                              <GitCompare className="w-3.5 h-3.5" />
                              <span>Comparar versiones</span>
                            </Button>
                          </AppLink>
                        </>
                      )}
                    </div>
                  </CardHeader>
                  <CardBody className="p-0 divide-y divide-[var(--border)]">
                    {secBlocks.map((blk, bIdx) => (
                      <div key={blk.id} className="p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap text-xs text-[var(--text-muted)]">
                          <span className="font-mono-code tabular-nums">
                            Bloque {bIdx + 1} · {blk.sourceParagraphs.length}{' '}
                            {blk.sourceParagraphs.length === 1 ? 'párrafo' : 'párrafos'}
                          </span>
                          <div className="flex items-center gap-2 flex-wrap">
                            {blk.status === 'completed' && (
                              <span className="inline-flex items-center gap-1 text-[var(--success-text)]">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span className="tabular-nums">{formatUsd(blk.costUsd)}</span>
                              </span>
                            )}
                            {blk.warning && (
                              <StatusBadge
                                tone="warning"
                                label="Respaldo párrafo por párrafo"
                              />
                            )}
                            {blk.inconsistentTerms && blk.inconsistentTerms.length > 0 && (
                              <span className="inline-flex items-center gap-1 text-[var(--warning-text)] bg-[var(--warning-bg)] px-2 py-0.5 rounded-[4px] font-medium">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                <span>
                                  Glosario pendiente:{' '}
                                  {blk.inconsistentTerms
                                    .map((t) => `${t.source} → ${t.expected}`)
                                    .join(', ')}
                                </span>
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="space-y-3">
                          {blk.sourceParagraphs.map((srcPara, pIdx) => {
                            const tgtPara = blk.translatedParagraphs[pIdx] ?? '';
                            return (
                              <div
                                key={`${blk.id}-${pIdx}`}
                                className="grid grid-cols-1 md:grid-cols-2 gap-4 p-3 rounded-[6px] bg-[var(--surface-secondary)] border border-[var(--border)]"
                              >
                                <div className="text-sm text-[var(--text-muted)] whitespace-pre-wrap leading-relaxed">
                                  {srcPara}
                                </div>
                                <div className="flex flex-col justify-between gap-2">
                                  <div
                                    onMouseUp={() => {
                                      if (blk.status === 'completed') {
                                        handleSelectionCapture(blk, pIdx);
                                      }
                                    }}
                                    className="text-sm text-[var(--text)] whitespace-pre-wrap leading-relaxed"
                                  >
                                    {tgtPara || (
                                      <span className="italic text-[var(--text-muted)]">
                                        {blk.status === 'pending'
                                          ? 'Pendiente de traducir...'
                                          : '(Vacío)'}
                                      </span>
                                    )}
                                  </div>
                                  {blk.status === 'completed' && (
                                    <div className="flex justify-end">
                                      <button
                                        type="button"
                                        onClick={() => openParagraphCorrection(blk, pIdx)}
                                        className="text-xs font-medium text-[var(--primary)] hover:underline cursor-pointer"
                                      >
                                        Corregir la selección
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </CardBody>
                </Card>
              );
            })}
        </div>
      )}

      <ConfirmModal
        open={confirmRestartOpen}
        title="Iniciar nueva traducción"
        description="Ya existen bloques traducidos para este documento. Iniciar una nueva traducción reemplazará los bloques actuales del trabajo activo (las versiones guardadas previamente se conservan)."
        confirmLabel="Reiniciar y traducir"
        danger
        onConfirm={handleStartFresh}
        onCancel={() => setConfirmRestartOpen(false)}
      />
    </div>
  );
}
