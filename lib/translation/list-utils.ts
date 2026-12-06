export type ParsedLineKind = 'empty' | 'image' | 'heading' | 'list' | 'text';

export interface ParsedListLine {
  kind: 'list';
  rawLine: string;
  listType: 'bullet' | 'numbered';
  level: number;
  marker: string;
  content: string;
  isDash: boolean;
  rawPrefixLength: number;
}

export interface ParsedNonListLine {
  kind: 'empty' | 'image' | 'heading' | 'text';
  rawLine: string;
  trimmed: string;
  headingLevel?: 1 | 2 | 3 | 4;
  content: string;
}

export type ParsedDocumentLine = ParsedListLine | ParsedNonListLine;

export const EXPLICIT_BULLET_GLYPHS = '•●▪▫◦○‣▸▹';
export const ALL_BULLET_GLYPHS = '•●▪▫◦○‣▸▹\\-–*';

const LIST_LINE_START_RE = new RegExp(
  `^[ \\t]*(?:[${ALL_BULLET_GLYPHS}]|\\d+[.)])\\s+`
);

const INDENTED_LETTER_LIST_RE = /^[ \t]+(?:[a-z]|[ivxlcdm]+)[.)]\s+/i;

const EXPLICIT_BULLET_MATCH_RE = new RegExp(
  `^([ \\t]*)([${ALL_BULLET_GLYPHS}])([ \\t]+)(.+)$`
);

const NUMBERED_LIST_MATCH_RE = /^([ \t]*)(\d+[.)])([ \t]+)(.+)$/;
const LETTERED_LIST_MATCH_RE = /^([ \t]+)([a-z]|[ivxlcdm]+)([.)])([ \t]+)(.+)$/i;
const CONTEXTUAL_O_BULLET_RE = /^([ \t]*)(o)([ \t]+)(.+)$/;

export function getBulletGlyphForLevel(level: number): '•' | '◦' | '▪' {
  const mod = ((level % 3) + 3) % 3;
  if (mod === 0) return '•';
  if (mod === 1) return '◦';
  return '▪';
}

export function formatListItemLine(
  level: number,
  content: string,
  options?: { listType?: 'bullet' | 'numbered'; numberedMarker?: string }
): string {
  const safeLevel = Math.max(0, Math.floor(level));
  const indent = '  '.repeat(safeLevel);
  if (options?.listType === 'numbered' && options.numberedMarker) {
    return `${indent}${options.numberedMarker.trim()} ${content.trimStart()}`;
  }
  const glyph = getBulletGlyphForLevel(safeLevel);
  return `${indent}${glyph} ${content.trimStart()}`;
}

export function isListLineText(line: string): boolean {
  return LIST_LINE_START_RE.test(line) || INDENTED_LETTER_LIST_RE.test(line);
}

/**
 * Trims surrounding empty lines and trailing whitespace on every line,
 * while preserving leading indentation spaces on list lines so multi-level
 * list nesting is never flattened by `.trim()`.
 */
export function trimParagraphPreservingListIndent(raw: string): string {
  const normalizedLines = raw.replace(/\r\n/g, '\n').split('\n');

  let start = 0;
  while (start < normalizedLines.length && !normalizedLines[start].trim()) {
    start += 1;
  }
  let end = normalizedLines.length - 1;
  while (end >= start && !normalizedLines[end].trim()) {
    end -= 1;
  }
  if (start > end) return '';

  const sliced = normalizedLines.slice(start, end + 1);
  return sliced
    .map((line) => {
      const noTrail = line.replace(/[ \t]+$/g, '');
      const expandedLead = noTrail.replace(
        /^[ \t]+/,
        (ws) => ws.replace(/\t/g, '  ')
      );
      if (isListLineText(expandedLead)) {
        return expandedLead;
      }
      // Preserve indented contextual `o <Upper/Bold>` sub-bullet if it came with indent
      if (/^[ ]+o\s+[\p{Lu}\d"'«(“¡¿*]/u.test(expandedLead)) {
        return expandedLead;
      }
      return expandedLead.trimStart();
    })
    .join('\n');
}

function getLeadingSpaceWidth(ws: string): number {
  let width = 0;
  for (let i = 0; i < ws.length; i += 1) {
    width += ws[i] === '\t' ? 2 : 1;
  }
  return width;
}

function resolveIndentLevelFromStack(
  indentStack: number[],
  indentWidth: number
): number {
  if (indentStack.length === 0) {
    indentStack.push(indentWidth);
    return 0;
  }

  const top = indentStack[indentStack.length - 1];
  if (indentWidth > top + 1) {
    indentStack.push(indentWidth);
    return indentStack.length - 1;
  }

  // Find closest matching indent stop
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < indentStack.length; i += 1) {
    const dist = Math.abs(indentWidth - indentStack[i]);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }

  if (bestDist <= 1) {
    indentStack.length = bestIdx + 1;
    return bestIdx;
  }

  if (indentWidth < indentStack[0]) {
    indentStack.length = 0;
    indentStack.push(indentWidth);
    return 0;
  }

  // Falls between two existing stops
  for (let i = 0; i < indentStack.length; i += 1) {
    if (indentWidth <= indentStack[i] + 1) {
      indentStack[i] = indentWidth;
      indentStack.length = i + 1;
      return i;
    }
  }

  indentStack.push(indentWidth);
  return indentStack.length - 1;
}

