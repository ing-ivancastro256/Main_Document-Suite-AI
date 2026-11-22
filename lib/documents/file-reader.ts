import type { DocumentPage, FileFormat, PageTextSpan } from '@/lib/types/domain';

export interface ParsedDocumentPayload {
  title: string;
  fileName: string;
  fileType: FileFormat;
  sizeBytes: number;
  pageCount: number;
  pages: DocumentPage[];
  coverDataUrl?: string;
}

const HEADING_KEYWORDS = [
  'chapter',
  'capítulo',
  'capitulo',
  'part',
  'parte',
  'section',
  'sección',
  'seccion',
  'appendix',
  'anexo',
  'apéndice',
  'apendice',
  'introduction',
  'introducción',
  'introduccion',
  'conclusion',
  'conclusión',
  'prolog',
  'prólogo',
  'epilog',
  'epílogo',
  'preface',
  'prefacio',
  'index',
  'índice',
  'contents',
  'contenido',
  'summary',
  'resumen',
];

function cleanDocumentTitle(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || fileName;
}

function normalizeMarkdownText(raw: string): string {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let imageCounter = 0;

  for (let i = 0; i < lines.length; i += 1) {
    let line = lines[i];

    // Convert markdown images ![alt](url) into [Imagen N: alt]
    line = line.replace(/!\[([^\]]*)\]\([^)]+\)/g, (_m, alt: string) => {
      imageCounter += 1;
      const cleanAlt = alt.trim() || 'sin descripción';
      return `[Imagen ${imageCounter}: ${cleanAlt}]`;
    });

    // Separate markdown headings with surrounding blank lines
    if (/^\s*#{1,6}\s+/.test(line)) {
      if (out.length > 0 && out[out.length - 1].trim() !== '') {
        out.push('');
      }
      out.push(line.trim());
      out.push('');
      continue;
    }

    // Convert * or - bullets to •
    line = line.replace(/^(\s*)[*-]\s+/, '$1• ');

    out.push(line);
  }

  return out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function splitPlainTextIntoVirtualPages(
  normalizedText: string,
  targetChars = 3000
): DocumentPage[] {
  if (!normalizedText.trim()) {
    return [];
  }

  const paragraphs = normalizedText
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  const pages: DocumentPage[] = [];
  let currentChunks: string[] = [];
  let currentLength = 0;

  for (const para of paragraphs) {
    const addLen = currentChunks.length > 0 ? para.length + 2 : para.length;
    if (currentChunks.length > 0 && currentLength + addLen > targetChars) {
      pages.push({
        pageNumber: pages.length + 1,
        text: currentChunks.join('\n\n'),
      });
      currentChunks = [para];
      currentLength = para.length;
    } else {
      currentChunks.push(para);
      currentLength += addLen;
    }
  }

  if (currentChunks.length > 0) {
    pages.push({
      pageNumber: pages.length + 1,
      text: currentChunks.join('\n\n'),
    });
  }

  return pages;
}

