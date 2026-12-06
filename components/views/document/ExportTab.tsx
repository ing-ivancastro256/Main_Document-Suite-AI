'use client';

import * as React from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  FileText,
  Languages,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { TranslatedTextRenderer } from '@/components/views/document/TranslatedTextRenderer';
import { getEnabledModels, getReadyTextProviders } from '@/lib/ai/provider-filters';
import { exportDocumentToDocx } from '@/lib/pdf/export-docx';
import {
  buildExportMarkdown,
  buildExportPlainText,
  buildExportSections,
  exportDocumentToPdf,
  formatHeadingWithLevelPrefix,
  looksUntranslatedHeadingText,
  type ExportOptions,
} from '@/lib/pdf/export-pdf';
import { getRepository } from '@/lib/repositories';
import { applyOriginalTermParens } from '@/lib/translation/text-utils';
import type {
  AIProviderConfig,
  DocumentAnalysis,
  DocumentRecord,
  DocumentSection,
  TranslationBlock,
  TranslationJob,
} from '@/lib/types/domain';
import { cn, formatNumber, generateId, parseJsonResponseSafely } from '@/lib/utils';

interface TranslatedChapterEntry {
  section: DocumentSection;
  displayTitle: string;
  blocks: TranslationBlock[];
  paragraphs: string[];
  charCount: number;
}

