'use client';

import * as React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  FileArchive,
  FilePlus2,
  Files,
  Scissors,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { useApp } from '@/components/providers/AppProviders';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import {
  FieldLabel,
  SelectInput,
  TextInput,
} from '@/components/ui/FormControls';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { readDocumentFile } from '@/lib/documents/file-reader';
import { recordAppError } from '@/lib/errors/error-logger';
import {
  compactPdfFile,
  convertDocumentFormat,
  inspectPdfFile,
  mergePdfFiles,
  parsePageRanges,
  splitPdfByGroups,
  type CompactPdfOutput,
  type ConversionOutput,
  type ConversionTargetFormat,
  type MergePdfOutput,
  type PdfInspection,
  type SplitPdfChunk,
} from '@/lib/pdf/utilities';
import { getCachedSnapshot, getRepository } from '@/lib/repositories';
import type { DocumentPage, UtilityOperation, UtilityResult } from '@/lib/types/domain';
import {
  cn,
  formatDateTime,
  formatFileSize,
  generateId,
} from '@/lib/utils';

type UtilityTab = 'convert' | 'merge' | 'split' | 'copy' | 'compact';

const OP_LABELS: Record<UtilityOperation, string> = {
  convert: 'Conversión',
  merge: 'Unir PDF',
  split: 'Dividir PDF',
  copy: 'Copiar texto',
  compact: 'Compactar PDF',
};

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = window.document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export function UtilitiesView() {
  const { notify } = useApp();
  const initialSnap = React.useMemo(() => getCachedSnapshot(), []);
  const [activeTab, setActiveTab] = React.useState<UtilityTab>('convert');
  const [history, setHistory] = React.useState<UtilityResult[]>(
    initialSnap.utilityResults ?? []
  );

  // 1. Convert state
  const [convertFile, setConvertFile] = React.useState<File | null>(null);
  const [convertDragging, setConvertDragging] = React.useState(false);
  const [targetFormat, setTargetFormat] = React.useState<ConversionTargetFormat>('md');
  const [converting, setConverting] = React.useState(false);
  const [convertResult, setConvertResult] = React.useState<ConversionOutput | null>(null);

  // 2. Merge state
  const [mergeItems, setMergeItems] = React.useState<
    Array<{ id: string; file: File; info: PdfInspection }>
  >([]);
  const [merging, setMerging] = React.useState(false);
  const [mergeResult, setMergeResult] = React.useState<MergePdfOutput | null>(null);

  // 3. Split state
  const [splitFile, setSplitFile] = React.useState<File | null>(null);
  const [splitInfo, setSplitInfo] = React.useState<PdfInspection | null>(null);
  const [splitMode, setSplitMode] = React.useState<'ranges' | 'everyN'>('ranges');
  const [rangeExpr, setRangeExpr] = React.useState('1-2');
  const [everyN, setEveryN] = React.useState('2');
  const [splitting, setSplitting] = React.useState(false);
  const [splitChunks, setSplitChunks] = React.useState<SplitPdfChunk[]>([]);

  // 4. Copy PDF text state
  const [copyFile, setCopyFile] = React.useState<File | null>(null);
  const [copyPages, setCopyPages] = React.useState<DocumentPage[]>([]);
  const [copyFromPage, setCopyFromPage] = React.useState('1');
  const [copyToPage, setCopyToPage] = React.useState('1');
  const [readingCopyPdf, setReadingCopyPdf] = React.useState(false);

  // 5. Compact state
  const [compactFile, setCompactFile] = React.useState<File | null>(null);
  const [compactInfo, setCompactInfo] = React.useState<PdfInspection | null>(null);
  const [compactMode, setCompactMode] = React.useState<'lossless' | 'raster'>('lossless');
  const [jpegQuality, setJpegQuality] = React.useState('0.65');
  const [compacting, setCompacting] = React.useState(false);
  const [compactResult, setCompactResult] = React.useState<CompactPdfOutput | null>(null);

  const reloadHistory = React.useCallback(async () => {
    const list = await getRepository().listUtilityResults();
    setHistory(list);
  }, []);

  React.useEffect(() => {
    let mounted = true;
    getRepository()
      .listUtilityResults()
      .then((list) => {
        if (mounted) setHistory(list);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const recordUtility = async (params: {
    operation: UtilityOperation;
    sourceFileNames: string[];
    outputFileName: string;
    outputMimeType: string;
    detail: string;
  }) => {
    const repo = getRepository();
    const now = new Date().toISOString();
    await repo.saveUtilityResult({
      id: generateId(),
      operation: params.operation,
      sourceFileNames: params.sourceFileNames,
      outputFileName: params.outputFileName,
      outputMimeType: params.outputMimeType,
      detail: params.detail,
      createdAt: now,
    });
    await repo.addActivity({
      id: generateId(),
      action: 'utility',
      entityType: 'utility',
      title: `${OP_LABELS[params.operation]}: ${params.outputFileName}`,
      detail: params.detail,
      createdAt: now,
    });
    await reloadHistory();
  };

  // Handlers: Convert
  const handleRunConvert = async () => {
    if (!convertFile) return;
    setConverting(true);
    try {
      const out = await convertDocumentFormat(convertFile, targetFormat);
      setConvertResult(out);
      await recordUtility({
        operation: 'convert',
        sourceFileNames: [convertFile.name],
        outputFileName: out.fileName,
        outputMimeType: out.mimeType,
        detail: `Convertido a ${targetFormat.toUpperCase()} (${formatFileSize(out.blob.size)})`,
      });
      notify({ tone: 'success', title: 'Conversión lista para previsualizar y descargar' });
    } catch (err) {
      const entry = await recordAppError({
        module: 'Utilidades',
        action: `Conversión a ${targetFormat.toUpperCase()}`,
        error: err,
      });
      notify({
        tone: 'error',
        title: `No se pudo convertir el archivo (${entry.code})`,
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setConverting(false);
    }
  };

  // Handlers: Merge
  const handleAddMergeFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (fileList.length === 0) return;

    const added: Array<{ id: string; file: File; info: PdfInspection }> = [];
    for (const file of fileList) {
      try {
        const info = await inspectPdfFile(file);
        added.push({ id: generateId(), file, info });
      } catch (err) {
        notify({
          tone: 'error',
          title: `Error al leer ${file.name}`,
          description: err instanceof Error ? err.message : 'PDF inválido o cifrado.',
        });
      }
    }
    if (added.length > 0) {
      setMergeItems((prev) => [...prev, ...added]);
      setMergeResult(null);
    }
  };

  const moveMergeItem = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= mergeItems.length) return;
    setMergeItems((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
    setMergeResult(null);
  };

  const handleRunMerge = async () => {
    if (mergeItems.length < 2) {
      notify({ tone: 'warning', title: 'Agrega al menos 2 archivos PDF para unir.' });
      return;
    }
    setMerging(true);
    try {
      const out = await mergePdfFiles(mergeItems.map((i) => i.file));
      setMergeResult(out);
      await recordUtility({
        operation: 'merge',
        sourceFileNames: mergeItems.map((i) => i.info.fileName),
        outputFileName: out.fileName,
        outputMimeType: 'application/pdf',
        detail: `${mergeItems.length} archivos unidos · ${out.pageCount} páginas (${formatFileSize(out.outputBytes)})`,
      });
      notify({ tone: 'success', title: 'PDF combinado listo para descargar' });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Error al unir los PDFs',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setMerging(false);
    }
  };

  // Handlers: Split
  const handleSelectSplitFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const info = await inspectPdfFile(file);
      setSplitFile(file);
      setSplitInfo(info);
      setSplitChunks([]);
      setRangeExpr(info.pageCount > 1 ? `1-${Math.ceil(info.pageCount / 2)}` : '1');
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo leer el PDF',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleRunSplit = async () => {
    if (!splitFile || !splitInfo) return;
    setSplitting(true);
    try {
      let groups: Array<{ label: string; pages: number[] }> = [];
      if (splitMode === 'ranges') {
        groups = parsePageRanges(rangeExpr, splitInfo.pageCount);
      } else {
        const n = Math.max(1, Number(everyN) || 1);
        for (let start = 1; start <= splitInfo.pageCount; start += n) {
          const end = Math.min(splitInfo.pageCount, start + n - 1);
          const pages: number[] = [];
          for (let p = start; p <= end; p += 1) pages.push(p);
          groups.push({
            label: start === end ? `pág-${start}` : `págs-${start}-${end}`,
            pages,
          });
        }
      }

      const chunks = await splitPdfByGroups(splitFile, groups);
      setSplitChunks(chunks);
      await recordUtility({
        operation: 'split',
        sourceFileNames: [splitFile.name],
        outputFileName: chunks.map((c) => c.fileName).join(', '),
        outputMimeType: 'application/pdf',
        detail: `${chunks.length} ${chunks.length === 1 ? 'archivo generado' : 'archivos generados'}`,
      });
      notify({
        tone: 'success',
        title: `PDF dividido en ${chunks.length} ${chunks.length === 1 ? 'parte' : 'partes'}`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo dividir el PDF',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSplitting(false);
    }
  };

  // Handlers: Copy PDF text
  const handleSelectCopyPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setReadingCopyPdf(true);
    try {
      const parsed = await readDocumentFile(file);
      setCopyFile(file);
      setCopyPages(parsed.pages);
      setCopyFromPage('1');
      setCopyToPage(String(parsed.pageCount));
      notify({
        tone: 'success',
        title: `Texto extraído de ${parsed.pageCount} páginas`,
      });
    } catch (err) {
      setCopyFile(null);
      setCopyPages([]);
      notify({
        tone: 'error',
        title: 'No se pudo extraer texto del PDF',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setReadingCopyPdf(false);
    }
  };

  const selectedCopyText = React.useMemo(() => {
    if (copyPages.length === 0) return '';
    const from = Math.max(1, Number(copyFromPage) || 1);
    const to = Math.max(from, Number(copyToPage) || copyPages.length);
    return copyPages
      .filter((p) => p.pageNumber >= from && p.pageNumber <= to)
      .map((p) => `--- Página ${p.pageNumber} ---\n\n${p.text}`)
      .join('\n\n');
  }, [copyPages, copyFromPage, copyToPage]);

  const handleCopyExtractedText = async () => {
    if (!selectedCopyText || !copyFile) return;
    try {
      await navigator.clipboard.writeText(selectedCopyText);
      await recordUtility({
        operation: 'copy',
        sourceFileNames: [copyFile.name],
        outputFileName: `${copyFile.name} (portapapeles)`,
        outputMimeType: 'text/plain',
        detail: `Páginas ${copyFromPage}–${copyToPage} copiadas al portapapeles`,
      });
      notify({ tone: 'success', title: 'Texto copiado al portapapeles' });
    } catch {
      notify({ tone: 'error', title: 'No se pudo copiar al portapapeles' });
    }
  };

  // Handlers: Compact PDF
  const handleSelectCompactFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const info = await inspectPdfFile(file);
      setCompactFile(file);
      setCompactInfo(info);
      setCompactResult(null);
    } catch (err) {
      notify({
        tone: 'error',
        title: 'No se pudo abrir el PDF',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleRunCompact = async () => {
    if (!compactFile) return;
    setCompacting(true);
    try {
      const q = Math.min(0.95, Math.max(0.2, Number(jpegQuality) || 0.65));
      const out = await compactPdfFile(compactFile, compactMode, q);
      setCompactResult(out);
      await recordUtility({
        operation: 'compact',
        sourceFileNames: [compactFile.name],
        outputFileName: out.fileName,
        outputMimeType: 'application/pdf',
        detail: `${formatFileSize(out.originalBytes)} → ${formatFileSize(out.compactedBytes)} (${out.savedPercent}% ahorro)`,
      });
      notify({ tone: 'success', title: 'Compactación finalizada' });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Error al compactar el PDF',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setCompacting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Utilidades PDF y Conversión"
        subtitle="Convierte entre formatos y opera archivos PDF localmente en tu navegador."
        breadcrumbs={[{ label: 'Inicio', href: '/' }, { label: 'Utilidades PDF' }]}
      />

      <div
        role="tablist"
        aria-label="Herramientas de utilidades"
        className="flex items-center gap-1 p-1 bg-[var(--surface-secondary)] border border-[var(--border)] rounded-[8px] w-full sm:w-fit overflow-x-auto mb-6"
      >
        {(
          [
            ['convert', 'Conversor'],
            ['merge', 'Unir PDF'],
            ['split', 'Dividir PDF'],
            ['copy', 'Copiar texto'],
            ['compact', 'Compactar PDF'],
          ] as Array<[UtilityTab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={activeTab === key}
            onClick={() => setActiveTab(key)}
            className={cn(
              'px-3.5 py-2 text-xs font-medium rounded-[6px] transition-colors whitespace-nowrap shrink-0 cursor-pointer',
              activeTab === key
                ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs border border-[var(--border)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text)]'
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 1. CONVERSOR */}
      {activeTab === 'convert' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
          <Card className="lg:col-span-1">
            <CardHeader>
              <h2 className="text-base font-medium text-[var(--text)]">
                Conversor de formatos
              </h2>
            </CardHeader>
            <CardBody className="space-y-4">
              <div>
                <FieldLabel>Archivo origen (PDF, Word .docx, ePub, MD o TXT)</FieldLabel>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setConvertDragging(true);
                  }}
                  onDragLeave={() => setConvertDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setConvertDragging(false);
                    const dropped = e.dataTransfer.files?.[0] ?? null;
                    if (dropped) {
                      setConvertFile(dropped);
                      setConvertResult(null);
                    }
                  }}
                  className={cn(
                    'rounded-[8px] border-2 border-dashed p-3 transition-colors',
                    convertDragging
                      ? 'border-[var(--primary)] bg-[var(--active-bg)]'
                      : 'border-[var(--border)] bg-[var(--surface-secondary)]'
                  )}
                >
                  <label className="flex items-center justify-center gap-2 h-9 px-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-secondary)] text-xs font-medium cursor-pointer">
                    <Upload className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      {convertFile ? convertFile.name : 'Arrastra o elige archivo...'}
                    </span>
                    <input
                      type="file"
                      accept=".pdf,.docx,.epub,.txt,.md,.markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/epub+zip,text/plain,text/markdown"
                      onChange={(e) => {
                        const f = e.target.files?.[0] ?? null;
                        e.target.value = '';
                        setConvertFile(f);
                        setConvertResult(null);
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div>
                <FieldLabel htmlFor="conv-target">Formato de salida</FieldLabel>
                <SelectInput
                  id="conv-target"
                  value={targetFormat}
                  onChange={(e) => {
                    setTargetFormat(e.target.value as ConversionTargetFormat);
                    setConvertResult(null);
                  }}
                >
                  <option value="md">Markdown (.md)</option>
                  <option value="txt">Texto plano (.txt)</option>
                  <option value="pdf">PDF A4 Unicode (.pdf)</option>
                </SelectInput>
              </div>

              <Button
                variant="primary"
                className="w-full"
                loading={converting}
                disabled={!convertFile}
                onClick={handleRunConvert}
              >
                <Wrench className="w-4 h-4" />
                <span>Convertir</span>
              </Button>
            </CardBody>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader className="flex-wrap">
              <div>
                <h2 className="text-base font-medium text-[var(--text)]">
                  Vista previa antes de descargar
                </h2>
                {convertResult && (
                  <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                    {convertResult.fileName} · {formatFileSize(convertResult.blob.size)}
                    {convertResult.targetFormat === 'pdf'
                      ? ' · Vista previa del texto incluido en el PDF A4'
                      : ''}
                  </p>
                )}
              </div>
              {convertResult && (
                <div className="flex items-center gap-2">
                  {convertResult.targetFormat !== 'pdf' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(convertResult.textPreview);
                          notify({ tone: 'success', title: 'Contenido copiado' });
                        } catch {
                          notify({
                            tone: 'error',
                            title: 'No se pudo copiar al portapapeles',
                          });
                        }
                      }}
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copiar</span>
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() =>
                      triggerBlobDownload(convertResult.blob, convertResult.fileName)
                    }
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Descargar {convertResult.fileName}</span>
                  </Button>
                </div>
              )}
            </CardHeader>
            <CardBody>
              {!convertResult ? (
                <p className="text-sm text-[var(--text-muted)] py-12 text-center">
                  Selecciona un archivo y el formato destino para generar la vista previa.
                </p>
              ) : (
                <pre className="p-4 rounded-[6px] bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-mono-code text-[var(--text)] whitespace-pre-wrap leading-relaxed max-h-[420px] overflow-y-auto">
                  {convertResult.textPreview}
                </pre>
              )}
            </CardBody>
          </Card>
        </div>
      )}

      {/* 2. UNIR PDF */}
      {activeTab === 'merge' && (
        <Card className="mb-8">
          <CardHeader className="flex-wrap">
            <div>
              <h2 className="text-base font-medium text-[var(--text)]">
                Unir múltiples PDFs
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Agrega dos o más PDFs, ajusta su orden y genera un único archivo combinado.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 h-9 px-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-secondary)] text-xs font-medium cursor-pointer">
              <FilePlus2 className="w-4 h-4" />
              <span>Agregar PDFs</span>
              <input
                type="file"
                accept=".pdf,application/pdf"
                multiple
                onChange={handleAddMergeFiles}
                className="hidden"
              />
            </label>
          </CardHeader>
          <CardBody className="space-y-4">
            {mergeItems.length === 0 ? (
              <EmptyState
                icon={Files}
                title="Aún no hay PDFs en la cola"
                description="Agrega 2 o más archivos PDF para ordenarlos y unirlos en uno solo."
              />
            ) : (
              <>
                <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-[6px]">
                  {mergeItems.map((item, idx) => (
                    <div
                      key={item.id}
                      className="px-4 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[var(--text)] truncate">
                          {idx + 1}. {item.info.fileName}
                        </p>
                        <p className="text-xs text-[var(--text-muted)] tabular-nums">
                          {item.info.pageCount}{' '}
                          {item.info.pageCount === 1 ? 'página' : 'páginas'} ·{' '}
                          {formatFileSize(item.info.sizeBytes)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveMergeItem(idx, -1)}
                          disabled={idx === 0}
                          aria-label="Subir"
                          className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveMergeItem(idx, 1)}
                          disabled={idx === mergeItems.length - 1}
                          aria-label="Bajar"
                          className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMergeItems((prev) => prev.filter((x) => x.id !== item.id));
                            setMergeResult(null);
                          }}
                          aria-label="Quitar"
                          className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-[var(--text-muted)] tabular-nums">
                    Total:{' '}
                    {mergeItems.reduce((acc, i) => acc + i.info.pageCount, 0)} páginas en{' '}
                    {mergeItems.length} archivos
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="primary"
                      loading={merging}
                      disabled={mergeItems.length < 2}
                      onClick={handleRunMerge}
                    >
                      <Files className="w-4 h-4" />
                      <span>Unir PDFs</span>
                    </Button>
                  </div>
                </div>

                {mergeResult && (
                  <div className="p-4 rounded-[6px] bg-[var(--surface-secondary)] border border-[var(--border)] flex flex-wrap items-center justify-between gap-4">
                    <div className="text-sm tabular-nums">
                      <p className="font-medium text-[var(--text)]">
                        {mergeResult.fileName} · {mergeResult.pageCount} páginas ·{' '}
                        {formatFileSize(mergeResult.outputBytes)}
                      </p>
                      <p className="text-xs text-[var(--text-muted)] mt-0.5">
                        Combinado a partir de {mergeItems.length} archivos (
                        {formatFileSize(mergeResult.totalInputBytes)} de entrada)
                      </p>
                    </div>
                    <Button
                      variant="primary"
                      onClick={() =>
                        triggerBlobDownload(mergeResult.blob, mergeResult.fileName)
                      }
                    >
                      <Download className="w-4 h-4" />
                      <span>Descargar PDF combinado</span>
                    </Button>
                  </div>
                )}
              </>
            )}
          </CardBody>
        </Card>
      )}

      {/* 3. DIVIDIR PDF */}
      {activeTab === 'split' && (
        <Card className="mb-8">
          <CardHeader className="flex-wrap">
            <div>
              <h2 className="text-base font-medium text-[var(--text)]">Dividir PDF</h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Extrae rangos específicos o divide un archivo cada cierto número de páginas.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 h-9 px-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-secondary)] text-xs font-medium cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>{splitInfo ? splitInfo.fileName : 'Elegir PDF...'}</span>
              <input
                type="file"
                accept=".pdf,application/pdf"
                onChange={handleSelectSplitFile}
                className="hidden"
              />
            </label>
          </CardHeader>
          <CardBody className="space-y-4">
            {!splitInfo ? (
              <EmptyState
                icon={Scissors}
                title="Selecciona un archivo PDF"
                description="Verás el total de páginas y podrás definir rangos (ej: 1-3, 5, 8-10) o bloques fijos."
              />
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                  <div>
                    <FieldLabel htmlFor="split-mode">Modo de división</FieldLabel>
                    <SelectInput
                      id="split-mode"
                      value={splitMode}
                      onChange={(e) =>
                        setSplitMode(e.target.value as 'ranges' | 'everyN')
                      }
                    >
                      <option value="ranges">Por rangos (ej: 1-3, 5)</option>
                      <option value="everyN">Cada N páginas</option>
                    </SelectInput>
                  </div>
                  <div>
                    {splitMode === 'ranges' ? (
                      <>
                        <FieldLabel htmlFor="split-ranges">
                          Rangos (máx. {splitInfo.pageCount} páginas)
                        </FieldLabel>
                        <TextInput
                          id="split-ranges"
                          value={rangeExpr}
                          onChange={(e) => setRangeExpr(e.target.value)}
                          placeholder="1-3, 4-6"
                        />
                      </>
                    ) : (
                      <>
                        <FieldLabel htmlFor="split-everyn">Páginas por parte</FieldLabel>
                        <TextInput
                          id="split-everyn"
                          type="number"
                          min="1"
                          max={splitInfo.pageCount}
                          value={everyN}
                          onChange={(e) => setEveryN(e.target.value)}
                          className="tabular-nums"
                        />
                      </>
                    )}
                  </div>
                  <div>
                    <Button
                      variant="primary"
                      className="w-full"
                      loading={splitting}
                      onClick={handleRunSplit}
                    >
                      <Scissors className="w-4 h-4" />
                      <span>Dividir PDF</span>
                    </Button>
                  </div>
                </div>

                {splitChunks.length > 0 && (
                  <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-[6px]">
                    {splitChunks.map((chunk) => (
                      <div
                        key={chunk.fileName}
                        className="px-4 py-3 flex items-center justify-between gap-3"
                      >
                        <div>
                          <p className="text-sm font-medium text-[var(--text)]">
                            {chunk.fileName}
                          </p>
                          <p className="text-xs text-[var(--text-muted)] tabular-nums">
                            {chunk.pageNumbers.length}{' '}
                            {chunk.pageNumbers.length === 1 ? 'página' : 'páginas'} (
                            {chunk.pageNumbers.length === 1
                              ? `pág. ${chunk.pageNumbers[0]}`
                              : `págs. ${chunk.pageNumbers[0]}–${chunk.pageNumbers[chunk.pageNumbers.length - 1]}`}
                            ) · {formatFileSize(chunk.sizeBytes)}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => triggerBlobDownload(chunk.blob, chunk.fileName)}
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Descargar</span>
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </CardBody>
        </Card>
      )}

      {/* 4. COPIAR TEXTO DE PDF */}
      {activeTab === 'copy' && (
        <Card className="mb-8">
          <CardHeader className="flex-wrap">
            <div>
              <h2 className="text-base font-medium text-[var(--text)]">
                Copiar texto de PDF
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Extrae texto seleccionable de todo el documento o de un rango de páginas.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 h-9 px-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-secondary)] text-xs font-medium cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>
                {readingCopyPdf
                  ? 'Extrayendo...'
                  : copyFile
                    ? copyFile.name
                    : 'Elegir PDF...'}
              </span>
              <input
                type="file"
                accept=".pdf,application/pdf"
                onChange={handleSelectCopyPdf}
                className="hidden"
              />
            </label>
          </CardHeader>
          <CardBody className="space-y-4">
            {copyPages.length === 0 ? (
              <EmptyState
                icon={Copy}
                title="Sube un PDF con texto"
                description="Podrás previsualizar el contenido extraído, filtrar por páginas y copiarlo o descargarlo como TXT."
              />
            ) : (
              <>
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div className="flex items-end gap-3">
                    <div className="w-28">
                      <FieldLabel htmlFor="copy-from">Desde pág.</FieldLabel>
                      <TextInput
                        id="copy-from"
                        type="number"
                        min="1"
                        max={copyPages.length}
                        value={copyFromPage}
                        onChange={(e) => setCopyFromPage(e.target.value)}
                        className="tabular-nums"
                      />
                    </div>
                    <div className="w-28">
                      <FieldLabel htmlFor="copy-to">Hasta pág.</FieldLabel>
                      <TextInput
                        id="copy-to"
                        type="number"
                        min="1"
                        max={copyPages.length}
                        value={copyToPage}
                        onChange={(e) => setCopyToPage(e.target.value)}
                        className="tabular-nums"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button variant="secondary" onClick={handleCopyExtractedText}>
                      <Copy className="w-4 h-4" />
                      <span>Copiar selección</span>
                    </Button>
                    <Button
                      variant="primary"
                      onClick={() => {
                        const blob = new Blob([selectedCopyText], {
                          type: 'text/plain;charset=utf-8',
                        });
                        const name = `${(copyFile?.name ?? 'texto').replace(/\.pdf$/i, '')}.txt`;
                        triggerBlobDownload(blob, name);
                      }}
                    >
                      <Download className="w-4 h-4" />
                      <span>Descargar .txt</span>
                    </Button>
                  </div>
                </div>

                <pre className="p-4 rounded-[6px] bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-mono-code text-[var(--text)] whitespace-pre-wrap leading-relaxed max-h-[420px] overflow-y-auto">
                  {selectedCopyText}
                </pre>
              </>
            )}
          </CardBody>
        </Card>
      )}

      {/* 5. COMPACTAR PDF */}
      {activeTab === 'compact' && (
        <Card className="mb-8">
          <CardHeader className="flex-wrap">
            <div>
              <h2 className="text-base font-medium text-[var(--text)]">
                Compactar PDF
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Optimiza la estructura interna del PDF o recomprime páginas pesadas desde el
                navegador.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 h-9 px-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-secondary)] text-xs font-medium cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>{compactInfo ? compactInfo.fileName : 'Elegir PDF...'}</span>
              <input
                type="file"
                accept=".pdf,application/pdf"
                onChange={handleSelectCompactFile}
                className="hidden"
              />
            </label>
          </CardHeader>
          <CardBody className="space-y-4">
            <AlertBanner tone="info" title="Alcance de compactación en el navegador">
              El modo <strong>Sin pérdida</strong> reescribe objetos y flujos comprimidos
              manteniendo el texto seleccionable (la reducción puede ser mínima en PDFs ya
              optimizados). El modo <strong>Recompresión visual (JPEG)</strong> reduce más el
              peso de PDFs con imágenes pesadas, convirtiendo las páginas en imágenes.
            </AlertBanner>

            {!compactInfo ? (
              <EmptyState
                icon={FileArchive}
                title="Selecciona un PDF para compactar"
                description="Compara el tamaño original frente al resultado optimizado antes de descargarlo."
              />
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                  <div>
                    <FieldLabel htmlFor="comp-mode">Modo</FieldLabel>
                    <SelectInput
                      id="comp-mode"
                      value={compactMode}
                      onChange={(e) => {
                        setCompactMode(e.target.value as 'lossless' | 'raster');
                        setCompactResult(null);
                      }}
                    >
                      <option value="lossless">Sin pérdida (mantener texto)</option>
                      <option value="raster">Recompresión visual JPEG</option>
                    </SelectInput>
                  </div>
                  <div>
                    {compactMode === 'raster' ? (
                      <>
                        <FieldLabel htmlFor="comp-q">Calidad JPEG (0.20 – 0.95)</FieldLabel>
                        <TextInput
                          id="comp-q"
                          type="number"
                          step="0.05"
                          min="0.2"
                          max="0.95"
                          value={jpegQuality}
                          onChange={(e) => setJpegQuality(e.target.value)}
                          className="tabular-nums"
                        />
                      </>
                    ) : (
                      <p className="text-xs text-[var(--text-muted)] pb-2.5 tabular-nums">
                        Original: {compactInfo.pageCount} págs ·{' '}
                        {formatFileSize(compactInfo.sizeBytes)}
                      </p>
                    )}
                  </div>
                  <div>
                    <Button
                      variant="primary"
                      className="w-full"
                      loading={compacting}
                      onClick={handleRunCompact}
                    >
                      <FileArchive className="w-4 h-4" />
                      <span>Compactar PDF</span>
                    </Button>
                  </div>
                </div>

                {compactResult && (
                  <div className="space-y-3 pt-2">
                    {compactResult.minimalReductionNotice && (
                      <AlertBanner
                        tone="warning"
                        title="Reducción mínima en el navegador"
                      >
                        Este PDF ya estaba optimizado o comprimido internamente; el modo
                        seleccionado logró un ahorro de {compactResult.savedPercent}%. Puedes
                        probar el modo Recompresión visual JPEG si contiene imágenes pesadas.
                      </AlertBanner>
                    )}

                    <div className="p-4 rounded-[6px] bg-[var(--surface-secondary)] border border-[var(--border)] flex flex-wrap items-center justify-between gap-4">
                      <div className="text-sm tabular-nums">
                        <p className="font-medium text-[var(--text)]">
                          {formatFileSize(compactResult.originalBytes)} →{' '}
                          {formatFileSize(compactResult.compactedBytes)}{' '}
                          {compactResult.compactedBytes < compactResult.originalBytes
                            ? `(${compactResult.savedPercent}% ahorro)`
                            : '(sin reducción de peso)'}
                        </p>
                        <p className="text-xs text-[var(--text-muted)]">
                          Archivo listo: {compactResult.fileName}
                        </p>
                      </div>
                      <Button
                        variant="primary"
                        onClick={() =>
                          triggerBlobDownload(compactResult.blob, compactResult.fileName)
                        }
                      >
                        <Download className="w-4 h-4" />
                        <span>Descargar PDF compactado</span>
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </CardBody>
        </Card>
      )}

      {/* Historial de utilidades */}
      <Card>
        <CardHeader>
          <h2 className="text-base font-medium text-[var(--text)]">
            Operaciones recientes de utilidades
          </h2>
          <span className="text-xs text-[var(--text-muted)] tabular-nums">
            {history.length} {history.length === 1 ? 'registro' : 'registros'}
          </span>
        </CardHeader>
        <CardBody className="p-0">
          {history.length === 0 ? (
            <p className="p-6 text-center text-sm text-[var(--text-muted)]">
              Las conversiones y operaciones PDF realizadas aparecerán aquí.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="bg-[var(--surface-secondary)] border-b border-[var(--border)] text-xs font-medium text-[var(--text-muted)]">
                    <th className="py-2.5 px-4">Operación</th>
                    <th className="py-2.5 px-4">Resultado</th>
                    <th className="py-2.5 px-4">Detalle</th>
                    <th className="py-2.5 px-4 text-right">Fecha</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {history.slice(0, 12).map((item) => (
                    <tr
                      key={item.id}
                      className="hover:bg-[var(--table-row-hover)] transition-colors"
                    >
                      <td className="py-2.5 px-4">
                        <StatusBadge
                          tone="info"
                          label={OP_LABELS[item.operation] ?? item.operation}
                        />
                      </td>
                      <td className="py-2.5 px-4 font-medium text-[var(--text)]">
                        {item.outputFileName}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-[var(--text-muted)]">
                        {item.detail}
                      </td>
                      <td className="py-2.5 px-4 text-right text-xs text-[var(--text-muted)] tabular-nums whitespace-nowrap">
                        {formatDateTime(item.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
