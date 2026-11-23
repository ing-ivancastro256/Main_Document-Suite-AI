'use client';

import * as React from 'react';
import {
  BookOpen,
  Check,
  CheckSquare,
  Copy,
  FileSearch,
  ListOrdered,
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
import { recordAppError } from '@/lib/errors/error-logger';
import { getRepository } from '@/lib/repositories';
import {
  computeCostUsd,
  getFullSectionText,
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
  formatDateTime,
  formatNumber,
  formatUsd,
  generateId,
  parseJsonResponseSafely,
} from '@/lib/utils';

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
  const { notify } = useApp();
  const textProviders = React.useMemo(
    () => providers.filter((p) => p.kind === 'text' && p.enabled),
    [providers]
  );

  const [selectedProviderId, setSelectedProviderId] = React.useState<ProviderId>(
    () => analysis?.providerId ?? textProviders[0]?.id ?? 'gemini'
  );
  const activeProvider = React.useMemo(
    () =>
      textProviders.find((p) => p.id === selectedProviderId) ??
      textProviders[0] ??
      providers.find((p) => p.id === 'gemini'),
    [textProviders, selectedProviderId, providers]
  );

  const [selectedModelId, setSelectedModelId] = React.useState<string>(
    () => analysis?.modelId ?? activeProvider?.defaultModelId ?? activeProvider?.models[0]?.id ?? ''
  );

  const effectiveModelId = React.useMemo(() => {
    if (!activeProvider) return '';
    if (activeProvider.models.some((m) => m.id === selectedModelId)) {
      return selectedModelId;
    }
    return activeProvider.defaultModelId || activeProvider.models[0]?.id || '';
  }, [activeProvider, selectedModelId]);

  const [analyzing, setAnalyzing] = React.useState(false);
  const [confirmReanalyzeOpen, setConfirmReanalyzeOpen] = React.useState(false);
  const [copiedToc, setCopiedToc] = React.useState(false);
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
          }),
        });

        const payload = await parseJsonResponseSafely<{
          error?: string;
          analysis?: {
            title: string;
            author?: string;
            detectedLanguage: string;
            documentType: string;
            mainTopic: string;
            bookSummary?: string;
            methodology?: string;
            idealClient?: string;
            tableOfContentsText?: string;
            tocSource?: 'original' | 'generado';
          };
          sections?: Array<{
            order: number;
            title: string;
            startPage: number;
            endPage: number;
            level: 1 | 2 | 3;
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
      await repo.deleteSectionsByDocument(document.id);

      const newSections: DocumentSection[] = payload.sections.map((s) => {
        const defaultSelected =
          s.type === 'capitulo' || s.type === 'anexo' || s.type === 'otro';
        const pseudoSection: DocumentSection = {
          id: generateId(),
          documentId: document.id,
          order: s.order,
          title: s.title,
          startPage: s.startPage,
          endPage: s.endPage,
          level: s.level,
          type: s.type,
          selectedForTranslation: defaultSelected,
          isTranslated: false,
          wordCount: 0,
        };
        const text = getFullSectionText(document.pages, pseudoSection);
        const words = text ? text.split(/\s+/).filter(Boolean).length : 0;
        return { ...pseudoSection, wordCount: words };
      });

      const newAnalysis: DocumentAnalysis = {
        id: analysis?.id ?? generateId(),
        documentId: document.id,
        title: payload.analysis.title,
        author: payload.analysis.author,
        detectedLanguage: payload.analysis.detectedLanguage,
        documentType: payload.analysis.documentType,
        mainTopic: payload.analysis.mainTopic,
        bookSummary: payload.analysis.bookSummary,
        methodology: payload.analysis.methodology,
        idealClient: payload.analysis.idealClient,
        tableOfContentsText: payload.analysis.tableOfContentsText,
        tocSource: payload.analysis.tocSource,
        analyzedAt: now,
        providerId: activeProvider.id,
        modelId: actualModelId,
        requestedModelId: payload.requestedModelId || targetModelId,
        fallbackTriggered: Boolean(payload.fallbackTriggered),
        fallbackReason: payload.fallbackReason,
        tokensUsed: tokensIn + tokensOut,
        costUsd: analysisCost,
      };

      await repo.saveAnalysis(newAnalysis);
      await repo.saveSections(newSections);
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
        detail: `${newSections.length} capítulos/secciones detectados (${newAnalysis.detectedLanguage}) · Modelo: ${actualModelId}`,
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
          : `Resumen general e índice listos (${newSections.length} capítulos/partes).`,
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

  const toggleSectionSelected = async (sec: DocumentSection) => {
    await getRepository().updateSection({
      ...sec,
      selectedForTranslation: !sec.selectedForTranslation,
    });
    await onUpdated();
  };

  const updateSectionTitle = async (sec: DocumentSection, newTitle: string) => {
    const clean = newTitle.trim();
    if (!clean || clean === sec.title) return;
    await getRepository().updateSection({ ...sec, title: clean });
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

  const selectAll = async (selected: boolean) => {
    const repo = getRepository();
    const updated = sections.map((s) => ({
      ...s,
      selectedForTranslation: selected,
    }));
    await repo.saveSections(updated);
    await onUpdated();
  };

  const selectedCount = sections.filter((s) => s.selectedForTranslation).length;

  const fallbackTocText = React.useMemo(
    () =>
      sections
        .map((s, idx) => `${s.level > 1 ? '   ' : ''}${idx + 1}. ${s.title}`)
        .join('\n'),
    [sections]
  );

  const displayTocText = analysis?.tableOfContentsText?.trim() || fallbackTocText;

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

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div>
            <h2 className="text-base font-medium text-[var(--text)]">
              Análisis del documento con IA
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Extrae metadatos, resumen ejecutivo, método, cliente ideal e índice por capítulos.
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
            disabled={textProviders.length === 0}
          >
            <Sparkles className="w-4 h-4" />
            <span>{analysis ? 'Re-analizar estructura' : 'Analizar estructura'}</span>
          </Button>
        </CardHeader>
        <CardBody className="space-y-4">
          {textProviders.length === 0 && (
            <AlertBanner tone="warning" title="Sin proveedor de texto activo">
              Activa al menos un proveedor de IA de texto en Configuración &gt; Proveedores de
              IA para analizar documentos.
            </AlertBanner>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel htmlFor="analyze-provider">Proveedor de IA</FieldLabel>
              <SelectInput
                id="analyze-provider"
                value={activeProvider?.id ?? ''}
                onChange={(e) => setSelectedProviderId(e.target.value as ProviderId)}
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
                onChange={(e) => setSelectedModelId(e.target.value)}
              >
                {(activeProvider?.models ?? []).map((m) => (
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
                  onClick={() => void handleRunAnalysis()}
                >
                  Reintentar análisis
                </Button>
                {activeProvider?.id === 'gemini' &&
                  effectiveModelId !== 'gemini-3.5-flash-lite' &&
                  activeProvider.models.some((m) => m.id === 'gemini-3.5-flash-lite') && (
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
                <div className="flex items-center gap-6">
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

      {!analysis && sections.length === 0 ? (
        <Card>
          <CardBody className="py-10 text-center text-sm text-[var(--text-muted)]">
            <FileSearch className="w-8 h-8 mx-auto mb-2 opacity-60" />
            <p>
              Pulsa &ldquo;Analizar estructura&rdquo; para obtener el resumen general del libro,
              el cliente ideal, el método y su índice por capítulos.
            </p>
          </CardBody>
        </Card>
      ) : (
        <>
          {/* Resumen general del libro (debajo de metadata, antes del índice) */}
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
                      Qué es, por qué importa, problema y solución, método y audiencia ideal.
                    </p>
                  </div>
                </div>
              </CardHeader>
              <CardBody className="space-y-4 text-sm">
                {analysis.bookSummary || analysis.methodology || analysis.idealClient ? (
                  <>
                    {analysis.bookSummary && (
                      <div className="space-y-1">
                        <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                          De qué trata, por qué importa y qué problema resuelve
                        </h4>
                        <p className="text-[var(--text)] whitespace-pre-line leading-relaxed">
                          {analysis.bookSummary}
                        </p>
                      </div>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[var(--border)]">
                      {analysis.methodology && (
                        <div className="p-3.5 rounded-[6px] bg-[var(--surface-secondary)] border border-[var(--border)] space-y-1">
                          <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                            Método o mecanismo del libro
                          </h4>
                          <p className="text-sm text-[var(--text)] whitespace-pre-line leading-relaxed">
                            {analysis.methodology}
                          </p>
                        </div>
                      )}
                      {analysis.idealClient && (
                        <div className="p-3.5 rounded-[6px] bg-[var(--surface-secondary)] border border-[var(--border)] space-y-1">
                          <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                            Cliente ideal y perfiles que se benefician
                          </h4>
                          <p className="text-sm text-[var(--text)] whitespace-pre-line leading-relaxed">
                            {analysis.idealClient}
                          </p>
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-[var(--text-muted)]">
                    Este documento fue analizado con la versión anterior. Pulsa
                    &ldquo;Re-analizar estructura&rdquo; para generar el resumen ejecutivo
                    completo, método, cliente ideal e índice textual.
                  </p>
                )}
              </CardBody>
            </Card>
          )}

          {/* Índice puro texto (solo lectura visual, antes de traducir) */}
          {(displayTocText || sections.length > 0) && (
            <Card>
              <CardHeader className="flex-wrap">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <ListOrdered className="w-4 h-4 text-[var(--primary)]" />
                  <div>
                    <h3 className="text-base font-medium text-[var(--text)]">
                      Índice del libro
                    </h3>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5">
                      Vista textual limpia de la estructura del documento.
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
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleCopyToc()}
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
                    onClick={onGoToTranslate}
                    disabled={sections.length === 0}
                  >
                    Ir a Traducir por capítulos
                  </Button>
                </div>
              </CardHeader>
              <CardBody>
                <pre className="p-4 rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] text-sm text-[var(--text)] whitespace-pre-wrap leading-relaxed max-h-[420px] overflow-y-auto font-sans">
                  {displayTocText}
                </pre>
              </CardBody>
            </Card>
          )}

          {/* Ajuste avanzado colapsado por si el usuario quiere editar títulos o capítulos */}
          {sections.length > 0 && (
            <details className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)]">
              <summary className="px-4 py-3 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer select-none flex items-center justify-between">
                <span>
                  Ajuste avanzado de capítulos detectados ({sections.length} entradas ·{' '}
                  {selectedCount} marcadas para traducir)
                </span>
              </summary>
              <div className="px-4 pb-4 pt-2 border-t border-[var(--border)] space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <p className="text-xs text-[var(--text-muted)]">
                    También puedes seleccionar o traducir capítulos directamente desde la pestaña{' '}
                    <strong>Traducir</strong>.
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
                  {sections.map((sec) => {
                    const typeMeta = SECTION_TYPE_LABEL[sec.type] ?? SECTION_TYPE_LABEL.otro;
                    return (
                      <div
                        key={sec.id}
                        className="p-3 flex items-start gap-3 hover:bg-[var(--surface-secondary)] transition-colors"
                      >
                        <input
                          type="checkbox"
                          checked={sec.selectedForTranslation}
                          onChange={() => toggleSectionSelected(sec)}
                          aria-label={`Seleccionar ${sec.title}`}
                          className="mt-1 rounded border-[var(--border)] cursor-pointer"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <input
                              type="text"
                              defaultValue={sec.title}
                              onBlur={(e) => updateSectionTitle(sec, e.target.value)}
                              aria-label={`Título de sección ${sec.order}`}
                              className="text-sm font-medium text-[var(--text)] bg-transparent border-b border-transparent hover:border-[var(--border)] focus:border-[var(--primary)] focus:outline-none min-w-[220px] flex-1"
                            />
                            <StatusBadge tone={typeMeta.tone} label={typeMeta.label} />
                            {sec.isTranslated && (
                              <StatusBadge tone="success" label="Traducida" />
                            )}
                          </div>
                          <p className="text-xs text-[var(--text-muted)] mt-1 tabular-nums">
                            Páginas {sec.startPage}–{sec.endPage} ·{' '}
                            {formatNumber(sec.wordCount)} palabras · Nivel {sec.level}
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
        description="¿Deseas volver a analizar este documento? Se regenerará el resumen general, el índice y la lista de capítulos."
        confirmLabel="Sí, re-analizar"
        danger
        loading={analyzing}
        onConfirm={() => {
          setConfirmReanalyzeOpen(false);
          void handleRunAnalysis();
        }}
        onCancel={() => setConfirmReanalyzeOpen(false)}
      />
    </div>
  );
}
