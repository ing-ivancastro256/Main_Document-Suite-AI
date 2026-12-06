'use client';

import * as React from 'react';
import {
  BookOpen,
  Check,
  CheckSquare,
  Copy,
  FileSearch,
  ListOrdered,
  Scissors,
  Sparkles,
  Square,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { FieldLabel, SelectInput } from '@/components/ui/FormControls';
import { StatusBadge, type StatusTone } from '@/components/ui/StatusBadge';
import {
  buildAnalysisStartText,
  extractCandidateHeadings,
} from '@/lib/documents/file-reader';
import { cleanStoredDocumentPages } from '@/lib/documents/page-cleaner';
import { getEnabledModels, getReadyTextProviders } from '@/lib/ai/provider-filters';
import { recordAppError } from '@/lib/errors/error-logger';
import { resolvePromptForFunction } from '@/lib/prompts-library/function-bindings';
import { getRepository } from '@/lib/repositories';
import {
  buildTocTextFromSections,
  findAffectedTranslatedSectionsOnSync,
  sectionsListSignature,
  splitDraftSectionIntoParts,
  syncDraftIndexToTranslationSections,
} from '@/lib/translation/split-section';
import {
  computeCostUsd,
  countWordsInText,
  getFullSectionText,
  getSectionMetrics,
} from '@/lib/translation/text-utils';
import type {
  AIProviderConfig,
  DocumentAnalysis,
  DocumentRecord,
  DocumentSection,
  ProviderId,
  SectionType,
} from '@/lib/types/domain';
import {
  cn,
  formatDateTime,
  formatNumber,
  formatUsd,
  generateId,
  parseJsonResponseSafely,
} from '@/lib/utils';

const HEADING_LEVEL_OPTIONS: Array<{
  value: 1 | 2 | 3 | 4;
  label: string;
}> = [
  { value: 1, label: 'H1 · 24px' },
  { value: 2, label: 'H2 · 20px' },
  { value: 3, label: 'H3 · 16px' },
  { value: 4, label: 'H4 · 14px' },
];

const SECTION_TYPE_LABEL: Record<SectionType, { label: string; tone: StatusTone }> = {
  portada: { label: 'Portada', tone: 'neutral' },
  copyright: { label: 'Copyright', tone: 'neutral' },
  descargo: { label: 'Descargo', tone: 'neutral' },
  indice: { label: 'Índice', tone: 'neutral' },
  capitulo: { label: 'Capítulo', tone: 'info' },
  anexo: { label: 'Anexo', tone: 'info' },
  otro: { label: 'Sección', tone: 'neutral' },
};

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

export function AnalysisTab({
  document,
  analysis,
  sections,
  providers,
  onUpdated,
  onGoToTranslate,
}: {
  document: DocumentRecord;
  analysis: DocumentAnalysis | null;
  sections: DocumentSection[];
  providers: AIProviderConfig[];
  onUpdated: () => Promise<void>;
  onGoToTranslate: () => void;
}) {
  const { notify, navigate } = useApp();
  const textProviders = React.useMemo(
    () => getReadyTextProviders(providers),
    [providers]
  );

  const [selectedProviderId, setSelectedProviderId] = React.useState<string>(
    () => analysis?.providerId ?? textProviders[0]?.id ?? ''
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
    () => analysis?.modelId ?? ''
  );

  const effectiveModelId = React.useMemo(() => {
    if (!activeProvider || availableModels.length === 0) return '';
    if (availableModels.some((m) => m.id === selectedModelId)) {
      return selectedModelId;
    }
    if (availableModels.some((m) => m.id === activeProvider.defaultModelId)) {
      return activeProvider.defaultModelId;
    }
    return availableModels[0]?.id ?? '';
  }, [activeProvider, availableModels, selectedModelId]);

  const [analyzing, setAnalyzing] = React.useState(false);
  const [confirmReanalyzeOpen, setConfirmReanalyzeOpen] = React.useState(false);
  const [copiedToc, setCopiedToc] = React.useState(false);
  const [splitCounts, setSplitCounts] = React.useState<Record<string, number>>({});
  const [splittingSectionId, setSplittingSectionId] = React.useState<string | null>(
    null
  );
  const [syncingToTranslate, setSyncingToTranslate] = React.useState(false);
  const [confirmSyncAffected, setConfirmSyncAffected] = React.useState<
    DocumentSection[] | null
  >(null);
  const [analysisError, setAnalysisError] = React.useState<{
    code: string;
    message: string;
  } | null>(null);

  const handleRunAnalysis = async (overrideModelId?: string) => {
    const targetModelId = overrideModelId || effectiveModelId;
    if (!activeProvider || !targetModelId) {
      notify({
        tone: 'error',
        title: 'Configura un proveedor de IA activo en Configuración primero.',
      });
      return;
    }

    if (overrideModelId) {
      setSelectedModelId(overrideModelId);
    }

    setAnalyzing(true);
    setAnalysisError(null);
    try {
      const analysisPromptRecord = await resolvePromptForFunction('doc-analysis').catch(
        () => undefined
      );
      const requestAnalyze = async (startText: string, candidatesText: string) => {
        const res = await fetch('/api/ai/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            providerId: activeProvider.id,
            modelId: targetModelId,
            apiKey: activeProvider.apiKey,
            pageCount: document.pageCount,
            startText,
            candidatesText,
            documentTitle: document.title,
            customPromptTemplate: analysisPromptRecord?.content || undefined,
          }),
        });

        const payload = await parseJsonResponseSafely<{
          error?: string;
          analysis?: {
            title: string;
            titleEs?: string;
            subtitleEs?: string;
            author?: string;
            detectedLanguage: string;
            documentType: string;
            mainTopic: string;
            bookSummary?: string;
            idealClient?: string;
            problemSolved?: string;
            readerPromise?: string;
            methodology?: string;
            tableOfContentsText?: string;
            tocSource?: 'original' | 'generado';
          };
          sections?: Array<{
            order: number;
            title: string;
            translatedTitle?: string;
            sourceHeading?: string;
            startPage: number;
            endPage: number;
            level: 1 | 2 | 3 | 4;
            type: SectionType;
          }>;
          tokensIn?: number;
          tokensOut?: number;
          requestedModelId?: string;
          usedModelId?: string;
          fallbackTriggered?: boolean;
          fallbackReason?: string;
        }>(res);

        return { res, payload };
      };

      const startText = buildAnalysisStartText(document.pages);
      const candidatesText = extractCandidateHeadings(document.pages);

      const runWithCompactFallback = async () => {
        try {
          const initial = await requestAnalyze(startText, candidatesText);
          const isTransientStatus =
            initial.res.status === 502 ||
            initial.res.status === 503 ||
            initial.res.status === 504 ||
            initial.res.status === 429 ||
            Boolean(
              initial.payload.error &&
                (initial.payload.error.includes('503') ||
                  initial.payload.error.includes('429') ||
                  initial.payload.error.includes('502') ||
                  initial.payload.error.includes('504'))
            );
          if (
            (!initial.res.ok || !initial.payload.analysis || !initial.payload.sections) &&
            activeProvider.id === 'gemini' &&
            isTransientStatus
          ) {
            await new Promise((resolve) => setTimeout(resolve, 2500));
            const compactStart = buildAnalysisStartText(document.pages, 6, 5000);
            const compactCandidates = extractCandidateHeadings(document.pages, 90, 3000);
            return await requestAnalyze(compactStart, compactCandidates);
          }
          return initial;
        } catch (firstErr) {
          const status = (firstErr as { httpStatus?: number } | null)?.httpStatus;
          const isHtmlOrGateway = Boolean(
            (firstErr as { isHtmlResponse?: boolean } | null)?.isHtmlResponse ||
              status === 502 ||
              status === 503 ||
              status === 504 ||
              status === 429
          );
          if (activeProvider.id === 'gemini' && isHtmlOrGateway) {
            await new Promise((resolve) => setTimeout(resolve, 2500));
            const compactStart = buildAnalysisStartText(document.pages, 6, 5000);
            const compactCandidates = extractCandidateHeadings(document.pages, 90, 3000);
            return await requestAnalyze(compactStart, compactCandidates);
          }
          throw firstErr;
        }
      };

      const { res, payload } = await runWithCompactFallback();

      if (!res.ok || !payload.analysis || !payload.sections) {
        throw Object.assign(
          new Error(payload.error || 'Error al analizar el documento.'),
          { httpStatus: res.status }
        );
      }

      const actualModelId = payload.usedModelId || targetModelId;
      const actualModelLabel = resolveModelLabel(
        providers,
        activeProvider.id,
        actualModelId
      );
      const modelRate = activeProvider.models.find((m) => m.id === actualModelId);
      const tokensIn = payload.tokensIn ?? 0;
      const tokensOut = payload.tokensOut ?? 0;
      const analysisCost = computeCostUsd(tokensIn, tokensOut, modelRate);
      const now = new Date().toISOString();

      const repo = getRepository();
      const draftSections: DocumentSection[] = payload.sections.map((s) => {
        const defaultSelected =
          s.type === 'capitulo' || s.type === 'anexo' || s.type === 'otro';
        const resolvedLevel: 1 | 2 | 3 | 4 =
          s.level === 2 || s.level === 3 || s.level === 4 ? s.level : 1;
        return {
          id: generateId(),
          documentId: document.id,
          order: s.order,
          title: s.title,
          translatedTitle: s.translatedTitle,
          sourceHeading: s.sourceHeading,
          startPage: s.startPage,
          endPage: s.endPage,
          level: resolvedLevel,
          type: s.type,
          selectedForTranslation: defaultSelected,
          isTranslated: false,
          wordCount: 0,
        };
      });

      const newSections: DocumentSection[] = draftSections.map((sec) => {
        const text = getFullSectionText(document.pages, sec, draftSections);
        const words = text ? countWordsInText(text) : 0;
        return { ...sec, wordCount: words };
      });

      const newAnalysis: DocumentAnalysis = {
        id: analysis?.id ?? generateId(),
        documentId: document.id,
        title: payload.analysis.title,
        titleEs: payload.analysis.titleEs,
        subtitleEs: payload.analysis.subtitleEs,
        author: payload.analysis.author,
        detectedLanguage: payload.analysis.detectedLanguage,
        documentType: payload.analysis.documentType,
        mainTopic: payload.analysis.mainTopic,
        bookSummary: payload.analysis.bookSummary,
        idealClient: payload.analysis.idealClient,
        problemSolved: payload.analysis.problemSolved,
        readerPromise: payload.analysis.readerPromise,
        methodology: payload.analysis.methodology,
        tableOfContentsText: buildTocTextFromSections(newSections),
        tocSource: payload.analysis.tocSource,
        draftSections: newSections,
        analyzedAt: now,
        providerId: activeProvider.id,
        modelId: actualModelId,
        requestedModelId: payload.requestedModelId || targetModelId,
        fallbackTriggered: Boolean(payload.fallbackTriggered),
        fallbackReason: payload.fallbackReason,
        tokensUsed: tokensIn + tokensOut,
        costUsd: analysisCost,
      };

      // Stage new index inside analysis.draftSections; Traducir only syncs when user clicks "Ir a Traducir por capítulos"
      await repo.saveAnalysis(newAnalysis);
      await repo.saveDocument({
        ...document,
        sourceLanguage: newAnalysis.detectedLanguage,
        status: document.status === 'uploaded' ? 'analyzed' : document.status,
        updatedAt: now,
      });

      await repo.addActivity({
        id: generateId(),
        action: 'analyze',
        entityType: 'document',
        entityId: document.id,
        title: `Estructura analizada: ${document.title}`,
        detail: `${newSections.length} capítulos detectados (${newAnalysis.detectedLanguage}) · Modelo: ${actualModelId}`,
        costUsd: analysisCost,
        createdAt: now,
      });

      await onUpdated();
      notify({
        tone: payload.fallbackTriggered ? 'warning' : 'success',
        title: payload.fallbackTriggered
          ? `Análisis completado con ${actualModelLabel}`
          : 'Análisis completado',
        description: payload.fallbackTriggered
          ? payload.fallbackReason
          : `Resumen e índice listos (${newSections.length} capítulos). Pulsa «Ir a Traducir por capítulos» al final del índice para enviarlos a Traducir.`,
      });
    } catch (err) {
      const httpStatus = (err as { httpStatus?: number } | null)?.httpStatus;
      const errMessage =
        err instanceof Error ? err.message : 'Error al analizar el documento.';
      const entry = await recordAppError({
        module: 'Análisis de documento',
        action: `Analizar "${document.title}"`,
        error: err,
        requestedModelId: targetModelId,
        httpStatus,
      });
      setAnalysisError({
        code: entry.code,
        message: errMessage,
      });
      notify({
        tone: 'error',
        title: `Error en el análisis (${entry.code})`,
        description: errMessage,
      });
    } finally {
      setAnalyzing(false);
    }
  };

  const orderedSections = React.useMemo(() => {
    const source =
      analysis?.draftSections && analysis.draftSections.length > 0
        ? analysis.draftSections
        : sections;
    return [...source].sort((a, b) => a.order - b.order);
  }, [analysis, sections]);

  const hasPendingSync = React.useMemo(() => {
    if (orderedSections.length === 0) return false;
    if (sections.length === 0) return true;
    return sectionsListSignature(orderedSections) !== sectionsListSignature(sections);
  }, [orderedSections, sections]);

  const saveWorkingSections = async (nextSections: DocumentSection[]) => {
    const repo = getRepository();
    if (analysis) {
      await repo.saveAnalysis({
        ...analysis,
        draftSections: nextSections,
        tableOfContentsText: buildTocTextFromSections(nextSections),
      });
    } else {
      await repo.saveSections(nextSections);
    }
    await onUpdated();
  };

  const toggleSectionSelected = async (sec: DocumentSection) => {
    const updated = orderedSections.map((s) =>
      s.id === sec.id
        ? { ...s, selectedForTranslation: !s.selectedForTranslation }
        : s
    );
    await saveWorkingSections(updated);
  };

  const updateSectionTitle = async (sec: DocumentSection, newTitle: string) => {
    const clean = newTitle.trim();
    if (!clean || clean === sec.title) return;
    const updated = orderedSections.map((s) =>
      s.id === sec.id ? { ...s, title: clean } : s
    );
    await saveWorkingSections(updated);
  };

  const updateSectionLevel = async (
    sec: DocumentSection,
    nextLevel: 1 | 2 | 3 | 4
  ) => {
    if ((sec.level ?? 1) === nextLevel) return;
    const updated = orderedSections.map((s) =>
      s.id === sec.id ? { ...s, level: nextLevel } : s
    );
    await saveWorkingSections(updated);
  };

  const selectChaptersOnly = async () => {
    const updated = orderedSections.map((s) => ({
      ...s,
      selectedForTranslation:
        s.type === 'capitulo' || s.type === 'anexo' || s.type === 'otro',
    }));
    await saveWorkingSections(updated);
  };

  const selectAll = async (selected: boolean) => {
    const updated = orderedSections.map((s) => ({
      ...s,
      selectedForTranslation: selected,
    }));
    await saveWorkingSections(updated);
  };

  const selectedCount = orderedSections.filter((s) => s.selectedForTranslation).length;

  const cleanedDocPages = React.useMemo(
    () => cleanStoredDocumentPages(document.pages),
    [document.pages]
  );

  const docTotals = React.useMemo(() => {
    const fullDocText = cleanedDocPages.map((p) => p.text).join('\n\n');
    return {
      pageCount: document.pageCount,
      wordCount: countWordsInText(fullDocText),
      charCount: fullDocText.length,
    };
  }, [document.pageCount, cleanedDocPages]);

  const sectionMetricsMap = React.useMemo(() => {
    const map = new Map<
      string,
      { pageSpan: number; wordCount: number; charCount: number }
    >();
    for (const sec of orderedSections) {
      map.set(sec.id, getSectionMetrics(cleanedDocPages, sec, orderedSections));
    }
    return map;
  }, [orderedSections, cleanedDocPages]);

  const fallbackTocText = React.useMemo(
    () => buildTocTextFromSections(orderedSections),
    [orderedSections]
  );

  const displayTocText =
    orderedSections.length > 0
      ? fallbackTocText
      : analysis?.tableOfContentsText?.trim() || '';

  const handleCopyToc = async () => {
    if (!displayTocText) return;
    try {
      await navigator.clipboard.writeText(displayTocText);
      setCopiedToc(true);
      setTimeout(() => setCopiedToc(false), 2000);
      notify({ tone: 'success', title: 'Índice copiado al portapapeles' });
    } catch {
      notify({ tone: 'error', title: 'No se pudo copiar el índice' });
    }
  };

  const executeSplitSection = async (sec: DocumentSection, parts: number) => {
    setSplittingSectionId(sec.id);
    try {
      const result = await splitDraftSectionIntoParts({
        document,
        analysis,
        sections: orderedSections,
        targetSection: sec,
        requestedParts: parts,
      });
      await onUpdated();
      notify({
        tone: 'success',
        title: `Capítulo dividido en ${result.createdCount} partes`,
        description:
          'Cuando termines tus ajustes, pulsa «Ir a Traducir por capítulos» al final del índice.',
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo dividir el capítulo',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSplittingSectionId(null);
    }
  };

  const executeSyncAndGoToTranslate = async () => {
    if (orderedSections.length === 0) return;
    setSyncingToTranslate(true);
    try {
      await syncDraftIndexToTranslationSections({
        document,
        analysis,
        draftSections: orderedSections,
        committedSections: sections,
      });
      await onUpdated();
      onGoToTranslate();
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo sincronizar el índice con Traducir',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSyncingToTranslate(false);
    }
  };

  const handleGoToTranslateClick = async () => {
    if (orderedSections.length === 0) return;
    if (!hasPendingSync && sections.length > 0) {
      onGoToTranslate();
      return;
    }

    const affected = await findAffectedTranslatedSectionsOnSync({
      documentId: document.id,
      draftSections: orderedSections,
      committedSections: sections,
    });

    if (affected.length > 0) {
      setConfirmSyncAffected(affected);
      return;
    }

    await executeSyncAndGoToTranslate();
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div>
            <h2 className="text-base font-medium text-[var(--text)]">
              Análisis del documento con IA
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Extrae metadatos, resumen ejecutivo, persona, problema, promesa, solución e índice por capítulos.
            </p>
          </div>
          <Button
            variant="primary"
            loading={analyzing}
            onClick={() => {
              if (analysis || sections.length > 0) {
                setConfirmReanalyzeOpen(true);
              } else {
                void handleRunAnalysis();
              }
            }}
            disabled={textProviders.length === 0 || !effectiveModelId}
          >
            <Sparkles className="w-4 h-4" />
            <span>{analysis ? 'Re-analizar estructura' : 'Analizar estructura'}</span>
          </Button>
        </CardHeader>
        <CardBody className="space-y-4">
          {textProviders.length === 0 && (
            <AlertBanner
              tone="warning"
              title="Sin proveedor activo y verificado"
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
              Activa al menos un proveedor de IA y verifica su conexión con &laquo;Probar conexión&raquo; en Configuración &gt; Proveedores de IA para habilitar los modelos aquí.
            </AlertBanner>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel htmlFor="analyze-provider">Proveedor de IA</FieldLabel>
              <SelectInput
                id="analyze-provider"
                value={activeProvider?.id ?? ''}
                disabled={textProviders.length === 0}
                onChange={(e) => setSelectedProviderId(e.target.value)}
              >
                {textProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </SelectInput>
            </div>
            <div>
              <FieldLabel htmlFor="analyze-model">Modelo</FieldLabel>
              <SelectInput
                id="analyze-model"
                value={effectiveModelId}
                disabled={availableModels.length === 0}
                onChange={(e) => setSelectedModelId(e.target.value)}
              >
                {availableModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} ({m.id})
                  </option>
                ))}
              </SelectInput>
            </div>
          </div>

          {analysisError && (
            <AlertBanner
              tone="error"
              title={`No se pudo completar el análisis (${analysisError.code})`}
            >
              <p>{analysisError.message}</p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  loading={analyzing}
                  disabled={!effectiveModelId}
                  onClick={() => void handleRunAnalysis()}
                >
                  Reintentar análisis
                </Button>
                {activeProvider?.id === 'gemini' &&
                  effectiveModelId !== 'gemini-3.5-flash-lite' &&
                  availableModels.some((m) => m.id === 'gemini-3.5-flash-lite') && (
                    <Button
                      size="sm"
                      variant="primary"
                      loading={analyzing}
                      onClick={() => void handleRunAnalysis('gemini-3.5-flash-lite')}
                    >
                      Probar con Gemini 3.5 Flash Lite
                    </Button>
                  )}
              </div>
            </AlertBanner>
          )}

          {analysis && (
            <div className="pt-4 border-t border-[var(--border)] grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
              <div className="space-y-2">
                <div>
                  <span className="text-xs text-[var(--text-muted)] block">
                    Título detectado
                  </span>
                  <p className="font-medium text-[var(--text)]">{analysis.title}</p>
                </div>
                <div>
                  <span className="text-xs text-[var(--text-muted)] block">Autor</span>
                  <p className="text-[var(--text)]">{analysis.author || 'No especificado'}</p>
                </div>
                <div className="flex items-center gap-6 flex-wrap">
                  <div>
                    <span className="text-xs text-[var(--text-muted)] block">
                      Idioma original
                    </span>
                    <p className="font-medium text-[var(--text)]">
                      {analysis.detectedLanguage}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs text-[var(--text-muted)] block">Tipo</span>
                    <p className="text-[var(--text)]">{analysis.documentType}</p>
                  </div>
                  <div>
                    <span className="text-xs text-[var(--text-muted)] block">
                      Total de páginas
                    </span>
                    <p className="font-medium text-[var(--text)] tabular-nums">
                      {formatNumber(docTotals.pageCount)}{' '}
                      {docTotals.pageCount === 1 ? 'página' : 'páginas'}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs text-[var(--text-muted)] block">
                      Palabras / Caracteres
                    </span>
                    <p className="text-[var(--text)] tabular-nums">
                      {formatNumber(docTotals.wordCount)} palabras ·{' '}
                      {formatNumber(docTotals.charCount)} car.
                    </p>
                  </div>
                </div>
              </div>
              <div className="space-y-2">
                <div>
                  <span className="text-xs text-[var(--text-muted)] block">
                    Tema principal
                  </span>
                  <p className="text-[var(--text)] leading-relaxed">{analysis.mainTopic}</p>
                </div>
                <p className="text-xs text-[var(--text-muted)] tabular-nums pt-1">
                  Analizado el {formatDateTime(analysis.analyzedAt)} · Modelo:{' '}
                  <strong className="text-[var(--text)]">
                    {resolveModelLabel(providers, analysis.providerId, analysis.modelId)}
                  </strong>{' '}
                  · {formatNumber(analysis.tokensUsed)} tokens · Costo:{' '}
                  {formatUsd(analysis.costUsd)}
                </p>
                {analysis.fallbackTriggered && (
                  <AlertBanner
                    tone="info"
                    title={`Completado automáticamente con ${resolveModelLabel(
                      providers,
                      analysis.providerId,
                      analysis.modelId
                    )}`}
                  >
                    {analysis.fallbackReason ||
                      `El modelo elegido inicialmente no estuvo disponible y se completó automáticamente con ${resolveModelLabel(
                        providers,
                        analysis.providerId,
                        analysis.modelId
                      )}.`}
                  </AlertBanner>
                )}
              </div>
            </div>
          )}
        </CardBody>
      </Card>

      {!analysis && orderedSections.length === 0 ? (
        <Card>
          <CardBody className="py-10 text-center text-sm text-[var(--text-muted)]">
            <FileSearch className="w-8 h-8 mx-auto mb-2 opacity-60" />
            <p>
              Pulsa &ldquo;Analizar estructura&rdquo; para obtener el resumen general del libro,
              persona, problema, promesa, solución y su índice por capítulos.
            </p>
          </CardBody>
        </Card>
      ) : (
        <>
          {/* Resumen general del libro y 4 tarjetas estratégicas (antes del índice) */}
          {analysis && (
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[var(--primary)]" />
                  <div>
                    <h3 className="text-base font-medium text-[var(--text)]">
                      Resumen general del libro
                    </h3>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5">
                      Visión general del libro y sus cuatro pilares: persona, problema, promesa y solución.
                    </p>
                  </div>
                </div>
              </CardHeader>
              <CardBody className="space-y-4 text-sm">
                {analysis.bookSummary ||
                analysis.idealClient ||
                analysis.problemSolved ||
                analysis.readerPromise ||
                analysis.methodology ? (
                  <>
                    {analysis.bookSummary && (
                      <div className="space-y-1">
                        <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                          De qué trata y resumen general del libro
                        </h4>
                        <p className="text-[var(--text)] whitespace-pre-line leading-relaxed">
                          {analysis.bookSummary}
                        </p>
                      </div>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[var(--border)]">
                      {[
                        {
                          key: 'persona',
                          tag: 'PERSONA',
                          title: 'Cliente ideal y perfiles que se benefician',
                          value: analysis.idealClient,
                        },
                        {
                          key: 'problema',
                          tag: 'PROBLEMA',
                          title: 'Problema principal y secundarios que se resuelven',
                          value: analysis.problemSolved,
                        },
                        {
                          key: 'promesa',
                          tag: 'PROMESA',
                          title: 'Resultado o transformación que logra el lector',
                          value: analysis.readerPromise,
                        },
                        {
                          key: 'solucion',
                          tag: 'SOLUCIÓN',
                          title: 'Método o mecanismo del libro',
                          value: analysis.methodology,
                        },
                      ].map((item) => (
                        <div
                          key={item.key}
                          className="p-3.5 rounded-[6px] bg-[var(--surface-secondary)] border border-[var(--border)] space-y-1.5"
                        >
                          <div>
                            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--primary)] block">
                              {item.tag}
                            </span>
                            <h4 className="text-xs font-semibold text-[var(--text)] mt-0.5">
                              {item.title}
                            </h4>
                          </div>
                          {item.value ? (
                            <p className="text-sm text-[var(--text)] whitespace-pre-line leading-relaxed">
                              {item.value}
                            </p>
                          ) : (
                            <p className="text-xs italic text-[var(--text-muted)]">
                              No disponible en este análisis anterior. Pulsa &laquo;Re-analizar estructura&raquo; para generarlo.
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-[var(--text-muted)]">
                    Este documento fue analizado con la versión anterior. Pulsa
                    &ldquo;Re-analizar estructura&rdquo; para generar el resumen ejecutivo
                    completo, persona, problema, promesa, solución e índice textual.
                  </p>
                )}
              </CardBody>
            </Card>
          )}

          {/* Índice del libro en tabla blanca sin columna Rango, con botones al final */}
          {(displayTocText || orderedSections.length > 0) && (
            <Card>
              <CardHeader className="flex-wrap">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <ListOrdered className="w-4 h-4 text-[var(--primary)]" />
                  <div>
                    <h3 className="text-base font-medium text-[var(--text)]">
                      Índice del libro ({orderedSections.length})
                    </h3>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5">
                      Revisa páginas y palabras por capítulo. Divide cualquier capítulo extenso aquí antes de enviarlo a Traducir.
                    </p>
                  </div>
                  {analysis?.tocSource && (
                    <StatusBadge
                      tone={analysis.tocSource === 'original' ? 'info' : 'neutral'}
                      label={
                        analysis.tocSource === 'original'
                          ? 'Índice original del documento'
                          : 'Índice generado automáticamente'
                      }
                    />
                  )}
                </div>
              </CardHeader>
              <CardBody className="p-0">
                {orderedSections.length > 0 ? (
                  <div className="overflow-x-auto bg-[var(--surface)]">
                    <table className="w-full text-sm text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[var(--border)] bg-[var(--surface)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          <th className="py-2.5 px-4 w-10">#</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">
                            Cabecera
                          </th>
                          <th className="py-2.5 px-3">Capítulo / Sección</th>
                          <th className="py-2.5 px-3 whitespace-nowrap text-right">
                            Páginas
                          </th>
                          <th className="py-2.5 px-3 whitespace-nowrap text-right">
                            Palabras
                          </th>
                          <th className="py-2.5 px-3 whitespace-nowrap text-right">
                            Caracteres
                          </th>
                          <th className="py-2.5 px-4 whitespace-nowrap text-right">
                            Dividir en partes
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)] bg-[var(--surface)]">
                        {orderedSections.map((sec, idx) => {
                          const metrics = sectionMetricsMap.get(sec.id) ?? {
                            pageSpan: Math.max(1, sec.endPage - sec.startPage + 1),
                            wordCount: sec.wordCount || 0,
                            charCount: 0,
                          };
                          const splitValue = splitCounts[sec.id] ?? 2;
                          const secLevel: 1 | 2 | 3 | 4 =
                            sec.level === 2 || sec.level === 3 || sec.level === 4
                              ? sec.level
                              : 1;

                          return (
                            <tr
                              key={sec.id}
                              className="hover:bg-[var(--surface-secondary)]/50 transition-colors"
                            >
                              <td className="py-2.5 px-4 text-xs text-[var(--text-muted)] tabular-nums">
                                {idx + 1}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <select
                                  value={secLevel}
                                  aria-label={`Cabecera para ${sec.title}`}
                                  onChange={(e) => {
                                    const val = Number(e.target.value);
                                    const nextLevel: 1 | 2 | 3 | 4 =
                                      val === 4
                                        ? 4
                                        : val === 3
                                          ? 3
                                          : val === 2
                                            ? 2
                                            : 1;
                                    void updateSectionLevel(sec, nextLevel);
                                  }}
                                  className={cn(
                                    'h-7 px-2 text-xs font-medium rounded-[5px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] cursor-pointer focus:outline-none focus:border-[var(--primary)]',
                                    secLevel === 1 && 'font-semibold',
                                    secLevel >= 2 && 'text-[var(--text-muted)]'
                                  )}
                                >
                                  {HEADING_LEVEL_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="py-2.5 px-3 min-w-[240px]">
                                <div
                                  className={cn(
                                    'text-[var(--text)] transition-all',
                                    secLevel === 1 && 'font-semibold',
                                    secLevel === 2 && 'pl-4 font-medium',
                                    secLevel === 3 && 'pl-8 font-normal',
                                    secLevel === 4 &&
                                      'pl-12 font-normal text-[var(--text-muted)]'
                                  )}
                                >
                                  {sec.title}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-xs font-medium text-[var(--text)] whitespace-nowrap text-right tabular-nums">
                                {metrics.pageSpan}{' '}
                                {metrics.pageSpan === 1 ? 'pág.' : 'págs.'}
                              </td>
                              <td className="py-2.5 px-3 text-xs font-medium text-[var(--text)] whitespace-nowrap text-right tabular-nums">
                                {formatNumber(metrics.wordCount)}
                              </td>
                              <td className="py-2.5 px-3 text-xs text-[var(--text-muted)] whitespace-nowrap text-right tabular-nums">
                                {formatNumber(metrics.charCount)}
                              </td>
                              <td className="py-2.5 px-4 whitespace-nowrap text-right">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <input
                                    type="number"
                                    min={2}
                                    max={20}
                                    value={splitValue}
                                    disabled={splittingSectionId === sec.id}
                                    onChange={(e) => {
                                      const val = Number(e.target.value);
                                      setSplitCounts((prev) => ({
                                        ...prev,
                                        [sec.id]: Number.isFinite(val)
                                          ? Math.max(2, Math.min(20, val))
                                          : 2,
                                      }));
                                    }}
                                    aria-label={`Cantidad de partes para ${sec.title}`}
                                    className="w-12 h-7 px-1.5 text-center text-xs rounded-[5px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] tabular-nums focus:outline-none focus:border-[var(--primary)]"
                                  />
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    loading={splittingSectionId === sec.id}
                                    disabled={Boolean(splittingSectionId)}
                                    onClick={() => void executeSplitSection(sec, splitValue)}
                                    title={`Dividir "${sec.title}" en ${splitValue} partes`}
                                  >
                                    <Scissors className="w-3 h-3" />
                                    <span>Dividir</span>
                                  </Button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="p-4 bg-[var(--surface)]">
                    <pre className="text-sm text-[var(--text)] whitespace-pre-wrap leading-relaxed font-sans">
                      {displayTocText}
                    </pre>
                  </div>
                )}

                {/* Bottom Action Bar at the end of the Index */}
                <div className="flex items-center justify-between gap-3 flex-wrap px-4 py-3 border-t border-[var(--border)] bg-[var(--surface)] rounded-b-[8px]">
                  <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                    <span>
                      {orderedSections.length}{' '}
                      {orderedSections.length === 1 ? 'capítulo' : 'capítulos'} en el índice
                    </span>
                    {hasPendingSync && (
                      <StatusBadge
                        tone="warning"
                        label="Pendiente de enviar a Traducir"
                      />
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void handleCopyToc()}
                      disabled={!displayTocText}
                    >
                      {copiedToc ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedToc ? 'Copiado' : 'Copiar índice'}</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      loading={syncingToTranslate}
                      onClick={() => void handleGoToTranslateClick()}
                      disabled={orderedSections.length === 0 || Boolean(splittingSectionId)}
                    >
                      <span>Ir a Traducir por capítulos</span>
                    </Button>
                  </div>
                </div>
              </CardBody>
            </Card>
          )}

          {/* Ajuste avanzado colapsado por si el usuario quiere editar títulos o capítulos */}
          {orderedSections.length > 0 && (
            <details className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)]">
              <summary className="px-4 py-3 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer select-none flex items-center justify-between">
                <span>
                  Ajuste avanzado de capítulos detectados ({orderedSections.length} entradas ·{' '}
                  {selectedCount} marcadas para traducir)
                </span>
              </summary>
              <div className="px-4 pb-4 pt-2 border-t border-[var(--border)] space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <p className="text-xs text-[var(--text-muted)]">
                    Los cambios realizados aquí se aplicarán en <strong>Traducir</strong> al pulsar{' '}
                    <strong>Ir a Traducir por capítulos</strong>.
                  </p>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Button size="sm" variant="secondary" onClick={selectChaptersOnly}>
                      Solo capítulos y anexos
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => selectAll(true)}>
                      <CheckSquare className="w-3.5 h-3.5" />
                      <span>Todas</span>
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => selectAll(false)}>
                      <Square className="w-3.5 h-3.5" />
                      <span>Ninguna</span>
                    </Button>
                  </div>
                </div>
                <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-[6px]">
                  {orderedSections.map((sec) => {
                    const typeMeta = SECTION_TYPE_LABEL[sec.type] ?? SECTION_TYPE_LABEL.otro;
                    const metrics = sectionMetricsMap.get(sec.id) ?? {
                      pageSpan: Math.max(1, sec.endPage - sec.startPage + 1),
                      wordCount: sec.wordCount || 0,
                      charCount: 0,
                    };
                    return (
                      <div
                        key={sec.id}
                        className="p-3 flex items-start gap-3 hover:bg-[var(--surface-secondary)] transition-colors"
                      >
                        <input
                          type="checkbox"
                          checked={sec.selectedForTranslation}
                          onChange={() => void toggleSectionSelected(sec)}
                          aria-label={`Seleccionar ${sec.title}`}
                          className="mt-1 rounded border-[var(--border)] cursor-pointer"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[11px] font-mono-code font-semibold px-1.5 py-0.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface-secondary)] text-[var(--text-muted)] shrink-0">
                              H{sec.level ?? 1}
                            </span>
                            <input
                              type="text"
                              defaultValue={sec.title}
                              onBlur={(e) => void updateSectionTitle(sec, e.target.value)}
                              aria-label={`Título de sección ${sec.order}`}
                              className="text-sm font-medium text-[var(--text)] bg-transparent border-b border-transparent hover:border-[var(--border)] focus:border-[var(--primary)] focus:outline-none min-w-[220px] flex-1"
                            />
                            <StatusBadge tone={typeMeta.tone} label={typeMeta.label} />
                            {sec.isTranslated && (
                              <StatusBadge tone="success" label="Traducida" />
                            )}
                          </div>
                          <p className="text-xs text-[var(--text-muted)] mt-1 tabular-nums">
                            {metrics.pageSpan}{' '}
                            {metrics.pageSpan === 1 ? 'página' : 'páginas'} ·{' '}
                            {formatNumber(metrics.wordCount)} palabras ·{' '}
                            {formatNumber(metrics.charCount)} caracteres
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </details>
          )}
        </>
      )}
      <ConfirmModal
        open={confirmReanalyzeOpen}
        title="Re-analizar estructura del documento"
        description="¿Deseas volver a analizar este documento? Se regenerará el resumen general y el índice en esta pestaña (los capítulos no modificados conservarán su traducción cuando pulses «Ir a Traducir por capítulos»)."
        confirmLabel="Sí, re-analizar"
        danger
        loading={analyzing}
        onConfirm={() => {
          setConfirmReanalyzeOpen(false);
          void handleRunAnalysis();
        }}
        onCancel={() => setConfirmReanalyzeOpen(false)}
      />

      <ConfirmModal
        open={Boolean(confirmSyncAffected)}
        title="Actualizar capítulos en Traducir"
        description={`Se conservarán intactas todas las traducciones de los capítulos que no modificaste. Solo pasarán a Pendiente los capítulos nuevos o divididos (${confirmSyncAffected?.map((s) => s.title).join(', ') ?? ''}). ¿Deseas continuar?`}
        confirmLabel="Actualizar y pasar a Traducir"
        danger
        loading={syncingToTranslate}
        onConfirm={() => {
          setConfirmSyncAffected(null);
          void executeSyncAndGoToTranslate();
        }}
        onCancel={() => setConfirmSyncAffected(null)}
      />
    </div>
  );
}
