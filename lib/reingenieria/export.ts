import {
  downloadBlobFile,
  downloadTextFile,
  exportMarkdownToPdf,
  parseInlineMarkdownSpans,
} from '@/lib/guion-yt/export';
import {
  getDisplayReengineeringName,
  REENGINEERING_PIECE_LABELS,
  type ReengineeringRecord,
} from '@/lib/reingenieria/types';

function slugifyFileName(raw: string): string {
  const clean = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return clean || 'reingenieria-copy';
}

export function buildReengineeringExportMarkdown(record: ReengineeringRecord): string {
  const title = getDisplayReengineeringName(record);
  const metaHeader = [
    `> Pieza: **${REENGINEERING_PIECE_LABELS[record.pieceType]}** | Fuente: **${record.sourceLabel}** | Modelo: **${record.usedModelId}**`,
    '',
  ].join('\n');

  const body = record.markdown.trim();
  if (/^#\s+/m.test(body)) {
    return `${body}\n\n---\n${metaHeader}`;
  }
  return `# Reingeniería de Copy: ${title}\n\n${metaHeader}${body}`;
}

function convertMarkdownTablesForPdf(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (
      line.trim().startsWith('|') &&
      i + 1 < lines.length &&
      /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])
    ) {
      const parseRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());

      const headers = parseRow(line);
      i += 2;
      let rowNum = 0;
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rowNum += 1;
        const cells = parseRow(lines[i]);
        out.push(`### Fila ${rowNum}: ${cells[0] || headers[0] || 'Elemento'}`);
        headers.forEach((h, idx) => {
          const val = cells[idx];
          if (val) {
            out.push(`- **${h}:** ${val}`);
          }
        });
        out.push('');
        i += 1;
      }
      continue;
    }

    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      if (lang.toLowerCase() === 'json') {
        i += 1;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          i += 1;
        }
        if (i < lines.length) i += 1;
        continue;
      }
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        out.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      continue;
    }

    out.push(line);
    i += 1;
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function exportReengineeringToMarkdown(record: ReengineeringRecord): void {
  const title = getDisplayReengineeringName(record);
  const md = buildReengineeringExportMarkdown(record);
  downloadTextFile(md, `${slugifyFileName(title)}.md`, 'text/markdown;charset=utf-8');
}

export async function exportReengineeringToPdf(
  record: ReengineeringRecord
): Promise<void> {
  const title = getDisplayReengineeringName(record);
  const md = convertMarkdownTablesForPdf(buildReengineeringExportMarkdown(record));
  const blob = await exportMarkdownToPdf(`Reingeniería: ${title}`, md);
  downloadBlobFile(blob, `${slugifyFileName(title)}.pdf`);
}

