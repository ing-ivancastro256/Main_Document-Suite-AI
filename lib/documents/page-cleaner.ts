import { trimParagraphPreservingListIndent } from '@/lib/translation/list-utils';
import type { DocumentPage } from '@/lib/types/domain';

export function isStandalonePageNumberLine(plain: string): boolean {
  const trimmed = plain.trim();
  if (!trimmed || trimmed.length > 42) return false;
  return /^(?:[-–—|•·[\]()\s]*\d{1,4}[-–—|•·[\]()\s]*|(?:p[aá]gina|page|p[aá]g\.?|p\.?)\s*\d{1,4}(?:\s*(?:de|of|\/)\s*\d{1,4})?|\d{1,4}\s*(?:de|of|\/)\s*\d{1,4})$/i.test(
    trimmed
  );
}

export function isCopyrightOrBoilerplateLine(plain: string): boolean {
  const trimmed = plain.trim();
  if (!trimmed || trimmed.length > 200) return false;
  return /(?:copyright\s*(?:©|\(c\))?|©|\ball rights reserved\b|\btodos los derechos reservados\b)/i.test(
    trimmed
  );
}

export function normalizeMarginLineKey(raw: string): string {
  return raw
    .replace(/^#{1,6}\s+/, '')
    .replace(/[*_`~]/g, '')
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function stripInlineMarkdownMarkers(raw: string): string {
  return raw
    .replace(/^#{1,6}\s+/, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectRepeatedMarginKeys(pageLineLists: string[][]): Set<string> {
  const repeatedKeys = new Set<string>();
  const totalPages = pageLineLists.length;
  if (totalPages < 2) return repeatedKeys;

  const counts = new Map<string, { count: number; hasBoilerplate: boolean }>();

  for (const rawLines of pageLineLists) {
    const nonEmpty = rawLines.map((l) => l.trim()).filter(Boolean);
    if (nonEmpty.length === 0) continue;

    const marginSlices = new Set<string>();
    const topEnd = Math.min(3, nonEmpty.length);
    for (let i = 0; i < topEnd; i += 1) {
      marginSlices.add(nonEmpty[i]);
    }
    const bottomStart = Math.max(0, nonEmpty.length - 3);
    for (let i = bottomStart; i < nonEmpty.length; i += 1) {
      marginSlices.add(nonEmpty[i]);
    }

    const seenKeysOnPage = new Set<string>();
    for (const rawLine of marginSlices) {
      const plain = stripInlineMarkdownMarkers(rawLine);
      if (!plain || plain.length > 180) continue;
      const key = normalizeMarginLineKey(plain);
      if (!key || seenKeysOnPage.has(key)) continue;
      seenKeysOnPage.add(key);

      const prev = counts.get(key) ?? { count: 0, hasBoilerplate: false };
      counts.set(key, {
        count: prev.count + 1,
        hasBoilerplate: prev.hasBoilerplate || isCopyrightOrBoilerplateLine(plain),
      });
    }
  }

  const minRepeatThreshold = Math.max(2, Math.floor(totalPages * 0.25));
  for (const [key, info] of counts.entries()) {
    if (info.count >= minRepeatThreshold || (info.hasBoilerplate && info.count >= 2)) {
      repeatedKeys.add(key);
    }
  }

  return repeatedKeys;
}

export function cleanStoredDocumentPages(pages: DocumentPage[]): DocumentPage[] {
  if (pages.length === 0) return pages;

  const pageLinesList = pages.map((p) => p.text.split(/\r?\n/));
  const repeatedKeys = detectRepeatedMarginKeys(pageLinesList);

  return pages.map((page, pageIdx) => {
    const lines = pageLinesList[pageIdx];
    const nonEmptyIndices: number[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].trim()) {
        nonEmptyIndices.push(i);
      }
    }

    if (nonEmptyIndices.length === 0) {
      return page;
    }

    const topSet = new Set(nonEmptyIndices.slice(0, 3));
    const bottomSet = new Set(nonEmptyIndices.slice(Math.max(0, nonEmptyIndices.length - 3)));

    const keptLines = lines.filter((line, idx) => {
      const trimmed = line.trim();
      if (!trimmed) return true;
      const inMargin = topSet.has(idx) || bottomSet.has(idx);
      if (!inMargin) return true;

      const plain = stripInlineMarkdownMarkers(trimmed);
      if (!plain) return true;
      if (isStandalonePageNumberLine(plain)) return false;

      const key = normalizeMarginLineKey(plain);
      if (repeatedKeys.has(key)) return false;

      // Also drop standalone boilerplate copyright footers in bottom margin when doc has >= 2 pages
      if (pages.length >= 2 && bottomSet.has(idx) && isCopyrightOrBoilerplateLine(plain)) {
        return false;
      }

      return true;
    });

    const cleanedText = trimParagraphPreservingListIndent(
      keptLines.join('\n').replace(/\n{3,}/g, '\n\n')
    );

    if (cleanedText === page.text) {
      return page;
    }

    return {
      ...page,
      text: cleanedText,
    };
  });
}