function buildSafeFilename(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9áéíóúñ_-]+/gi, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'documento';
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = window.document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ExportTab({
  document: docRecord,
  analysis,
  sections,
  providers = [],
  activeJob,
  blocks,
  onUpdated,
  onGoToTranslate,
}: {
  document: DocumentRecord;
  analysis: DocumentAnalysis | null;
  sections: DocumentSection[];
  providers?: AIProviderConfig[];
  activeJob: TranslationJob | null;
  blocks: TranslationBlock[];
  onUpdated?: () => Promise<void>;
  onGoToTranslate?: () => void;
}) {
  const { notify } = useApp();

  const [exportingAllPdf, setExportingAllPdf] = React.useState(false);
  const [exportingAllDocx, setExportingAllDocx] = React.useState(false);
  const [exportingChapterPdfId, setExportingChapterPdfId] = React.useState<
    string | null
  >(null);
  const [exportingChapterDocxId, setExportingChapterDocxId] = React.useState<
    string | null
  >(null);
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);
  const [includeMeaningParens, setIncludeMeaningParens] = React.useState(false);
  const [includeHeadingLabels, setIncludeHeadingLabels] = React.useState(true);
  const [translatingTitles, setTranslatingTitles] = React.useState(false);
  const [fallbackDocTitleEs, setFallbackDocTitleEs] = React.useState<string | null>(
    null
  );
  const [modalEntry, setModalEntry] =
    React.useState<TranslatedChapterEntry | null>(null);

  const autoTranslatedDocRef = React.useRef<string | null>(null);

  const rawDocumentTitle = analysis?.title || docRecord.title;
  const documentTitle =
    analysis?.titleEs?.trim() || fallbackDocTitleEs?.trim() || rawDocumentTitle;
  const documentSubtitle = analysis?.subtitleEs?.trim() || undefined;
  const documentAuthor = analysis?.author || undefined;
  const targetLanguage =
    activeJob?.targetLanguage || docRecord.targetLanguage || 'Español';

  const readyProviders = React.useMemo(
    () => getReadyTextProviders(providers),
    [providers]
  );

  const preferredTitleModel = React.useMemo(() => {
    const chosen =
      readyProviders.find((p) => p.id === (activeJob?.providerId ?? analysis?.providerId)) ??
      readyProviders[0];
    if (!chosen) return null;
    const enabledModels = getEnabledModels(chosen);
    const modelId =
      enabledModels.find((m) => m.id === (activeJob?.modelId ?? analysis?.modelId))?.id ??
      enabledModels.find((m) => m.id === chosen.defaultModelId)?.id ??
      enabledModels[0]?.id ??
      '';
    if (!modelId) return null;
    return { provider: chosen, modelId };
  }, [readyProviders, activeJob?.providerId, activeJob?.modelId, analysis?.providerId, analysis?.modelId]);

  const completedBlocks = React.useMemo(
    () => blocks.filter((b) => b.status === 'completed'),
    [blocks]
  );

  const translatedEntries = React.useMemo<TranslatedChapterEntry[]>(() => {
    const ordered = [...sections].sort((a, b) => a.order - b.order);
    const list: TranslatedChapterEntry[] = [];

    for (const sec of ordered) {
      const secBlocks = blocks
        .filter((b) => b.sectionId === sec.id)
        .sort((a, b) => a.blockIndex - b.blockIndex);
      if (
        secBlocks.length === 0 ||
        !secBlocks.every((b) => b.status === 'completed')
      ) {
        continue;
      }

      const paragraphs = secBlocks
        .flatMap((blk) => blk.translatedParagraphs)
        .map((p) => p.trim())
        .filter(Boolean);

      if (paragraphs.length === 0) continue;

      const built = buildExportSections({
        document: docRecord,
        sections: [sec],
        blocks: secBlocks,
        title: sec.translatedTitle || sec.title,
        author: documentAuthor,
        targetLanguage,
        onlyTranslated: true,
        includeMeaningParens,
        includeHeadingLabels,
        coverMode: 'blank',
        includeToc: false,
      });

      const displayTitle =
        built[0]?.displayTitle || sec.translatedTitle?.trim() || sec.title;
      const charCount = paragraphs.join('\n\n').length;
      list.push({
        section: sec,
        displayTitle,
        blocks: secBlocks,
        paragraphs,
        charCount,
      });
    }

    return list;
  }, [
    sections,
    blocks,
    docRecord,
    documentAuthor,
    targetLanguage,
    includeMeaningParens,
    includeHeadingLabels,
  ]);

  const isTargetSpanish = React.useMemo(
    () => targetLanguage.toLowerCase().includes('español') || targetLanguage.toLowerCase().includes('spanish'),
    [targetLanguage]
  );

  const needsSpanishTitleFix = React.useMemo(() => {
    if (!isTargetSpanish || translatedEntries.length === 0) return false;
    const isSourceNonSpanish =
      Boolean(analysis?.detectedLanguage) &&
      !analysis!.detectedLanguage.toLowerCase().includes('español') &&
      !analysis!.detectedLanguage.toLowerCase().includes('spanish');

    const docTitleMissing =
      !analysis?.titleEs?.trim() &&
      !fallbackDocTitleEs?.trim() &&
      (isSourceNonSpanish || looksUntranslatedHeadingText(rawDocumentTitle));

    const anyChapterNeedsTitle = translatedEntries.some((entry) => {
      if (entry.section.translatedTitle?.trim()) return false;
      if (looksUntranslatedHeadingText(entry.displayTitle, entry.section.title)) {
        return true;
      }
      if (
        isSourceNonSpanish &&
        entry.displayTitle.trim().toLowerCase() ===
          entry.section.title.trim().toLowerCase()
      ) {
        return true;
      }
      return false;
    });

    return docTitleMissing || anyChapterNeedsTitle;
  }, [
    isTargetSpanish,
    translatedEntries,
    analysis,
    fallbackDocTitleEs,
    rawDocumentTitle,
  ]);

  const handleTranslateTitlesToSpanish = React.useCallback(
    async (silent = false) => {
      if (!preferredTitleModel) {
        if (!silent) {
          notify({
            tone: 'error',
            title: 'Configura un proveedor de IA activo en Configuración para traducir títulos.',
          });
        }
        return;
      }

      const targetSections = sections.filter(
        (s) => !s.translatedTitle?.trim() || looksUntranslatedHeadingText(s.translatedTitle, s.title)
      );

      setTranslatingTitles(true);
      try {
        const res = await fetch('/api/ai/translate-titles', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            providerId: preferredTitleModel.provider.id,
            modelId: preferredTitleModel.modelId,
            apiKey: preferredTitleModel.provider.apiKey,
            targetLanguage,
            documentTitle: rawDocumentTitle,
            documentSubtitle: analysis?.subtitleEs,
            sections: (targetSections.length > 0 ? targetSections : sections).map((s) => ({
              id: s.id,
              title: s.title,
              type: s.type,
            })),
          }),
        });

        const payload = await parseJsonResponseSafely<{
          error?: string;
          titleEs?: string;
          subtitleEs?: string;
          sections?: Array<{ id: string; translatedTitle: string }>;
        }>(res);

        if (!res.ok) {
          throw new Error(payload.error || 'No se pudieron traducir los títulos al español.');
        }

        const repo = getRepository();
        const translatedMap = new Map(
          (payload.sections ?? []).map((s) => [s.id, s.translatedTitle])
        );

        const updatedSections: DocumentSection[] = [];
        for (const sec of sections) {
          const nextTitle = translatedMap.get(sec.id) ?? sec.translatedTitle;
          if (nextTitle && nextTitle !== sec.translatedTitle) {
            const updatedSec: DocumentSection = { ...sec, translatedTitle: nextTitle };
            await repo.updateSection(updatedSec);
            updatedSections.push(updatedSec);
          } else {
            updatedSections.push(sec);
          }
        }

        if (analysis) {
          const updatedDraft = analysis.draftSections?.map((d) => {
            const matchedTitle =
              translatedMap.get(d.id) ??
              updatedSections.find((u) => u.order === d.order && u.title === d.title)
                ?.translatedTitle;
            return matchedTitle ? { ...d, translatedTitle: matchedTitle } : d;
          });
          await repo.saveAnalysis({
            ...analysis,
            titleEs: payload.titleEs || analysis.titleEs,
            subtitleEs: payload.subtitleEs || analysis.subtitleEs,
            draftSections: updatedDraft ?? analysis.draftSections,
          });
        } else if (payload.titleEs) {
          setFallbackDocTitleEs(payload.titleEs);
        }

        await onUpdated?.();
        if (!silent) {
          notify({
            tone: 'success',
            title: 'Títulos y portada actualizados al español',
          });
        }
      } catch (err) {
        if (!silent) {
          notify({
            tone: 'error',
            title: 'No se pudieron traducir los títulos al español',
            description: err instanceof Error ? err.message : undefined,
          });
        }
      } finally {
        setTranslatingTitles(false);
      }
    },
    [
      preferredTitleModel,
      sections,
      targetLanguage,
      rawDocumentTitle,
      analysis,
      onUpdated,
      notify,
    ]
  );

  React.useEffect(() => {
    if (!needsSpanishTitleFix) return;
    if (!preferredTitleModel || translatingTitles) return;
    if (autoTranslatedDocRef.current === docRecord.id) return;
    autoTranslatedDocRef.current = docRecord.id;
    void handleTranslateTitlesToSpanish(true);
  }, [
    needsSpanishTitleFix,
    preferredTitleModel,
    translatingTitles,
    docRecord.id,
    handleTranslateTitlesToSpanish,
  ]);

  const bulkExportOptions = React.useMemo<ExportOptions>(
    () => ({
      document: docRecord,
      sections,
      blocks: completedBlocks,
      title: documentTitle,
      subtitle: documentSubtitle,
      author: documentAuthor,
      targetLanguage,
      onlyTranslated: true,
      includeMeaningParens,
      includeHeadingLabels,
      coverMode: docRecord.coverDataUrl ? 'graphic' : 'text',
      includeToc: true,
    }),
    [
      docRecord,
      sections,
      completedBlocks,
      documentTitle,
      documentSubtitle,
      documentAuthor,
      targetLanguage,
      includeMeaningParens,
      includeHeadingLabels,
    ]
  );

  React.useEffect(() => {
    if (!modalEntry) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModalEntry(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalEntry]);

  const logExportActivity = async (format: string, itemTitle: string) => {
    await getRepository().addActivity({
      id: generateId(),
      action: 'export',
      entityType: 'document',
      entityId: docRecord.id,
      title: `Documento exportado (${format}): ${itemTitle}`,
      detail: `Idioma: ${targetLanguage}`,
      createdAt: new Date().toISOString(),
    });
  };

  const handleCopyText = async (key: string, text: string, label: string) => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 2000);
      await logExportActivity('Portapapeles', label);
      notify({ tone: 'success', title: 'Texto copiado al portapapeles' });
    } catch {
      notify({
        tone: 'error',
        title: 'No se pudo copiar al portapapeles en este navegador',
      });
    }
  };

  const handleDownloadAllPdf = async () => {
    setExportingAllPdf(true);
    try {
      const pdfBlob = await exportDocumentToPdf(bulkExportOptions);
      triggerBlobDownload(pdfBlob, `${buildSafeFilename(documentTitle)}.pdf`);
      await logExportActivity('PDF completo', documentTitle);
      notify({
        tone: 'success',
        title: 'Todos los capítulos descargados en PDF',
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Error al generar el PDF completo',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setExportingAllPdf(false);
    }
  };

  const handleDownloadAllDocx = async () => {
    setExportingAllDocx(true);
    try {
      const docxBlob = await exportDocumentToDocx(bulkExportOptions);
      triggerBlobDownload(docxBlob, `${buildSafeFilename(documentTitle)}.docx`);
      await logExportActivity('Word (.docx) completo', documentTitle);
      notify({
        tone: 'success',
        title: 'Todos los capítulos descargados en Word (.docx)',
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Error al generar el archivo Word (.docx)',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setExportingAllDocx(false);
    }
  };

  const handleDownloadAllMarkdown = async () => {
    const md = buildExportMarkdown(bulkExportOptions);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    triggerBlobDownload(blob, `${buildSafeFilename(documentTitle)}.md`);
    await logExportActivity('Markdown completo', documentTitle);
    notify({ tone: 'success', title: 'Archivo Markdown completo descargado' });
  };

  const handleDownloadAllTxt = async () => {
    const txt = buildExportPlainText(bulkExportOptions);
    const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
    triggerBlobDownload(blob, `${buildSafeFilename(documentTitle)}.txt`);
    await logExportActivity('TXT completo', documentTitle);
    notify({ tone: 'success', title: 'Archivo TXT completo descargado' });
  };

  const handleCopyAll = async () => {
    const txt = buildExportPlainText(bulkExportOptions);
    await handleCopyText('all', txt, documentTitle);
  };

  const buildChapterExportOptions = (
    entry: TranslatedChapterEntry
  ): ExportOptions => ({
    document: docRecord,
    sections: [entry.section],
    blocks: entry.blocks,
    title: entry.displayTitle,
    author: documentAuthor,
    targetLanguage,
    onlyTranslated: true,
    includeMeaningParens,
    includeHeadingLabels,
    coverMode: 'blank',
    includeToc: false,
  });

  const handleDownloadChapterPdf = async (entry: TranslatedChapterEntry) => {
    setExportingChapterPdfId(entry.section.id);
    try {
      const pdfBlob = await exportDocumentToPdf(buildChapterExportOptions(entry));
      triggerBlobDownload(
        pdfBlob,
        `${buildSafeFilename(entry.displayTitle)}.pdf`
      );
      await logExportActivity('PDF capítulo', entry.displayTitle);
      notify({
        tone: 'success',
        title: `PDF descargado: ${entry.displayTitle}`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Error al generar el PDF del capítulo',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setExportingChapterPdfId(null);
    }
  };

  const handleDownloadChapterDocx = async (entry: TranslatedChapterEntry) => {
    setExportingChapterDocxId(entry.section.id);
    try {
      const docxBlob = await exportDocumentToDocx(
        buildChapterExportOptions(entry)
      );
      triggerBlobDownload(
        docxBlob,
        `${buildSafeFilename(entry.displayTitle)}.docx`
      );
      await logExportActivity('Word (.docx) capítulo', entry.displayTitle);
      notify({
        tone: 'success',
        title: `Word (.docx) descargado: ${entry.displayTitle}`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Error al generar el Word (.docx) del capítulo',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setExportingChapterDocxId(null);
    }
  };

  const handleDownloadChapterMarkdown = async (
    entry: TranslatedChapterEntry
  ) => {
    const md = buildExportMarkdown(buildChapterExportOptions(entry));
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    triggerBlobDownload(blob, `${buildSafeFilename(entry.displayTitle)}.md`);
    await logExportActivity('Markdown capítulo', entry.displayTitle);
    notify({
      tone: 'success',
      title: `Markdown descargado: ${entry.displayTitle}`,
    });
  };

  const handleDownloadChapterTxt = async (entry: TranslatedChapterEntry) => {
    const txt = buildExportPlainText(buildChapterExportOptions(entry));
    const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
    triggerBlobDownload(blob, `${buildSafeFilename(entry.displayTitle)}.txt`);
    await logExportActivity('TXT capítulo', entry.displayTitle);
    notify({
      tone: 'success',
      title: `TXT descargado: ${entry.displayTitle}`,
    });
  };

  return (
    <div className="space-y-6">
      {/* Header & Bulk Download Toolbar */}
      <Card>
        <CardHeader className="flex-wrap">
          <div className="min-w-0">
            <h2 className="text-base font-medium text-[var(--text)]">
              Documentos traducidos ({translatedEntries.length})
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Título de exportación:{' '}
              <span className="font-medium text-[var(--text)]">
                {documentTitle}
              </span>
              {documentSubtitle ? ` — ${documentSubtitle}` : ''}
            </p>
          </div>

          {translatedEntries.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <Button
                size="sm"
                variant="primary"
                loading={exportingAllPdf}
                onClick={() => void handleDownloadAllPdf()}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Descargar todo (PDF)</span>
              </Button>
              <Button
                size="sm"
                variant="secondary"
                loading={exportingAllDocx}
                onClick={() => void handleDownloadAllDocx()}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Descargar todo (.docx)</span>
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void handleDownloadAllMarkdown()}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Descargar todo (.md)</span>
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void handleDownloadAllTxt()}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Descargar todo (.txt)</span>
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void handleCopyAll()}
              >
                {copiedKey === 'all' ? (
                  <Check className="w-3.5 h-3.5 text-[var(--success-text)]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>Copiar todo</span>
              </Button>
            </div>
          )}
        </CardHeader>
        {translatedEntries.length > 0 && (
          <CardBody className="py-2.5 px-4 border-t border-[var(--border)] bg-[var(--surface-secondary)]/40 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-5">
              <label className="inline-flex items-center gap-2 text-xs text-[var(--text)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeHeadingLabels}
                  onChange={(e) => setIncludeHeadingLabels(e.target.checked)}
                  className="rounded border-[var(--border)] cursor-pointer"
                />
                <span>Mostrar etiquetas (H1), (H2), (H3), (H4) en los títulos</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-[var(--text)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeMeaningParens}
                  onChange={(e) => setIncludeMeaningParens(e.target.checked)}
                  className="rounded border-[var(--border)] cursor-pointer"
                />
                <span>Incluir paréntesis con término en inglés al exportar</span>
              </label>
            </div>

            {isTargetSpanish && (
              <div className="flex items-center gap-2">
                {translatingTitles ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Traduciendo títulos e índice al español…</span>
                  </span>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleTranslateTitlesToSpanish(false)}
                    disabled={!preferredTitleModel}
                    title="Traducir título de portada y capítulos del índice al español"
                  >
                    <Languages className="w-3.5 h-3.5" />
                    <span>Traducir títulos al español</span>
                  </Button>
                )}
              </div>
            )}
          </CardBody>
        )}
      </Card>

      {/* Translated Chapters Cards / Fichas */}
      {translatedEntries.length === 0 ? (
        <Card>
          <CardBody className="py-12 text-center space-y-3">
            <p className="text-sm font-medium text-[var(--text)]">
              Aún no hay capítulos o documentos traducidos
            </p>
            <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
              Cuando traduzcas un capítulo en la pestaña Traducir, aparecerá aquí automáticamente listo para consultar o descargar.
            </p>
            {onGoToTranslate && (
              <div className="pt-1">
                <Button size="sm" variant="primary" onClick={onGoToTranslate}>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Ir a Traducir</span>
                </Button>
              </div>
            )}
          </CardBody>
        </Card>
      ) : (
        <div className="space-y-3">
          {translatedEntries.map((entry) => {
            const { section: sec, charCount } = entry;
            const secLevel = sec.level ?? 1;
            const labeledTitle = formatHeadingWithLevelPrefix(
              entry.displayTitle,
              secLevel,
              includeHeadingLabels
            );
            const pageLabel =
              sec.startPage === sec.endPage
                ? `pág. ${sec.startPage}`
                : `págs. ${sec.startPage}–${sec.endPage}`;

            return (
              <Card
                key={sec.id}
                className={cn(
                  secLevel === 2 && 'ml-4',
                  secLevel === 3 && 'ml-8',
                  secLevel === 4 && 'ml-12'
                )}
              >
                <CardBody className="py-3.5 px-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  {/* Left: Chapter Title, Status & Metadata */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span
                        title={`Cabecera asignada en Análisis: H${secLevel}`}
                        className={cn(
                          'inline-flex items-center px-1.5 py-0.5 text-[11px] font-mono-code font-semibold rounded-[4px] border shrink-0',
                          secLevel === 1
                            ? 'border-[var(--primary)]/30 bg-[var(--active-bg)] text-[var(--active-text)]'
                            : 'border-[var(--border)] bg-[var(--surface-secondary)] text-[var(--text-muted)]'
                        )}
                      >
                        H{secLevel}
                      </span>
                      <h3 className="text-sm font-semibold text-[var(--text)] truncate">
                        {labeledTitle}
                      </h3>
                      <span className="text-xs font-medium text-[var(--success-text)]">
                        Traducido
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                      {sec.type} · {pageLabel} · {formatNumber(charCount)} caracteres ·{' '}
                      {targetLanguage}
                    </p>
                  </div>

                  {/* Middle: Green "Ver" Button */}
                  <div className="flex items-center justify-start md:justify-center shrink-0">
                    <Button
                      size="sm"
                      onClick={() => setModalEntry(entry)}
                      className="bg-[#16A34A] hover:bg-[#15803D] text-white border border-transparent"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Ver</span>
                    </Button>
                  </div>

                  {/* Right: Individual Chapter Download Buttons */}
                  <div className="flex items-center justify-start md:justify-end gap-2 shrink-0 flex-wrap">
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={exportingChapterPdfId === sec.id}
                      onClick={() => void handleDownloadChapterPdf(entry)}
                      title={`Descargar ${labeledTitle} en PDF`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>PDF</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={exportingChapterDocxId === sec.id}
                      onClick={() => void handleDownloadChapterDocx(entry)}
                      title={`Descargar ${labeledTitle} en Word (.docx)`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>DOCX</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void handleDownloadChapterMarkdown(entry)}
                      title={`Descargar ${labeledTitle} en Markdown`}
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>MD</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void handleDownloadChapterTxt(entry)}
                      title={`Descargar ${labeledTitle} en TXT`}
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>TXT</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="w-9 px-0"
                      onClick={() =>
                        void handleCopyText(
                          sec.id,
                          buildExportPlainText(buildChapterExportOptions(entry)),
                          labeledTitle
                        )
                      }
                      aria-label={`Copiar ${labeledTitle}`}
                      title="Copiar traducción"
                    >
                      {copiedKey === sec.id ? (
                        <Check className="w-3.5 h-3.5 text-[var(--success-text)]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </Button>
                  </div>
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}

      {/* Read-Only Modal Pop-Up for "Ver" */}
      {modalEntry && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="export-view-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setModalEntry(null);
            }
          }}
        >
          <div className="w-full max-w-3xl max-h-[85vh] flex flex-col rounded-[8px] bg-[var(--surface)] border border-[var(--border)] shadow-lg overflow-hidden">
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[var(--border)] shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex items-center px-1.5 py-0.5 text-[11px] font-mono-code font-semibold rounded-[4px] border border-[var(--border)] bg-[var(--surface-secondary)] text-[var(--text-muted)] shrink-0">
                    H{modalEntry.section.level ?? 1}
                  </span>
                  <h2
                    id="export-view-modal-title"
                    className="text-base font-semibold text-[var(--text)] truncate"
                  >
                    {formatHeadingWithLevelPrefix(
                      modalEntry.displayTitle,
                      modalEntry.section.level ?? 1,
                      includeHeadingLabels
                    )}
                  </h2>
                </div>
                <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                  {targetLanguage} · {formatNumber(modalEntry.charCount)} caracteres · Solo lectura
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalEntry(null)}
                aria-label="Cerrar vista"
                className="p-1.5 rounded-[4px] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-secondary)] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 bg-[var(--surface-secondary)]">
              <TranslatedTextRenderer
                includeHeadingLabels={includeHeadingLabels}
                paragraphs={modalEntry.paragraphs.map((p) =>
                  applyOriginalTermParens(p, includeMeaningParens)
                )}
              />
            </div>

            <div className="px-5 py-3 border-t border-[var(--border)] bg-[var(--surface)] flex items-center justify-end gap-2 shrink-0">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setModalEntry(null)}
              >
                Cerrar
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
