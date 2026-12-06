import { parseInlineMarkdownSpans } from '@/lib/guion-yt/export';
import {
  getBulletGlyphForLevel,
  parseSectionLines,
  trimParagraphPreservingListIndent,
} from '@/lib/translation/list-utils';
import {
  applyOriginalTermParens,
  getFullSectionText,
  splitIntoParagraphs,
  stripInlineMarkdown,
} from '@/lib/translation/text-utils';
import type {
  DocumentRecord,
  DocumentSection,
  TranslationBlock,
} from '@/lib/types/domain';

export type CoverMode = 'text' | 'graphic' | 'blank';

export interface ExportOptions {
  document: DocumentRecord;
  sections: DocumentSection[];
  sourceSections?: DocumentSection[];
  blocks: TranslationBlock[];
  title: string;
  subtitle?: string;
  author?: string;
  targetLanguage: string;
  onlyTranslated: boolean;
  includeMeaningParens: boolean;
  includeHeadingLabels?: boolean;
  coverMode: CoverMode;
  includeToc: boolean;
  keepGraphicCoverPlaceholder?: boolean;
}

export interface ExportSectionEntry {
  section: DocumentSection;
  displayTitle: string;
  paragraphs: string[];
  isSkipped?: boolean;
}

export function formatHeadingWithLevelPrefix(
  text: string,
  level: 1 | 2 | 3 | 4,
  includeHeadingLabels?: boolean
): string {
  const clean = text.trim();
  if (!clean) return clean;
  const withoutExisting = clean.replace(/^\(H[1-4]\)\s*/i, '').trim();
  if (!includeHeadingLabels) return withoutExisting;
  return `(H${level}) ${withoutExisting}`;
}

export function looksUntranslatedHeadingText(
  text: string,
  sourceTitle?: string
): boolean {
  const clean = stripInlineMarkdown(text)
    .replace(/^\(H[1-4]\)\s*/i, '')
    .trim();
  if (!clean) return true;

  if (
    /^(?:chapter|part|table of contents|contents|cover|book cover|title page|introduction|conclusion|preface|prologue|epilogue|appendix|disclaimer|acknowledgements?|about the author)\b/i.test(
      clean
    )
  ) {
    return true;
  }

  if (sourceTitle?.trim()) {
    const normClean = clean.toLowerCase().replace(/\s+/g, ' ').trim();
    const normSource = sourceTitle
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
    if (
      normClean === normSource &&
      normSource.split(/\s+/).length >= 2 &&
      !/^(?:portada|cap[ií]tulo|parte|introducci[oó]n|conclusi[oó]n|[ií]ndice|anexo|prefacio|pr[oó]logo|ep[ií]logo)\b/i.test(
        normClean
      )
    ) {
      return true;
    }
  }

  return false;
}

function isTranslatedOpeningHeading(
  firstLine: string,
  section: DocumentSection
): { heading: string } | null {
  const trimmed = firstLine.trim();
  if (!trimmed) return null;

  // 1. Explicit Markdown heading (# ...)
  const mdHeading = trimmed.match(/^#{1,6}\s+(.+)$/);
  if (mdHeading) {
    const clean = stripInlineMarkdown(mdHeading[1])
      .replace(/^\(H[1-4]\)\s*/i, '')
      .trim();
    if (clean && !/^[\p{Ll},;:)\]}»”]/u.test(clean)) return { heading: clean };
  }

  // 2. Entire line wrapped in bold (**...** or __...__) without internal split spans
  const boldLine =
    trimmed.match(/^\*\*([^*\n]+)\*\*$/) || trimmed.match(/^__([^_\n]+)__$/);
  if (boldLine) {
    const clean = stripInlineMarkdown(boldLine[1])
      .replace(/^\(H[1-4]\)\s*/i, '')
      .trim();
    if (
      clean &&
      clean.length <= 160 &&
      !/^[\p{Ll},;:)\]}»”]/u.test(clean) &&
      !/[.,;]$/.test(clean)
    ) {
      return { heading: clean };
    }
  }

  // 3. Explicit structural heading when sourceHeading existed on the section
  const cleanPlain = stripInlineMarkdown(trimmed)
    .replace(/^\(H[1-4]\)\s*/i, '')
    .trim();
  if (!cleanPlain || cleanPlain.length > 140) return null;

  const looksLikeChapterLabel =
    /^(?:parte|part|cap[ií]tulo|chapter|cap\.?|secci[oó]n|section|anexo|ap[eé]ndice|appendix)\s+(?:\d+|[IVXLCDM]+|[A-Z])\b/i.test(
      cleanPlain
    );
  if (looksLikeChapterLabel) {
    return { heading: cleanPlain };
  }

  if (section.sourceHeading?.trim()) {
    const hasMultiSentencePunctuation = /[.!?]\s+\S/.test(cleanPlain);
    if (!hasMultiSentencePunctuation && !cleanPlain.endsWith('.')) {
      return { heading: cleanPlain };
    }
  }

  return null;
}

