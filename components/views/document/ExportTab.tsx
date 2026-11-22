'use client';

import * as React from 'react';
import { Copy, Download, FileText } from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import {
  FieldLabel,
  SelectInput,
  TextInput,
} from '@/components/ui/FormControls';
import {
  buildExportMarkdown,
  buildExportPlainText,
  exportDocumentToPdf,
  type CoverMode,
  type ExportOptions,
} from '@/lib/pdf/export-pdf';
import { getRepository } from '@/lib/repositories';
import type {
  DocumentAnalysis,
  DocumentRecord,
  DocumentSection,
  TranslationBlock,
  TranslationJob,
} from '@/lib/types/domain';
import { generateId } from '@/lib/utils';

export function ExportTab({
  document: docRecord,
  analysis,
  sections,
  activeJob,
  blocks,
}: {
  document: DocumentRecord;
  analysis: DocumentAnalysis | null;
  sections: DocumentSection[];
  activeJob: TranslationJob | null;
  blocks: TranslationBlock[];
}) {
  const { notify } = useApp();

  const [title, setTitle] = React.useState(
    () => analysis?.title || docRecord.title
  );
  const [author, setAuthor] = React.useState(() => analysis?.author || '');
  const [targetLanguage, setTargetLanguage] = React.useState(
    () => activeJob?.targetLanguage || docRecord.targetLanguage || 'Español'
  );
  const [onlyTranslated, setOnlyTranslated] = React.useState(true);
  const [includeMeaningParens, setIncludeMeaningParens] = React.useState(false);
  const [coverMode, setCoverMode] = React.useState<CoverMode>('text');
  const [includeToc, setIncludeToc] = React.useState(true);
  const [exportingPdf, setExportingPdf] = React.useState(false);

  const completedBlocks = React.useMemo(
    () => blocks.filter((b) => b.status === 'completed'),
    [blocks]
  );

  const exportOptions = React.useMemo<ExportOptions>(
    () => ({
      document: docRecord,
      sections,
      blocks: completedBlocks,
      title: title.trim() || docRecord.title,
      author: author.trim() || undefined,
      targetLanguage,
      onlyTranslated,
      includeMeaningParens,
      coverMode,
      includeToc,
    }),
    [
      docRecord,
      sections,
      completedBlocks,
      title,
      author,
      targetLanguage,
      onlyTranslated,
      includeMeaningParens,
      coverMode,
      includeToc,
    ]
  );

  const previewMarkdown = React.useMemo(
    () => buildExportMarkdown(exportOptions),
    [exportOptions]
  );

  const logExportActivity = async (format: string) => {
    await getRepository().addActivity({
      id: generateId(),
      action: 'export',
      entityType: 'document',
      entityId: docRecord.id,
      title: `Documento exportado (${format}): ${exportOptions.title}`,
      detail: `Idioma: ${targetLanguage}`,
      createdAt: new Date().toISOString(),
    });
  };

  const triggerDownload = (blob: Blob, extension: string) => {
    const safeName = (exportOptions.title || 'documento')
      .toLowerCase()
      .replace(/[^a-z0-9áéíóúñ_-]+/gi, '-')
      .replace(/^-+|-+$/g, '');
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = `${safeName || 'documento'}.${extension}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyClipboard = async () => {
    try {
      const plain = buildExportPlainText(exportOptions);
      await navigator.clipboard.writeText(plain);
      await logExportActivity('Portapapeles');
      notify({ tone: 'success', title: 'Texto copiado al portapapeles' });
    } catch {
      notify({
        tone: 'error',
        title: 'No se pudo copiar al portapapeles en este navegador',
      });
    }
  };

  const handleDownloadMarkdown = async () => {
    const blob = new Blob([previewMarkdown], {
      type: 'text/markdown;charset=utf-8',
    });
    triggerDownload(blob, 'md');
    await logExportActivity('Markdown');
    notify({ tone: 'success', title: 'Archivo Markdown descargado' });
  };

  const handleDownloadTxt = async () => {
    const txt = buildExportPlainText(exportOptions);
    const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
    triggerDownload(blob, 'txt');
    await logExportActivity('TXT');
    notify({ tone: 'success', title: 'Archivo TXT descargado' });
  };

  const handleDownloadPdf = async () => {
    setExportingPdf(true);
    try {
      const pdfBlob = await exportDocumentToPdf(exportOptions);
      triggerDownload(pdfBlob, 'pdf');
      await logExportActivity('PDF');
      notify({
        tone: 'success',
        title: 'PDF A4 exportado con soporte Unicode y tabla de contenido',
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Error al generar el PDF',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setExportingPdf(false);
    }
  };

  const hasContent =
    completedBlocks.length > 0 || (!onlyTranslated && sections.length > 0);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <Card className="lg:col-span-1">
        <CardHeader>
          <h2 className="text-base font-medium text-[var(--text)]">
            Opciones de exportación
          </h2>
        </CardHeader>
        <CardBody className="space-y-4">
          {completedBlocks.length === 0 && (
            <AlertBanner tone="warning" title="Sin bloques traducidos todavía">
              Puedes desmarcar &ldquo;Solo secciones traducidas&rdquo; para exportar el
              texto original, o traducir primero en la pestaña Traducir.
            </AlertBanner>
          )}

          <div>
            <FieldLabel htmlFor="exp-title">Título en portada</FieldLabel>
            <TextInput
              id="exp-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div>
            <FieldLabel htmlFor="exp-author">Autor (opcional)</FieldLabel>
            <TextInput
              id="exp-author"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              placeholder="Ej: Nombre del autor"
            />
          </div>

          <div>
            <FieldLabel htmlFor="exp-lang">Idioma mostrado</FieldLabel>
            <TextInput
              id="exp-lang"
              value={targetLanguage}
              onChange={(e) => setTargetLanguage(e.target.value)}
            />
          </div>

          <div>
            <FieldLabel htmlFor="exp-cover">Portada del PDF</FieldLabel>
            <SelectInput
              id="exp-cover"
              value={coverMode}
              onChange={(e) => setCoverMode(e.target.value as CoverMode)}
            >
              <option value="text">Portada tipográfica (título y autor)</option>
              {docRecord.coverDataUrl && (
                <option value="graphic">Portada original del PDF</option>
              )}
              <option value="blank">Sin portada (iniciar directo)</option>
            </SelectInput>
          </div>

          <div className="space-y-2.5 pt-1">
            <label className="flex items-center gap-2 text-xs text-[var(--text)] cursor-pointer">
              <input
                type="checkbox"
                checked={onlyTranslated}
                onChange={(e) => setOnlyTranslated(e.target.checked)}
                className="rounded border-[var(--border)]"
              />
              <span>Solo secciones traducidas</span>
            </label>

            <label className="flex items-center gap-2 text-xs text-[var(--text)] cursor-pointer">
              <input
                type="checkbox"
                checked={includeMeaningParens}
                onChange={(e) => setIncludeMeaningParens(e.target.checked)}
                className="rounded border-[var(--border)]"
              />
              <span>Incluir texto original entre paréntesis</span>
            </label>

            <label className="flex items-center gap-2 text-xs text-[var(--text)] cursor-pointer">
              <input
                type="checkbox"
                checked={includeToc}
                onChange={(e) => setIncludeToc(e.target.checked)}
                className="rounded border-[var(--border)]"
              />
              <span>Incluir índice con páginas reales (PDF)</span>
            </label>
          </div>

          <div className="pt-3 border-t border-[var(--border)] space-y-2">
            <Button
              variant="primary"
              className="w-full"
              loading={exportingPdf}
              disabled={!hasContent}
              onClick={handleDownloadPdf}
            >
              <FileText className="w-4 h-4" />
              <span>Descargar PDF (A4 Unicode)</span>
            </Button>
            <Button
              variant="secondary"
              className="w-full"
              disabled={!hasContent}
              onClick={handleDownloadMarkdown}
            >
              <Download className="w-4 h-4" />
              <span>Descargar Markdown (.md)</span>
            </Button>
            <Button
              variant="secondary"
              className="w-full"
              disabled={!hasContent}
              onClick={handleDownloadTxt}
            >
              <Download className="w-4 h-4" />
              <span>Descargar TXT (.txt)</span>
            </Button>
            <Button
              variant="ghost"
              className="w-full"
              disabled={!hasContent}
              onClick={handleCopyClipboard}
            >
              <Copy className="w-4 h-4" />
              <span>Copiar al portapapeles</span>
            </Button>
          </div>
        </CardBody>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader>
          <h2 className="text-base font-medium text-[var(--text)]">
            Vista previa del documento exportable
          </h2>
          <span className="text-xs text-[var(--text-muted)] tabular-nums">
            {completedBlocks.length} bloques traducidos
          </span>
        </CardHeader>
        <CardBody>
          {!hasContent ? (
            <p className="text-sm text-[var(--text-muted)] py-12 text-center">
              Aún no hay contenido listo para exportar.
            </p>
          ) : (
            <pre className="p-4 rounded-[6px] bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-mono-code text-[var(--text)] whitespace-pre-wrap leading-relaxed max-h-[580px] overflow-y-auto">
              {previewMarkdown}
            </pre>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
