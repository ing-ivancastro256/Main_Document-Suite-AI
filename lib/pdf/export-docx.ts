import { parseInlineMarkdownSpans } from '@/lib/guion-yt/export';
import {
  buildExportSections,
  formatHeadingWithLevelPrefix,
  type ExportOptions,
} from '@/lib/pdf/export-pdf';

function decodeDataUrl(dataUrl: string): {
  bytes: Uint8Array;
  type: 'jpg' | 'png';
} | null {
  const match = dataUrl.match(/^data:image\/(png|jpe?g|webp);base64,(.+)$/i);
  if (!match) return null;
  const mimeSubtype = match[1].toLowerCase();
  const base64 = match[2];
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return {
    bytes,
    type: mimeSubtype === 'png' ? 'png' : 'jpg',
  };
}

async function measureImageDimensions(
  dataUrl: string
): Promise<{ width: number; height: number }> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return { width: 520, height: 680 };
  }
  return new Promise((resolve) => {
    const img = new window.Image();
    img.onload = () => {
      const natW = img.naturalWidth || 520;
      const natH = img.naturalHeight || 680;
      const maxW = 540;
      const maxH = 740;
      const scale = Math.min(maxW / natW, maxH / natH, 1.2);
      resolve({
        width: Math.max(120, Math.round(natW * scale)),
        height: Math.max(160, Math.round(natH * scale)),
      });
    };
    img.onerror = () => resolve({ width: 520, height: 680 });
    img.src = dataUrl;
  });
}