function extractDisplayTitleAndBody(
  section: DocumentSection,
  rawParagraphs: string[]
): { displayTitle: string; paragraphs: string[] } {
  const fallbackTitle = section.translatedTitle?.trim() || section.title;

  if (section.type === 'portada') {
    const coverTitle =
      section.translatedTitle?.trim() ||
      (section.skipTranslation && section.title.trim()
        ? section.title.trim()
        : 'Portada');
    return {
      displayTitle: coverTitle,
      paragraphs: rawParagraphs,
    };
  }

  if (rawParagraphs.length === 0) {
    return { displayTitle: fallbackTitle, paragraphs: [] };
  }

  const firstPara = rawParagraphs[0].trim();
  const lines = firstPara.split('\n');
  const firstLine = lines[0]?.trim() ?? '';
  const detected = isTranslatedOpeningHeading(firstLine, section);

  if (!detected) {
    return { displayTitle: fallbackTitle, paragraphs: rawParagraphs };
  }

  const resolvedTitle =
    section.translatedTitle?.trim() &&
    looksUntranslatedHeadingText(detected.heading, section.title)
      ? section.translatedTitle.trim()
      : detected.heading;

  const remainingFirstLines = trimParagraphPreservingListIndent(
    lines.slice(1).join('\n')
  );
  const restParagraphs = remainingFirstLines
    ? [remainingFirstLines, ...rawParagraphs.slice(1)]
    : rawParagraphs.slice(1);

  return {
    displayTitle: resolvedTitle,
    paragraphs: restParagraphs,
  };
}

export function buildExportSections(options: ExportOptions): ExportSectionEntry[] {
  const blocksBySection = new Map<string, TranslationBlock[]>();
  for (const b of options.blocks) {
    if (b.status !== 'completed') continue;
    const arr = blocksBySection.get(b.sectionId) ?? [];
    arr.push(b);
    blocksBySection.set(b.sectionId, arr);
  }

  const sourceOrderSections = [
    ...(options.sourceSections ?? options.sections),
  ].sort((a, b) => a.order - b.order);

  const orderedSections = [...options.sections].sort(
    (a, b) => (a.exportOrder ?? a.order) - (b.exportOrder ?? b.order)
  );
  const result: ExportSectionEntry[] = [];

  for (const section of orderedSections) {
    const secBlocks = (blocksBySection.get(section.id) ?? []).sort(
      (a, b) => a.blockIndex - b.blockIndex
    );

    if (secBlocks.length > 0) {
      const paragraphs: string[] = [];
      for (const blk of secBlocks) {
        const count = Math.max(
          blk.sourceParagraphs.length,
          blk.translatedParagraphs.length
        );
        for (let i = 0; i < count; i += 1) {
          const src = blk.sourceParagraphs[i] ?? '';
          const tgt = blk.translatedParagraphs[i] ?? '';
          if (!tgt.trim() && !src.trim()) continue;
          const baseText = tgt.trim() || src.trim();
          paragraphs.push(
            applyOriginalTermParens(baseText, options.includeMeaningParens)
          );
        }
      }
      if (paragraphs.length > 0) {
        const { displayTitle, paragraphs: bodyParagraphs } =
          extractDisplayTitleAndBody(section, paragraphs);
        result.push({
          section,
          displayTitle,
          paragraphs: bodyParagraphs,
          isSkipped: false,
        });
      }
    } else if (section.skipTranslation) {
      const rawText = getFullSectionText(
        options.document.pages,
        section,
        sourceOrderSections
      );
      const paragraphs = splitIntoParagraphs(rawText).map((p) =>
        applyOriginalTermParens(p, options.includeMeaningParens)
      );
      if (paragraphs.length > 0) {
        const { displayTitle, paragraphs: bodyParagraphs } =
          extractDisplayTitleAndBody(section, paragraphs);
        result.push({
          section,
          displayTitle,
          paragraphs: bodyParagraphs,
          isSkipped: true,
        });
      } else if (
        section.type === 'portada' &&
        options.coverMode === 'graphic' &&
        options.document.coverDataUrl &&
        !options.keepGraphicCoverPlaceholder
      ) {
        // Graphic cover is already rendered on page 1 of bulk PDF/DOCX exports.
        continue;
      } else {
        const fallbackTitle =
          section.translatedTitle?.trim() ||
          section.title.trim() ||
          (section.type === 'portada' ? 'Portada' : 'Sección gráfica');
        const placeholder =
          section.type === 'portada'
            ? '[Portada gráfica conservada del original sin traducción]'
            : '[Contenido gráfico o visual conservado del original sin traducción]';
        result.push({
          section,
          displayTitle: fallbackTitle,
          paragraphs: [placeholder],
          isSkipped: true,
        });
      }
    } else if (!options.onlyTranslated) {
      const rawText = getFullSectionText(
        options.document.pages,
        section,
        sourceOrderSections
      );
      const paragraphs = splitIntoParagraphs(rawText);
      if (paragraphs.length > 0) {
        const { displayTitle, paragraphs: bodyParagraphs } =
          extractDisplayTitleAndBody(section, paragraphs);
        result.push({
          section,
          displayTitle,
          paragraphs: bodyParagraphs,
          isSkipped: false,
        });
      }
    }
  }

  return result;
}

