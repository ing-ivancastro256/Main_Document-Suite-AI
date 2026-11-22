import {
  formatMeaningParens,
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
  blocks: TranslationBlock[];
  title: string;
  author?: string;
  targetLanguage: string;
  onlyTranslated: boolean;
  includeMeaningParens: boolean;
  coverMode: CoverMode;
  includeToc: boolean;
}

export interface ExportSectionEntry {
  section: DocumentSection;
  paragraphs: string[];
}

export function buildExportSections(options: ExportOptions): ExportSectionEntry[] {
  const blocksBySection = new Map<string, TranslationBlock[]>();
  for (const b of options.blocks) {
    if (b.status !== 'completed') continue;
    const arr = blocksBySection.get(b.sectionId) ?? [];
    arr.push(b);
    blocksBySection.set(b.sectionId, arr);
  }

  const orderedSections = [...options.sections].sort((a, b) => a.order - b.order);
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
          if (options.includeMeaningParens && src.trim() && tgt.trim()) {
            paragraphs.push(formatMeaningParens(src, tgt));
          } else {
            paragraphs.push(tgt.trim() || src.trim());
          }
        }
      }
      if (paragraphs.length > 0) {
        result.push({ section, paragraphs });
      }
    } else if (!options.onlyTranslated) {
      const rawText = getFullSectionText(options.document.pages, section);
      const paragraphs = splitIntoParagraphs(rawText);
      if (paragraphs.length > 0) {
        result.push({ section, paragraphs });
      }
    }
  }

  return result;
}

export function buildExportMarkdown(options: ExportOptions): string {
  const entries = buildExportSections(options);
  const lines: string[] = [];

  lines.push(`# ${options.title}`);
  if (options.author?.trim()) {
    lines.push(`*${options.author.trim()}*`);
  }
  lines.push(`Idioma destino: ${options.targetLanguage}`);
  lines.push('');

  if (options.includeToc && entries.length > 0) {
    lines.push('## Índice');
    entries.forEach((entry, idx) => {
      lines.push(`${idx + 1}. ${entry.section.title}`);
    });
    lines.push('');
  }

  for (const entry of entries) {
    const prefix = entry.section.level === 1 ? '##' : entry.section.level === 2 ? '###' : '####';
    lines.push(`${prefix} ${entry.section.title}`);
    lines.push('');
    for (const p of entry.paragraphs) {
      lines.push(p);
      lines.push('');
    }
  }

  return lines.join('\n').trim() + '\n';
}

export function buildExportPlainText(options: ExportOptions): string {
  const entries = buildExportSections(options);
  const lines: string[] = [];

  lines.push(options.title.toUpperCase());
  if (options.author?.trim()) {
    lines.push(options.author.trim());
  }
  lines.push(`Idioma destino: ${options.targetLanguage}`);
  lines.push('');
  lines.push('='.repeat(48));
  lines.push('');

  if (options.includeToc && entries.length > 0) {
    lines.push('ÍNDICE');
    entries.forEach((entry, idx) => {
      lines.push(`${idx + 1}. ${entry.section.title}`);
    });
    lines.push('');
    lines.push('-'.repeat(48));
    lines.push('');
  }

  for (const entry of entries) {
    lines.push(entry.section.title);
    lines.push('-'.repeat(Math.min(48, Math.max(8, entry.section.title.length))));
    lines.push('');
    for (const p of entry.paragraphs) {
      lines.push(stripInlineMarkdown(p));
      lines.push('');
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

    const addFooterPageNumber = (pageNum: number) => {
      doc.setFont('Roboto', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(111, 111, 111);
      doc.text(String(pageNum), pageWidth / 2, pageHeight - 10, { align: 'center' });
    };

    // Cover page
    if (options.coverMode === 'graphic' && options.document.coverDataUrl) {
      try {
        doc.addImage(
          options.document.coverDataUrl,
          'JPEG',
          marginX,
          marginTop,
          maxLineWidth,
          maxLineWidth * 1.35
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
      // blank coverMode -> start directly with TOC or content
      y = marginTop;
    }

    // TOC page(s)
    if (options.includeToc && entries.length > 0) {
      doc.setFont('Roboto', 'bold');
      doc.setFontSize(16);
      doc.setTextColor(15, 43, 70);
      doc.text('Índice', marginX, y);
      y += 10;

      doc.setFont('Roboto', 'normal');
      doc.setFontSize(10.5);

      for (const entry of entries) {
        const label = entry.section.title;
        const pageStr = String(tocPageNumbers.get(entry.section.id) ?? '—');
        const indent = entry.section.level === 1 ? 0 : entry.section.level === 2 ? 5 : 10;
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

    const ensureSpace = (neededHeight: number) => {
      if (y + neededHeight > pageHeight - marginBottom) {
        doc.addPage();
        y = marginTop;
      }
    };

    // Sections body
    for (let sIdx = 0; sIdx < entries.length; sIdx += 1) {
      const entry = entries[sIdx];
      if (sIdx > 0 && entry.section.level === 1) {
        doc.addPage();
        y = marginTop;
      }

      ensureSpace(16);
      const currentPage = doc.getNumberOfPages();
      sectionPages.set(entry.section.id, currentPage);

      doc.setFont('Roboto', 'bold');
      doc.setFontSize(entry.section.level === 1 ? 15 : entry.section.level === 2 ? 13 : 11.5);
      doc.setTextColor(15, 43, 70);
      const headingLines = doc.splitTextToSize(entry.section.title, maxLineWidth) as string[];
      doc.text(headingLines, marginX, y);
      y += headingLines.length * 6.5 + 4;

      for (const rawPara of entry.paragraphs) {
        const trimmed = rawPara.trim();
        if (!trimmed) continue;

        const isSubheading = /^#{1,4}\s+/.test(trimmed);
        const cleanText = stripInlineMarkdown(trimmed);

        if (isSubheading) {
          doc.setFont('Roboto', 'bold');
          doc.setFontSize(11.5);
          doc.setTextColor(41, 41, 41);
          const lines = doc.splitTextToSize(cleanText, maxLineWidth) as string[];
          ensureSpace(lines.length * 5.5 + 4);
          doc.text(lines, marginX, y);
          y += lines.length * 5.5 + 3.5;
        } else {
          doc.setFont('Roboto', 'normal');
          doc.setFontSize(10.5);
          doc.setTextColor(41, 41, 41);
          const lines = doc.splitTextToSize(cleanText, maxLineWidth) as string[];
          const lineHeight = 5.1;

          for (const line of lines) {
            ensureSpace(lineHeight);
            doc.text(line, marginX, y);
            y += lineHeight;
          }
          y += 3.2;
        }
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
