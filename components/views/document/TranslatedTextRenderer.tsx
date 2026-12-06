'use client';

import * as React from 'react';
import { Image as ImageIcon } from 'lucide-react';
import {
  parseInlineMarkdownSpans,
  type InlineTextSpan,
} from '@/lib/guion-yt/export';
import { formatHeadingWithLevelPrefix } from '@/lib/pdf/export-pdf';
import {
  parseSectionLines,
  type ParsedDocumentLine,
} from '@/lib/translation/list-utils';
import { cn } from '@/lib/utils';

function renderInlineSpans(spans: InlineTextSpan[], keyPrefix: string) {
  return spans.map((span, idx) => {
    let node: React.ReactNode = span.text;
    if (span.code) {
      node = (
        <code className="px-1 py-0.5 rounded-[4px] bg-[var(--surface)] text-[12px] font-mono-code">
          {node}
        </code>
      );
    }
    if (span.bold) {
      node = <strong className="font-bold text-[var(--text)]">{node}</strong>;
    }
    if (span.italic) {
      node = <em className="italic">{node}</em>;
    }
    return <React.Fragment key={`${keyPrefix}-${idx}`}>{node}</React.Fragment>;
  });
}

const SCREEN_HEADING_CLASSES: Record<1 | 2 | 3 | 4, string> = {
  1: 'text-[24px] leading-[1.32] font-bold text-[var(--text)] pt-1 pb-1',
  2: 'text-[20px] leading-[1.36] font-bold text-[var(--text)] pt-1.5 pb-0.5',
  3: 'text-[16px] leading-[1.42] font-bold text-[var(--text)] pt-1',
  4: 'text-[14px] leading-[1.5] font-bold text-[var(--primary)] pt-1.5',
};

const LIST_LEVEL_PADDING_CLASSES = [
  'pl-1.5',
  'pl-7',
  'pl-12',
  'pl-[68px]',
  'pl-[88px]',
  'pl-[108px]',
  'pl-[128px]',
  'pl-[148px]',
] as const;