export function buildExportMarkdown(options: ExportOptions): string {
  const entries = buildExportSections(options);
  const lines: string[] = [];
  const includeLabels = Boolean(options.includeHeadingLabels);

  if (options.coverMode !== 'blank') {
    lines.push(
      `# ${formatHeadingWithLevelPrefix(options.title, 1, includeLabels)}`
    );
    if (options.subtitle?.trim()) {
      lines.push(
        `## ${formatHeadingWithLevelPrefix(options.subtitle.trim(), 2, includeLabels)}`
      );
    }
    if (options.author?.trim()) {
      lines.push(`*${options.author.trim()}*`);
    }
    lines.push(`Idioma destino: ${options.targetLanguage}`);
    lines.push('');
  }

  if (options.includeToc && entries.length > 0) {
    lines.push('## Índice');
    entries.forEach((entry, idx) => {
      const level = (entry.section.level ?? 1) as 1 | 2 | 3 | 4;
      const indent = level > 1 ? '  '.repeat(level - 1) : '';
      const tocLabel = formatHeadingWithLevelPrefix(
        entry.displayTitle,
        level,
        includeLabels
      );
      lines.push(`${indent}${idx + 1}. ${tocLabel}`);
    });
    lines.push('');
  }

  for (const entry of entries) {
    const level = (entry.section.level ?? 1) as 1 | 2 | 3 | 4;
    const prefix = '#'.repeat(Math.min(4, Math.max(1, level)));
    const secLabel = formatHeadingWithLevelPrefix(
      entry.displayTitle,
      level,
      includeLabels
    );
    lines.push(`${prefix} ${secLabel}`);
    lines.push('');
    const parsedParagraphs = parseSectionLines(entry.paragraphs);
    for (const parsedLines of parsedParagraphs) {
      const renderedLines: string[] = [];
      for (const item of parsedLines) {
        if (item.kind === 'empty') continue;
        if (item.kind === 'heading') {
          const level = item.headingLevel ?? 1;
          const labeled = formatHeadingWithLevelPrefix(
            item.content.trim(),
            level,
            includeLabels
          );
          renderedLines.push(`${'#'.repeat(level)} ${labeled}`);
        } else if (item.kind === 'list') {
          const indent = '  '.repeat(item.level);
          const marker =
            item.listType === 'numbered' ? `${item.marker} ` : '- ';
          renderedLines.push(`${indent}${marker}${item.content}`);
        } else {
          renderedLines.push(item.rawLine);
        }
      }
      if (renderedLines.length > 0) {
        lines.push(renderedLines.join('\n'));
        lines.push('');
      }
    }
  }

  return lines.join('\n').trim() + '\n';
}