async function readPdfFile(file: File): Promise<ParsedDocumentPayload> {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;

  const pages: DocumentPage[] = [];
  let totalTextChars = 0;
  let coverDataUrl: string | undefined;

  // Render first page cover thumbnail at scale 1.2 JPEG 0.7
  if (pdf.numPages >= 1 && typeof document !== 'undefined') {
    try {
      const firstPage = await pdf.getPage(1);
      const viewport = firstPage.getViewport({ scale: 1.2 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      await firstPage.render({ canvas, viewport }).promise;
      coverDataUrl = canvas.toDataURL('image/jpeg', 0.7);
    } catch {
      coverDataUrl = undefined;
    }
  }

  const OPS = pdfjsLib.OPS;

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    const stylesMap = textContent.styles ?? {};

    let imageCount = 0;
    try {
      const opList = await page.getOperatorList();
      for (const fn of opList.fnArray) {
        if (
          fn === OPS.paintImageXObject ||
          fn === OPS.paintInlineImageXObject ||
          fn === OPS.paintImageMaskXObject
        ) {
          imageCount += 1;
        }
      }
    } catch {
      imageCount = 0;
    }

    interface PositionedItem {
      str: string;
      x: number;
      y: number;
      fontSize: number;
      bold: boolean;
      italic: boolean;
      hasEOL: boolean;
    }

    const items: PositionedItem[] = [];
    for (const rawItem of textContent.items) {
      if (!('str' in rawItem)) continue;
      const str = rawItem.str;
      if (!str && !rawItem.hasEOL) continue;
      const transform = rawItem.transform ?? [1, 0, 0, 12, 0, 0];
      const fontSize = Math.round(Math.hypot(transform[0], transform[1]) || transform[3] || 12);
      const x = transform[4] ?? 0;
      const y = transform[5] ?? 0;
      const fontName = rawItem.fontName ?? '';
      const fontMeta = stylesMap[fontName] as { fontFamily?: string } | undefined;
      const descriptor = `${fontName} ${fontMeta?.fontFamily ?? ''}`.toLowerCase();
      items.push({
        str,
        x,
        y,
        fontSize,
        bold: descriptor.includes('bold') || descriptor.includes('black') || descriptor.includes('heavy'),
        italic: descriptor.includes('italic') || descriptor.includes('oblique'),
        hasEOL: Boolean(rawItem.hasEOL),
      });
    }

    // Group items into visual lines by vertical y proximity
    const lines: Array<{ y: number; text: string; fontSize: number; bold: boolean; italic: boolean }> = [];
    let currentLineItems: PositionedItem[] = [];

    const flushLine = () => {
      if (currentLineItems.length === 0) return;
      currentLineItems.sort((a, b) => a.x - b.x);
      let lineText = '';
      let prevEndX = -Infinity;
      for (const item of currentLineItems) {
        if (lineText && item.x - prevEndX > item.fontSize * 0.25 && !lineText.endsWith(' ') && !item.str.startsWith(' ')) {
          lineText += ' ';
        }
        lineText += item.str;
        prevEndX = item.x + item.str.length * item.fontSize * 0.45;
      }
      const trimmed = lineText.replace(/\s+/g, ' ').trim();
      if (trimmed) {
        const avgFontSize = Math.round(
          currentLineItems.reduce((acc, it) => acc + it.fontSize, 0) / currentLineItems.length
        );
        const boldRatio =
          currentLineItems.filter((it) => it.bold).length / currentLineItems.length;
        const italicRatio =
          currentLineItems.filter((it) => it.italic).length / currentLineItems.length;
        lines.push({
          y: currentLineItems[0].y,
          text: trimmed,
          fontSize: avgFontSize,
          bold: boldRatio >= 0.5,
          italic: italicRatio >= 0.5,
        });
      }
      currentLineItems = [];
    };

    for (const item of items) {
      if (currentLineItems.length === 0) {
        currentLineItems.push(item);
      } else {
        const refY = currentLineItems[0].y;
        const tolerance = Math.max(3, item.fontSize * 0.45);
        if (Math.abs(item.y - refY) <= tolerance) {
          currentLineItems.push(item);
        } else {
          flushLine();
          currentLineItems.push(item);
        }
      }
      if (item.hasEOL) {
        flushLine();
      }
    }
    flushLine();

    // Assemble paragraphs based on vertical gaps between lines
    const paragraphs: string[] = [];
    const spans: PageTextSpan[] = [];
    let currentPara: string[] = [];

    for (let idx = 0; idx < lines.length; idx += 1) {
      const line = lines[idx];
      spans.push({
        text: line.text,
        fontSize: line.fontSize,
        bold: line.bold,
        italic: line.italic,
      });

      if (idx > 0) {
        const prev = lines[idx - 1];
        const gap = Math.abs(prev.y - line.y);
        const threshold = Math.max(prev.fontSize, line.fontSize) * 1.55;
        if (gap > threshold && currentPara.length > 0) {
          paragraphs.push(currentPara.join(' '));
          currentPara = [];
        }
      }
      currentPara.push(line.text);
    }
    if (currentPara.length > 0) {
      paragraphs.push(currentPara.join(' '));
    }

    const pageText = paragraphs.join('\n\n').trim();
    totalTextChars += pageText.length;

    pages.push({
      pageNumber: pageNum,
      text: pageText,
      styles: spans.slice(0, 80),
      imageCount,
    });
  }

  if (totalTextChars < 20) {
    throw new Error('No se encontró texto (¿PDF escaneado?)');
  }

  return {
    title: cleanDocumentTitle(file.name),
    fileName: file.name,
    fileType: 'pdf',
    sizeBytes: file.size,
    pageCount: pages.length,
    pages,
    coverDataUrl,
  };
}

export async function readDocumentFile(file: File): Promise<ParsedDocumentPayload> {
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.pdf')) {
    return readPdfFile(file);
  }

  if (lower.endsWith('.md') || lower.endsWith('.markdown')) {
    const raw = await file.text();
    const normalized = normalizeMarkdownText(raw);
    const pages = splitPlainTextIntoVirtualPages(normalized, 3000);
    if (pages.length === 0) {
      throw new Error('El archivo Markdown está vacío.');
    }
    return {
      title: cleanDocumentTitle(file.name),
      fileName: file.name,
      fileType: 'md',
      sizeBytes: file.size,
      pageCount: pages.length,
      pages,
    };
  }

  if (lower.endsWith('.txt')) {
    const raw = await file.text();
    const normalized = raw.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    const pages = splitPlainTextIntoVirtualPages(normalized, 3000);
    if (pages.length === 0) {
      throw new Error('El archivo TXT está vacío.');
    }
    return {
      title: cleanDocumentTitle(file.name),
      fileName: file.name,
      fileType: 'txt',
      sizeBytes: file.size,
      pageCount: pages.length,
      pages,
    };
  }

  throw new Error('Formato no compatible. Sube un archivo PDF con texto, TXT o Markdown.');
}

