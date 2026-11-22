import { readDocumentFile } from '@/lib/documents/file-reader';
import { stripInlineMarkdown } from '@/lib/translation/text-utils';
import type { DocumentPage } from '@/lib/types/domain';

export type ConversionTargetFormat = 'txt' | 'md' | 'pdf';

export interface ConversionOutput {
  targetFormat: ConversionTargetFormat;
  fileName: string;
  mimeType: string;
  textPreview: string;
  blob: Blob;
}

export interface PdfInspection {
  fileName: string;
  sizeBytes: number;
  pageCount: number;
}

export interface MergePdfOutput {
  fileName: string;
  pageCount: number;
  totalInputBytes: number;
  outputBytes: number;
  blob: Blob;
}

export interface SplitPdfChunk {
  fileName: string;
  label: string;
  pageNumbers: number[];
  sizeBytes: number;
  blob: Blob;
}

export interface CompactPdfOutput {
  fileName: string;
  originalBytes: number;
  compactedBytes: number;
  savedPercent: number;
  minimalReductionNotice: boolean;
  blob: Blob;
}

let cachedRobotoBase64: { regular: string; bold: string } | null = null;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function loadRobotoRegularAndBold(): Promise<{ regular: string; bold: string }> {
  if (cachedRobotoBase64) return cachedRobotoBase64;
  const [regRes, boldRes] = await Promise.all([
    fetch('/fonts/Roboto-Regular.ttf'),
    fetch('/fonts/Roboto-Bold.ttf'),
  ]);
  if (!regRes.ok || !boldRes.ok) {
    throw new Error('No se pudieron cargar las fuentes Roboto para generar el PDF.');
  }
  const [regBuf, boldBuf] = await Promise.all([
    regRes.arrayBuffer(),
    boldRes.arrayBuffer(),
  ]);
  cachedRobotoBase64 = {
    regular: arrayBufferToBase64(regBuf),
    bold: arrayBufferToBase64(boldBuf),
  };
  return cachedRobotoBase64;
}

function baseNameWithoutExt(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '') || 'documento';
}

function pagesToMarkdown(pages: DocumentPage[]): string {
  const sections: string[] = [];
  for (const page of pages) {
    const headingTexts = new Set(
      (page.styles ?? [])
        .filter((s) => (s.fontSize ?? 12) >= 15 || (s.bold && s.text.length < 85))
        .map((s) => s.text.trim())
    );

    const paragraphs = page.text
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);

    const mdParagraphs = paragraphs.map((p) => {
      if (p.startsWith('#')) return p;
      if (headingTexts.has(p) && p.length < 95) {
        return `## ${p}`;
      }
      return p;
    });

    if (mdParagraphs.length > 0) {
      sections.push(mdParagraphs.join('\n\n'));
    }
  }
  return sections.join('\n\n').trim() + '\n';
}

function pagesToPlainText(pages: DocumentPage[], includePageBreaks = false): string {
  return (
    pages
      .map((p) => {
        const clean = stripInlineMarkdown(p.text).trim();
        return includePageBreaks
          ? `--- Página ${p.pageNumber} ---\n\n${clean}`
          : clean;
      })
      .filter(Boolean)
      .join('\n\n')
      .trim() + '\n'
  );
}

async function textToUnicodePdfBlob(title: string, text: string): Promise<Blob> {
  const [{ jsPDF }, fonts] = await Promise.all([
    import('jspdf'),
    loadRobotoRegularAndBold(),
  ]);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  doc.addFileToVFS('Roboto-Regular.ttf', fonts.regular);
  doc.addFont('Roboto-Regular.ttf', 'Roboto', 'normal');
  doc.addFileToVFS('Roboto-Bold.ttf', fonts.bold);
  doc.addFont('Roboto-Bold.ttf', 'Roboto', 'bold');

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 20;
  const marginTop = 20;
  const marginBottom = 18;
  const maxWidth = pageWidth - marginX * 2;
  let y = marginTop;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - marginBottom) {
      doc.addPage();
      y = marginTop;
    }
  };

  if (title.trim()) {
    doc.setFont('Roboto', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(15, 43, 70);
    const titleLines = doc.splitTextToSize(title.trim(), maxWidth) as string[];
    doc.text(titleLines, marginX, y);
    y += titleLines.length * 7 + 6;
  }

  const blocks = text
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);

  for (const blk of blocks) {
    const isHeading = /^#{1,4}\s+/.test(blk);
    const clean = stripInlineMarkdown(blk);
    if (isHeading) {
      doc.setFont('Roboto', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(15, 43, 70);
      const lines = doc.splitTextToSize(clean, maxWidth) as string[];
      ensureSpace(lines.length * 6 + 4);
      doc.text(lines, marginX, y);
      y += lines.length * 6 + 4;
    } else {
      doc.setFont('Roboto', 'normal');
      doc.setFontSize(10.5);
      doc.setTextColor(41, 41, 41);
      const lines = doc.splitTextToSize(clean, maxWidth) as string[];
      for (const line of lines) {
        ensureSpace(5);
        doc.text(line, marginX, y);
        y += 5;
      }
      y += 3;
    }
  }

  return doc.output('blob');
}