export function buildExportPlainText(options: ExportOptions): string {
  const entries = buildExportSections(options);
  const lines: string[] = [];
  const includeLabels = Boolean(options.includeHeadingLabels);

  if (options.coverMode !== 'blank') {
    lines.push(
      formatHeadingWithLevelPrefix(
        options.title.toUpperCase(),
        1,
        includeLabels
      )
    );
    if (options.subtitle?.trim()) {
      lines.push(
        formatHeadingWithLevelPrefix(
          options.subtitle.trim(),
          2,
          includeLabels
        )
      );
    }
    if (options.author?.trim()) {
      lines.push(options.author.trim());
    }
    lines.push(`Idioma destino: ${options.targetLanguage}`);
    lines.push('');
    lines.push('='.repeat(48));
    lines.push('');
  }

  if (options.includeToc && entries.length > 0) {
    lines.push('ÍNDICE');
    entries.forEach((entry, idx) => {
      const level = (entry.section.level ?? 1) as 1 | 2 | 3 | 4;
      const indent = level > 1 ? '  '.repeat(level - 1) : '';
      const tocLabel = formatHeadingWithLevelPrefix(
        entry.displayTitle,
        level,
        includeLabels
      );
      lines.push(`${indent}${idx + 1}. ${tocLabel}`);
    });
    lines.push('');
    lines.push('-'.repeat(48));
    lines.push('');
  }

  for (const entry of entries) {
    const level = (entry.section.level ?? 1) as 1 | 2 | 3 | 4;
    const secLabel = formatHeadingWithLevelPrefix(
      entry.displayTitle,
      level,
      includeLabels
    );
    lines.push(secLabel);
    lines.push(
      '-'.repeat(Math.min(48, Math.max(8, secLabel.length)))
    );
    lines.push('');
    const parsedParagraphs = parseSectionLines(entry.paragraphs);
    for (const parsedLines of parsedParagraphs) {
      const renderedLines: string[] = [];
      for (const item of parsedLines) {
        if (item.kind === 'empty') continue;
        if (item.kind === 'heading') {
          const level = item.headingLevel ?? 1;
          const labeled = formatHeadingWithLevelPrefix(
            stripInlineMarkdown(item.content),
            level,
            includeLabels
          );
          renderedLines.push(labeled);
        } else if (item.kind === 'list') {
          const indent = '  '.repeat(item.level);
          const marker =
            item.listType === 'numbered'
              ? `${item.marker} `
              : item.isDash
              ? '– '
              : `${getBulletGlyphForLevel(item.level)} `;
          renderedLines.push(
            `${indent}${marker}${stripInlineMarkdown(item.content)}`
          );
        } else {
          renderedLines.push(stripInlineMarkdown(item.rawLine));
        }
      }
      if (renderedLines.length > 0) {
        lines.push(renderedLines.join('\n'));
        lines.push('');
      }
    }
  }

  return lines.join('\n').trim() + '\n';
}

interface FontCache {
  regular: string;
  bold: string;
  italic: string;
}

let cachedFonts: FontCache | null = null;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function loadRobotoFonts(): Promise<FontCache> {
  if (cachedFonts) return cachedFonts;

  const [regRes, boldRes, italicRes] = await Promise.all([
    fetch('/fonts/Roboto-Regular.ttf'),
    fetch('/fonts/Roboto-Bold.ttf'),
    fetch('/fonts/Roboto-Italic.ttf'),
  ]);

  if (!regRes.ok || !boldRes.ok || !italicRes.ok) {
    throw new Error('No se pudieron cargar las fuentes Roboto para la exportación PDF.');
  }

  const [regBuf, boldBuf, italicBuf] = await Promise.all([
    regRes.arrayBuffer(),
    boldRes.arrayBuffer(),
    italicRes.arrayBuffer(),
  ]);

  cachedFonts = {
    regular: arrayBufferToBase64(regBuf),
    bold: arrayBufferToBase64(boldBuf),
    italic: arrayBufferToBase64(italicBuf),
  };
  return cachedFonts;
}