export async function exportDocumentToDocx(options: ExportOptions): Promise<Blob> {
  const {
    AlignmentType,
    Document,
    Footer,
    HeadingLevel,
    ImageRun,
    Packer,
    PageBreak,
    PageNumber,
    Paragraph,
    TextRun,
  } = await import('docx');

  const entries = buildExportSections(options);
  const includeLabels = Boolean(options.includeHeadingLabels);
  const children: InstanceType<typeof Paragraph>[] = [];
  const BODY_FONT = 'Calibri';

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

  // 1. Cover page (original graphic cover intact in color, or text cover)
  if (options.coverMode === 'graphic' && options.document.coverDataUrl) {
    const decoded = decodeDataUrl(options.document.coverDataUrl);
    if (decoded) {
      const dims = await measureImageDimensions(options.document.coverDataUrl);
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [
            new ImageRun({
              data: decoded.bytes,
              type: decoded.type,
              transformation: {
                width: dims.width,
                height: dims.height,
              },
            }),
          ],
        }),
        new Paragraph({
          children: [new PageBreak()],
        })
      );
    } else {
      children.push(
        new Paragraph({
          spacing: { before: 1800, after: 240 },
          children: [
            new TextRun({
              text: options.title,
              bold: true,
              size: 48,
              color: '0F2B46',
              font: BODY_FONT,
            }),
          ],
        }),
        new Paragraph({
          children: [new PageBreak()],
        })
      );
    }
  } else if (options.coverMode === 'text') {
    children.push(
      new Paragraph({
        spacing: { before: 1800, after: 200 },
        children: [
          new TextRun({
            text: options.title,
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
          spacing: { after: 220 },
          children: [
            new TextRun({
              text: options.subtitle.trim(),
              size: 28,
              color: '414B5A',
              font: BODY_FONT,
            }),
          ],
        })
      );
    }
    if (options.author?.trim()) {
      children.push(
        new Paragraph({
          spacing: { after: 180 },
          children: [
            new TextRun({
              text: options.author.trim(),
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
        children: [
          new TextRun({
            text: `Idioma destino: ${options.targetLanguage}`,
            size: 20,
            color: '6F6F6F',
            font: BODY_FONT,
          }),
        ],
      }),
      new Paragraph({
        children: [new PageBreak()],
      })
    );
  }

  // 2. TOC using translated headings
  if (options.includeToc && entries.length > 0) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 120, after: 220 },
        children: [
          new TextRun({
            text: 'Índice',
            bold: true,
            size: 32,
            color: '0F2B46',
            font: BODY_FONT,
          }),
        ],
      })
    );

    entries.forEach((entry, idx) => {
      const level = (entry.section.level ?? 1) as 1 | 2 | 3 | 4;
      const indentTwips = (level - 1) * 360;
      const tocLabel = formatHeadingWithLevelPrefix(
        entry.displayTitle,
        level,
        includeLabels
      );
      children.push(
        new Paragraph({
          indent: indentTwips > 0 ? { left: indentTwips } : undefined,
          spacing: { after: 90 },
          children: [
            new TextRun({
              text: `${idx + 1}. ${tocLabel}`,
              size: 22,
              color: '292929',
              font: BODY_FONT,
            }),
          ],
        })
      );
    });

    children.push(
      new Paragraph({
        children: [new PageBreak()],
      })
    );
  }

  const DOCX_HEADING_SCALE: Record<
    1 | 2 | 3 | 4,
    {
      heading:
        | typeof HeadingLevel.HEADING_1
        | typeof HeadingLevel.HEADING_2
        | typeof HeadingLevel.HEADING_3
        | typeof HeadingLevel.HEADING_4;
      sizeHalfPt: number;
      color: string;
      before: number;
      after: number;
    }
  > = {
    // 36=18pt (24px), 30=15pt (20px), 24=12pt (16px), 21=10.5pt (14px bold)
    1: {
      heading: HeadingLevel.HEADING_1,
      sizeHalfPt: 36,
      color: '0F2B46',
      before: 320,
      after: 150,
    },
    2: {
      heading: HeadingLevel.HEADING_2,
      sizeHalfPt: 30,
      color: '1E293B',
      before: 240,
      after: 120,
    },
    3: {
      heading: HeadingLevel.HEADING_3,
      sizeHalfPt: 24,
      color: '1F2937',
      before: 180,
      after: 95,
    },
    4: {
      heading: HeadingLevel.HEADING_4,
      sizeHalfPt: 21,
      color: '0F2B46',
      before: 150,
      after: 80,
    },
  };

  // 3. Sections body: continuous flow without forced page breaks between chapters
  entries.forEach((entry, sIdx) => {
    const secLevel = (entry.section.level ?? 1) as 1 | 2 | 3 | 4;
    const secStyle = DOCX_HEADING_SCALE[secLevel];
    const secLabel = formatHeadingWithLevelPrefix(
      entry.displayTitle,
      secLevel,
      includeLabels
    );

    children.push(
      new Paragraph({
        heading: secStyle.heading,
        keepNext: true,
        spacing: {
          before: sIdx === 0 ? 80 : secStyle.before,
          after: secStyle.after,
        },
        children: [
          new TextRun({
            text: secLabel,
            bold: true,
            size: secStyle.sizeHalfPt,
            color: secStyle.color,
            font: BODY_FONT,
          }),
        ],
      })
    );

    for (const rawPara of entry.paragraphs) {
      const trimmed = rawPara.trim();
      if (!trimmed) continue;

      const internalLines = trimmed.split('\n');
      for (const rawLine of internalLines) {
        const line = rawLine.trim();
        if (!line) continue;

        const subheadingMatch = line.match(/^(#{1,6})\s+(.+)$/);
        if (subheadingMatch) {
          const subLevel = Math.min(4, subheadingMatch[1].length) as 1 | 2 | 3 | 4;
          const subStyle = DOCX_HEADING_SCALE[subLevel];
          const subText = formatHeadingWithLevelPrefix(
            subheadingMatch[2],
            subLevel,
            includeLabels
          );
          children.push(
            new Paragraph({
              heading: subStyle.heading,
              keepNext: true,
              spacing: { before: subStyle.before, after: subStyle.after },
              children: makeInlineRuns(subText, {
                sizeHalfPt: subStyle.sizeHalfPt,
                color: subStyle.color,
                forceBold: true,
              }),
            })
          );
          continue;
        }

        const bulletMatch = line.match(/^([•\-*])\s+(.+)$/);
        if (bulletMatch) {
          const marker = bulletMatch[1] === '-' ? '–' : '•';
          children.push(
            new Paragraph({
              indent: { left: 420, hanging: 220 },
              spacing: { after: 90, line: 276 },
              children: [
                new TextRun({
                  text: `${marker} `,
                  bold: true,
                  size: 22,
                  color: '0F2B46',
                  font: BODY_FONT,
                }),
                ...makeInlineRuns(bulletMatch[2], { sizeHalfPt: 22 }),
              ],
            })
          );
          continue;
        }

        const numberedMatch = line.match(/^(\d+[.)])\s+(.+)$/);
        if (numberedMatch) {
          children.push(
            new Paragraph({
              indent: { left: 420, hanging: 260 },
              spacing: { after: 90, line: 276 },
              children: [
                new TextRun({
                  text: `${numberedMatch[1]} `,
                  bold: true,
                  size: 22,
                  color: '0F2B46',
                  font: BODY_FONT,
                }),
                ...makeInlineRuns(numberedMatch[2], { sizeHalfPt: 22 }),
              ],
            })
          );
          continue;
        }

        if (/^\[Imagen\s+\d+(?::[^\]]*)?\]$/i.test(line)) {
          children.push(
            new Paragraph({
              spacing: { before: 80, after: 110 },
              children: [
                new TextRun({
                  text: line,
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

        children.push(
          new Paragraph({
            spacing: { after: 140, line: 276 },
            children: makeInlineRuns(line, { sizeHalfPt: 22 }),
          })
        );
      }
    }
  });

  const doc = new Document({
    sections: [
      {
        properties: {
          titlePage: options.coverMode !== 'blank',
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
