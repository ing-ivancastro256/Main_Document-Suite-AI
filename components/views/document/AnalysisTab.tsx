'use client';

import * as React from 'react';
import { Sparkles, CheckSquare, Square, FileSearch } from 'lucide-react';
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
import { getRepository } from '@/lib/repositories';
import {
  computeCostUsd,
  getFullSectionText,
  shouldSummarizeSection,
  sliceSectionForSummary,
} from '@/lib/translation/text-utils';
import type {
  AIProviderConfig,
  DocumentAnalysis,
  DocumentRecord,
  DocumentSection,
  ProviderId,
  SectionType,
} from '@/lib/types/domain';
import { formatDateTime, formatNumber, formatUsd, generateId } from '@/lib/utils';

const SECTION_TYPE_LABEL: Record<SectionType, { label: string; tone: StatusTone }> = {
  portada: { label: 'Portada', tone: 'neutral' },
  copyright: { label: 'Copyright', tone: 'neutral' },
  descargo: { label: 'Descargo', tone: 'neutral' },
  indice: { label: 'Índice', tone: 'neutral' },
  capitulo: { label: 'Capítulo', tone: 'info' },
  anexo: { label: 'Anexo', tone: 'info' },
  otro: { label: 'Sección', tone: 'neutral' },
};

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
  const [summarizingProgress, setSummarizingProgress] = React.useState<{
    done: number;
    total: number;
  } | null>(null);

  const handleRunAnalysis = async () => {
    if (!activeProvider || !effectiveModelId) {
      notify({
        tone: 'error',
        title: 'Configura un proveedor de IA activo en Configuración primero.',
      });
      return;
    }

    setAnalyzing(true);
    try {
      const startText = buildAnalysisStartText(document.pages);
      const candidatesText = extractCandidateHeadings(document.pages);

      const res = await fetch('/api/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerId: activeProvider.id,
          modelId: effectiveModelId,
          apiKey: activeProvider.apiKey,
          pageCount: document.pageCount,
          startText,
          candidatesText,
        }),
      });

      const payload = (await res.json()) as {
        error?: string;
        analysis?: {
          title: string;
          author?: string;
          detectedLanguage: string;
          documentType: string;
          mainTopic: string;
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
      };

      if (!res.ok || !payload.analysis || !payload.sections) {
        throw new Error(payload.error || 'Error al analizar el documento.');
      }

      const modelRate = activeProvider.models.find((m) => m.id === effectiveModelId);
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
        analyzedAt: now,
        providerId: activeProvider.id,
        modelId: effectiveModelId,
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
        detail: `${newSections.length} secciones detectadas (${newAnalysis.detectedLanguage})`,
        costUsd: analysisCost,
        createdAt: now,
      });

      await onUpdated();
      notify({
        tone: 'success',
        title: 'Análisis completado',
        description: `Se detectaron ${newSections.length} secciones. Generando resúmenes...`,
      });

      // Generate summaries up to 3 parallel calls for eligible sections (>600 chars, not portada/copyright/descargo)
      const eligible = newSections.filter((sec) => {
        const text = getFullSectionText(document.pages, sec);
        return shouldSummarizeSection(sec, text);
      });

      if (eligible.length > 0) {
        setSummarizingProgress({ done: 0, total: eligible.length });
        let doneCount = 0;
        const queue = [...eligible];

        const worker = async () => {
          while (queue.length > 0) {
            const sec = queue.shift();
            if (!sec) break;
            const rawText = getFullSectionText(document.pages, sec);
            const sliced = sliceSectionForSummary(rawText);
            try {
              const sumRes = await fetch('/api/ai/summarize', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  providerId: activeProvider.id,
                  modelId: effectiveModelId,
                  apiKey: activeProvider.apiKey,
                  sectionTitle: sec.title,
                  sectionText: sliced,
                }),
              });
              const sumJson = (await sumRes.json()) as { summary?: string };
              if (sumRes.ok && sumJson.summary) {
                await repo.updateSection({ ...sec, summary: sumJson.summary.trim() });
              }
            } catch {
              // Keep section without summary on individual failure
            } finally {
              doneCount += 1;
              setSummarizingProgress({ done: doneCount, total: eligible.length });
            }
          }
        };

        await Promise.all([worker(), worker(), worker()]);
        setSummarizingProgress(null);
        await onUpdated();
        notify({ tone: 'success', title: 'Resúmenes por sección generados' });
      }
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Error en el análisis',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setAnalyzing(false);
      setSummarizingProgress(null);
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

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div>
            <h2 className="text-base font-medium text-[var(--text)]">
              Análisis de estructura con IA
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Detecta título, autor, idioma original, índice real de páginas y resúmenes por
              sección.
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

          {summarizingProgress && (
            <AlertBanner tone="info" title="Generando resúmenes por sección">
              Procesando resúmenes en paralelo ({summarizingProgress.done} de{' '}
              {summarizingProgress.total})...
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
                  Analizado el {formatDateTime(analysis.analyzedAt)} ·{' '}
                  {formatNumber(analysis.tokensUsed)} tokens · Costo:{' '}
                  {formatUsd(analysis.costUsd)}
                </p>
              </div>
            </div>
          )}
        </CardBody>
      </Card>

      {sections.length === 0 ? (
        <Card>
          <CardBody className="py-10 text-center text-sm text-[var(--text-muted)]">
            <FileSearch className="w-8 h-8 mx-auto mb-2 opacity-60" />
            <p>
              Pulsa &ldquo;Analizar estructura&rdquo; para detectar capítulos, rangos de
              páginas y generar resúmenes antes de traducir.
            </p>
          </CardBody>
        </Card>
      ) : (
        <Card>
          <CardHeader className="flex-wrap">
            <div>
              <h3 className="text-base font-medium text-[var(--text)]">
                Secciones detectadas ({sections.length})
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                {selectedCount} seleccionadas para traducir. Puedes editar títulos o ajustar
                la selección.
              </p>
            </div>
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
              <Button
                size="sm"
                variant="primary"
                onClick={onGoToTranslate}
                disabled={selectedCount === 0}
              >
                Ir a Traducir ({selectedCount})
              </Button>
            </div>
          </CardHeader>
          <div className="divide-y divide-[var(--border)]">
            {sections.map((sec) => {
              const typeMeta = SECTION_TYPE_LABEL[sec.type] ?? SECTION_TYPE_LABEL.otro;
              return (
                <div
                  key={sec.id}
                  className="p-4 flex items-start gap-3 hover:bg-[var(--surface-secondary)] transition-colors"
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
                      Páginas {sec.startPage}–{sec.endPage} · {formatNumber(sec.wordCount)}{' '}
                      palabras · Nivel {sec.level}
                    </p>
                    {sec.summary && (
                      <p className="mt-2 text-xs text-[var(--text)] bg-[var(--surface-secondary)] border border-[var(--border)] rounded-[6px] px-3 py-2 leading-relaxed">
                        {sec.summary}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}
      <ConfirmModal
        open={confirmReanalyzeOpen}
        title="Re-analizar estructura del documento"
        description="¿Deseas volver a analizar este documento? Se reemplazará la lista actual de secciones detectadas y sus resúmenes."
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
