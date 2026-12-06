'use client';

import * as React from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { parseInlineMarkdownSpans, type InlineTextSpan } from '@/lib/guion-yt/export';
import type { MultifuenteImagePrompt } from '@/lib/multifuente/types';
import { cn } from '@/lib/utils';

function renderInlineSpans(spans: InlineTextSpan[], keyPrefix: string) {
  return spans.map((span, idx) => {
    let node: React.ReactNode = span.text;
    if (span.code) {
      node = (
        <code className="px-1 py-0.5 rounded-[4px] bg-[var(--surface-secondary)] text-[13px] font-mono-code">
          {node}
        </code>
      );
    }
    if (span.bold) {
      node = <strong className="font-semibold text-[var(--text)]">{node}</strong>;
    }
    if (span.italic) {
      node = <em className="italic">{node}</em>;
    }
    if (span.underline) {
      node = (
        <u className="underline decoration-2 underline-offset-4 decoration-[var(--primary)]">
          {node}
        </u>
      );
    }
    return <React.Fragment key={`${keyPrefix}-${idx}`}>{node}</React.Fragment>;
  });
}

type ParsedNode =
  | { type: 'h1' | 'h2' | 'h3'; text: string }
  | { type: 'hr' }
  | { type: 'image_marker'; markerNumber: number; rawLabel: string }
  | { type: 'bullet'; text: string; indent: number }
  | { type: 'numbered'; marker: string; text: string; indent: number }
  | { type: 'blockquote'; text: string }
  | { type: 'paragraph'; text: string };

