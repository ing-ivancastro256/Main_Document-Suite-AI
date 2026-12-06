'use client';

import * as React from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Eye,
  FileSearch,
  FolderInput,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useApp } from '@/components/providers/AppProviders';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { cleanStoredDocumentPages } from '@/lib/documents/page-cleaner';
import { countWords } from '@/lib/guion-yt/processing';
import { listGuionYtDocuments } from '@/lib/guion-yt/storage';
import type { GuionYtDocumentRecord } from '@/lib/guion-yt/types';
import { invokeMultifuenteJsonPrompt } from '@/lib/multifuente/client-ai';
import {
  buildFullTextFromPages,
  readSourceUploadFile,
  resequenceSources,
} from '@/lib/multifuente/processing';
import type {
  MultifuenteProject,
  MultifuenteSource,
  MultifuenteSourceAnalysis,
} from '@/lib/multifuente/types';
import { getRepository } from '@/lib/repositories';
import type { AIProviderConfig, DocumentRecord } from '@/lib/types/domain';
import { cn, formatNumber, generateId } from '@/lib/utils';

interface RawSourceAnalysisJson {
  detectedTitle?: string;
  authorOrOrigin?: string;
  detectedLanguage?: string;
  mainTopic?: string;
  executiveSummary?: string;
  methodology?: string;
  idealAudience?: string;
  keyTakeaways?: string[];
  internalToc?: Array<{
    level?: number;
    title?: string;
    summary?: string;
  }>;
}