export async function exportDocumentToPdf(options: ExportOptions): Promise<Blob> {
  const [{ jsPDF }, fonts] = await Promise.all([
    import('jspdf'),
    loadRobotoFonts(),
  ]);

  const entries = buildExportSections(options);

  const renderPass = (tocPageNumbers: Map<string, number>) => {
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
    doc.addFileToVFS('Roboto-Italic.ttf', fonts.italic);
    doc.addFont('Roboto-Italic.ttf', 'Roboto', 'italic');

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const marginX = 20;
    const marginTop = 22;
    const marginBottom = 20;
    const maxLineWidth = pageWidth - marginX * 2;
    const sectionPages = new Map<string, number>();

    let y = marginTop;

    const ensureSpace = (neededHeight: number) => {
      if (y + neededHeight > pageHeight - marginBottom) {
        doc.addPage();
        y = marginTop;
      }
    };

    const applyFont = (bold: boolean, italic: boolean, fontSize: number) => {
      const style = bold ? 'bold' : italic ? 'italic' : 'normal';
      doc.setFont('Roboto', style);
      doc.setFontSize(fontSize);
    };

    interface StyledChunk {
      text: string;
      bold: boolean;
      italic: boolean;
      width: number;
    }

    const renderStyledWrappedLine = (params: {
      text: string;
      xStart: number;
      availableWidth: number;
      fontSize: number;
      lineHeight: number;
      color: [number, number, number];
      forceBold?: boolean;
      forceItalic?: boolean;
    }) => {
      const spans = parseInlineMarkdownSpans(params.text, {
        bold: params.forceBold,
        italic: params.forceItalic,
      });

      const tokens: StyledChunk[] = [];
      for (const span of spans) {
        applyFont(span.bold, span.italic, params.fontSize);
        const pieces = span.text.split(/(\s+)/);
        for (const piece of pieces) {
          if (!piece) continue;
          tokens.push({
            text: piece,
            bold: span.bold,
            italic: span.italic,
            width: doc.getTextWidth(piece),
          });
        }
      }

      const lines: StyledChunk[][] = [];
      let currentLine: StyledChunk[] = [];
      let currentWidth = 0;

      for (const token of tokens) {
        const isWhitespace = /^\s+$/.test(token.text);
        if (isWhitespace && currentLine.length === 0) continue;

        if (
          !isWhitespace &&
          currentLine.length > 0 &&
          currentWidth + token.width > params.availableWidth
        ) {
          while (
            currentLine.length > 0 &&
            /^\s+$/.test(currentLine[currentLine.length - 1].text)
          ) {
            currentLine.pop();
          }
          lines.push(currentLine);
          currentLine = [token];
          currentWidth = token.width;
        } else {
          currentLine.push(token);
          currentWidth += token.width;
        }
      }
      if (currentLine.length > 0) {
        while (
          currentLine.length > 0 &&
          /^\s+$/.test(currentLine[currentLine.length - 1].text)
        ) {
          currentLine.pop();
        }
        if (currentLine.length > 0) {
          lines.push(currentLine);
        }
      }

      for (const lineTokens of lines) {
        ensureSpace(params.lineHeight);
        let cursorX = params.xStart;
        for (const tk of lineTokens) {
          applyFont(tk.bold, tk.italic, params.fontSize);
          doc.setTextColor(params.color[0], params.color[1], params.color[2]);
          doc.text(tk.text, cursorX, y);
          cursorX += tk.width;
        }
        y += params.lineHeight;
      }
    };

    const addFooterPageNumber = (pageNum: number) => {
      doc.setFont('Roboto', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(111, 111, 111);
      doc.text(String(pageNum), pageWidth / 2, pageHeight - 10, { align: 'center' });
    };

    // Cover page (keep original graphic cover in full color without translating)
    if (options.coverMode === 'graphic' && options.document.coverDataUrl) {
      try {
        const imgProps = doc.getImageProperties(options.document.coverDataUrl);
        const maxCoverW = pageWidth - marginX * 2;
        const maxCoverH = pageHeight - marginTop - marginBottom;
        const aspect =
          imgProps.width > 0 && imgProps.height > 0
            ? imgProps.width / imgProps.height
            : 1 / 1.35;
        let renderW = maxCoverW;
        let renderH = renderW / aspect;
        if (renderH > maxCoverH) {
          renderH = maxCoverH;
          renderW = renderH * aspect;
        }
        const offsetX = marginX + (maxCoverW - renderW) / 2;
        const offsetY = marginTop + (maxCoverH - renderH) / 2;
        doc.addImage(
          options.document.coverDataUrl,
          'JPEG',
          offsetX,
          offsetY,
          renderW,
          renderH
        );
      } catch {
        doc.setFont('Roboto', 'bold');
        doc.setFontSize(22);
        doc.setTextColor(15, 43, 70);
        doc.text(doc.splitTextToSize(options.title, maxLineWidth), marginX, 70);
      }
      doc.addPage();
      y = marginTop;
    } else if (options.coverMode === 'text') {
      doc.setFont('Roboto', 'bold');
      doc.setFontSize(24);
      doc.setTextColor(15, 43, 70);
      const titleLines = doc.splitTextToSize(options.title, maxLineWidth) as string[];
      doc.text(titleLines, marginX, 75);
      let coverY = 75 + titleLines.length * 10 + 8;

      if (options.subtitle?.trim()) {
        doc.setFont('Roboto', 'normal');
        doc.setFontSize(14);
        doc.setTextColor(65, 75, 90);
        const subLines = doc.splitTextToSize(
          options.subtitle.trim(),
          maxLineWidth
        ) as string[];
        doc.text(subLines, marginX, coverY);
        coverY += subLines.length * 6.5 + 6;
      }

      if (options.author?.trim()) {
        doc.setFont('Roboto', 'italic');
        doc.setFontSize(13);
        doc.setTextColor(85, 85, 85);
        doc.text(options.author.trim(), marginX, coverY);
        coverY += 10;
      }

      doc.setFont('Roboto', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(111, 111, 111);
      doc.text(`Idioma destino: ${options.targetLanguage}`, marginX, coverY + 6);
      doc.addPage();
      y = marginTop;
    } else {
      y = marginTop;
    }

    const includeLabels = Boolean(options.includeHeadingLabels);

    // TOC page(s) using translated chapter titles in Spanish
    if (options.includeToc && entries.length > 0) {
      doc.setFont('Roboto', 'bold');
      doc.setFontSize(18);
      doc.setTextColor(15, 43, 70);
      doc.text('Índice', marginX, y);
      y += 10;

      doc.setFont('Roboto', 'normal');
      doc.setFontSize(10.5);

      for (const entry of entries) {
        const level = (entry.section.level ?? 1) as 1 | 2 | 3 | 4;
        const label = formatHeadingWithLevelPrefix(
          entry.displayTitle,
          level,
          includeLabels
        );
        const pageStr = String(tocPageNumbers.get(entry.section.id) ?? '—');
        const indent = (level - 1) * 5;
        const wrapped = doc.splitTextToSize(label, maxLineWidth - indent - 16) as string[];
        const blockHeight = wrapped.length * 5.2 + 2;

        if (y + blockHeight > pageHeight - marginBottom) {
          doc.addPage();
          y = marginTop;
        }

        doc.setTextColor(41, 41, 41);
        doc.text(wrapped, marginX + indent, y);
        doc.setTextColor(111, 111, 111);
        doc.text(pageStr, pageWidth - marginX, y, { align: 'right' });
        y += blockHeight;
      }

      doc.addPage();
      y = marginTop;
    }

    const PDF_HEADING_SCALE: Record<
      1 | 2 | 3 | 4,
      { fontSize: number; lineHeight: number; color: [number, number, number]; topGap: number }
    > = {
      // 18pt = 24px, 15pt = 20px, 12pt = 16px, 10.5pt = 14px bold
      1: { fontSize: 18, lineHeight: 8.2, color: [15, 43, 70], topGap: 2.5 },
      2: { fontSize: 15, lineHeight: 7.0, color: [20, 35, 55], topGap: 2.2 },
      3: { fontSize: 12, lineHeight: 5.8, color: [31, 41, 55], topGap: 1.8 },
      4: { fontSize: 10.5, lineHeight: 5.1, color: [15, 43, 70], topGap: 1.4 },
    };

    // Sections body: continuous flow without forced page breaks between chapters
    for (let sIdx = 0; sIdx < entries.length; sIdx += 1) {
      const entry = entries[sIdx];
      if (sIdx > 0) {
        y += 6.5;
      }

      const secLevel = (entry.section.level ?? 1) as 1 | 2 | 3 | 4;
      const secStyle = PDF_HEADING_SCALE[secLevel];
      const sectionHeadingText = formatHeadingWithLevelPrefix(
        entry.displayTitle,
        secLevel,
        includeLabels
      );

      doc.setFont('Roboto', 'bold');
      doc.setFontSize(secStyle.fontSize);
      const headingLines = doc.splitTextToSize(
        sectionHeadingText,
        maxLineWidth
      ) as string[];
      const minBlockNeeded = headingLines.length * secStyle.lineHeight + 16;
      ensureSpace(minBlockNeeded);

      const currentPage = doc.getNumberOfPages();
      sectionPages.set(entry.section.id, currentPage);

      doc.setFont('Roboto', 'bold');
      doc.setFontSize(secStyle.fontSize);
      doc.setTextColor(secStyle.color[0], secStyle.color[1], secStyle.color[2]);
      for (const hLine of headingLines) {
        doc.text(hLine, marginX, y);
        y += secStyle.lineHeight;
      }
      y += 3.5;

      const parsedEntryParagraphs = parseSectionLines(entry.paragraphs);
      for (const parsedLines of parsedEntryParagraphs) {
        const hasVisible = parsedLines.some((item) => item.kind !== 'empty');
        if (!hasVisible) continue;

        for (const item of parsedLines) {
          if (item.kind === 'empty') continue;

          if (item.kind === 'heading') {
            const subLevel = item.headingLevel ?? 1;
            const subStyle = PDF_HEADING_SCALE[subLevel];
            const subText = formatHeadingWithLevelPrefix(
              item.content,
              subLevel,
              includeLabels
            );
            y += subStyle.topGap;
            renderStyledWrappedLine({
              text: subText,
              xStart: marginX,
              availableWidth: maxLineWidth,
              fontSize: subStyle.fontSize,
              lineHeight: subStyle.lineHeight,
              color: subStyle.color,
              forceBold: true,
            });
            y += 1.0;
            continue;
          }

          if (item.kind === 'list') {
            const visualLevel = Math.min(item.level, 6);
            ensureSpace(5.2);

            if (item.listType === 'numbered') {
              const numX = marginX + 1.5 + visualLevel * 5.5;
              doc.setFont('Roboto', 'bold');
              doc.setFontSize(10.5);
              doc.setTextColor(15, 43, 70);
              doc.text(item.marker, numX, y);
              const mWidth = Math.max(6, doc.getTextWidth(item.marker) + 2);
              const textX = numX + mWidth;
              renderStyledWrappedLine({
                text: item.content,
                xStart: textX,
                availableWidth: Math.max(40, maxLineWidth - (textX - marginX)),
                fontSize: 10.5,
                lineHeight: 5.1,
                color: [41, 41, 41],
              });
              continue;
            }

            const bulletX = marginX + 2.5 + visualLevel * 5.5;
            if (item.isDash) {
              doc.setFont('Roboto', 'bold');
              doc.setFontSize(10.5);
              doc.setTextColor(15, 43, 70);
              doc.text('–', bulletX, y);
            } else {
              const shape = ((item.level % 3) + 3) % 3;
              if (shape === 0) {
                doc.setFillColor(15, 43, 70);
                doc.circle(bulletX + 0.85, y - 1.15, 0.72, 'F');
              } else if (shape === 1) {
                doc.setLineWidth(0.32);
                doc.setDrawColor(15, 43, 70);
                doc.circle(bulletX + 0.85, y - 1.15, 0.75, 'S');
              } else {
                doc.setFillColor(15, 43, 70);
                doc.rect(bulletX + 0.2, y - 1.75, 1.25, 1.25, 'F');
              }
            }

            const textX = bulletX + 4.5;
            renderStyledWrappedLine({
              text: item.content,
              xStart: textX,
              availableWidth: Math.max(40, maxLineWidth - (textX - marginX)),
              fontSize: 10.5,
              lineHeight: 5.1,
              color: [41, 41, 41],
            });
            continue;
          }

          if (item.kind === 'image') {
            renderStyledWrappedLine({
              text: item.trimmed,
              xStart: marginX,
              availableWidth: maxLineWidth,
              fontSize: 9.8,
              lineHeight: 5.0,
              color: [111, 111, 111],
              forceItalic: true,
            });
            continue;
          }

          renderStyledWrappedLine({
            text: item.trimmed,
            xStart: marginX,
            availableWidth: maxLineWidth,
            fontSize: 10.5,
            lineHeight: 5.1,
            color: [41, 41, 41],
          });
        }
        y += 3.2;
      }
    }

    const totalPages = doc.getNumberOfPages();
    for (let p = 1; p <= totalPages; p += 1) {
      doc.setPage(p);
      if (options.coverMode !== 'blank' && p === 1) {
        continue;
      }
      addFooterPageNumber(p);
    }

    return { doc, sectionPages };
  };

  // Two-pass rendering: Pass 1 measures exact page numbers, Pass 2 writes accurate TOC
  const firstPass = renderPass(new Map());
  const secondPass = renderPass(firstPass.sectionPages);
  return secondPass.doc.output('blob');
}