export function MultifuenteChapterPreview({
  content,
  imagePrompts = [],
  onSelectImageMarker,
  className,
}: {
  content: string;
  imagePrompts?: MultifuenteImagePrompt[];
  onSelectImageMarker?: (markerNumber: number) => void;
  className?: string;
}) {
  const imageByNumber = React.useMemo(() => {
    const map = new Map<number, MultifuenteImagePrompt>();
    for (const item of imagePrompts) {
      map.set(item.markerNumber, item);
    }
    return map;
  }, [imagePrompts]);

  const blocks = React.useMemo<ParsedNode[]>(() => {
    const lines = content.replace(/\r\n/g, '\n').split('\n');
    const out: ParsedNode[] = [];
    let para: string[] = [];

    const flush = () => {
      if (para.length > 0) {
        out.push({ type: 'paragraph', text: para.join(' ').trim() });
        para = [];
      }
    };

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        flush();
        continue;
      }
      if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
        flush();
        out.push({ type: 'hr' });
        continue;
      }
      const imgMarker = trimmed.match(/^\[Imagen\s+(\d+)(?::([^\]]*))?\]$/i);
      if (imgMarker) {
        flush();
        out.push({
          type: 'image_marker',
          markerNumber: Number(imgMarker[1]),
          rawLabel: trimmed,
        });
        continue;
      }
      const h1 = trimmed.match(/^#\s+(.+)$/);
      if (h1) {
        flush();
        out.push({ type: 'h1', text: h1[1].trim() });
        continue;
      }
      const h2 = trimmed.match(/^##\s+(.+)$/);
      if (h2) {
        flush();
        out.push({ type: 'h2', text: h2[1].trim() });
        continue;
      }
      const h3 = trimmed.match(/^#{3,6}\s+(.+)$/);
      if (h3) {
        flush();
        out.push({ type: 'h3', text: h3[1].trim() });
        continue;
      }
      const bullet = rawLine.match(/^(\s*)[-*•]\s+(.+)$/);
      if (bullet) {
        flush();
        out.push({
          type: 'bullet',
          indent: Math.min(2, Math.floor(bullet[1].length / 2)),
          text: bullet[2].trim(),
        });
        continue;
      }
      const numbered = rawLine.match(/^(\s*)(\d+\.)\s+(.+)$/);
      if (numbered) {
        flush();
        out.push({
          type: 'numbered',
          indent: Math.min(2, Math.floor(numbered[1].length / 2)),
          marker: numbered[2],
          text: numbered[3].trim(),
        });
        continue;
      }
      const quote = trimmed.match(/^>\s*(.+)$/);
      if (quote) {
        flush();
        out.push({ type: 'blockquote', text: quote[1].trim() });
        continue;
      }
      para.push(trimmed);
    }
    flush();
    return out;
  }, [content]);

  if (!content.trim()) {
    return (
      <p className="text-sm text-[var(--text-muted)] italic">
        Este capítulo aún no tiene contenido redactado.
      </p>
    );
  }

  return (
    <div className={cn('space-y-3 text-sm leading-relaxed text-[var(--text)]', className)}>
      {blocks.map((block, idx) => {
        if (block.type === 'h1') {
          return (
            <h1
              key={idx}
              className="text-[18px] font-bold tracking-tight text-[var(--text)] pb-2 border-b border-[var(--border)] mt-4 first:mt-0 leading-snug"
            >
              {renderInlineSpans(parseInlineMarkdownSpans(block.text), `h1-${idx}`)}
            </h1>
          );
        }
        if (block.type === 'h2') {
          return (
            <h2
              key={idx}
              className="text-[15.5px] font-semibold text-[var(--text)] pt-3 first:pt-0"
            >
              {renderInlineSpans(parseInlineMarkdownSpans(block.text), `h2-${idx}`)}
            </h2>
          );
        }
        if (block.type === 'h3') {
          return (
            <h3
              key={idx}
              className="text-[14px] font-semibold text-[var(--text)] pt-2"
            >
              {renderInlineSpans(parseInlineMarkdownSpans(block.text), `h3-${idx}`)}
            </h3>
          );
        }
        if (block.type === 'hr') {
          return <hr key={idx} className="border-[var(--border)] my-3" />;
        }
        if (block.type === 'image_marker') {
          const matchedPrompt = imageByNumber.get(block.markerNumber);
          return (
            <div
              key={idx}
              className="my-2 px-3.5 py-2.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <ImageIcon className="w-4 h-4 text-[var(--primary)] shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--text)]">
                    {block.rawLabel}
                  </p>
                  {matchedPrompt && (
                    <p className="text-xs text-[var(--text-muted)] truncate">
                      {matchedPrompt.visualConcept}
                    </p>
                  )}
                </div>
              </div>
              {onSelectImageMarker && (
                <button
                  type="button"
                  onClick={() => onSelectImageMarker(block.markerNumber)}
                  className="text-xs font-medium text-[var(--primary)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Ver prompt
                </button>
              )}
            </div>
          );
        }
        if (block.type === 'bullet') {
          return (
            <div
              key={idx}
              className={cn(
                'flex items-start gap-2',
                block.indent === 1 && 'pl-4',
                block.indent === 2 && 'pl-8'
              )}
            >
              <span className="text-[var(--primary)] font-semibold select-none">•</span>
              <span className="flex-1">
                {renderInlineSpans(parseInlineMarkdownSpans(block.text), `bl-${idx}`)}
              </span>
            </div>
          );
        }
        if (block.type === 'numbered') {
          return (
            <div
              key={idx}
              className={cn(
                'flex items-start gap-2',
                block.indent === 1 && 'pl-4',
                block.indent === 2 && 'pl-8'
              )}
            >
              <span className="text-[var(--primary)] font-semibold tabular-nums shrink-0">
                {block.marker}
              </span>
              <span className="flex-1">
                {renderInlineSpans(parseInlineMarkdownSpans(block.text), `nm-${idx}`)}
              </span>
            </div>
          );
        }
        if (block.type === 'blockquote') {
          return (
            <blockquote
              key={idx}
              className="pl-3 border-l-2 border-[var(--border-hover)] italic text-[var(--text-muted)]"
            >
              {renderInlineSpans(parseInlineMarkdownSpans(block.text), `qt-${idx}`)}
            </blockquote>
          );
        }
        return (
          <p key={idx} className="leading-[1.7] text-[var(--text)]">
            {renderInlineSpans(parseInlineMarkdownSpans(block.text), `p-${idx}`)}
          </p>
        );
      })}
    </div>
  );
}
