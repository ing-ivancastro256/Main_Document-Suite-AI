'use client';

import * as React from 'react';
import { Image as ImageIcon } from 'lucide-react';
import {
  parseInlineMarkdownSpans,
  type InlineTextSpan,
} from '@/lib/guion-yt/export';
import { formatHeadingWithLevelPrefix } from '@/lib/pdf/export-pdf';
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

function isStandaloneBoldHeading(
  trimmed: string,
  isFirstLineOfFirstPara: boolean
): { text: string; level: 1 | 2; sizeClass: string } | null {
  if (!trimmed || trimmed.length > 160) return null;
  if (/^(?:[•*\-]|\d+[.)])\s+/.test(trimmed)) return null;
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

function renderFormattedLine(
  line: string,
  lineKey: string,
  isFirstLineOfFirstPara: boolean,
  includeHeadingLabels: boolean,
  rootHeadingLevel?: 1 | 2 | 3 | 4
) {
  const trimmed = line.trim();
  if (!trimmed) return null;

  const imgMatch = trimmed.match(/^\[(Imagen\s+\d+(?::[^\]]*)?)\]$/i);
  if (imgMatch) {
    return (
      <span
        key={lineKey}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[5px] bg-[var(--surface-secondary)] border border-[var(--border)] text-[12px] font-medium text-[var(--text-muted)] my-0.5"
      >
        <ImageIcon className="w-3.5 h-3.5 shrink-0" />
        <span>[{imgMatch[1]}]</span>
      </span>
    );
  }

  const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
  if (headingMatch) {
    const rawLevel = Math.min(4, headingMatch[1].length) as 1 | 2 | 3 | 4;
    const level =
      isFirstLineOfFirstPara && rootHeadingLevel && rawLevel === 1
        ? rootHeadingLevel
        : rawLevel;
    const headingText = formatHeadingWithLevelPrefix(
      headingMatch[2],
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

  const standaloneBold = isStandaloneBoldHeading(trimmed, isFirstLineOfFirstPara);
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

  const bulletMatch = line.match(/^(\s*)([•*])\s+(.+)$/);
  if (bulletMatch) {
    const indent = Math.min(2, Math.floor(bulletMatch[1].length / 2));
    return (
      <span
        key={lineKey}
        className={cn(
          'flex items-start gap-2.5 pl-1.5',
          indent === 1 && 'pl-5',
          indent === 2 && 'pl-9'
        )}
      >
        <span className="text-[var(--primary)] font-bold select-none shrink-0">
          •
        </span>
        <span className="flex-1">
          {renderInlineSpans(parseInlineMarkdownSpans(bulletMatch[3]), lineKey)}
        </span>
      </span>
    );
  }

  const dashMatch = line.match(/^(\s*)-\s+(.+)$/);
  if (dashMatch) {
    const indent = Math.min(2, Math.floor(dashMatch[1].length / 2));
    return (
      <span
        key={lineKey}
        className={cn(
          'flex items-start gap-2.5 pl-1.5',
          indent === 1 && 'pl-5',
          indent === 2 && 'pl-9'
        )}
      >
        <span className="text-[var(--primary)] font-bold select-none shrink-0">
          –
        </span>
        <span className="flex-1">
          {renderInlineSpans(parseInlineMarkdownSpans(dashMatch[2]), lineKey)}
        </span>
      </span>
    );
  }

  const numberedMatch = line.match(/^(\s*)(\d+[.)])\s+(.+)$/);
  if (numberedMatch) {
    const indent = Math.min(2, Math.floor(numberedMatch[1].length / 2));
    return (
      <span
        key={lineKey}
        className={cn(
          'flex items-start gap-2.5 pl-1.5',
          indent === 1 && 'pl-5',
          indent === 2 && 'pl-9'
        )}
      >
        <span className="text-[var(--primary)] font-bold tabular-nums select-none shrink-0">
          {numberedMatch[2]}
        </span>
        <span className="flex-1">
          {renderInlineSpans(parseInlineMarkdownSpans(numberedMatch[3]), lineKey)}
        </span>
      </span>
    );
  }

  return (
    <React.Fragment key={lineKey}>
      {renderInlineSpans(parseInlineMarkdownSpans(line), lineKey)}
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

  return (
    <div
      onMouseUp={onMouseUp}
      className={cn(
        'font-sans text-[14px] leading-[1.68] text-[var(--text)] space-y-4 select-text',
        className
      )}
    >
      {paragraphs.map((para, pIdx) => {
        const lines = para.split('\n');
        return (
          <div
            key={`${sectionId ?? 'sec'}-p-${pIdx}`}
            data-para-index={pIdx}
            data-section-id={sectionId}
            className="whitespace-pre-wrap"
          >
            {lines.map((line, lIdx) => {
              const trimmed = line.trim();
              const isFirst = pIdx === 0 && lIdx === 0;
              const isHeadingBlock =
                /^(?:#{1,6}\s+|\s*(?:[•*\-]|\d+[.)])\s+|\[Imagen\s+\d+)/i.test(
                  trimmed
                ) || Boolean(isStandaloneBoldHeading(trimmed, isFirst));

              return (
                <React.Fragment key={`${pIdx}-${lIdx}`}>
                  {renderFormattedLine(
                    line,
                    `${pIdx}-${lIdx}`,
                    isFirst,
                    includeHeadingLabels,
                    rootHeadingLevel
                  )}
                  {lIdx < lines.length - 1 && !isHeadingBlock && <br />}
                </React.Fragment>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