function inferMinSemanticLevelFromGlyph(
  glyph: string,
  lastLevel: number | null,
  lastGlyph: string | null
): number {
  if (glyph === '◦' || glyph === '○') {
    if (lastLevel === null) return 1;
    if (lastGlyph === '•' || lastGlyph === '●') return Math.max(1, lastLevel + 1);
    if (lastGlyph === '▪' || lastGlyph === '■') return Math.max(1, lastLevel - 1);
    return Math.max(1, lastLevel);
  }
  if (glyph === '▪' || glyph === '■' || glyph === '▫' || glyph === '‣' || glyph === '▸' || glyph === '▹') {
    if (lastLevel === null) return 2;
    if (lastGlyph === '◦' || lastGlyph === '○' || lastGlyph === 'o') {
      return Math.max(2, lastLevel + 1);
    }
    if (lastGlyph === '•' || lastGlyph === '●') return Math.max(1, lastLevel + 1);
    return Math.max(2, lastLevel);
  }
  return 0;
}

function looksLikeContextualOBulletContent(content: string): boolean {
  const stripped = content.replace(/^[*_`]+/, '').trimStart();
  if (!stripped) return false;
  return /^[\p{Lu}\d"'«(“¡¿]/u.test(stripped);
}

/**
 * Parses all paragraphs (and internal lines) of a section or block sequentially,
 * tracking list nesting depth across arbitrary levels (0, 1, 2, 3, 4+) based on
 * both explicit indentation and bullet glyph semantics, including legacy PDF
 * `o ...` hollow-circle sub-bullets when inside a list context.
 */
export function parseSectionLines(paragraphs: string[]): ParsedDocumentLine[][] {
  const indentStack: number[] = [];
  let activeListLevel: number | null = null;
  let lastBulletGlyph: string | null = null;
  // Track whether the previous unindented item forced a virtual +1 level offset
  let virtualDepthOffset = 0;

  // Pre-scan to see if a section uses `o ...` sub-bullets right after `•` items
  const allRawLines = paragraphs.flatMap((p) => p.split('\n'));

  const results: ParsedDocumentLine[][] = [];
  let flatLineIdx = 0;

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx += 1) {
    const rawLines = paragraphs[pIdx].split('\n');
    const parsedParaLines: ParsedDocumentLine[] = [];

    for (let lIdx = 0; lIdx < rawLines.length; lIdx += 1) {
      const rawLine = rawLines[lIdx];
      const trimmed = rawLine.trim();
      const globalIdx = flatLineIdx;
      flatLineIdx += 1;

      if (!trimmed) {
        parsedParaLines.push({
          kind: 'empty',
          rawLine,
          trimmed: '',
          content: '',
        });
        continue;
      }

      if (/^\[(Imagen\s+\d+(?::[^\]]*)?)\]$/i.test(trimmed)) {
        indentStack.length = 0;
        activeListLevel = null;
        lastBulletGlyph = null;
        virtualDepthOffset = 0;
        parsedParaLines.push({
          kind: 'image',
          rawLine,
          trimmed,
          content: trimmed,
        });
        continue;
      }

      const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
      if (headingMatch) {
        indentStack.length = 0;
        activeListLevel = null;
        lastBulletGlyph = null;
        virtualDepthOffset = 0;
        parsedParaLines.push({
          kind: 'heading',
          rawLine,
          trimmed,
          headingLevel: Math.min(4, headingMatch[1].length) as 1 | 2 | 3 | 4,
          content: headingMatch[2],
        });
        continue;
      }

      const explicitBullet = rawLine.match(EXPLICIT_BULLET_MATCH_RE);
      if (explicitBullet) {
        const leadingWs = explicitBullet[1];
        const glyph = explicitBullet[2];
        const postWs = explicitBullet[3];
        const content = explicitBullet[4];
        const indentWidth = getLeadingSpaceWidth(leadingWs);

        let level: number;
        if (indentWidth > 0) {
          // If indentStack had a root at 0, this maps cleanly; if root wasn't set, anchor 0 first
          if (indentStack.length === 0) {
            indentStack.push(0);
          }
          level = resolveIndentLevelFromStack(indentStack, indentWidth);
          virtualDepthOffset = 0;
        } else {
          // 0 leading spaces: check if marker itself indicates a nested level
          const semanticMin = inferMinSemanticLevelFromGlyph(
            glyph,
            activeListLevel,
            lastBulletGlyph
          );
          if (semanticMin > 0) {
            level = semanticMin;
            virtualDepthOffset = 1;
            if (indentStack.length === 0) {
              indentStack.push(0);
            }
          } else {
            indentStack.length = 0;
            indentStack.push(0);
            level = 0;
            virtualDepthOffset = 0;
          }
        }

        // If the bullet glyph rotated (e.g. `•` at level 0, then `◦` at same indent),
        // or deeper explicit spaces bumped level, keep level >= 0
        if (
          indentWidth > 0 &&
          virtualDepthOffset > 0 &&
          (glyph === '▪' || glyph === '■' || glyph === '▫')
        ) {
          level = Math.max(level, 2);
        }

        activeListLevel = level;
        lastBulletGlyph = glyph;

        parsedParaLines.push({
          kind: 'list',
          rawLine,
          listType: 'bullet',
          level,
          marker: glyph === '-' || glyph === '–' ? (level === 0 ? '–' : getBulletGlyphForLevel(level)) : getBulletGlyphForLevel(level),
          content,
          isDash: (glyph === '-' || glyph === '–') && level === 0,
          rawPrefixLength: leadingWs.length + glyph.length + postWs.length,
        });
        continue;
      }

      const numberedMatch = rawLine.match(NUMBERED_LIST_MATCH_RE);
      if (numberedMatch) {
        const leadingWs = numberedMatch[1];
        const marker = numberedMatch[2];
        const postWs = numberedMatch[3];
        const content = numberedMatch[4];
        const indentWidth = getLeadingSpaceWidth(leadingWs);

        let level = 0;
        if (indentWidth > 0) {
          if (indentStack.length === 0) indentStack.push(0);
          level = resolveIndentLevelFromStack(indentStack, indentWidth);
        } else {
          indentStack.length = 0;
          indentStack.push(0);
          level = 0;
        }
        virtualDepthOffset = 0;
        activeListLevel = level;
        lastBulletGlyph = null;

        parsedParaLines.push({
          kind: 'list',
          rawLine,
          listType: 'numbered',
          level,
          marker,
          content,
          isDash: false,
          rawPrefixLength: leadingWs.length + marker.length + postWs.length,
        });
        continue;
      }

      const letteredMatch = rawLine.match(LETTERED_LIST_MATCH_RE);
      if (letteredMatch) {
        const leadingWs = letteredMatch[1];
        const marker = `${letteredMatch[2]}${letteredMatch[3]}`;
        const postWs = letteredMatch[4];
        const content = letteredMatch[5];
        const indentWidth = getLeadingSpaceWidth(leadingWs);
        if (indentStack.length === 0) indentStack.push(0);
        const level = Math.max(1, resolveIndentLevelFromStack(indentStack, indentWidth));
        virtualDepthOffset = 0;
        activeListLevel = level;
        lastBulletGlyph = null;

        parsedParaLines.push({
          kind: 'list',
          rawLine,
          listType: 'numbered',
          level,
          marker,
          content,
          isDash: false,
          rawPrefixLength: leadingWs.length + marker.length + postWs.length,
        });
        continue;
      }

      // Contextual legacy `o ...` hollow-circle sub-bullet fallback
      const oMatch = rawLine.match(CONTEXTUAL_O_BULLET_RE);
      if (oMatch) {
        const leadingWs = oMatch[1];
        const oMarker = oMatch[2];
        const postWs = oMatch[3];
        const content = oMatch[4];
        const indentWidth = getLeadingSpaceWidth(leadingWs);

        const nextNonEmpty = allRawLines
          .slice(globalIdx + 1)
          .find((l) => l.trim().length > 0);
        const nextIsAlsoO = Boolean(
          nextNonEmpty &&
            CONTEXTUAL_O_BULLET_RE.test(nextNonEmpty) &&
            looksLikeContextualOBulletContent(
              nextNonEmpty.replace(CONTEXTUAL_O_BULLET_RE, '$4')
            )
        );

        const isContextualSubBullet =
          looksLikeContextualOBulletContent(content) &&
          (indentWidth > 0 || activeListLevel !== null || nextIsAlsoO);

        if (isContextualSubBullet) {
          let level: number;
          if (indentWidth > 0) {
            if (indentStack.length === 0) indentStack.push(0);
            level = Math.max(1, resolveIndentLevelFromStack(indentStack, indentWidth));
            virtualDepthOffset = 0;
          } else {
            level =
              activeListLevel === null
                ? 1
                : lastBulletGlyph === 'o'
                ? Math.max(1, activeListLevel)
                : Math.max(1, activeListLevel + 1);
            virtualDepthOffset = 1;
            if (indentStack.length === 0) indentStack.push(0);
          }

          activeListLevel = level;
          lastBulletGlyph = 'o';

          parsedParaLines.push({
            kind: 'list',
            rawLine,
            listType: 'bullet',
            level,
            marker: getBulletGlyphForLevel(level),
            content,
            isDash: false,
            rawPrefixLength: leadingWs.length + oMarker.length + postWs.length,
          });
          continue;
        }
      }

      // Standalone bold line breaks active list unless it's short inline emphasis?
      // Non-list paragraph resets list nesting state.
      indentStack.length = 0;
      activeListLevel = null;
      lastBulletGlyph = null;
      virtualDepthOffset = 0;

      parsedParaLines.push({
        kind: 'text',
        rawLine,
        trimmed,
        content: rawLine,
      });
    }

    results.push(parsedParaLines);
  }

  return results;
}