export function MultifuenteSourcesTab({
  project,
  activeProvider,
  effectiveModelId,
  onUpdateProject,
  onGoToIndex,
}: {
  project: MultifuenteProject;
  activeProvider: AIProviderConfig | null;
  effectiveModelId: string;
  onUpdateProject: (
    updater: (prev: MultifuenteProject) => MultifuenteProject
  ) => Promise<MultifuenteProject>;
  onGoToIndex: () => void;
}) {
  const { notify } = useApp();
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);
  const [expandedSourceIds, setExpandedSourceIds] = React.useState<Record<string, boolean>>({});
  const [analyzingIds, setAnalyzingIds] = React.useState<Record<string, boolean>>({});
  const [batchAnalyzing, setBatchAnalyzing] = React.useState(false);

  // Modal importador desde Biblioteca / Guión YT a PDF
  const [importModalOpen, setImportModalOpen] = React.useState(false);
  const [importTab, setImportTab] = React.useState<'guion-yt' | 'biblioteca'>('guion-yt');
  const [guionDocs, setGuionDocs] = React.useState<GuionYtDocumentRecord[]>([]);
  const [libraryDocs, setLibraryDocs] = React.useState<DocumentRecord[]>([]);
  const [loadingImports, setLoadingImports] = React.useState(false);

  const toggleExpand = (id: string) => {
    setExpandedSourceIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const added: MultifuenteSource[] = [];
    for (const file of files) {
      try {
        const src = await readSourceUploadFile(file);
        added.push(src);
      } catch (err) {
        notify({
          tone: 'error',
          title: `No se pudo leer ${file.name}`,
          description: err instanceof Error ? err.message : undefined,
        });
      }
    }

    if (added.length > 0) {
      await onUpdateProject((prev) => ({
        ...prev,
        sources: resequenceSources([...prev.sources, ...added]),
      }));
      notify({
        tone: 'success',
        title: `${added.length === 1 ? 'Fuente cargada' : `${added.length} fuentes cargadas`}`,
        description: 'Ahora puedes analizarlas individualmente o todas a la vez.',
      });
    }
  };

  const openImportModal = async () => {
    setImportModalOpen(true);
    setLoadingImports(true);
    try {
      const [ytList, libList] = await Promise.all([
        listGuionYtDocuments().catch(() => []),
        getRepository().listDocuments().catch(() => []),
      ]);
      setGuionDocs(
        ytList.filter((d) => (d.refinerOutput || d.formatterOutput || d.rawTranscript).trim())
      );
      setLibraryDocs(libList.filter((d) => d.pages.length > 0));
    } finally {
      setLoadingImports(false);
    }
  };

  const handleImportGuionYt = async (doc: GuionYtDocumentRecord) => {
    const body = (doc.persuaderOutput || doc.refinerOutput || doc.formatterOutput || doc.rawTranscript).trim();
    if (!body) return;
    const newSource: MultifuenteSource = {
      id: generateId(),
      code: 'F1',
      order: 1,
      title: doc.title,
      fileName: doc.sourceFileName || `${doc.title}.md`,
      fileType: 'GUIÓN YT',
      originKind: 'guion-yt',
      originId: doc.id,
      pageCount: Math.max(1, Math.ceil(body.length / 2600)),
      wordCount: countWords(body),
      charCount: body.length,
      cleanedPages: [{ pageNumber: 1, text: body }],
      fullText: body,
    };

    await onUpdateProject((prev) => ({
      ...prev,
      sources: resequenceSources([...prev.sources, newSource]),
    }));
    setImportModalOpen(false);
    notify({
      tone: 'success',
      title: 'Fuente importada desde Guión YT a PDF',
      description: doc.title,
    });
  };

  const handleImportLibraryDoc = async (doc: DocumentRecord) => {
    const cleaned = cleanStoredDocumentPages(doc.pages);
    const fullText = buildFullTextFromPages(cleaned);
    if (!fullText) return;
    const newSource: MultifuenteSource = {
      id: generateId(),
      code: 'F1',
      order: 1,
      title: doc.title,
      fileName: doc.fileName,
      fileType: doc.fileType.toUpperCase(),
      originKind: 'biblioteca',
      originId: doc.id,
      pageCount: doc.pageCount,
      wordCount: countWords(fullText),
      charCount: fullText.length,
      cleanedPages: cleaned,
      fullText,
    };

    await onUpdateProject((prev) => ({
      ...prev,
      sources: resequenceSources([...prev.sources, newSource]),
    }));
    setImportModalOpen(false);
    notify({
      tone: 'success',
      title: 'Documento importado desde Biblioteca',
      description: doc.title,
    });
  };

  const handleRemoveSource = async (sourceId: string) => {
    await onUpdateProject((prev) => ({
      ...prev,
      sources: resequenceSources(prev.sources.filter((s) => s.id !== sourceId)),
    }));
  };

  const analyzeSingleSource = async (source: MultifuenteSource) => {
    if (!activeProvider || !effectiveModelId) {
      notify({
        tone: 'warning',
        title: 'Modelo de IA requerido',
        description: 'Configura y verifica un proveedor activo para analizar las fuentes.',
      });
      return false;
    }

    setAnalyzingIds((prev) => ({ ...prev, [source.id]: true }));

    try {
      const compactText =
        source.fullText.length > 42000
          ? `${source.fullText.slice(0, 28000)}\n\n[... extracto intermedio omitido por longitud ...]\n\n${source.fullText.slice(-12000)}`
          : source.fullText;

      const res = await invokeMultifuenteJsonPrompt<RawSourceAnalysisJson>({
        functionId: 'multifuente-source-analyzer',
        providerId: activeProvider.id,
        modelId: effectiveModelId,
        apiKey: activeProvider.apiKey,
        vars: {
          source_title: source.title,
          page_count: source.pageCount,
          word_count: source.wordCount,
          project_topic: project.topic || project.title || 'Documento multifuente',
          target_language: project.targetLanguage || 'Español',
          source_text: compactText,
        },
        userInstructionPrefix: `Analiza la fuente "${source.title}" y entrega únicamente el JSON solicitado.`,
      });

      const analysis: MultifuenteSourceAnalysis = {
        detectedTitle: res.data.detectedTitle?.trim() || source.title,
        authorOrOrigin: res.data.authorOrOrigin?.trim() || 'No especificado',
        detectedLanguage: res.data.detectedLanguage?.trim() || 'No detectado',
        mainTopic: res.data.mainTopic?.trim() || '',
        executiveSummary: res.data.executiveSummary?.trim() || '',
        methodology: res.data.methodology?.trim() || '',
        idealAudience: res.data.idealAudience?.trim() || '',
        keyTakeaways: Array.isArray(res.data.keyTakeaways)
          ? res.data.keyTakeaways.map((k) => String(k).trim()).filter(Boolean)
          : [],
        internalToc: Array.isArray(res.data.internalToc)
          ? res.data.internalToc
              .filter((t) => t && t.title?.trim())
              .map((t) => ({
                level: t.level === 2 ? 2 : t.level === 3 ? 3 : 1,
                title: t.title!.trim(),
                summary: t.summary?.trim(),
              }))
          : [],
        analyzedAt: new Date().toISOString(),
        modelId: res.usedModelId,
        tokensUsed: res.tokensIn + res.tokensOut,
      };

      await onUpdateProject((prev) => ({
        ...prev,
        sources: prev.sources.map((s) =>
          s.id === source.id
            ? {
                ...s,
                analysis,
                analysisError: undefined,
              }
            : s
        ),
      }));

      setExpandedSourceIds((prev) => ({ ...prev, [source.id]: true }));
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo analizar esta fuente.';
      await onUpdateProject((prev) => ({
        ...prev,
        sources: prev.sources.map((s) =>
          s.id === source.id ? { ...s, analysisError: msg } : s
        ),
      }));
      notify({
        tone: 'error',
        title: `Error al analizar ${source.code}`,
        description: msg,
      });
      return false;
    } finally {
      setAnalyzingIds((prev) => ({ ...prev, [source.id]: false }));
    }
  };

  const handleAnalyzePending = async () => {
    const pending = project.sources.filter((s) => !s.analysis);
    if (pending.length === 0) return;

    setBatchAnalyzing(true);
    let okCount = 0;
    for (const src of pending) {
      const ok = await analyzeSingleSource(src);
      if (ok) okCount += 1;
    }
    setBatchAnalyzing(false);

    if (okCount > 0) {
      notify({
        tone: 'success',
        title: `Análisis completado (${okCount} de ${pending.length})`,
        description: 'Revisa los resúmenes con el botón Ver y avanza al Índice Maestro.',
      });
    }
  };

  const analyzedCount = project.sources.filter((s) => Boolean(s.analysis)).length;
  const pendingCount = project.sources.length - analyzedCount;
  const readyForMasterIndex = analyzedCount >= 2;

  return (
    <div className="space-y-5">
      {/* Zona de carga */}
      <Card>
        <CardHeader>
          <div>
            <h2 className="text-base font-medium text-[var(--text)]">
              Cargar fuentes documentales (mínimo 2 recomendado)
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Sube reportes PDF, Word (.docx), Markdown (.md), TXT o importa textos ya refinados desde Guión YT a PDF y Biblioteca.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Button variant="secondary" size="sm" onClick={openImportModal}>
              <FolderInput className="w-4 h-4" />
              Importar de Suite
            </Button>
            {pendingCount > 0 && (
              <Button
                variant="primary"
                size="sm"
                loading={batchAnalyzing}
                disabled={!activeProvider || !effectiveModelId}
                onClick={handleAnalyzePending}
              >
                <Sparkles className="w-4 h-4" />
                Analizar pendientes ({pendingCount})
              </Button>
            )}
          </div>
        </CardHeader>
        <CardBody className="space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (e.dataTransfer.files?.length) {
                void handleFilesSelected(e.dataTransfer.files);
              }
            }}
            onClick={() => fileInputRef.current?.click()}
            className={cn(
              'rounded-[8px] border border-dashed px-6 py-7 text-center transition-colors cursor-pointer',
              isDragging
                ? 'border-[var(--primary)] bg-[var(--active-bg)]/40'
                : 'border-[var(--border)] bg-[var(--surface-secondary)] hover:border-[var(--border-hover)]'
            )}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.docx,.md,.markdown,.txt"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void handleFilesSelected(e.target.files);
                  e.target.value = '';
                }
              }}
            />
            <Upload className="w-6 h-6 mx-auto mb-2 text-[var(--primary)]" />
            <p className="text-sm font-medium text-[var(--text)]">
              Arrastra tus archivos aquí o haz clic para seleccionarlos
            </p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Admite PDF, Word (.docx), Markdown (.md) y TXT · Limpieza automática de cabeceras, pies de página y numeración
            </p>
          </div>

          {project.sources.length === 1 && (
            <AlertBanner tone="info">
              Tienes 1 fuente cargada. Sube al menos 1 fuente más para combinar y curar contenido original entre varias referencias.
            </AlertBanner>
          )}
        </CardBody>
      </Card>

      {/* Lista de fuentes con tarjetas colapsables y botón "Ver" */}
      {project.sources.length === 0 ? (
        <Card>
          <CardBody className="py-12 text-center">
            <FileSearch className="w-8 h-8 mx-auto mb-2 text-[var(--text-muted)] opacity-60" />
            <p className="text-sm font-medium text-[var(--text)]">
              Aún no hay fuentes en este proyecto
            </p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Sube entre 2 y 5 documentos relacionados para analizar cada uno y crear tu índice único.
            </p>
          </CardBody>
        </Card>
      ) : (
        <div className="space-y-3">
          {project.sources.map((src) => {
            const isExpanded = Boolean(expandedSourceIds[src.id]);
            const isAnalyzing = Boolean(analyzingIds[src.id]);
            const hasAnalysis = Boolean(src.analysis);

            return (
              <Card key={src.id}>
                <CardBody className="p-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] tabular-nums">
                        <span className="font-semibold text-[var(--primary)]">{src.code}</span>
                        <span aria-hidden="true">·</span>
                        <span>{src.fileType}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {formatNumber(src.pageCount)} {src.pageCount === 1 ? 'pág.' : 'págs.'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatNumber(src.wordCount)} palabras</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatNumber(src.charCount)} car.</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={cn(
                            'font-medium',
                            hasAnalysis ? 'text-[var(--success-text)]' : 'text-[var(--text-muted)]'
                          )}
                        >
                          {hasAnalysis ? 'Analizado' : 'Pendiente de análisis'}
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-[var(--text)] mt-1 truncate">
                        {src.analysis?.detectedTitle || src.title}
                      </h3>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      <Button
                        size="sm"
                        variant={hasAnalysis ? 'secondary' : 'primary'}
                        loading={isAnalyzing}
                        disabled={batchAnalyzing || !activeProvider || !effectiveModelId}
                        onClick={() => void analyzeSingleSource(src)}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {hasAnalysis ? 'Re-analizar' : 'Analizar'}
                      </Button>

                      {hasAnalysis && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => toggleExpand(src.id)}
                          aria-expanded={isExpanded}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Ver
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </Button>
                      )}

                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Eliminar ${src.code}`}
                        onClick={() => void handleRemoveSource(src.id)}
                      >
                        <Trash2 className="w-4 h-4 text-[var(--danger)]" />
                      </Button>
                    </div>
                  </div>

                  {src.analysisError && (
                    <AlertBanner tone="error" className="mt-3">
                      {src.analysisError}
                    </AlertBanner>
                  )}

                  <AnimatePresence initial={false}>
                    {hasAnalysis && isExpanded && src.analysis && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.18 }}
                        className="overflow-hidden"
                      >
                        <div className="mt-4 pt-4 border-t border-[var(--border)] space-y-4 text-sm">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="space-y-2">
                              <div>
                                <span className="text-xs text-[var(--text-muted)] block">
                                  Resumen ejecutivo de la fuente
                                </span>
                                <p className="text-[var(--text)] leading-relaxed mt-0.5">
                                  {src.analysis.executiveSummary}
                                </p>
                              </div>
                              {src.analysis.methodology && (
                                <div>
                                  <span className="text-xs text-[var(--text-muted)] block">
                                    Método / Enfoque central
                                  </span>
                                  <p className="text-[var(--text)] leading-relaxed mt-0.5">
                                    {src.analysis.methodology}
                                  </p>
                                </div>
                              )}
                              {src.analysis.idealAudience && (
                                <div>
                                  <span className="text-xs text-[var(--text-muted)] block">
                                    Audiencia / Lector ideal
                                  </span>
                                  <p className="text-[var(--text)] mt-0.5">
                                    {src.analysis.idealAudience}
                                  </p>
                                </div>
                              )}
                            </div>

                            <div className="space-y-3">
                              {src.analysis.keyTakeaways.length > 0 && (
                                <div>
                                  <span className="text-xs text-[var(--text-muted)] block">
                                    Ideas clave y datos extraídos
                                  </span>
                                  <ul className="mt-1 space-y-1 text-xs text-[var(--text)]">
                                    {src.analysis.keyTakeaways.map((item, idx) => (
                                      <li key={idx} className="flex items-start gap-2">
                                        <span className="text-[var(--primary)] font-semibold">•</span>
                                        <span>{item}</span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}

                              {src.analysis.internalToc.length > 0 && (
                                <div>
                                  <span className="text-xs text-[var(--text-muted)] block">
                                    Estructura / Índice interno detectado
                                  </span>
                                  <div className="mt-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] p-3 space-y-1 max-h-56 overflow-y-auto">
                                    {src.analysis.internalToc.map((item, idx) => (
                                      <div
                                        key={idx}
                                        className={cn(
                                          'text-xs text-[var(--text)]',
                                          item.level === 1 && 'font-semibold pt-1 first:pt-0',
                                          item.level === 2 && 'pl-3 text-[var(--text-muted)]',
                                          item.level === 3 && 'pl-6 text-[var(--text-muted)]'
                                        )}
                                      >
                                        {item.title}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}

      {/* Barra inferior de paso al Índice Único */}
      {project.sources.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[var(--border)]">
          <p className="text-xs text-[var(--text-muted)] tabular-nums">
            {analyzedCount} de {project.sources.length} fuentes analizadas ·{' '}
            {readyForMasterIndex
              ? 'Listo para cruzar fuentes o cargar tu propio índice.'
              : 'Analiza al menos 2 fuentes para habilitar el Índice Maestro.'}
          </p>
          <Button
            variant="brand"
            disabled={!readyForMasterIndex}
            onClick={onGoToIndex}
          >
            <span>Crear índice único</span>
            <ArrowRight className="w-4 h-4" />
          </Button>
        </div>
      )}

      {/* Modal importar desde Suite */}
      {importModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl rounded-[8px] bg-[var(--surface)] border border-[var(--border)] shadow-xl flex flex-col max-h-[85vh]">
            <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between">
              <div>
                <h3 className="text-base font-medium text-[var(--text)]">
                  Importar fuente desde Document Suite AI
                </h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Reutiliza guiones ya formateados/refinados o documentos de tu Biblioteca.
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setImportModalOpen(false)}>
                Cerrar
              </Button>
            </div>

            <div className="px-5 pt-3 flex items-center gap-2 border-b border-[var(--border)]">
              <button
                type="button"
                onClick={() => setImportTab('guion-yt')}
                className={cn(
                  'px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap',
                  importTab === 'guion-yt'
                    ? 'border-[var(--primary)] text-[var(--primary)]'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text)]'
                )}
              >
                Guión YT a PDF ({guionDocs.length})
              </button>
              <button
                type="button"
                onClick={() => setImportTab('biblioteca')}
                className={cn(
                  'px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap',
                  importTab === 'biblioteca'
                    ? 'border-[var(--primary)] text-[var(--primary)]'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text)]'
                )}
              >
                Biblioteca de documentos ({libraryDocs.length})
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-2">
              {loadingImports ? (
                <p className="text-sm text-[var(--text-muted)] text-center py-8">
                  Cargando documentos disponibles…
                </p>
              ) : importTab === 'guion-yt' ? (
                guionDocs.length === 0 ? (
                  <p className="text-sm text-[var(--text-muted)] text-center py-8">
                    No hay documentos guardados en Guión YT a PDF.
                  </p>
                ) : (
                  guionDocs.map((doc) => {
                    const effective =
                      doc.persuaderOutput || doc.refinerOutput || doc.formatterOutput || doc.rawTranscript;
                    return (
                      <div
                        key={doc.id}
                        className="p-3 rounded-[6px] border border-[var(--border)] flex items-center justify-between gap-3 hover:bg-[var(--surface-secondary)]"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[var(--text)] truncate">
                            {doc.title}
                          </p>
                          <p className="text-xs text-[var(--text-muted)] tabular-nums mt-0.5">
                            {doc.persuaderOutput
                              ? 'Versión persuasiva (2.2)'
                              : doc.refinerOutput
                                ? 'Versión refinada (2.1)'
                                : 'Formateado (2)'}{' '}
                            · {formatNumber(countWords(effective))} palabras
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => void handleImportGuionYt(doc)}
                        >
                          Agregar fuente
                        </Button>
                      </div>
                    );
                  })
                )
              ) : libraryDocs.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)] text-center py-8">
                  No hay documentos subidos en Biblioteca.
                </p>
              ) : (
                libraryDocs.map((doc) => (
                  <div
                    key={doc.id}
                    className="p-3 rounded-[6px] border border-[var(--border)] flex items-center justify-between gap-3 hover:bg-[var(--surface-secondary)]"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[var(--text)] truncate">
                        {doc.title}
                      </p>
                      <p className="text-xs text-[var(--text-muted)] tabular-nums mt-0.5">
                        {doc.fileType.toUpperCase()} · {formatNumber(doc.pageCount)} págs.
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => void handleImportLibraryDoc(doc)}
                    >
                      Agregar fuente
                    </Button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