export function buildAnalysisStartText(
  pages: DocumentPage[],
  maxPages = 14,
  maxChars = 15000
): string {
  const parts: string[] = [];
  let total = 0;

  for (const page of pages.slice(0, maxPages)) {
    const chunk = `⟦P${page.pageNumber}⟧\n${page.text}`;
    if (total + chunk.length > maxChars) {
      const remaining = Math.max(0, maxChars - total);
      if (remaining > 60) {
        parts.push(chunk.slice(0, remaining));
      }
      break;
    }
    parts.push(chunk);
    total += chunk.length + 2;
  }

  return parts.join('\n\n');
}

export function extractCandidateHeadings(
  pages: DocumentPage[],
  maxCandidates = 450
): string {
  const candidates: string[] = [];
  const seen = new Set<string>();

  for (const page of pages) {
    const lines = page.text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 2 && l.length < 90);

    for (const line of lines) {
      const cleaned = line.replace(/^#{1,6}\s+/, '').trim();
      if (!cleaned || cleaned.length >= 90) continue;
      const lower = cleaned.toLowerCase();

      const hasKeyword = HEADING_KEYWORDS.some((kw) => lower.includes(kw));
      const hasNumbering = /^(\d+(\.\d+){0,2}|[IVXLCDM]+\.)\s+\S+/.test(cleaned);
      const isAllCaps =
        cleaned.length >= 4 &&
        cleaned === cleaned.toUpperCase() &&
        /[A-ZÁÉÍÓÚÑ]/.test(cleaned);
      const isMarkdownHeading = /^#{1,6}\s+/.test(line);

      if (hasKeyword || hasNumbering || isAllCaps || isMarkdownHeading) {
        const entry = `p${page.pageNumber}: ${cleaned}`;
        if (!seen.has(entry)) {
          seen.add(entry);
          candidates.push(entry);
          if (candidates.length >= maxCandidates) {
            return candidates.join('\n');
          }
        }
      }
    }
  }

  return candidates.join('\n') || 'p1: Inicio del documento';
}
