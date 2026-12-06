import {
  downloadBlobFile,
  downloadTextFile,
  exportMarkdownToPdf,
  markdownToCleanPlainText,
  parseInlineMarkdownSpans,
} from '@/lib/guion-yt/export';

export function buildMultifuenteFileName(
  title: string,
  suffix: string,
  ext: 'docx' | 'pdf' | 'md' | 'txt'
): string {
  const base = title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  const safeBase = base || 'libro-multifuente';
  return suffix ? `${safeBase}-${suffix}.${ext}` : `${safeBase}.${ext}`;
}

export async function exportMultifuenteMarkdownToPdf(
  documentTitle: string,
  markdownBody: string
): Promise<Blob> {
  // Reuse Roboto PDF engine ensuring crisp H1 (size 18-19pt) and hierarchy
  return exportMarkdownToPdf(documentTitle, markdownBody);
}

export async function exportMultifuenteMarkdownToDocx(
  documentTitle: string,
  markdownBody: string,
  options?: {
    subtitle?: string;
    includeCoverPage?: boolean;
  }
): Promise<Blob> {
  const {
    AlignmentType,
    Document,
    Footer,
    HeadingLevel,
    Packer,
    PageBreak,
    PageNumber,
    Paragraph,
    TextRun,
  } = await import('docx');

  const BODY_FONT = 'Calibri';
  const children: InstanceType<typeof Paragraph>[] = [];

  const makeInlineRuns = (
    text: string,
    opts?: {
      sizeHalfPt?: number;
      color?: string;
      forceBold?: boolean;
      forceItalic?: boolean;
    }
  ) => {
    const spans = parseInlineMarkdownSpans(text, {
      bold: opts?.forceBold,
      italic: opts?.forceItalic,
    });
    return spans.map(
      (span) =>
        new TextRun({
          text: span.text,
          bold: span.bold,
          italics: span.italic,
          underline: span.underline ? {} : undefined,
          font: span.code ? 'Consolas' : BODY_FONT,
          size: opts?.sizeHalfPt ?? 22,
          color: opts?.color ?? '292929',
        })
    );
  };

  if (options?.includeCoverPage && documentTitle.trim()) {
    children.push(
      new Paragraph({
        spacing: { before: 1800, after: 220 },
        children: [
          new TextRun({
            text: documentTitle.trim(),
            bold: true,
            size: 48,
            color: '0F2B46',
            font: BODY_FONT,
          }),
        ],
      })
    );
    if (options.subtitle?.trim()) {
      children.push(
        new Paragraph({
          spacing: { after: 240 },
          children: [
            new TextRun({
              text: options.subtitle.trim(),
              italics: true,
              size: 26,
              color: '555555',
              font: BODY_FONT,
            }),
          ],
        })
      );
    }
    children.push(
      new Paragraph({
        children: [new PageBreak()],
      })
    );
  }

  const lines = markdownBody.replace(/\r\n/g, '\n').split('\n');
  let paraBuffer: string[] = [];

  const flushParagraph = () => {
    if (paraBuffer.length === 0) return;
    const text = paraBuffer.join(' ').trim();
    paraBuffer = [];
    if (!text) return;

    if (/^\[Imagen\s+\d+(?::[^\]]*)?\]$/i.test(text)) {
      children.push(
        new Paragraph({
          spacing: { before: 100, after: 120 },
          children: [
            new TextRun({
              text,
              italics: true,
              size: 20,
              color: '6F6F6F',
              font: BODY_FONT,
            }),
          ],
        })
      );
      return;
    }

    children.push(
      new Paragraph({
        spacing: { after: 150, line: 276 },
        children: makeInlineRuns(text, { sizeHalfPt: 22 }),
      })
    );
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushParagraph();
      continue;
    }

    if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
      flushParagraph();
      continue;
    }

    const h1 = trimmed.match(/^#\s+(.+)$/);
    if (h1) {
      flushParagraph();
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          keepNext: true,
          spacing: { before: 320, after: 160 },
          // 36 half-points = 18pt exact headline size
          children: makeInlineRuns(h1[1].trim(), {
            sizeHalfPt: 36,
            color: '0F2B46',
            forceBold: true,
          }),
        })
      );
      continue;
    }

    const h2 = trimmed.match(/^##\s+(.+)$/);
    if (h2) {
      flushParagraph();
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          keepNext: true,
          spacing: { before: 240, after: 110 },
          children: makeInlineRuns(h2[1].trim(), {
            sizeHalfPt: 28,
            color: '0F2B46',
            forceBold: true,
          }),
        })
      );
      continue;
    }

    const h3 = trimmed.match(/^#{3,6}\s+(.+)$/);
    if (h3) {
      flushParagraph();
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_3,
          keepNext: true,
          spacing: { before: 180, after: 90 },
          children: makeInlineRuns(h3[1].trim(), {
            sizeHalfPt: 24,
            color: '1F2937',
            forceBold: true,
          }),
        })
      );
      continue;
    }

    const bullet = rawLine.match(/^(\s*)[-*•]\s+(.+)$/);
    if (bullet) {
      flushParagraph();
      const levelIndent = Math.min(2, Math.floor(bullet[1].length / 2));
      children.push(
        new Paragraph({
          indent: { left: 420 + levelIndent * 240, hanging: 220 },
          spacing: { after: 90, line: 276 },
          children: [
            new TextRun({
              text: '• ',
              bold: true,
              size: 22,
              color: '0F2B46',
              font: BODY_FONT,
            }),
            ...makeInlineRuns(bullet[2].trim(), { sizeHalfPt: 22 }),
          ],
        })
      );
      continue;
    }

    const numbered = rawLine.match(/^(\s*)(\d+\.)\s+(.+)$/);
    if (numbered) {
      flushParagraph();
      const levelIndent = Math.min(2, Math.floor(numbered[1].length / 2));
      children.push(
        new Paragraph({
          indent: { left: 420 + levelIndent * 240, hanging: 260 },
          spacing: { after: 90, line: 276 },
          children: [
            new TextRun({
              text: `${numbered[2]} `,
              bold: true,
              size: 22,
              color: '0F2B46',
              font: BODY_FONT,
            }),
            ...makeInlineRuns(numbered[3].trim(), { sizeHalfPt: 22 }),
          ],
        })
      );
      continue;
    }

    const quote = trimmed.match(/^>\s*(.+)$/);
    if (quote) {
      flushParagraph();
      children.push(
        new Paragraph({
          indent: { left: 360 },
          spacing: { before: 100, after: 120, line: 276 },
          children: makeInlineRuns(quote[1].trim(), {
            sizeHalfPt: 21,
            color: '555555',
            forceItalic: true,
          }),
        })
      );
      continue;
    }

    if (/^\[Imagen\s+\d+(?::[^\]]*)?\]$/i.test(trimmed)) {
      flushParagraph();
      children.push(
        new Paragraph({
          spacing: { before: 100, after: 120 },
          children: [
            new TextRun({
              text: trimmed,
              italics: true,
              size: 20,
              color: '6F6F6F',
              font: BODY_FONT,
            }),
          ],
        })
      );
      continue;
    }

    paraBuffer.push(trimmed);
  }

  flushParagraph();

  const doc = new Document({
    sections: [
      {
        properties: {
          titlePage: Boolean(options?.includeCoverPage),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    size: 18,
                    color: '6F6F6F',
                    font: BODY_FONT,
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return Packer.toBlob(doc);
}

export { downloadBlobFile, downloadTextFile, markdownToCleanPlainText };
