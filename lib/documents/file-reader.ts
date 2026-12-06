import JSZip from 'jszip';
import {
  cleanStoredDocumentPages,
  detectRepeatedMarginKeys,
  isCopyrightOrBoilerplateLine,
  isStandalonePageNumberLine,
  normalizeMarginLineKey,
} from '@/lib/documents/page-cleaner';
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

const STRUCTURAL_HEADING_START_RE =
  /^(?:chapter|cap[ií]tulo|cap\.?|part|parte|section|secci[oó]n|appendix|anexo|ap[eé]ndice|about the author|sobre el autor|introduction|introducci[oó]n|conclusion|conclusi[oó]n|preface|prefacio|prologue|pr[oó]logo|epilogue|ep[ií]logo|foreword|acknowledg(?:e)?ments|agradecimientos|table of contents|contents|[ií]ndice|copyright|disclaimer|descargo|summary|resumen)\b/i;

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
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    fontExtraProperties: true,
  });
  const pdf = await loadingTask.promise;

  const pages: DocumentPage[] = [];
  let totalTextChars = 0;
  let coverDataUrl: string | undefined;

  type ExtractedLine = {
    y: number;
    text: string;
    plainText: string;
    endX: number;
    fontSize: number;
    bold: boolean;
    italic: boolean;
  };
  type RawExtractedPage = {
    pageNumber: number;
    lines: ExtractedLine[];
    maxLineRightX: number;
    imageMarkers: Array<{ y: number; marker: string }>;
    imageCount: number;
  };
  const rawPagesData: RawExtractedPage[] = [];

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
  let globalImageCounter = 0;

  const multiplyMatrix = (
    m1: [number, number, number, number, number, number],
    m2: [number, number, number, number, number, number]
  ): [number, number, number, number, number, number] => [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];

  interface PdfFontObjectLike {
    name?: string;
    loadedName?: string;
    fallbackName?: string;
    bold?: boolean;
    black?: boolean;
    italic?: boolean;
    cssFontInfo?: {
      fontFamily?: string;
      fontWeight?: string | number;
      italicAngle?: number;
    };
  }

  const resolveCommonObjFont = async (
    page: Awaited<ReturnType<typeof pdf.getPage>>,
    fontName: string
  ): Promise<PdfFontObjectLike | null> => {
    if (!fontName || !page.commonObjs) return null;
    try {
      if (page.commonObjs.has?.(fontName)) {
        return (page.commonObjs.get(fontName) as PdfFontObjectLike | null) ?? null;
      }
      return await new Promise<PdfFontObjectLike | null>((resolve) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (!settled) {
            settled = true;
            resolve(null);
          }
        }, 120);
        try {
          page.commonObjs.get(
            fontName,
            (obj: unknown) => {
              if (!settled) {
                settled = true;
                clearTimeout(timer);
                resolve((obj as PdfFontObjectLike | null) ?? null);
              }
            },
            () => {
              if (!settled) {
                settled = true;
                clearTimeout(timer);
                resolve(null);
              }
            }
          );
        } catch {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(null);
          }
        }
      });
    } catch {
      return null;
    }
  };

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
    const page = await pdf.getPage(pageNum);

    let imageCount = 0;
    const imageMarkers: Array<{ y: number; marker: string }> = [];
    try {
      const opList = await page.getOperatorList();
      let ctm: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
      const stack: Array<[number, number, number, number, number, number]> = [];
      const recordedBoxes: Array<{ x: number; y: number }> = [];

      const recordImageAt = (mat: [number, number, number, number, number, number]) => {
        const w = Math.hypot(mat[0], mat[1]);
        const h = Math.hypot(mat[2], mat[3]);
        if (w >= 12 && h >= 12) {
          const midX = mat[4] + 0.5 * (mat[0] + mat[2]);
          const midY = mat[5] + 0.5 * (mat[1] + mat[3]);
          const isDuplicate = recordedBoxes.some(
            (b) => Math.abs(b.y - midY) < 8 && Math.abs(b.x - midX) < 12
          );
          if (!isDuplicate) {
            recordedBoxes.push({ x: midX, y: midY });
            imageCount += 1;
            globalImageCounter += 1;
            imageMarkers.push({
              y: midY,
              marker: `[Imagen ${globalImageCounter}]`,
            });
          }
        }
      };

      for (let opIdx = 0; opIdx < opList.fnArray.length; opIdx += 1) {
        const fn = opList.fnArray[opIdx];
        const args = opList.argsArray[opIdx] as unknown[] | undefined;

        if (fn === OPS.save) {
          stack.push([...ctm]);
        } else if (fn === OPS.restore) {
          const prev = stack.pop();
          if (prev) ctm = prev;
        } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
          ctm = multiplyMatrix(ctm, [
            Number(args[0] ?? 1),
            Number(args[1] ?? 0),
            Number(args[2] ?? 0),
            Number(args[3] ?? 1),
            Number(args[4] ?? 0),
            Number(args[5] ?? 0),
          ]);
        } else if (fn === OPS.paintFormXObjectBegin) {
          stack.push([...ctm]);
          const mat = args?.[0];
          if (Array.isArray(mat) && mat.length >= 6) {
            ctm = multiplyMatrix(ctm, [
              Number(mat[0] ?? 1),
              Number(mat[1] ?? 0),
              Number(mat[2] ?? 0),
              Number(mat[3] ?? 1),
              Number(mat[4] ?? 0),
              Number(mat[5] ?? 0),
            ]);
          }
        } else if (fn === OPS.paintFormXObjectEnd) {
          const prev = stack.pop();
          if (prev) ctm = prev;
        } else if (
          fn === OPS.paintImageXObject ||
          fn === OPS.paintInlineImageXObject ||
          fn === OPS.paintImageMaskXObject
        ) {
          recordImageAt(ctm);
        } else if (fn === OPS.paintImageXObjectRepeat && Array.isArray(args)) {
          const scaleX = Number(args[1] ?? 1);
          const scaleY = Number(args[2] ?? 1);
          const positions = args[3];
          if (Array.isArray(positions)) {
            for (let p = 0; p + 1 < positions.length; p += 2) {
              const px = Number(positions[p] ?? 0);
              const py = Number(positions[p + 1] ?? 0);
              const sub = multiplyMatrix(ctm, [scaleX, 0, 0, scaleY, px, py]);
              recordImageAt(sub);
            }
          }
        }
      }
    } catch {
      imageCount = 0;
    }

    const textContent = await page.getTextContent();
    const stylesMap = textContent.styles ?? {};

    interface PositionedItem {
      str: string;
      x: number;
      y: number;
      width: number;
      fontSize: number;
      bold: boolean;
      italic: boolean;
      hasEOL: boolean;
    }

    const uniqueFontNames = new Set<string>();
    for (const rawItem of textContent.items) {
      if ('fontName' in rawItem && rawItem.fontName) {
        uniqueFontNames.add(rawItem.fontName);
      }
    }

    const fontStyleCache = new Map<string, { bold: boolean; italic: boolean }>();
    await Promise.all(
      Array.from(uniqueFontNames).map(async (fontName) => {
        const fontMeta = stylesMap[fontName] as { fontFamily?: string } | undefined;
        const fontObj = await resolveCommonObjFont(page, fontName);
        const cssWeight = fontObj?.cssFontInfo?.fontWeight;
        const numericWeight =
          typeof cssWeight === 'number'
            ? cssWeight
            : typeof cssWeight === 'string' && /^\d+$/.test(cssWeight.trim())
            ? Number(cssWeight.trim())
            : 0;
        const cssBold =
          numericWeight >= 600 ||
          (typeof cssWeight === 'string' && /bold|black|heavy|semi|demi/i.test(cssWeight));
        const cssItalic = Boolean(
          fontObj?.cssFontInfo?.italicAngle && fontObj.cssFontInfo.italicAngle !== 0
        );

        const descriptor = `${fontName} ${fontObj?.name ?? ''} ${fontObj?.loadedName ?? ''} ${fontObj?.fallbackName ?? ''} ${fontObj?.cssFontInfo?.fontFamily ?? ''} ${fontMeta?.fontFamily ?? ''}`.toLowerCase();
        const bold =
          Boolean(fontObj?.bold) ||
          Boolean(fontObj?.black) ||
          cssBold ||
          /(?:bold|black|heavy|semibold|demibold|demi|extrabold|ultrabold|[-_,+](?:bd|b)(?:\b|$|[0-9])|(?:700|800|900))/.test(
            descriptor
          );
        const italic =
          Boolean(fontObj?.italic) ||
          cssItalic ||
          /(?:italic|oblique|slant|cursiv|[-_,+](?:it|obl|i|bi)(?:\b|$|[0-9]))/.test(
            descriptor
          );

        fontStyleCache.set(fontName, { bold, italic });
      })
    );

    const resolvePdfFontStyle = (fontName: string): { bold: boolean; italic: boolean } => {
      return fontStyleCache.get(fontName) ?? { bold: false, italic: false };
    };

    const rawItems: PositionedItem[] = [];
    for (const rawItem of textContent.items) {
      if (!('str' in rawItem)) continue;
      const str = rawItem.str;
      if (!str && !rawItem.hasEOL) continue;
      const transform = rawItem.transform ?? [1, 0, 0, 12, 0, 0];
      const fontSize = Math.round(Math.hypot(transform[0], transform[1]) || transform[3] || 12);
      const x = transform[4] ?? 0;
      const y = transform[5] ?? 0;
      const rawWidth = typeof rawItem.width === 'number' && rawItem.width > 0 ? rawItem.width : 0;
      const fontName = rawItem.fontName ?? '';
      const fontStyle = resolvePdfFontStyle(fontName);
      rawItems.push({
        str,
        x,
        y,
        width: rawWidth,
        fontSize,
        bold: fontStyle.bold,
        italic: fontStyle.italic,
        hasEOL: Boolean(rawItem.hasEOL),
      });
    }

    // Deduplicate simulated-bold PDF items (same text drawn twice with slight offset)
    const items: PositionedItem[] = [];
    for (const item of rawItems) {
      const trimmedStr = item.str.trim();
      if (trimmedStr) {
        const dup = items.find(
          (prev) =>
            prev.str.trim() === trimmedStr &&
            Math.abs(prev.x - item.x) <= 1.8 &&
            Math.abs(prev.y - item.y) <= 1.8
        );
        if (dup) {
          dup.bold = true;
          continue;
        }
      }
      items.push(item);
    }

    const formatStyledSegments = (
      segments: Array<{ text: string; bold: boolean; italic: boolean }>
    ): string => {
      const merged: Array<{ text: string; bold: boolean; italic: boolean }> = [];
      for (let sIdx = 0; sIdx < segments.length; sIdx += 1) {
        const seg = segments[sIdx];
        if (!seg.text) continue;
        const last = merged[merged.length - 1];
        const next = segments[sIdx + 1];
        const isBridgingSpace =
          !seg.text.trim() &&
          Boolean(last) &&
          Boolean(next) &&
          last.bold === next.bold &&
          last.italic === next.italic &&
          (last.bold || last.italic);
        if (last && ((last.bold === seg.bold && last.italic === seg.italic) || isBridgingSpace)) {
          last.text += seg.text;
        } else {
          merged.push({ ...seg });
        }
      }
      return merged
        .map((seg) => {
          const collapsed = seg.text.replace(/\s+/g, ' ');
          if (!collapsed.trim()) return collapsed;
          if (!seg.bold && !seg.italic) return collapsed;
          const lead = collapsed.match(/^\s*/)?.[0] ?? '';
          const trail = collapsed.match(/\s*$/)?.[0] ?? '';
          const core = collapsed.trim();
          if (!core) return collapsed;
          const marker = seg.bold && seg.italic ? '***' : seg.bold ? '**' : '*';
          return `${lead}${marker}${core}${marker}${trail}`;
        })
        .join('')
        .replace(/\s+/g, ' ')
        .trim();
    };

    // Group items into visual lines by vertical y proximity
    const lines: Array<{
      y: number;
      text: string;
      plainText: string;
      endX: number;
      fontSize: number;
      bold: boolean;
      italic: boolean;
    }> = [];
    let currentLineItems: PositionedItem[] = [];

    const flushLine = () => {
      if (currentLineItems.length === 0) return;
      currentLineItems.sort((a, b) => a.x - b.x);
      const segments: Array<{ text: string; bold: boolean; italic: boolean }> = [];
      let plainLine = '';
      let prevEndX = -Infinity;
      let prevItem: PositionedItem | null = null;

      for (const item of currentLineItems) {
        if (
          plainLine &&
          item.x - prevEndX > item.fontSize * 0.25 &&
          !plainLine.endsWith(' ') &&
          !item.str.startsWith(' ')
        ) {
          plainLine += ' ';
          segments.push({
            text: ' ',
            bold: Boolean(prevItem?.bold && item.bold),
            italic: Boolean(prevItem?.italic && item.italic),
          });
        }
        plainLine += item.str;
        segments.push({
          text: item.str,
          bold: item.bold,
          italic: item.italic,
        });
        const approxWidth =
          item.width > 0 ? item.width : item.str.length * item.fontSize * 0.45;
        prevEndX = item.x + approxWidth;
        prevItem = item;
      }

      const plainTrimmed = plainLine.replace(/\s+/g, ' ').trim();
      const formattedTrimmed = formatStyledSegments(segments);
      if (plainTrimmed && formattedTrimmed) {
        const avgFontSize = Math.round(
          currentLineItems.reduce((acc, it) => acc + it.fontSize, 0) / currentLineItems.length
        );
        const boldRatio =
          currentLineItems.filter((it) => it.bold).length / currentLineItems.length;
        const italicRatio =
          currentLineItems.filter((it) => it.italic).length / currentLineItems.length;
        lines.push({
          y: currentLineItems[0].y,
          text: formattedTrimmed,
          plainText: plainTrimmed,
          endX: prevEndX,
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

    // Order extracted lines visually from top of page to bottom before margin/heading analysis
    lines.sort((a, b) => b.y - a.y);

    // Estimate right margin across lines to preserve intentional short line breaks
    const sortedEndX = [...lines].map((l) => l.endX).sort((a, b) => a - b);
    const maxLineRightX =
      sortedEndX.length > 0
        ? sortedEndX[Math.min(sortedEndX.length - 1, Math.floor(sortedEndX.length * 0.9))]
        : 500;

    rawPagesData.push({
      pageNumber: pageNum,
      lines,
      maxLineRightX,
      imageMarkers,
      imageCount,
    });
  }

  // Detect repeated running headers/footers across pages and standalone page numbers
  const repeatedMarginKeys = detectRepeatedMarginKeys(
    rawPagesData.map((p) => p.lines.map((l) => l.plainText))
  );

  for (const rawPage of rawPagesData) {
    const len = rawPage.lines.length;
    const filteredLines = rawPage.lines
      .filter((line, idx) => {
        const inTopMargin = idx < 3;
        const inBottomMargin = idx >= Math.max(0, len - 3);
        const inMarginZone = inTopMargin || inBottomMargin;
        if (!inMarginZone) return true;

        const plain = line.plainText.trim();
        if (isStandalonePageNumberLine(plain)) return false;

        if (rawPagesData.length >= 2) {
          const key = normalizeMarginLineKey(plain);
          if (repeatedMarginKeys.has(key)) return false;
          if (inBottomMargin && isCopyrightOrBoilerplateLine(plain)) return false;
        }
        return true;
      })
      .map((line) => ({ ...line }));

    // Compute modal body font size AFTER removing margins so running headers/footers never skew H1/H2
    const fontSizeWeights = new Map<number, number>();
    for (const line of filteredLines) {
      fontSizeWeights.set(
        line.fontSize,
        (fontSizeWeights.get(line.fontSize) ?? 0) + line.plainText.length
      );
    }
    let modalBodyFontSize = 12;
    let bestWeight = -1;
    for (const [fSize, weight] of fontSizeWeights.entries()) {
      if (weight > bestWeight) {
        bestWeight = weight;
        modalBodyFontSize = fSize;
      }
    }

    for (const line of filteredLines) {
      const isList = /^(?:[•●▪◦–-]|\d+[.)])\s+/.test(line.plainText);
      const startsLowerOrContinuation = /^[\p{Ll},;:)\]}»”]/u.test(
        line.plainText
      );
      const isStructuralLine =
        !isList &&
        !startsLowerOrContinuation &&
        line.plainText.length < 120 &&
        !/[,;]$/.test(line.plainText);

      if (isStructuralLine && line.fontSize >= modalBodyFontSize + 3.0) {
        const cleanHeading = line.text
          .replace(/^#{1,6}\s+/, '')
          .replace(/^\*{1,3}(.+?)\*{1,3}$/, '$1')
          .trim();
        line.bold = true;
        line.text = `# ${cleanHeading}`;
      } else if (isStructuralLine && line.fontSize >= modalBodyFontSize + 1.2) {
        const cleanHeading = line.text
          .replace(/^#{1,6}\s+/, '')
          .replace(/^\*{1,3}(.+?)\*{1,3}$/, '$1')
          .trim();
        line.bold = true;
        line.text = `## ${cleanHeading}`;
      }
    }

    type PageBlock = { y: number; text: string };
    const pageBlocks: PageBlock[] = [];
    const spans: PageTextSpan[] = [];
    let currentParaLines: string[] = [];
    let currentParaTopY = filteredLines[0]?.y ?? 0;

    const flushParagraph = () => {
      if (currentParaLines.length === 0) return;
      pageBlocks.push({
        y: currentParaTopY,
        text: currentParaLines.join('\n').trim(),
      });
      currentParaLines = [];
    };

    const isListStart = (plain: string) =>
      /^(?:[•●▪◦–-]|\d+[.)])\s+/.test(plain);

    for (let idx = 0; idx < filteredLines.length; idx += 1) {
      const line = filteredLines[idx];
      spans.push({
        text: line.plainText,
        fontSize: line.fontSize,
        bold: line.bold,
        italic: line.italic,
      });

      const normalizedLine = line.text.replace(/^(\*{1,3})?[●▪◦]\s+/, '$1• ');

      if (idx === 0) {
        currentParaTopY = line.y;
        currentParaLines.push(normalizedLine);
        continue;
      }

      const prev = filteredLines[idx - 1];
      const gap = Math.abs(prev.y - line.y);
      const paragraphThreshold = Math.max(prev.fontSize, line.fontSize) * 1.55;
      const startsList = isListStart(line.plainText);
      const prevWasList = isListStart(prev.plainText);
      const prevWasStandaloneHeading =
        prev.bold &&
        !prevWasList &&
        !/^[\p{Ll},;:)\]}»”]/u.test(prev.plainText) &&
        prev.plainText.length < 100 &&
        !/[.,;:!?]$/.test(prev.plainText) &&
        !line.bold;

      if (gap > paragraphThreshold || startsList || prevWasStandaloneHeading) {
        flushParagraph();
        currentParaTopY = line.y;
        currentParaLines.push(normalizedLine);
      } else {
        const prevEndedEarly =
          rawPage.maxLineRightX > 120 &&
          prev.endX < rawPage.maxLineRightX - prev.fontSize * 5.5;
        const styleTransition =
          Math.abs(prev.fontSize - line.fontSize) >= 1.5 ||
          (!prevWasList &&
            prev.bold &&
            prev.plainText.length < 90 &&
            !/^[\p{Ll},;:)\]}»”]/u.test(prev.plainText) &&
            !/[.,;:!?]$/.test(prev.plainText));
        if (prevEndedEarly || styleTransition) {
          currentParaLines.push(normalizedLine);
        } else {
          const lastIdx = currentParaLines.length - 1;
          currentParaLines[lastIdx] = `${currentParaLines[lastIdx]} ${normalizedLine}`;
        }
      }
    }
    flushParagraph();

    for (const img of rawPage.imageMarkers) {
      pageBlocks.push({ y: img.y, text: img.marker });
    }
    pageBlocks.sort((a, b) => b.y - a.y);

    const pageText = pageBlocks
      .map((b) => b.text)
      .filter(Boolean)
      .join('\n\n')
      .trim();
    totalTextChars += pageText.length;

    pages.push({
      pageNumber: rawPage.pageNumber,
      text: pageText,
      styles: spans.slice(0, 80),
      imageCount: rawPage.imageCount,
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

function wrapInlineFormat(text: string, marker: '***' | '**' | '*'): string {
  const collapsed = text.replace(/[ \t]+/g, ' ');
  if (!collapsed.trim()) return collapsed;
  const lead = collapsed.match(/^\s*/)?.[0] ?? '';
  const trail = collapsed.match(/\s*$/)?.[0] ?? '';
  const core = collapsed.trim();
  if (!core) return collapsed;
  return `${lead}${marker}${core}${marker}${trail}`;
}

function serializeHtmlInline(
  node: Node,
  imageCounterRef: { count: number }
): string {
  if (node.nodeType === 3) {
    return (node.textContent ?? '').replace(/\s+/g, ' ');
  }
  if (node.nodeType !== 1) return '';
  const el = node as Element;
  const tag = el.tagName.toUpperCase();
  if (tag === 'BR') return '\n';
  if (tag === 'IMG' || tag === 'SVG') {
    imageCounterRef.count += 1;
    const alt = el.getAttribute('alt')?.trim();
    return alt
      ? `\n\n[Imagen ${imageCounterRef.count}: ${alt}]\n\n`
      : `\n\n[Imagen ${imageCounterRef.count}]\n\n`;
  }
  const inner = Array.from(el.childNodes)
    .map((child) => serializeHtmlInline(child, imageCounterRef))
    .join('');
  if (tag === 'B' || tag === 'STRONG') {
    return wrapInlineFormat(inner, '**');
  }
  if (tag === 'I' || tag === 'EM') {
    return wrapInlineFormat(inner, '*');
  }
  return inner;
}

function extractTextFromHtmlString(
  html: string,
  imageCounterRef: { count: number } = { count: 0 }
): string {
  if (typeof DOMParser === 'undefined') {
    return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const removable = doc.querySelectorAll('script, style, noscript');
  removable.forEach((n) => n.remove());

  const body = doc.body ?? doc.documentElement;
  if (!body) return '';

  const lines: string[] = [];
  const blockTags = new Set([
    'H1',
    'H2',
    'H3',
    'H4',
    'H5',
    'H6',
    'P',
    'LI',
    'BLOCKQUOTE',
    'PRE',
    'IMG',
    'FIGURE',
  ]);

  const cleanBlock = (raw: string) =>
    raw
      .split('\n')
      .map((l) => l.replace(/[ \t]+/g, ' ').trim())
      .join('\n')
      .trim();

  const walk = (node: Element) => {
    const tag = node.tagName.toUpperCase();
    if (tag === 'UL' || tag === 'OL') {
      const items = Array.from(node.children).filter(
        (c) => c.tagName.toUpperCase() === 'LI'
      );
      items.forEach((li, idx) => {
        const text = cleanBlock(serializeHtmlInline(li, imageCounterRef));
        if (text) {
          const prefix = tag === 'OL' ? `${idx + 1}. ` : '• ';
          lines.push(`${prefix}${text}`);
        }
      });
      return;
    }

    if (blockTags.has(tag)) {
      if (tag === 'IMG') {
        imageCounterRef.count += 1;
        const alt = node.getAttribute('alt')?.trim();
        lines.push(
          alt
            ? `[Imagen ${imageCounterRef.count}: ${alt}]`
            : `[Imagen ${imageCounterRef.count}]`
        );
        return;
      }
      const text = cleanBlock(serializeHtmlInline(node, imageCounterRef));
      if (!text) return;
      if (tag === 'H1') lines.push(`# ${text}`);
      else if (tag === 'H2') lines.push(`## ${text}`);
      else if (tag === 'H3' || tag === 'H4' || tag === 'H5' || tag === 'H6')
        lines.push(`### ${text}`);
      else if (tag === 'LI') lines.push(`• ${text}`);
      else lines.push(text);
      return;
    }

    const childElements = Array.from(node.children);
    if (childElements.length === 0) {
      const text = cleanBlock(serializeHtmlInline(node, imageCounterRef));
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
  let imageCounter = 0;

  const isDocxPropEnabled = (parent: Element, propLocalName: string): boolean => {
    const propEls = getElementsByLocalName(parent, propLocalName);
    if (propEls.length === 0) return false;
    const val = (
      propEls[0].getAttribute('w:val') ||
      propEls[0].getAttribute('val') ||
      ''
    ).toLowerCase();
    return val !== '0' && val !== 'false' && val !== 'off';
  };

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

    const isListParagraph = getElementsByLocalName(pEl, 'numPr').length > 0;
    const runSegments: Array<{ text: string; bold: boolean; italic: boolean }> = [];

    const childNodes = Array.from(pEl.childNodes).filter(
      (n): n is Element => n.nodeType === 1
    );

    for (const child of childNodes) {
      const childName = child.localName || child.tagName.split(':').pop() || '';
      if (childName !== 'r' && childName !== 'hyperlink') continue;

      const runs =
        childName === 'r' ? [child] : getElementsByLocalName(child, 'r');

      for (const rEl of runs) {
        const rPr = getElementsByLocalName(rEl, 'rPr')[0];
        const bold = rPr ? isDocxPropEnabled(rPr, 'b') : false;
        const italic = rPr ? isDocxPropEnabled(rPr, 'i') : false;

        const descendants = rEl.getElementsByTagName('*');
        const buf: string[] = [];
        for (let i = 0; i < descendants.length; i += 1) {
          const node = descendants[i];
          const lname = node.localName || node.tagName.split(':').pop() || '';
          if (lname === 't' || lname === 'delText') {
            buf.push(node.textContent ?? '');
          } else if (lname === 'tab') {
            buf.push(' ');
          } else if (lname === 'br') {
            buf.push('\n');
          } else if (lname === 'drawing' || lname === 'pict') {
            imageCounter += 1;
            buf.push(`\n\n[Imagen ${imageCounter}]\n\n`);
          }
        }
        const chunk = buf.join('');
        if (chunk) {
          const prevSeg = runSegments[runSegments.length - 1];
          if (prevSeg && prevSeg.bold === bold && prevSeg.italic === italic) {
            prevSeg.text += chunk;
          } else {
            runSegments.push({ text: chunk, bold, italic });
          }
        }
      }
    }

    const formatted = runSegments
      .map((seg) => {
        if (!seg.bold && !seg.italic) return seg.text;
        return seg.text
          .split('\n')
          .map((sub) => {
            if (!sub.trim()) return sub;
            const marker: '***' | '**' | '*' =
              seg.bold && seg.italic ? '***' : seg.bold ? '**' : '*';
            return wrapInlineFormat(sub, marker);
          })
          .join('\n');
      })
      .join('')
      .split('\n')
      .map((l) => l.replace(/[ \t]+/g, ' ').trim())
      .join('\n')
      .trim();

    if (formatted) {
      if (headingPrefix) {
        paragraphs.push(`${headingPrefix}${formatted}`);
      } else if (
        isListParagraph &&
        !/^(?:[•\-*]|\d+[.)])\s+/.test(formatted)
      ) {
        paragraphs.push(`• ${formatted}`);
      } else {
        paragraphs.push(formatted);
      }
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
  const epubImageCounter = { count: 0 };
  for (const chapPath of chapterPaths) {
    const chapFile = zip.file(chapPath);
    if (!chapFile) continue;
    const rawHtml = await chapFile.async('string');
    const cleanText = extractTextFromHtmlString(rawHtml, epubImageCounter);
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
  maxPages = 20,
  maxChars = 18000
): string {
  const cleanedPages = cleanStoredDocumentPages(pages);
  const parts: string[] = [];
  let total = 0;

  for (const page of cleanedPages.slice(0, maxPages)) {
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
  maxChars = 8500
): string {
  const cleanedPages = cleanStoredDocumentPages(pages);
  const primaryCandidates: string[] = [];
  const secondaryCandidates: string[] = [];
  const seen = new Set<string>();

  for (const page of cleanedPages) {
    const lines = page.text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 2 && l.length < 130);

    for (const line of lines) {
      if (/^\[Imagen\s+\d+/i.test(line)) continue;
      if (/^(?:[•●▪◦–-]|\*\s+)/.test(line)) continue;

      const isH1 = /^#\s+/.test(line);
      const isH2 = /^##\s+/.test(line);
      const isBoldWrapped = /^\*{2,3}[^*\n]+\*{2,3}$/.test(line);
      const cleaned = line
        .replace(/^#{1,6}\s+/, '')
        .replace(/^\*{1,3}(.+?)\*{1,3}$/, '$1')
        .replace(/\*{1,3}/g, '')
        .trim();

      if (!cleaned || cleaned.length >= 115) continue;
      if (isStandalonePageNumberLine(cleaned) || isCopyrightOrBoilerplateLine(cleaned)) {
        continue;
      }

      const startsWithStructuralKeyword = STRUCTURAL_HEADING_START_RE.test(cleaned);
      const isNumberedChapter =
        /^(?:chapter|cap[ií]tulo|part|parte|section|secci[oó]n)\s+(?:\d+|[IVXLCDM]+)\b/i.test(
          cleaned
        );
      const isAllCaps =
        cleaned.length >= 4 &&
        cleaned.length < 85 &&
        cleaned === cleaned.toUpperCase() &&
        /[A-ZÁÉÍÓÚÑ]/.test(cleaned) &&
        !/[.,;!?]$/.test(cleaned);
      const isStandaloneBold =
        isBoldWrapped &&
        cleaned.length < 85 &&
        !/[.,;:!?]$/.test(cleaned) &&
        !/^\d+[.)]\s+/.test(cleaned);

      if (isH1 || startsWithStructuralKeyword || isNumberedChapter) {
        const tag = isH1 ? 'H1' : 'CAPITULO';
        const entry = `p${page.pageNumber} [${tag}]: ${cleaned}`;
        if (!seen.has(entry)) {
          seen.add(entry);
          primaryCandidates.push(entry);
        }
      } else if (isH2 || isAllCaps || isStandaloneBold) {
        const tag = isH2 ? 'H2' : 'SUBTITULO';
        const entry = `p${page.pageNumber} [${tag}]: ${cleaned}`;
        if (!seen.has(entry)) {
          seen.add(entry);
          secondaryCandidates.push(entry);
        }
      }
    }
  }

  // Always preserve primary H1 / chapter candidates before adding H2 / subtitle candidates
  const merged = [...primaryCandidates, ...secondaryCandidates];
  const out: string[] = [];
  let totalChars = 0;

  for (const entry of merged) {
    if (out.length >= maxCandidates) break;
    if (totalChars + entry.length + 1 > maxChars) break;
    out.push(entry);
    totalChars += entry.length + 1;
  }

  return out.join('\n') || 'p1: Inicio del documento';
}