export async function exportReengineeringToDocx(
  record: ReengineeringRecord
): Promise<void> {
  const {
    AlignmentType,
    BorderStyle,
    Document,
    Footer,
    HeadingLevel,
    Packer,
    PageNumber,
    Paragraph,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType,
  } = await import('docx');

  const BODY_FONT = 'Calibri';
  const title = getDisplayReengineeringName(record);
  const fullMarkdown = buildReengineeringExportMarkdown(record);
  const lines = fullMarkdown.replace(/\r\n/g, '\n').split('\n');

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

  const docChildren: Array<InstanceType<typeof Paragraph> | InstanceType<typeof Table>> = [];

  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Markdown table
    if (
      trimmed.startsWith('|') &&
      i + 1 < lines.length &&
      /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])
    ) {
      const parseRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());

      const headers = parseRow(rawLine);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        bodyRows.push(parseRow(lines[i]));
        i += 1;
      }

      const tableRows = [
        new TableRow({
          tableHeader: true,
          children: headers.map(
            (h) =>
              new TableCell({
                shading: { fill: 'EEF4FA' },
                margins: { top: 100, bottom: 100, left: 120, right: 120 },
                children: [
                  new Paragraph({
                    children: makeInlineRuns(h, {
                      sizeHalfPt: 20,
                      color: '0F2B46',
                      forceBold: true,
                    }),
                  }),
                ],
              })
          ),
        }),
        ...bodyRows.map(
          (row) =>
            new TableRow({
              children: headers.map(
                (_, idx) =>
                  new TableCell({
                    margins: { top: 90, bottom: 90, left: 120, right: 120 },
                    children: [
                      new Paragraph({
                        children: makeInlineRuns(row[idx] ?? '', {
                          sizeHalfPt: 20,
                          color: '292929',
                        }),
                      }),
                    ],
                  })
              ),
            })
        ),
      ];

      docChildren.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: {
            top: { style: BorderStyle.SINGLE, size: 4, color: 'D6DCE5' },
            bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D6DCE5' },
            left: { style: BorderStyle.SINGLE, size: 4, color: 'D6DCE5' },
            right: { style: BorderStyle.SINGLE, size: 4, color: 'D6DCE5' },
            insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E5E9F0' },
            insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'E5E9F0' },
          },
          rows: tableRows,
        }),
        new Paragraph({ spacing: { after: 140 }, children: [] })
      );
      continue;
    }

    // Code block
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      for (const cl of codeLines) {
        docChildren.push(
          new Paragraph({
            spacing: { after: 40 },
            children: [
              new TextRun({
                text: cl,
                font: 'Consolas',
                size: 19,
                color: '334155',
              }),
            ],
          })
        );
      }
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2].trim();
      const docxHeading =
        level === 1
          ? HeadingLevel.HEADING_1
          : level === 2
            ? HeadingLevel.HEADING_2
            : level === 3
              ? HeadingLevel.HEADING_3
              : HeadingLevel.HEADING_4;
      const sizeHalfPt = level === 1 ? 42 : level === 2 ? 32 : level === 3 ? 26 : 23;
      docChildren.push(
        new Paragraph({
          heading: docxHeading,
          spacing: { before: level === 1 ? 240 : 180, after: 100 },
          children: makeInlineRuns(text, {
            sizeHalfPt,
            color: level <= 2 ? '0F2B46' : '292929',
            forceBold: true,
          }),
        })
      );
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^---+$/.test(trimmed)) {
      docChildren.push(
        new Paragraph({
          spacing: { before: 120, after: 120 },
          border: {
            bottom: { style: BorderStyle.SINGLE, size: 6, color: 'E5E5E5' },
          },
          children: [],
        })
      );
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const text = trimmed.replace(/^>\s*/, '');
      docChildren.push(
        new Paragraph({
          indent: { left: 320 },
          spacing: { after: 100 },
          children: makeInlineRuns(text, {
            sizeHalfPt: 21,
            color: '555555',
            forceItalic: true,
          }),
        })
      );
      i += 1;
      continue;
    }

    // Bullet
    const bullet = rawLine.match(/^(\s*)[-*•]\s+(.+)$/);
    if (bullet) {
      const indentLevel = Math.min(2, Math.floor(bullet[1].length / 2));
      docChildren.push(
        new Paragraph({
          indent: { left: 360 + indentLevel * 280 },
          spacing: { after: 80 },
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
      i += 1;
      continue;
    }

    // Numbered list
    const numbered = rawLine.match(/^(\s*)(\d+\.)\s+(.+)$/);
    if (numbered) {
      const indentLevel = Math.min(2, Math.floor(numbered[1].length / 2));
      docChildren.push(
        new Paragraph({
          indent: { left: 360 + indentLevel * 280 },
          spacing: { after: 80 },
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
      i += 1;
      continue;
    }

    // Standard paragraph
    const paraLines: string[] = [trimmed];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,4}\s+|```|\||>|---+$|\s*[-*•]\s+|\s*\d+\.\s+)/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }

    docChildren.push(
      new Paragraph({
        spacing: { after: 140, line: 276 },
        children: makeInlineRuns(paraLines.join(' '), { sizeHalfPt: 22 }),
      })
    );
  }

  const doc = new Document({
    creator: 'Document Suite AI',
    title: `Reingeniería: ${title}`,
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1200, bottom: 1200, left: 1200, right: 1200 },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    children: ['Página ', PageNumber.CURRENT, ' de ', PageNumber.TOTAL_PAGES],
                    font: BODY_FONT,
                    size: 18,
                    color: '888888',
                  }),
                ],
              }),
            ],
          }),
        },
        children: docChildren,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  downloadBlobFile(blob, `${slugifyFileName(title)}.docx`);
}
