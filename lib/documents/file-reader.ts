import JSZip from 'jszip';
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

function parseXmlDocument(xmlText: string): Document {
  if (typeof DOMParser === 'undefined') {
    throw new Error('El analizador XML del navegador no está disponible en este entorno.');
  }
  return new DOMParser().parseFromString(xmlText, 'application/xml');
}

function getElementsByLocalName(root: Document | Element, localName: string): Element[] {
  const all = root.getElementsByTagName('*');
  const out: Element[] = [];
  for (let i = 0; i < all.length; i += 1) {
    const el = all[i];
    if (el.localName === localName || el.tagName.split(':').pop() === localName) {
      out.push(el);
    }
  }
  return out;
}

function resolveZipRelativePath(baseFilePath: string, relativeHref: string): string {
  const cleanHref = decodeURIComponent(relativeHref.split('#')[0].split('?')[0]).replace(/^\/+/, '');
  const baseDir = baseFilePath.includes('/')
    ? baseFilePath.slice(0, baseFilePath.lastIndexOf('/') + 1)
    : '';
  const combined = `${baseDir}${cleanHref}`;
  const segments: string[] = [];
  for (const part of combined.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      segments.pop();
    } else {
      segments.push(part);
    }
  }
  return segments.join('/');
}

function extractTextFromHtmlString(html: string): string {
  if (typeof DOMParser === 'undefined') {
    return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const removable = doc.querySelectorAll('script, style, noscript');
  removable.forEach((n) => n.remove());

  const body = doc.body ?? doc.documentElement;
  if (!body) return '';

  const lines: string[] = [];
  const blockTags = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'P', 'LI', 'BLOCKQUOTE', 'PRE']);

  const walk = (node: Element) => {
    const tag = node.tagName.toUpperCase();
    if (blockTags.has(tag)) {
      const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (!text) return;
      if (tag === 'H1') lines.push(`# ${text}`);
      else if (tag === 'H2') lines.push(`## ${text}`);
      else if (tag === 'H3' || tag === 'H4' || tag === 'H5' || tag === 'H6') lines.push(`### ${text}`);
      else if (tag === 'LI') lines.push(`• ${text}`);
      else lines.push(text);
      return;
    }

    const childElements = Array.from(node.children);
    if (childElements.length === 0) {
      const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (text) lines.push(text);
      return;
    }

    for (const child of childElements) {
      walk(child);
    }
  };

  for (const child of Array.from(body.children)) {
    walk(child);
  }

  if (lines.length === 0) {
    const fallback = (body.textContent ?? '').replace(/\s+/g, ' ').trim();
    return fallback;
  }

  return lines.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}

export async function parseDocxArrayBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  sizeBytes: number
): Promise<ParsedDocumentPayload> {
  const zip = await JSZip.loadAsync(buffer);
  const documentXmlFile = zip.file('word/document.xml');
  if (!documentXmlFile) {
    throw new Error(
      'El archivo Word (.docx) no contiene word/document.xml válido o está dañado.'
    );
  }

  const xmlText = await documentXmlFile.async('string');
  const xmlDoc = parseXmlDocument(xmlText);

  let metadataTitle = '';
  const coreFile = zip.file('docProps/core.xml');
  if (coreFile) {
    try {
      const coreXml = parseXmlDocument(await coreFile.async('string'));
      const titleEls = getElementsByLocalName(coreXml, 'title');
      metadataTitle = titleEls[0]?.textContent?.trim() ?? '';
    } catch {
      // ignore optional core metadata errors
    }
  }

  const paragraphs: string[] = [];
  const pElements = getElementsByLocalName(xmlDoc, 'p');

  for (const pEl of pElements) {
    let headingPrefix = '';
    const pStyleEls = getElementsByLocalName(pEl, 'pStyle');
    const styleVal = (
      pStyleEls[0]?.getAttribute('w:val') ||
      pStyleEls[0]?.getAttribute('val') ||
      ''
    ).toLowerCase();

    if (styleVal.includes('heading1') || styleVal.includes('titulo1') || styleVal === 'title') {
      headingPrefix = '# ';
    } else if (styleVal.includes('heading2') || styleVal.includes('titulo2')) {
      headingPrefix = '## ';
    } else if (/heading[3-6]|titulo[3-6]/.test(styleVal)) {
      headingPrefix = '### ';
    }

    const runsText: string[] = [];
    const descendants = pEl.getElementsByTagName('*');
    for (let i = 0; i < descendants.length; i += 1) {
      const node = descendants[i];
      const lname = node.localName || node.tagName.split(':').pop() || '';
      if (lname === 't' || lname === 'delText') {
        runsText.push(node.textContent ?? '');
      } else if (lname === 'tab') {
        runsText.push(' ');
      } else if (lname === 'br') {
        runsText.push('\n');
      }
    }

    const line = runsText.join('').replace(/[ \t]+/g, ' ').trim();
    if (line) {
      paragraphs.push(headingPrefix ? `${headingPrefix}${line}` : line);
    }
  }

  const normalized = paragraphs.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  const pages = splitPlainTextIntoVirtualPages(normalized, 3000);
  if (pages.length === 0) {
    throw new Error('El documento Word (.docx) no contiene texto extraíble.');
  }

  return {
    title: metadataTitle || cleanDocumentTitle(fileName),
    fileName,
    fileType: 'docx',
    sizeBytes,
    pageCount: pages.length,
    pages,
  };
}