function isStandaloneBoldHeading(
  trimmed: string,
  isFirstLineOfFirstPara: boolean
): { text: string; level: 1 | 2; sizeClass: string } | null {
  if (!trimmed || trimmed.length > 160) return null;
  if (/^(?:[•●▪▫◦○‣▸▹–*\-]|\d+[.)])\s+/.test(trimmed)) return null;
  if (/^\[Imagen\s+\d+/i.test(trimmed)) return null;

  const boldMatch =
    trimmed.match(/^\*\*([^*\n]+)\*\*$/) || trimmed.match(/^__([^_\n]+)__$/);
  if (boldMatch) {
    const inner = boldMatch[1].trim();
    if (!inner || /^[\p{Ll},;:)\]}»”]/u.test(inner)) return null;
    if (isFirstLineOfFirstPara && inner.length <= 120 && !/[.,;:]$/.test(inner)) {
      return {
        text: inner,
        level: 1,
        sizeClass: SCREEN_HEADING_CLASSES[1],
      };
    }
    if (inner.length <= 110 && !/[.,;:!?]$/.test(inner)) {
      return {
        text: inner,
        level: 2,
        sizeClass: SCREEN_HEADING_CLASSES[2],
      };
    }
  }

  if (
    isFirstLineOfFirstPara &&
    /^(?:parte|part|cap[ií]tulo|chapter|cap\.?|secci[oó]n|section|anexo|ap[eé]ndice|appendix)\s+(?:\d+|[IVXLCDM]+|[A-Z])\b/i.test(
      trimmed.replace(/[*_`]/g, '').trim()
    )
  ) {
    return {
      text: trimmed,
      level: 1,
      sizeClass: SCREEN_HEADING_CLASSES[1],
    };
  }

  return null;
}

function renderListMarker(
  item: Extract<ParsedDocumentLine, { kind: 'list' }>
) {
  if (item.listType === 'numbered') {
    return (
      <span className="text-[var(--primary)] font-bold tabular-nums select-none shrink-0">
        {item.marker}
      </span>
    );
  }

  if (item.isDash) {
    return (
      <span className="text-[var(--primary)] font-bold select-none shrink-0">
        –
      </span>
    );
  }

  const shape = ((item.level % 3) + 3) % 3;
  if (shape === 0) {
    return (
      <span className="text-[var(--primary)] font-bold select-none shrink-0">
        •
      </span>
    );
  }

  if (shape === 1) {
    return (
      <span
        className="inline-flex items-center justify-center h-[23px] w-2.5 select-none shrink-0"
        aria-hidden="true"
      >
        <span className="w-[5.5px] h-[5.5px] rounded-full border-[1.5px] border-[var(--primary)]" />
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-center justify-center h-[23px] w-2.5 select-none shrink-0"
      aria-hidden="true"
    >
      <span className="w-[5px] h-[5px] rounded-[1px] bg-[var(--primary)]" />
    </span>
  );
}

function renderParsedLine(
  parsed: ParsedDocumentLine,
  lineKey: string,
  isFirstLineOfFirstPara: boolean,
  includeHeadingLabels: boolean,
  rootHeadingLevel?: 1 | 2 | 3 | 4
) {
  if (parsed.kind === 'empty') return null;

  if (parsed.kind === 'image') {
    const inner = parsed.trimmed.slice(1, -1);
    return (
      <span
        key={lineKey}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[5px] bg-[var(--surface-secondary)] border border-[var(--border)] text-[12px] font-medium text-[var(--text-muted)] my-0.5"
      >
        <ImageIcon className="w-3.5 h-3.5 shrink-0" />
        <span>[{inner}]</span>
      </span>
    );
  }

  if (parsed.kind === 'heading') {
    const rawLevel = parsed.headingLevel ?? 1;
    const level =
      isFirstLineOfFirstPara && rootHeadingLevel && rawLevel === 1
        ? rootHeadingLevel
        : rawLevel;
    const headingText = formatHeadingWithLevelPrefix(
      parsed.content,
      level,
      includeHeadingLabels
    );
    return (
      <span
        key={lineKey}
        className={cn('block', SCREEN_HEADING_CLASSES[level])}
      >
        {renderInlineSpans(parseInlineMarkdownSpans(headingText), lineKey)}
      </span>
    );
  }

  if (parsed.kind === 'list') {
    const padClass =
      LIST_LEVEL_PADDING_CLASSES[
        Math.min(parsed.level, LIST_LEVEL_PADDING_CLASSES.length - 1)
      ];
    return (
      <span key={lineKey} className={cn('flex items-start gap-2.5', padClass)}>
        {renderListMarker(parsed)}
        <span className="flex-1">
          {renderInlineSpans(parseInlineMarkdownSpans(parsed.content), lineKey)}
        </span>
      </span>
    );
  }

  const standaloneBold = isStandaloneBoldHeading(
    parsed.trimmed,
    isFirstLineOfFirstPara
  );
  if (standaloneBold) {
    const effectiveLevel =
      isFirstLineOfFirstPara && rootHeadingLevel && standaloneBold.level === 1
        ? rootHeadingLevel
        : standaloneBold.level;
    const labeled = formatHeadingWithLevelPrefix(
      standaloneBold.text,
      effectiveLevel,
      includeHeadingLabels
    );
    return (
      <span
        key={lineKey}
        className={cn('block', SCREEN_HEADING_CLASSES[effectiveLevel])}
      >
        {renderInlineSpans(parseInlineMarkdownSpans(labeled), lineKey)}
      </span>
    );
  }

  return (
    <React.Fragment key={lineKey}>
      {renderInlineSpans(parseInlineMarkdownSpans(parsed.rawLine), lineKey)}
    </React.Fragment>
  );
}

export function TranslatedTextRenderer({
  paragraphs,
  sectionId,
  includeHeadingLabels = false,
  rootHeadingLevel,
  className,
  onMouseUp,
}: {
  paragraphs: string[];
  sectionId?: string;
  includeHeadingLabels?: boolean;
  rootHeadingLevel?: 1 | 2 | 3 | 4;
  className?: string;
  onMouseUp?: React.MouseEventHandler<HTMLDivElement>;
}) {
  if (paragraphs.length === 0) {
    return (
      <p className="text-sm italic text-[var(--text-muted)]">
        Sin contenido traducido todavía.
      </p>
    );
  }

  const parsedSection = parseSectionLines(paragraphs);

  return (
    <div
      onMouseUp={onMouseUp}
      className={cn(
        'font-sans text-[14px] leading-[1.68] text-[var(--text)] space-y-4 select-text',
        className
      )}
    >
      {parsedSection.map((parsedLines, pIdx) => (
        <div
          key={`${sectionId ?? 'sec'}-p-${pIdx}`}
          data-para-index={pIdx}
          data-section-id={sectionId}
          className="whitespace-pre-wrap"
        >
          {parsedLines.map((parsed, lIdx) => {
            const isFirst = pIdx === 0 && lIdx === 0;
            const isBlockLine =
              parsed.kind === 'heading' ||
              parsed.kind === 'list' ||
              parsed.kind === 'image' ||
              (parsed.kind === 'text' &&
                Boolean(isStandaloneBoldHeading(parsed.trimmed, isFirst)));

            return (
              <React.Fragment key={`${pIdx}-${lIdx}`}>
                {renderParsedLine(
                  parsed,
                  `${pIdx}-${lIdx}`,
                  isFirst,
                  includeHeadingLabels,
                  rootHeadingLevel
                )}
                {lIdx < parsedLines.length - 1 && !isBlockLine && <br />}
              </React.Fragment>
            );
          })}
        </div>
      ))}
    </div>
  );
}