export async function convertDocumentFormat(
  file: File,
  targetFormat: ConversionTargetFormat
): Promise<ConversionOutput> {
  const parsed = await readDocumentFile(file);
  const base = baseNameWithoutExt(file.name);

  if (targetFormat === 'txt') {
    const txt = pagesToPlainText(parsed.pages, parsed.fileType === 'pdf');
    return {
      targetFormat,
      fileName: `${base}.txt`,
      mimeType: 'text/plain;charset=utf-8',
      textPreview: txt,
      blob: new Blob([txt], { type: 'text/plain;charset=utf-8' }),
    };
  }

  if (targetFormat === 'md') {
    const md =
      parsed.fileType === 'md'
        ? parsed.pages.map((p) => p.text).join('\n\n').trim() + '\n'
        : pagesToMarkdown(parsed.pages);
    return {
      targetFormat,
      fileName: `${base}.md`,
      mimeType: 'text/markdown;charset=utf-8',
      textPreview: md,
      blob: new Blob([md], { type: 'text/markdown;charset=utf-8' }),
    };
  }

  const fullText = parsed.pages.map((p) => p.text).join('\n\n').trim();
  const pdfBlob = await textToUnicodePdfBlob(parsed.title, fullText);
  return {
    targetFormat: 'pdf',
    fileName: `${base}.pdf`,
    mimeType: 'application/pdf',
    textPreview: fullText.slice(0, 6000),
    blob: pdfBlob,
  };
}

export async function inspectPdfFile(file: File): Promise<PdfInspection> {
  const { PDFDocument } = await import('pdf-lib');
  const buf = await file.arrayBuffer();
  const pdf = await PDFDocument.load(buf, { ignoreEncryption: false });
  return {
    fileName: file.name,
    sizeBytes: file.size,
    pageCount: pdf.getPageCount(),
  };
}

export async function mergePdfFiles(files: File[]): Promise<MergePdfOutput> {
  if (files.length < 2) {
    throw new Error('Selecciona al menos 2 archivos PDF para unir.');
  }
  const { PDFDocument } = await import('pdf-lib');
  const merged = await PDFDocument.create();
  let totalInputBytes = 0;

  for (const file of files) {
    totalInputBytes += file.size;
    const buf = await file.arrayBuffer();
    const src = await PDFDocument.load(buf);
    const copiedPages = await merged.copyPages(src, src.getPageIndices());
    for (const p of copiedPages) {
      merged.addPage(p);
    }
  }

  const outBytes = await merged.save({ useObjectStreams: true });
  const blob = new Blob([new Uint8Array(outBytes)], { type: 'application/pdf' });
  return {
    fileName: `${baseNameWithoutExt(files[0].name)}-unido.pdf`,
    pageCount: merged.getPageCount(),
    totalInputBytes,
    outputBytes: outBytes.byteLength,
    blob,
  };
}

export function parsePageRanges(
  expr: string,
  maxPages: number
): Array<{ label: string; pages: number[] }> {
  const parts = expr
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    throw new Error('Ingresa al menos un rango o número de página (ej: 1-3, 5).');
  }

  const results: Array<{ label: string; pages: number[] }> = [];
  for (const part of parts) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
    if (!match) {
      throw new Error(`Rango inválido: "${part}". Usa formato como "1-3, 5".`);
    }
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : start;
    if (start < 1 || end > maxPages || start > end) {
      throw new Error(
        `El rango "${part}" está fuera de los límites del documento (1-${maxPages}).`
      );
    }
    const pages: number[] = [];
    for (let p = start; p <= end; p += 1) {
      pages.push(p);
    }
    results.push({
      label: start === end ? `pág-${start}` : `págs-${start}-${end}`,
      pages,
    });
  }
  return results;
}