export async function parseEpubArrayBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  sizeBytes: number
): Promise<ParsedDocumentPayload> {
  const zip = await JSZip.loadAsync(buffer);
  let opfPath = '';

  const containerFile = zip.file('META-INF/container.xml');
  if (containerFile) {
    const containerDoc = parseXmlDocument(await containerFile.async('string'));
    const rootfiles = getElementsByLocalName(containerDoc, 'rootfile');
    opfPath = rootfiles[0]?.getAttribute('full-path')?.trim() ?? '';
  }

  if (!opfPath) {
    const fallbackOpf = Object.keys(zip.files).find((k) => k.toLowerCase().endsWith('.opf'));
    if (fallbackOpf) {
      opfPath = fallbackOpf;
    }
  }

  if (!opfPath || !zip.file(opfPath)) {
    throw new Error(
      'El archivo ePub no contiene un paquete OPF válido (puede estar dañado o cifrado).'
    );
  }

  const opfXml = parseXmlDocument(await zip.file(opfPath)!.async('string'));
  const titleEls = getElementsByLocalName(opfXml, 'title');
  const metadataTitle = titleEls[0]?.textContent?.trim() ?? '';

  const manifestMap = new Map<string, { href: string; mediaType: string }>();
  for (const item of getElementsByLocalName(opfXml, 'item')) {
    const id = item.getAttribute('id')?.trim();
    const href = item.getAttribute('href')?.trim();
    const mediaType = item.getAttribute('media-type')?.trim() ?? '';
    if (id && href) {
      manifestMap.set(id, {
        href: resolveZipRelativePath(opfPath, href),
        mediaType,
      });
    }
  }

  const chapterPaths: string[] = [];
  for (const ref of getElementsByLocalName(opfXml, 'itemref')) {
    const idref = ref.getAttribute('idref')?.trim();
    if (!idref) continue;
    const entry = manifestMap.get(idref);
    if (
      entry &&
      (entry.mediaType.includes('html') ||
        entry.mediaType.includes('xml') ||
        /\.(x?html?|xml)$/i.test(entry.href))
    ) {
      chapterPaths.push(entry.href);
    }
  }

  if (chapterPaths.length === 0) {
    for (const entry of manifestMap.values()) {
      if (
        entry.mediaType.includes('html') ||
        /\.(x?html?)$/i.test(entry.href)
      ) {
        chapterPaths.push(entry.href);
      }
    }
  }

  const pages: DocumentPage[] = [];
  for (const chapPath of chapterPaths) {
    const chapFile = zip.file(chapPath);
    if (!chapFile) continue;
    const rawHtml = await chapFile.async('string');
    const cleanText = extractTextFromHtmlString(rawHtml);
    if (!cleanText) continue;

    const virtualPages = splitPlainTextIntoVirtualPages(cleanText, 3000);
    for (const vp of virtualPages) {
      pages.push({
        pageNumber: pages.length + 1,
        text: vp.text,
      });
    }
  }

  if (pages.length === 0) {
    throw new Error(
      'No se encontró texto legible en el archivo ePub (¿ePub con DRM o solo imágenes?).'
    );
  }

  return {
    title: metadataTitle || cleanDocumentTitle(fileName),
    fileName,
    fileType: 'epub',
    sizeBytes,
    pageCount: pages.length,
    pages,
  };
}

export async function readDocumentFile(file: File): Promise<ParsedDocumentPayload> {
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.pdf')) {
    return readPdfFile(file);
  }

  if (lower.endsWith('.docx')) {
    const buffer = await file.arrayBuffer();
    return parseDocxArrayBuffer(buffer, file.name, file.size);
  }

  if (lower.endsWith('.doc')) {
    throw new Error(
      'El formato .doc binario antiguo no es compatible. Guárdalo como Word (.docx) e inténtalo de nuevo.'
    );
  }

  if (lower.endsWith('.epub')) {
    const buffer = await file.arrayBuffer();
    return parseEpubArrayBuffer(buffer, file.name, file.size);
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

  throw new Error(
    'Formato no compatible. Sube un archivo PDF con texto, Word (.docx), ePub (.epub), Markdown (.md) o TXT (.txt).'
  );
}

export function buildAnalysisStartText(
  pages: DocumentPage[],
  maxPages = 10,
  maxChars = 9500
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
  maxCandidates = 180,
  maxChars = 6500
): string {
  const candidates: string[] = [];
  const seen = new Set<string>();
  let totalChars = 0;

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
          if (totalChars + entry.length + 1 > maxChars) {
            return candidates.join('\n') || 'p1: Inicio del documento';
          }
          seen.add(entry);
          candidates.push(entry);
          totalChars += entry.length + 1;
          if (candidates.length >= maxCandidates) {
            return candidates.join('\n');
          }
        }
      }
    }
  }

  return candidates.join('\n') || 'p1: Inicio del documento';
}
