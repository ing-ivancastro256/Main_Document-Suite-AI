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
    throw new Error(
      'No se pudieron cargar las fuentes Roboto para la exportación PDF.'
    );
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

export function buildGuionYtSlug(title: string): string {
  const base = title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return base || 'guion-editorial';
}

export function buildGuionYtFileName(
  title: string,
  variant: 'editorial' | 'persuasivo',
  ext: 'pdf' | 'md' | 'txt'
): string {
  return `${buildGuionYtSlug(title)}-${variant}.${ext}`;
}

export function markdownToCleanPlainText(markdown: string): string {
  return markdown
    .replace(/\r\n/g, '\n')
    .replace(/<\/?u>/gi, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function downloadBlobFile(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadTextFile(
  content: string,
  fileName: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  downloadBlobFile(blob, fileName);
}

export interface InlineTextSpan {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  code: boolean;
}

export function parseInlineMarkdownSpans(
  raw: string,
  inherited: { bold?: boolean; italic?: boolean; underline?: boolean } = {}
): InlineTextSpan[] {
  const spans: InlineTextSpan[] = [];
  const boldBase = Boolean(inherited.bold);
  const italicBase = Boolean(inherited.italic);
  const underlineBase = Boolean(inherited.underline);

  const tokenRegex =
    /(<u>[\s\S]*?<\/u>|\*\*\*[^*\n]+?\*\*\*|\*\*[^*\n]+?\*\*|__[^_\n]+?__|\*[^*\n]+?\*|(?<![A-Za-z0-9])_[^_\n]+?_(?![A-Za-z0-9])|`[^`\n]+?`)/gi;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      spans.push({
        text: raw.slice(lastIndex, match.index),
        bold: boldBase,
        italic: italicBase,
        underline: underlineBase,
        code: false,
      });
    }

    const token = match[0];
    if (/^<u>/i.test(token)) {
      const inner = token.slice(3, -4);
      spans.push(
        ...parseInlineMarkdownSpans(inner, {
          bold: boldBase,
          italic: italicBase,
          underline: true,
        })
      );
    } else if (token.startsWith('***') && token.endsWith('***')) {
      const inner = token.slice(3, -3);
      spans.push(
        ...parseInlineMarkdownSpans(inner, {
          bold: true,
          italic: true,
          underline: underlineBase,
        })
      );
    } else if (
      (token.startsWith('**') && token.endsWith('**')) ||
      (token.startsWith('__') && token.endsWith('__'))
    ) {
      const inner = token.slice(2, -2);
      spans.push(
        ...parseInlineMarkdownSpans(inner, {
          bold: true,
          italic: italicBase,
          underline: underlineBase,
        })
      );
    } else if (
      (token.startsWith('*') && token.endsWith('*')) ||
      (token.startsWith('_') && token.endsWith('_'))
    ) {
      const inner = token.slice(1, -1);
      spans.push(
        ...parseInlineMarkdownSpans(inner, {
          bold: boldBase,
          italic: true,
          underline: underlineBase,
        })
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      spans.push({
        text: token.slice(1, -1),
        bold: boldBase,
        italic: italicBase,
        underline: underlineBase,
        code: true,
      });
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < raw.length) {
    spans.push({
      text: raw.slice(lastIndex),
      bold: boldBase,
      italic: italicBase,
      underline: underlineBase,
      code: false,
    });
  }

  return spans.filter((s) => s.text.length > 0);
}

type ParsedBlock =
  | { type: 'h1' | 'h2' | 'h3'; text: string }
  | { type: 'hr' }
  | { type: 'bullet'; text: string; indent: number }
  | { type: 'numbered'; marker: string; text: string; indent: number }
  | { type: 'blockquote'; text: string }
  | { type: 'paragraph'; text: string };

function parseMarkdownBlocks(markdown: string): ParsedBlock[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: ParsedBlock[] = [];
  let paraLines: string[] = [];

  const flushPara = () => {
    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', text: paraLines.join(' ').trim() });
      paraLines = [];
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushPara();
      continue;
    }

    if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
      flushPara();
      blocks.push({ type: 'hr' });
      continue;
    }

    const h1 = trimmed.match(/^#\s+(.+)$/);
    if (h1) {
      flushPara();
      blocks.push({ type: 'h1', text: h1[1].trim() });
      continue;
    }

    const h2 = trimmed.match(/^##\s+(.+)$/);
    if (h2) {
      flushPara();
      blocks.push({ type: 'h2', text: h2[1].trim() });
      continue;
    }

    const h3 = trimmed.match(/^#{3,6}\s+(.+)$/);
    if (h3) {
      flushPara();
      blocks.push({ type: 'h3', text: h3[1].trim() });
      continue;
    }

    const bullet = rawLine.match(/^(\s*)[-*•]\s+(.+)$/);
    if (bullet) {
      flushPara();
      blocks.push({
        type: 'bullet',
        indent: Math.min(2, Math.floor(bullet[1].length / 2)),
        text: bullet[2].trim(),
      });
      continue;
    }

    const numbered = rawLine.match(/^(\s*)(\d+\.)\s+(.+)$/);
    if (numbered) {
      flushPara();
      blocks.push({
        type: 'numbered',
        indent: Math.min(2, Math.floor(numbered[1].length / 2)),
        marker: numbered[2],
        text: numbered[3].trim(),
      });
      continue;
    }

    const quote = trimmed.match(/^>\s*(.+)$/);
    if (quote) {
      flushPara();
      blocks.push({ type: 'blockquote', text: quote[1].trim() });
      continue;
    }

    paraLines.push(trimmed);
  }

  flushPara();
  return blocks;
}

export async function exportMarkdownToPdf(
  documentTitle: string,
  markdownBody: string
): Promise<Blob> {
  const [{ jsPDF }, fonts] = await Promise.all([
    import('jspdf'),
    loadRobotoFonts(),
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
  doc.addFileToVFS('Roboto-Italic.ttf', fonts.italic);
  doc.addFont('Roboto-Italic.ttf', 'Roboto', 'italic');

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 20;
  const marginTop = 22;
  const marginBottom = 20;
  const maxWidth = pageWidth - marginX * 2;

  let y = marginTop;

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > pageHeight - marginBottom) {
      doc.addPage();
      y = marginTop;
    }
  };

  interface StyledChunk {
    text: string;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    width: number;
  }

  const applyFont = (bold: boolean, italic: boolean, fontSize: number) => {
    const style = bold ? 'bold' : italic ? 'italic' : 'normal';
    doc.setFont('Roboto', style);
    doc.setFontSize(fontSize);
  };

  const renderStyledWrappedText = (params: {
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

    // Tokenize spans into word-and-space chunks preserving exact styles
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
          underline: span.underline,
          width: doc.getTextWidth(piece),
        });
      }
    }

    const lines: StyledChunk[][] = [];
    let currentLine: StyledChunk[] = [];
    let currentWidth = 0;

    for (const token of tokens) {
      const isWhitespace = /^\s+$/.test(token.text);
      if (isWhitespace && currentLine.length === 0) {
        continue;
      }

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

    if (lines.length === 0) return;

    for (const lineTokens of lines) {
      ensureSpace(params.lineHeight);
      let cursorX = params.xStart;

      for (const tk of lineTokens) {
        applyFont(tk.bold, tk.italic, params.fontSize);
        doc.setTextColor(params.color[0], params.color[1], params.color[2]);
        doc.text(tk.text, cursorX, y);

        if (tk.underline && !/^\s+$/.test(tk.text)) {
          doc.setDrawColor(params.color[0], params.color[1], params.color[2]);
          doc.setLineWidth(0.25);
          doc.line(cursorX, y + 0.9, cursorX + tk.width, y + 0.9);
        }
        cursorX += tk.width;
      }
      y += params.lineHeight;
    }
  };

  const blocks = parseMarkdownBlocks(markdownBody);

  // If document doesn't start with an H1 heading, render documentTitle cleanly at top
  const hasTopH1 = blocks.some((b, idx) => idx <= 1 && b.type === 'h1');
  if (!hasTopH1 && documentTitle.trim()) {
    renderStyledWrappedText({
      text: documentTitle.trim(),
      xStart: marginX,
      availableWidth: maxWidth,
      fontSize: 19,
      lineHeight: 8.2,
      color: [15, 43, 70],
      forceBold: true,
    });
    doc.setDrawColor(210, 218, 226);
    doc.setLineWidth(0.3);
    doc.line(marginX, y + 1, pageWidth - marginX, y + 1);
    y += 7;
  }

  for (const block of blocks) {
    if (block.type === 'h1') {
      ensureSpace(16);
      if (y > marginTop + 2) y += 3;
      renderStyledWrappedText({
        text: block.text,
        xStart: marginX,
        availableWidth: maxWidth,
        fontSize: 19,
        lineHeight: 8.2,
        color: [15, 43, 70],
        forceBold: true,
      });
      doc.setDrawColor(210, 218, 226);
      doc.setLineWidth(0.3);
      doc.line(marginX, y + 0.8, pageWidth - marginX, y + 0.8);
      y += 6.5;
    } else if (block.type === 'h2') {
      ensureSpace(14);
      y += 3;
      renderStyledWrappedText({
        text: block.text,
        xStart: marginX,
        availableWidth: maxWidth,
        fontSize: 14,
        lineHeight: 6.4,
        color: [15, 43, 70],
        forceBold: true,
      });
      y += 2.8;
    } else if (block.type === 'h3') {
      ensureSpace(11);
      y += 2;
      renderStyledWrappedText({
        text: block.text,
        xStart: marginX,
        availableWidth: maxWidth,
        fontSize: 11.8,
        lineHeight: 5.5,
        color: [41, 41, 41],
        forceBold: true,
      });
      y += 2;
    } else if (block.type === 'hr') {
      ensureSpace(6);
      y += 2;
      doc.setDrawColor(225, 225, 225);
      doc.setLineWidth(0.25);
      doc.line(marginX, y, pageWidth - marginX, y);
      y += 4.5;
    } else if (block.type === 'bullet') {
      const leftIndent = marginX + 3 + block.indent * 5;
      ensureSpace(5.4);
      doc.setFont('Roboto', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(15, 43, 70);
      doc.text('•', leftIndent, y);
      renderStyledWrappedText({
        text: block.text,
        xStart: leftIndent + 4.5,
        availableWidth: pageWidth - marginX - (leftIndent + 4.5),
        fontSize: 10.5,
        lineHeight: 5.2,
        color: [41, 41, 41],
      });
      y += 1.6;
    } else if (block.type === 'numbered') {
      const leftIndent = marginX + 2 + block.indent * 5;
      ensureSpace(5.4);
      doc.setFont('Roboto', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(15, 43, 70);
      doc.text(block.marker, leftIndent, y);
      const markerWidth = Math.max(6, doc.getTextWidth(block.marker) + 2);
      renderStyledWrappedText({
        text: block.text,
        xStart: leftIndent + markerWidth,
        availableWidth: pageWidth - marginX - (leftIndent + markerWidth),
        fontSize: 10.5,
        lineHeight: 5.2,
        color: [41, 41, 41],
      });
      y += 1.6;
    } else if (block.type === 'blockquote') {
      const startY = y;
      const quoteX = marginX + 5;
      renderStyledWrappedText({
        text: block.text,
        xStart: quoteX,
        availableWidth: maxWidth - 6,
        fontSize: 10.2,
        lineHeight: 5,
        color: [85, 85, 85],
        forceItalic: true,
      });
      if (y > startY) {
        doc.setDrawColor(190, 200, 210);
        doc.setLineWidth(0.7);
        doc.line(marginX + 1.5, startY - 3.2, marginX + 1.5, y - 1.5);
      }
      y += 2.5;
    } else {
      renderStyledWrappedText({
        text: block.text,
        xStart: marginX,
        availableWidth: maxWidth,
        fontSize: 10.5,
        lineHeight: 5.2,
        color: [41, 41, 41],
      });
      y += 3;
    }
  }

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setFont('Roboto', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(120, 120, 120);
    doc.text(`${p} / ${totalPages}`, pageWidth / 2, pageHeight - 10, {
      align: 'center',
    });
  }

  return doc.output('blob');
}