export async function splitPdfByGroups(
  file: File,
  groups: Array<{ label: string; pages: number[] }>
): Promise<SplitPdfChunk[]> {
  const { PDFDocument } = await import('pdf-lib');
  const buf = await file.arrayBuffer();
  const srcDoc = await PDFDocument.load(buf);
  const base = baseNameWithoutExt(file.name);
  const chunks: SplitPdfChunk[] = [];

  for (const grp of groups) {
    const outDoc = await PDFDocument.create();
    const zeroBased = grp.pages.map((p) => p - 1);
    const copied = await outDoc.copyPages(srcDoc, zeroBased);
    for (const page of copied) {
      outDoc.addPage(page);
    }
    const bytes = await outDoc.save({ useObjectStreams: true });
    const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
    chunks.push({
      fileName: `${base}-${grp.label}.pdf`,
      label: grp.label,
      pageNumbers: grp.pages,
      sizeBytes: bytes.byteLength,
      blob,
    });
  }

  return chunks;
}

export async function compactPdfFile(
  file: File,
  mode: 'lossless' | 'raster',
  jpegQuality = 0.65
): Promise<CompactPdfOutput> {
  const base = baseNameWithoutExt(file.name);
  const originalBytes = file.size;

  if (mode === 'lossless') {
    const { PDFDocument } = await import('pdf-lib');
    const buf = await file.arrayBuffer();
    const src = await PDFDocument.load(buf);
    const clean = await PDFDocument.create();
    const copied = await clean.copyPages(src, src.getPageIndices());
    for (const page of copied) {
      clean.addPage(page);
    }
    const outBytes = await clean.save({
      useObjectStreams: true,
      addDefaultPage: false,
      objectsPerTick: 100,
    });
    const compactedBytes = outBytes.byteLength;
    const savedPercent =
      originalBytes > 0
        ? Math.max(0, Math.round(((originalBytes - compactedBytes) / originalBytes) * 100))
        : 0;
    const blob = new Blob([new Uint8Array(outBytes)], { type: 'application/pdf' });

    return {
      fileName: `${base}-compactado.pdf`,
      originalBytes,
      compactedBytes,
      savedPercent,
      minimalReductionNotice: compactedBytes >= originalBytes || savedPercent < 5,
      blob,
    };
  }

  // Raster mode: renders each page with pdfjs-dist and rebuilds JPEG-compressed pages via jsPDF
  const [pdfjsLib, { jsPDF }] = await Promise.all([
    import('pdfjs-dist'),
    import('jspdf'),
  ]);
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
  let outDoc: InstanceType<typeof jsPDF> | null = null;

  for (let p = 1; p <= pdf.numPages; p += 1) {
    const page = await pdf.getPage(p);
    const baseViewport = page.getViewport({ scale: 1 });
    const renderViewport = page.getViewport({ scale: 1.25 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(renderViewport.width));
    canvas.height = Math.max(1, Math.floor(renderViewport.height));
    await page.render({ canvas, viewport: renderViewport }).promise;

    const imgData = canvas.toDataURL('image/jpeg', jpegQuality);
    const widthMm = (baseViewport.width * 25.4) / 72;
    const heightMm = (baseViewport.height * 25.4) / 72;
    const orientation = widthMm > heightMm ? 'landscape' : 'portrait';

    if (!outDoc) {
      outDoc = new jsPDF({
        orientation,
        unit: 'mm',
        format: [widthMm, heightMm],
        compress: true,
      });
    } else {
      outDoc.addPage([widthMm, heightMm], orientation);
    }

    outDoc.addImage(imgData, 'JPEG', 0, 0, widthMm, heightMm, undefined, 'FAST');
  }

  if (!outDoc) {
    throw new Error('El archivo PDF no contiene páginas para compactar.');
  }

  const blob = outDoc.output('blob');
  const compactedBytes = blob.size;
  const savedPercent =
    originalBytes > 0
      ? Math.max(0, Math.round(((originalBytes - compactedBytes) / originalBytes) * 100))
      : 0;

  return {
    fileName: `${base}-compactado.pdf`,
    originalBytes,
    compactedBytes,
    savedPercent,
    minimalReductionNotice: compactedBytes >= originalBytes || savedPercent < 5,
    blob,
  };
}
