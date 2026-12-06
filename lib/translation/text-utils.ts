import {
  cleanStoredDocumentPages,
  isCopyrightOrBoilerplateLine,
  isStandalonePageNumberLine,
  stripInlineMarkdownMarkers,
} from '@/lib/documents/page-cleaner';
import {
  isListLineText,
  trimParagraphPreservingListIndent,
} from '@/lib/translation/list-utils';
import type {
  AIModelRate,
  DocumentPage,
  DocumentSection,
  GlossaryTerm,
  InconsistentGlossaryTerm,
} from '@/lib/types/domain';

export function splitIntoParagraphs(text: string): string[] {
  return text
    .split(/\r?\n(?:[ \t]*\r?\n)+/)
    .map((p) => trimParagraphPreservingListIndent(p.replace(/[ \t]+\n/g, '\n')))
    .filter((p) => p.length > 0);
}

export function groupParagraphsIntoBlocks(
  paragraphs: string[],
  maxChars = 3500
): string[][] {
  if (paragraphs.length === 0) return [];
  const blocks: string[][] = [];
  let currentBlock: string[] = [];
  let currentLength = 0;

  for (const para of paragraphs) {
    const addition = currentBlock.length > 0 ? para.length + 2 : para.length;
    if (currentBlock.length > 0 && currentLength + addition > maxChars) {
      blocks.push(currentBlock);
      currentBlock = [para];
      currentLength = para.length;
    } else {
      currentBlock.push(para);
      currentLength += addition;
    }
  }

  if (currentBlock.length > 0) {
    blocks.push(currentBlock);
  }
  return blocks;
}

export function cleanTranslatedParagraphFormatting(paragraph: string): string {
  const cleaned = paragraph
    .replace(/<\/?[a-zA-Z][^>]*>/g, '')
    .replace(/^\s*```[a-zA-Z]*\s*\n?/gm, '')
    .replace(/\n?\s*```\s*$/gm, '')
    .replace(/«[ \t]*/g, '"')
    .replace(/[ \t]*»/g, '"')
    .replace(/‹[ \t]*/g, "'")
    .replace(/[ \t]*›/g, "'");
  return trimParagraphPreservingListIndent(cleaned);
}

export function cleanTranslatedBlock(rawOutput: string): string[] {
  const withoutFence = rawOutput
    .trim()
    .replace(/^```[a-zA-Z]*\s*\n?/, '')
    .replace(/\n?\s*```$/, '')
    .trim();
  return splitIntoParagraphs(withoutFence).map(cleanTranslatedParagraphFormatting);
}

export function alignTranslatedParagraphs(
  sourceParagraphs: string[],
  rawParagraphs: string[]
): { paragraphs: string[]; exactMatch: boolean } {
  if (rawParagraphs.length === sourceParagraphs.length) {
    return { paragraphs: rawParagraphs, exactMatch: true };
  }

  if (rawParagraphs.length > sourceParagraphs.length) {
    const head = rawParagraphs.slice(0, sourceParagraphs.length - 1);
    const tail = rawParagraphs.slice(sourceParagraphs.length - 1).join('\n\n');
    return { paragraphs: [...head, tail], exactMatch: false };
  }

  const padded = [...rawParagraphs];
  while (padded.length < sourceParagraphs.length) {
    padded.push('');
  }
  return { paragraphs: padded, exactMatch: false };
}

function normalizeMatchLine(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^#{1,6}\s+/, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildSectionHeadingMatchers(section: DocumentSection): RegExp[] {
  const matchers: RegExp[] = [];
  const candidates = [section.sourceHeading, section.title].filter(
    (v): v is string => Boolean(v && v.trim())
  );

  for (const raw of candidates) {
    const clean = raw.replace(/\([^)]*\)/g, '').trim();
    if (clean.length >= 3) {
      const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      matchers.push(new RegExp(`^\\s*(?:\\*{1,3}|#{1,6}\\s*)?${escaped}`, 'i'));
    }

    const partMatch = clean.match(
      /\b(?:parte|part)\s+(\d+|[IVXLCDM]+)\b/i
    );
    if (partMatch) {
      matchers.push(
        new RegExp(
          `^\\s*(?:\\*{1,3}|#{1,6}\\s*)?(?:part|parte)\\s+${partMatch[1]}\\b`,
          'i'
        )
      );
    }

    const chapterMatch = clean.match(
      /\b(?:cap[ií]tulo|chapter|cap\.?)\s+(\d+|[IVXLCDM]+)\b/i
    );
    if (chapterMatch) {
      matchers.push(
        new RegExp(
          `^\\s*(?:\\*{1,3}|#{1,6}\\s*)?(?:chapter|cap[ií]tulo|cap\\.?)\\s+${chapterMatch[1]}\\b`,
          'i'
        )
      );
    }

    const sectionMatch = clean.match(
      /\b(?:secci[oó]n|section)\s+(\d+|[IVXLCDM]+)\b/i
    );
    if (sectionMatch) {
      matchers.push(
        new RegExp(
          `^\\s*(?:\\*{1,3}|#{1,6}\\s*)?(?:section|secci[oó]n)\\s+${sectionMatch[1]}\\b`,
          'i'
        )
      );
    }

    const appendixMatch = clean.match(
      /\b(?:anexo|ap[eé]ndice|appendix)\s+([A-Z0-9]+)\b/i
    );
    if (appendixMatch) {
      matchers.push(
        new RegExp(
          `^\\s*(?:\\*{1,3}|#{1,6}\\s*)?(?:appendix|anexo|ap[eé]ndice)\\s+${appendixMatch[1]}\\b`,
          'i'
        )
      );
    }

    const numberedMatch = clean.match(/^(\d+)\s*[-–.:)]/);
    if (numberedMatch) {
      matchers.push(
        new RegExp(
          `^\\s*(?:\\*{1,3}|#{1,6}\\s*)?${numberedMatch[1]}\\s*[-–.:)]\\s+\\S+`,
          'i'
        )
      );
    }
  }

  const normTitle = normalizeMatchLine(section.title);
  if (normTitle.includes('introduccion') || normTitle.includes('introduction')) {
    matchers.push(/^\s*(?:\*{1,3}|#{1,6}\s*)?(?:introduction|introducci[oó]n)\b/i);
  }
  if (normTitle.includes('conclusion')) {
    matchers.push(/^\s*(?:\*{1,3}|#{1,6}\s*)?(?:conclusion|conclusi[oó]n)\b/i);
  }
  if (normTitle.includes('prefacio') || normTitle.includes('preface')) {
    matchers.push(/^\s*(?:\*{1,3}|#{1,6}\s*)?(?:preface|prefacio)\b/i);
  }
  if (normTitle.includes('prologo') || normTitle.includes('prologue')) {
    matchers.push(/^\s*(?:\*{1,3}|#{1,6}\s*)?(?:prologue|pr[oó]logo)\b/i);
  }
  if (normTitle.includes('epilogo') || normTitle.includes('epilogue')) {
    matchers.push(/^\s*(?:\*{1,3}|#{1,6}\s*)?(?:epilogue|ep[ií]logo)\b/i);
  }

  return matchers;
}

function findSectionBoundaryOffset(
  pageText: string,
  targetSection: DocumentSection,
  minLineIndex = 0
): number {
  const lines = pageText.split('\n');
  const matchers = buildSectionHeadingMatchers(targetSection);
  const normSourceHeading = targetSection.sourceHeading
    ? normalizeMatchLine(targetSection.sourceHeading)
    : '';
  const normTitle = normalizeMatchLine(targetSection.title);

  let offset = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (i >= minLineIndex) {
      const trimmed = line.trim();
      if (trimmed.length > 0) {
        const normLine = normalizeMatchLine(trimmed);
        if (
          normSourceHeading &&
          normSourceHeading.length >= 3 &&
          (normLine === normSourceHeading ||
            normLine.startsWith(normSourceHeading) ||
            normSourceHeading.startsWith(normLine))
        ) {
          return offset;
        }
        if (
          normTitle &&
          normTitle.length >= 4 &&
          trimmed.length < 160 &&
          (normLine === normTitle || normLine.startsWith(normTitle))
        ) {
          return offset;
        }
        for (const regex of matchers) {
          if (regex.test(trimmed)) {
            return offset;
          }
        }
      }
    }
    offset += line.length + 1;
  }

  // Fallback: check inline structural marker inside a merged paragraph
  for (const regex of matchers) {
    const inlineSource = regex.source.replace(/^\^\\s\*/, '');
    const inlineRegex = new RegExp(`(?:^|\\n|\\s{2,})(${inlineSource})`, 'im');
    const match = inlineRegex.exec(pageText);
    if (match && match.index >= 0) {
      const candidateIdx = pageText.indexOf(match[1], match.index);
      if (candidateIdx > 0 || minLineIndex === 0) {
        return candidateIdx;
      }
    }
  }

  return -1;
}

export function cleanPageArtifactsFromText(pageText: string): string {
  const blocks = pageText.split(/\r?\n(?:[ \t]*\r?\n)+/);

  const cleaned = blocks.filter((blk, idx) => {
    const trimmed = blk.trim();
    if (!trimmed) return false;
    const plain = stripInlineMarkdownMarkers(trimmed);
    const isEdge = idx === 0 || idx === blocks.length - 1;
    if (isEdge && isStandalonePageNumberLine(plain)) {
      return false;
    }
    if (idx === blocks.length - 1 && isCopyrightOrBoilerplateLine(plain)) {
      return false;
    }
    return true;
  });

  return trimParagraphPreservingListIndent(cleaned.join('\n\n'));
}

const STRUCTURAL_HEADING_PREFIX_RE =
  /^(?:parte|part|cap[ií]tulo|chapter|cap\.?|secci[oó]n|section|anexo|ap[eé]ndice|appendix|introducci[oó]n|introduction|conclusi[oó]n|conclusion|prefacio|preface|pr[oó]logo|prologue|ep[ií]logo|epilogue|resumen|summary|contents|[ií]ndice|acknowledg(?:e)?ments|agradecimientos|about the author|sobre el autor|copyright|disclaimer|descargo)\b/i;

const TRAILING_ABBREVIATION_RE =
  /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Sra|Srta|St|vs|etc|e\.g|i\.e|fig|approx|no|vol|p|pp)\.\s*$/i;

const DANGLING_CONTINUATION_WORD_RE =
  /\b(?:the|a|an|to|of|in|on|at|for|with|by|from|and|or|but|nor|so|yet|that|this|these|those|which|who|whom|whose|if|when|while|because|as|than|not|no|never|you|your|we|our|they|their|he|his|she|her|it|its|is|are|was|were|be|been|being|do|does|did|don't|doesn't|didn't|can|could|will|would|should|may|might|must|have|has|had|el|la|los|las|un|una|unos|unas|de|del|al|a|en|con|por|para|sin|sobre|entre|y|o|pero|sino|que|quien|como|cuando|donde|porque|si|no|tu|su|es|son|era|fue|han|ha)\s*$/i;

function isImageMarkerBlock(text: string): boolean {
  return /^\[Imagen\s+\d+(?::[^\]]*)?\]$/i.test(text.trim());
}

function isListLineStart(text: string): boolean {
  return isListLineText(text);
}

function unwrapAccidentalCrossPageHeading(raw: string): string {
  let cleaned = raw.trim().replace(/^#{1,6}\s+/, '').trim();
  const boldWrap =
    cleaned.match(/^\*\*([^*\n]+)\*\*$/) || cleaned.match(/^__([^_\n]+)__$/);
  if (boldWrap && boldWrap[1].trim()) {
    cleaned = boldWrap[1].trim();
  }
  return cleaned;
}

function looksLikeStandaloneTitleParagraph(para: string): boolean {
  const trimmed = para.trim();
  if (!trimmed) return false;
  if (/^#{1,6}\s+/.test(trimmed)) return true;

  const singleBold =
    trimmed.match(/^\*\*([^*\n]+)\*\*$/) || trimmed.match(/^__([^_\n]+)__$/);
  if (singleBold) {
    const inner = singleBold[1].trim();
    if (
      inner.length <= 130 &&
      !/^[\p{Ll},;:)\]}»”]/u.test(inner) &&
      !/[.,;]$/.test(inner)
    ) {
      return true;
    }
  }

  const plain = stripInlineMarkdownMarkers(trimmed);
  if (!plain || /^[\p{Ll},;:)\]}»”]/u.test(plain)) return false;
  if (STRUCTURAL_HEADING_PREFIX_RE.test(plain) && plain.length <= 120) {
    return true;
  }

  // Short single-line title without internal sentence punctuation or dangling words
  if (
    !trimmed.includes('\n') &&
    plain.length <= 85 &&
    !/[.!?]/.test(plain) &&
    !/[,;:—–-]$/.test(plain) &&
    !DANGLING_CONTINUATION_WORD_RE.test(plain)
  ) {
    const words = plain.split(/\s+/).filter(Boolean);
    if (words.length >= 1 && words.length <= 9) {
      const titleCaseWords = words.filter((w) => /^[\p{Lu}0-9]/u.test(w)).length;
      if (titleCaseWords >= Math.ceil(words.length * 0.7)) {
        return true;
      }
    }
  }

  return false;
}

function endsMidSentence(prevPara: string): boolean {
  const trimmed = prevPara.trim();
  if (!trimmed) return false;
  if (isImageMarkerBlock(trimmed)) return false;
  if (looksLikeStandaloneTitleParagraph(trimmed)) return false;

  const lines = trimmed
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const lastLine = lines[lines.length - 1] ?? '';
  const plainLast = stripInlineMarkdownMarkers(lastLine)
    .replace(/[*_`~]+$/g, '')
    .trim();
  if (!plainLast) return false;

  // Hyphenated word split across page break (e.g. "procrasti-")
  if (/[\p{L}\p{N}]-\s*$/u.test(plainLast)) {
    return true;
  }

  // Comma, semicolon, opening quote/paren, or em/en dash clearly leaves sentence open
  if (/[,;—–(\[«“]\s*$/.test(plainLast)) {
    return true;
  }

  // Common abbreviations like "Dr." or "e.g." continue on next line
  if (TRAILING_ABBREVIATION_RE.test(plainLast)) {
    return true;
  }

  // Terminal punctuation (optionally followed by closing quotes/brackets) means sentence closed
  if (/[.!?…:][)"'\]»”’]*\s*$/.test(plainLast)) {
    return false;
  }

  // Ends with a plain letter or digit without terminal punctuation -> unfinished sentence
  return /[\p{L}\p{N}]\s*$/u.test(plainLast);
}

export function shouldMergeCrossPageParagraphs(
  prevPara: string,
  nextPara: string
): boolean {
  if (!prevPara.trim() || !nextPara.trim()) return false;
  if (isImageMarkerBlock(prevPara) || isImageMarkerBlock(nextPara)) return false;
  if (isListLineStart(nextPara)) return false;
  if (!endsMidSentence(prevPara)) return false;

  const trimmedNext = nextPara.trim();
  const plainNext = stripInlineMarkdownMarkers(trimmedNext);
  if (!plainNext) return false;

  // Case 1: Next page starts with lowercase letter or continuation punctuation -> ALWAYS merge,
  // even if the PDF extractor accidentally flagged that line as # / ## / **bold**.
  if (/^[\p{Ll},;:)\]}»”]/u.test(plainNext)) {
    return true;
  }

  // Never swallow a genuine Markdown heading (# ...), bold-only title, or structural chapter title
  if (/^#{1,6}\s+/.test(trimmedNext)) return false;
  if (looksLikeStandaloneTitleParagraph(trimmedNext)) return false;

  // Case 2: Prev ended with hyphen/comma/semicolon or dangling function word, and next is plain prose
  const plainPrev = stripInlineMarkdownMarkers(prevPara);
  if (
    /[\p{L}\p{N}]-\s*$/u.test(plainPrev) ||
    /[,;—–]\s*$/.test(plainPrev) ||
    DANGLING_CONTINUATION_WORD_RE.test(plainPrev)
  ) {
    return true;
  }

  // Case 3: Next starts uppercase (e.g. proper noun or ALL CAPS emphasis like "IMMEDIATELY ...")
  // and reads like normal prose continuation rather than a heading
  const wordCount = plainNext.split(/\s+/).filter(Boolean).length;
  if (/[.!?…]$/.test(plainNext) || wordCount >= 10) {
    return true;
  }

  return false;
}

export function mergeCrossPageParagraphPair(
  prevPara: string,
  nextPara: string
): string {
  const left = prevPara.trimEnd();
  const right = unwrapAccidentalCrossPageHeading(nextPara);
  const plainLeft = stripInlineMarkdownMarkers(left);
  const plainRight = stripInlineMarkdownMarkers(right);

  // De-hyphenate word broken across page boundary (e.g. "procrasti-" + "nating" -> "procrastinating")
  if (
    /[\p{Ll}]-$/u.test(plainLeft) &&
    /^\p{Ll}/u.test(plainRight) &&
    /[\p{Ll}]-$/u.test(left) &&
    /^\p{Ll}/u.test(right)
  ) {
    return `${left.slice(0, -1)}${right}`;
  }

  return `${left} ${right}`;
}

export function extractUnsplitRangeParagraphs(
  pages: DocumentPage[],
  section: DocumentSection,
  allSections?: DocumentSection[]
): Array<{ text: string; pageNumber: number }> {
  const cleanedPages = cleanStoredDocumentPages(pages);
  const ordered = allSections
    ? [...allSections].sort((a, b) => a.order - b.order)
    : [];

  let prevSec: DocumentSection | undefined;
  let nextSec: DocumentSection | undefined;
  let rangeStartPage = section.startPage;
  let rangeEndPage = section.endPage;
  let headingSection = section;

  if (section.splitGroupId && ordered.length > 0) {
    const firstSibIdx = ordered.findIndex(
      (s) => s.splitGroupId === section.splitGroupId
    );
    let lastSibIdx = firstSibIdx;
    for (let i = firstSibIdx; i < ordered.length; i += 1) {
      if (ordered[i].splitGroupId === section.splitGroupId) {
        lastSibIdx = i;
      }
    }
    if (firstSibIdx >= 0) {
      headingSection = ordered[firstSibIdx];
      prevSec = firstSibIdx > 0 ? ordered[firstSibIdx - 1] : undefined;
      nextSec =
        lastSibIdx < ordered.length - 1 ? ordered[lastSibIdx + 1] : undefined;
      rangeStartPage =
        section.splitOriginalStartPage ?? ordered[firstSibIdx].startPage;
      rangeEndPage =
        section.splitOriginalEndPage ?? ordered[lastSibIdx].endPage;
    }
  } else {
    const secIndex = ordered.findIndex((s) => s.id === section.id);
    prevSec = secIndex > 0 ? ordered[secIndex - 1] : undefined;
    nextSec =
      secIndex >= 0 && secIndex < ordered.length - 1
        ? ordered[secIndex + 1]
        : undefined;
  }

  const sectionPages = cleanedPages.filter(
    (p) => p.pageNumber >= rangeStartPage && p.pageNumber <= rangeEndPage
  );

  const items: Array<{ text: string; pageNumber: number }> = [];
  for (const page of sectionPages) {
    let text = cleanPageArtifactsFromText(page.text);
    let slicedStart = false;

    if (
      page.pageNumber === rangeStartPage &&
      prevSec &&
      prevSec.endPage >= rangeStartPage
    ) {
      const startOffset = findSectionBoundaryOffset(text, headingSection, 0);
      if (startOffset > 0) {
        text = trimParagraphPreservingListIndent(text.slice(startOffset));
        slicedStart = true;
      }
    }

    if (
      page.pageNumber === rangeEndPage &&
      nextSec &&
      nextSec.startPage <= rangeEndPage
    ) {
      const minLine =
        rangeStartPage === rangeEndPage && !slicedStart ? 1 : slicedStart ? 1 : 0;
      const endOffset = findSectionBoundaryOffset(text, nextSec, minLine);
      if (endOffset >= 0) {
        text = text.slice(0, endOffset).trimEnd();
      }
    }

    if (text.trim()) {
      const pageParagraphs = splitIntoParagraphs(text);
      let startIdx = 0;

      if (items.length > 0 && pageParagraphs.length > 0) {
        const lastItem = items[items.length - 1];
        if (
          lastItem.pageNumber < page.pageNumber &&
          shouldMergeCrossPageParagraphs(lastItem.text, pageParagraphs[0])
        ) {
          items[items.length - 1] = {
            ...lastItem,
            text: mergeCrossPageParagraphPair(lastItem.text, pageParagraphs[0]),
          };
          startIdx = 1;
        }
      }

      for (let idx = startIdx; idx < pageParagraphs.length; idx += 1) {
        items.push({ text: pageParagraphs[idx], pageNumber: page.pageNumber });
      }
    }
  }

  return items;
}

export function getFullSectionText(
  pages: DocumentPage[],
  section: DocumentSection,
  allSections?: DocumentSection[]
): string {
  const items = extractUnsplitRangeParagraphs(pages, section, allSections);
  if (
    section.splitGroupId &&
    typeof section.paragraphStart === 'number' &&
    typeof section.paragraphEnd === 'number'
  ) {
    return items
      .slice(section.paragraphStart, section.paragraphEnd)
      .map((item) => item.text)
      .join('\n\n')
      .trim();
  }

  return items
    .map((item) => item.text)
    .join('\n\n')
    .trim();
}

export function countWordsInText(text: string): number {
  const plain = text
    .replace(/\[Imagen\s+\d+(?::[^\]]*)?\]/gi, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_`~]/g, ' ')
    .trim();
  if (!plain) return 0;
  return plain.split(/\s+/).filter(Boolean).length;
}

export function getSectionMetrics(
  pages: DocumentPage[],
  section: DocumentSection,
  allSections?: DocumentSection[]
): { pageSpan: number; wordCount: number; charCount: number } {
  const pageSpan = Math.max(1, section.endPage - section.startPage + 1);
  const fullText = getFullSectionText(pages, section, allSections);
  const wordCount = fullText ? countWordsInText(fullText) : section.wordCount || 0;
  const charCount = fullText.length;
  return { pageSpan, wordCount, charCount };
}

export function sliceSectionForSummary(text: string): string {
  if (text.length <= 9000) return text;
  return `${text.slice(0, 7500)}\n[…]\n${text.slice(-1500)}`;
}

export function shouldSummarizeSection(
  section: DocumentSection,
  sectionText: string
): boolean {
  if (
    section.type === 'portada' ||
    section.type === 'copyright' ||
    section.type === 'descargo'
  ) {
    return false;
  }
  return sectionText.trim().length > 600;
}

export function stripInlineMarkdown(text: string): string {
  return text
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/`([^`]+)`/g, '$1');
}

export function formatMeaningParens(
  sourceText: string,
  translatedText: string
): string {
  const cleanSource = stripInlineMarkdown(sourceText).trim();
  const cleanTranslated = translatedText.trim();
  if (!cleanSource || !cleanTranslated) return cleanTranslated;
  return `${cleanTranslated} (${cleanSource})`;
}

export function applyOriginalTermParens(
  text: string,
  showOriginalTerms: boolean
): string {
  if (!text || !text.includes('⟪')) return text;

  if (showOriginalTerms) {
    return text
      .replace(/[ \t]*\(\s*⟪\s*([^⟫]+?)\s*⟫\s*\)/g, (_m, inner: string) => {
        const clean = inner.replace(/^\*+|\*+$/g, '').trim();
        return clean ? ` (*${clean}*)` : '';
      })
      .replace(/[ \t]*⟪\s*([^⟫]+?)\s*⟫/g, (_m, inner: string) => {
        const clean = inner.replace(/^\*+|\*+$/g, '').trim();
        return clean ? ` (*${clean}*)` : '';
      })
      .replace(/^\s+\(/, '(');
  }

  return text
    .replace(/^⟪[^⟫]*⟫[ \t]*/gm, '')
    .replace(/[ \t]*\(\s*⟪[^⟫]*⟫\s*\)/g, '')
    .replace(/[ \t]*⟪[^⟫]*⟫/g, '');
}

function buildGlossaryTermRegex(rawTerm: string): RegExp | null {
  const cleaned = rawTerm.replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;

  const parts = cleaned.split(' ').map((token) =>
    token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  );
  const body = parts.join('\\s+');
  const startsWithWord = /^[\p{L}\p{N}_]/u.test(cleaned);
  const endsWithWord = /[\p{L}\p{N}_]$/u.test(cleaned);
  const prefix = startsWithWord ? '(?<![\\p{L}\\p{N}_])' : '';
  const suffix = endsWithWord ? '(?![\\p{L}\\p{N}_])' : '';

  try {
    return new RegExp(`${prefix}${body}${suffix}`, 'iu');
  } catch {
    return null;
  }
}

function textContainsGlossaryTerm(text: string, rawTerm: string): boolean {
  const cleaned = rawTerm.replace(/\s+/g, ' ').trim();
  if (!cleaned) return false;
  const rx = buildGlossaryTermRegex(cleaned);
  if (rx) return rx.test(text);
  return text.toLowerCase().includes(cleaned.toLowerCase());
}

export function findMatchingGlossaryTermsForText(
  text: string,
  terms: GlossaryTerm[]
): GlossaryTerm[] {
  return terms.filter((t) => textContainsGlossaryTerm(text, t.sourceTerm));
}

export function findInconsistentGlossaryTerms(
  sourceParagraphs: string[],
  translatedParagraphs: string[],
  terms: GlossaryTerm[]
): InconsistentGlossaryTerm[] {
  if (terms.length === 0) return [];
  const sourceFull = sourceParagraphs.join('\n');
  const translatedFull = translatedParagraphs.join('\n');
  const missing: InconsistentGlossaryTerm[] = [];

  for (const term of terms) {
    const src = term.sourceTerm.trim();
    const tgt = term.targetTerm.trim();
    if (!src || !tgt) continue;
    if (
      textContainsGlossaryTerm(sourceFull, src) &&
      !textContainsGlossaryTerm(translatedFull, tgt)
    ) {
      missing.push({ source: src, expected: tgt });
    }
  }
  return missing;
}

export function computeCostUsd(
  tokensIn: number,
  tokensOut: number,
  rate?: Pick<AIModelRate, 'inputPerMillionUsd' | 'outputPerMillionUsd'>
): number {
  if (!rate) return 0;
  const inCost = (tokensIn / 1_000_000) * (rate.inputPerMillionUsd || 0);
  const outCost = (tokensOut / 1_000_000) * (rate.outputPerMillionUsd || 0);
  return Number((inCost + outCost).toFixed(6));
}

export function estimateTranslationCost(params: {
  pages: DocumentPage[];
  sections: DocumentSection[];
  modelRate?: AIModelRate;
}): {
  selectedSectionsCount: number;
  totalChars: number;
  estimatedBlocks: number;
  estimatedTokensIn: number;
  estimatedTokensOut: number;
  estimatedCostUsd: number;
} {
  const selected = params.sections.filter(
    (s) => s.selectedForTranslation && !s.skipTranslation
  );
  let totalChars = 0;
  let estimatedBlocks = 0;

  for (const sec of selected) {
    const text = getFullSectionText(params.pages, sec, params.sections);
    totalChars += text.length;
    const paragraphs = splitIntoParagraphs(text);
    const blocks = groupParagraphsIntoBlocks(paragraphs, 12000);
    estimatedBlocks += blocks.length;
  }

  // Approximate tokens: ~4 chars per token plus prompt/context overhead per block
  const estimatedTokensIn =
    Math.ceil(totalChars / 4) + estimatedBlocks * 280;
  const estimatedTokensOut = Math.ceil((totalChars * 1.15) / 4);
  const estimatedCostUsd = computeCostUsd(
    estimatedTokensIn,
    estimatedTokensOut,
    params.modelRate
  );

  return {
    selectedSectionsCount: selected.length,
    totalChars,
    estimatedBlocks,
    estimatedTokensIn,
    estimatedTokensOut,
    estimatedCostUsd,
  };
}

function findClosestIndex(
  haystack: string,
  needle: string,
  preferredOffset?: number
): number {
  if (!needle) return -1;
  const first = haystack.indexOf(needle);
  if (first === -1) return -1;
  if (typeof preferredOffset !== 'number' || preferredOffset < 0) {
    return first;
  }

  let bestIdx = first;
  let bestDist = Math.abs(first - preferredOffset);
  let searchFrom = first + 1;

  while (searchFrom <= haystack.length - needle.length) {
    const next = haystack.indexOf(needle, searchFrom);
    if (next === -1) break;
    const dist = Math.abs(next - preferredOffset);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = next;
    }
    searchFrom = next + 1;
  }

  return bestIdx;
}

export type SelectionRemovalScope = 'paragraph' | 'line' | 'fragment';

export interface SelectionRemovalResult {
  scope: SelectionRemovalScope;
  removeEntireParagraph: boolean;
  updatedParagraph: string;
}

interface LocatedSelectionRange {
  rawStart: number;
  rawEnd: number;
  visibleText: string;
  compactVisible: string;
  compactTarget: string;
}

function locateSelectedRawRange(
  rawParagraph: string,
  selectedPlain: string,
  options?: { showOriginalTerms?: boolean; preferredVisibleOffset?: number }
): LocatedSelectionRange | null {
  const target = selectedPlain.trim();
  if (!target) return null;

  const showOriginalTerms = Boolean(options?.showOriginalTerms);
  const preferredVisibleOffset = options?.preferredVisibleOffset;
  const compactTarget = target.replace(/\s+/g, ' ').trim();

  // Fast exact path only when paragraph has no markdown or ⟪...⟫ markup at all
  if (
    !rawParagraph.includes('⟪') &&
    !rawParagraph.includes('*') &&
    !rawParagraph.includes('_') &&
    !rawParagraph.includes('#') &&
    !rawParagraph.includes('`') &&
    !/^[ \t]*(?:[•●▪▫◦○‣▸▹–\-*]|\d+[.)]|[a-zA-Z][.)]|o)\s+/m.test(
      rawParagraph
    )
  ) {
    const directIdx = findClosestIndex(rawParagraph, target, preferredVisibleOffset);
    if (directIdx !== -1) {
      return {
        rawStart: directIdx,
        rawEnd: directIdx + target.length,
        visibleText: rawParagraph,
        compactVisible: rawParagraph.replace(/\s+/g, ' ').trim(),
        compactTarget,
      };
    }
  }

  // Map visible characters (without markdown tokens, list bullets rendered select-none, or hidden ⟪...⟫ markers) back to raw indices
  const visibleChars: string[] = [];
  const rawIndexMap: number[] = [];
  let i = 0;

  while (i < rawParagraph.length) {
    const atLineStart = i === 0 || rawParagraph[i - 1] === '\n';

    // Skip leading heading hashes at start of line
    if (atLineStart) {
      const headMatch = rawParagraph.slice(i).match(/^#{1,6}\s+/);
      if (headMatch) {
        i += headMatch[0].length;
        continue;
      }

      // List markers are rendered with select-none in TranslatedTextRenderer, so skip them in visibleChars
      // unless the selected text itself begins with a bullet/number marker
      if (!/^(?:[•●▪▫◦○‣▸▹–\-*]|\d+[.)])\s+/.test(target)) {
        const listMatch = rawParagraph
          .slice(i)
          .match(
            /^[ \t]*(?:[•●▪▫◦○‣▸▹\-–*]|\d+[.)]|(?:[a-z]|[ivxlcdm]+)[.)])\s+/i
          );
        if (listMatch) {
          i += listMatch[0].length;
          continue;
        }
        const oBulletMatch = rawParagraph
          .slice(i)
          .match(/^[ \t]*o\s+(?=[*`]*[\p{Lu}\d"'«(“¡¿])/u);
        if (oBulletMatch) {
          i += oBulletMatch[0].length;
          continue;
        }
      }
    }

    // Handle optional ⟪term⟫ or (⟪term⟫) annotations matching applyOriginalTermParens
    if (!showOriginalTerms) {
      if (atLineStart) {
        const leadingTerm = rawParagraph.slice(i).match(/^⟪[^⟫]*⟫[ \t]*/);
        if (leadingTerm) {
          i += leadingTerm[0].length;
          continue;
        }
      }
      const parenTermMatch = rawParagraph
        .slice(i)
        .match(/^[ \t]*\(\s*⟪[^⟫]*⟫\s*\)/);
      if (parenTermMatch) {
        i += parenTermMatch[0].length;
        continue;
      }
    }

    const termMatch = rawParagraph
      .slice(i)
      .match(/^[ \t]*(?:\(\s*⟪([^⟫]*)⟫\s*\)|⟪([^⟫]*)⟫)/);
    if (termMatch) {
      if (!showOriginalTerms) {
        i += termMatch[0].length;
        continue;
      }
      const cleanTerm = (termMatch[1] ?? termMatch[2] ?? '')
        .replace(/^\*+|\*+$/g, '')
        .trim();
      const rawStart = i;
      const rawEnd = i + termMatch[0].length - 1;
      if (cleanTerm) {
        const rendered = ` (${cleanTerm})`;
        for (let k = 0; k < rendered.length; k += 1) {
          visibleChars.push(rendered[k]);
          rawIndexMap.push(
            k === 0 ? rawStart : k === rendered.length - 1 ? rawEnd : rawStart
          );
        }
      }
      i += termMatch[0].length;
      continue;
    }

    if (rawParagraph.startsWith('***', i)) {
      i += 3;
      continue;
    }
    if (rawParagraph.startsWith('**', i) || rawParagraph.startsWith('__', i)) {
      i += 2;
      continue;
    }
    if (rawParagraph[i] === '*' || rawParagraph[i] === '_') {
      const prev = i > 0 ? rawParagraph[i - 1] : '';
      const next = i + 1 < rawParagraph.length ? rawParagraph[i + 1] : '';
      if (/\S/.test(next) || /\S/.test(prev)) {
        i += 1;
        continue;
      }
    }
    if (rawParagraph[i] === '`') {
      i += 1;
      continue;
    }

    visibleChars.push(rawParagraph[i]);
    rawIndexMap.push(i);
    i += 1;
  }

  const visibleText = visibleChars.join('');

  // Compute whitespace-collapsed text as well
  const compactChars: string[] = [];
  const compactToVisIdx: number[] = [];
  let lastWasSpace = false;
  for (let v = 0; v < visibleChars.length; v += 1) {
    const ch = visibleChars[v];
    if (/\s/.test(ch)) {
      if (compactChars.length > 0 && !lastWasSpace) {
        compactChars.push(' ');
        compactToVisIdx.push(v);
        lastWasSpace = true;
      }
    } else {
      compactChars.push(ch);
      compactToVisIdx.push(v);
      lastWasSpace = false;
    }
  }
  const compactVisible = compactChars.join('').trimEnd();

  const visIdx = findClosestIndex(visibleText, target, preferredVisibleOffset);
  if (visIdx !== -1) {
    const rawStart = rawIndexMap[visIdx];
    const rawEnd = rawIndexMap[visIdx + target.length - 1] + 1;
    return {
      rawStart,
      rawEnd,
      visibleText,
      compactVisible,
      compactTarget,
    };
  }

  const compactIdx = findClosestIndex(
    compactVisible,
    compactTarget,
    preferredVisibleOffset
  );
  if (compactIdx === -1) return null;

  const visStart = compactToVisIdx[compactIdx];
  const visEnd = compactToVisIdx[compactIdx + compactTarget.length - 1];
  const rawStart = rawIndexMap[visStart];
  const rawEnd = rawIndexMap[visEnd] + 1;

  return {
    rawStart,
    rawEnd,
    visibleText,
    compactVisible,
    compactTarget,
  };
}

function expandBalancedInlineMarkdownBounds(
  rawParagraph: string,
  rawStart: number,
  rawEnd: number,
  consumeEmptySymmetricWrappers: boolean
): { safeStart: number; safeEnd: number } {
  let safeStart = rawStart;
  let safeEnd = rawEnd;
  const insideReplaced = rawParagraph.slice(safeStart, safeEnd);

  // Avoid leaving an unclosed ** or * right before safeStart if its closing marker is consumed inside safeStart..safeEnd
  for (const marker of ['***', '**', '__', '*', '_'] as const) {
    const before = rawParagraph.slice(0, safeStart);
    if (before.endsWith(marker) && insideReplaced.includes(marker)) {
      const countInBefore = before.split(marker).length - 1;
      if (countInBefore % 2 === 1) {
        safeStart -= marker.length;
      }
    }
    const after = rawParagraph.slice(safeEnd);
    if (after.startsWith(marker) && insideReplaced.includes(marker)) {
      const countInBefore = rawParagraph.slice(0, safeStart).split(marker).length - 1;
      if (countInBefore % 2 === 0) {
        safeEnd += marker.length;
      }
    }
  }

  // For full deletion, also consume symmetric inline markdown wrappers that would otherwise be left empty (e.g. **word** -> ****)
  if (consumeEmptySymmetricWrappers) {
    let changed = true;
    while (changed) {
      changed = false;
      for (const marker of ['***', '**', '__', '*', '_', '`'] as const) {
        const before = rawParagraph.slice(0, safeStart);
        const after = rawParagraph.slice(safeEnd);
        if (before.endsWith(marker) && after.startsWith(marker)) {
          const beforeOuter = before.slice(0, before.length - marker.length);
          const countInOuter = beforeOuter.split(marker).length - 1;
          if (countInOuter % 2 === 0) {
            safeStart -= marker.length;
            safeEnd += marker.length;
            changed = true;
            break;
          }
        }
      }
    }
  }

  return { safeStart, safeEnd };
}

function hasVisibleParagraphContent(
  text: string,
  showOriginalTerms: boolean
): boolean {
  const lines = text.split('\n');
  for (const line of lines) {
    let cleaned = line
      .replace(/^#{1,6}\s*/, '')
      .replace(/^\s*(?:[•*\-]|\d+[.)])\s*/, '');
    if (!showOriginalTerms) {
      cleaned = cleaned
        .replace(/\(\s*⟪[^⟫]*⟫\s*\)/g, '')
        .replace(/⟪[^⟫]*⟫/g, '');
    } else {
      cleaned = cleaned.replace(/⟪([^⟫]*)⟫/g, '$1');
    }
    cleaned = cleaned.replace(/[*_`]+/g, '').trim();
    if (cleaned.length > 0) return true;
  }
  return false;
}

export function replaceSelectedTextInParagraph(
  rawParagraph: string,
  selectedPlain: string,
  replacement: string,
  options?: { showOriginalTerms?: boolean; preferredVisibleOffset?: number }
): string | null {
  const located = locateSelectedRawRange(rawParagraph, selectedPlain, options);
  if (!located) return null;

  const { safeStart, safeEnd } = expandBalancedInlineMarkdownBounds(
    rawParagraph,
    located.rawStart,
    located.rawEnd,
    false
  );
  return (
    rawParagraph.slice(0, safeStart) + replacement + rawParagraph.slice(safeEnd)
  );
}

export function removeSelectedTextFromParagraph(
  rawParagraph: string,
  selectedPlain: string,
  options?: { showOriginalTerms?: boolean; preferredVisibleOffset?: number }
): SelectionRemovalResult | null {
  const located = locateSelectedRawRange(rawParagraph, selectedPlain, options);
  if (!located) return null;

  const showOriginalTerms = Boolean(options?.showOriginalTerms);

  if (located.compactTarget === located.compactVisible) {
    return {
      scope: 'paragraph',
      removeEntireParagraph: true,
      updatedParagraph: '',
    };
  }

  const { safeStart, safeEnd: initialEnd } = expandBalancedInlineMarkdownBounds(
    rawParagraph,
    located.rawStart,
    located.rawEnd,
    true
  );
  let safeEnd = initialEnd;

  // When original terms are hidden, also remove any orphaned (⟪term⟫) directly attached to the deleted text
  if (!showOriginalTerms) {
    const trailingTerm = rawParagraph
      .slice(safeEnd)
      .match(/^[ \t]*\(\s*⟪[^⟫]*⟫\s*\)/);
    if (trailingTerm) {
      safeEnd += trailingTerm[0].length;
    }
  }

  const wholeRemainder =
    rawParagraph.slice(0, safeStart) + rawParagraph.slice(safeEnd);
  if (!hasVisibleParagraphContent(wholeRemainder, showOriginalTerms)) {
    return {
      scope: 'paragraph',
      removeEntireParagraph: true,
      updatedParagraph: '',
    };
  }

  // Check if the selection deletes one or more complete lines inside a multi-line paragraph
  if (rawParagraph.includes('\n')) {
    const lineStart = rawParagraph.lastIndexOf('\n', Math.max(0, safeStart - 1)) + 1;
    const nextNewline = rawParagraph.indexOf('\n', safeEnd);
    const lineEnd = nextNewline === -1 ? rawParagraph.length : nextNewline;

    const affectedLineRemainder =
      rawParagraph.slice(lineStart, safeStart) + rawParagraph.slice(safeEnd, lineEnd);

    if (!hasVisibleParagraphContent(affectedLineRemainder, showOriginalTerms)) {
      let withoutLine: string;
      if (lineEnd < rawParagraph.length) {
        // Delete affected line(s) plus their trailing newline so lines below shift up cleanly
        withoutLine =
          rawParagraph.slice(0, lineStart) + rawParagraph.slice(lineEnd + 1);
      } else if (lineStart > 0) {
        // Last line in paragraph: delete preceding newline plus the line
        withoutLine =
          rawParagraph.slice(0, lineStart - 1) + rawParagraph.slice(lineEnd);
      } else {
        withoutLine = '';
      }

      const normalized = withoutLine
        .replace(/\n{2,}/g, '\n')
        .replace(/^\n+|\n+$/g, '');

      if (!hasVisibleParagraphContent(normalized, showOriginalTerms)) {
        return {
          scope: 'paragraph',
          removeEntireParagraph: true,
          updatedParagraph: '',
        };
      }

      return {
        scope: 'line',
        removeEntireParagraph: false,
        updatedParagraph: normalized,
      };
    }
  }

  // Partial fragment deletion within a line: join cleanly without double spaces or dangling punctuation gaps
  let before = rawParagraph.slice(0, safeStart);
  let after = rawParagraph.slice(safeEnd);

  const beforeIsLineBoundary =
    before.length === 0 ||
    /\n$/.test(before) ||
    /(?:^|\n)(?:#{1,6}\s+|\s*(?:[•*\-]|\d+[.)])\s+)$/.test(before);
  const afterIsLineBoundary = after.length === 0 || /^\n/.test(after);

  if (beforeIsLineBoundary) {
    after = after.replace(/^[ \t]+/, '');
  } else if (afterIsLineBoundary) {
    before = before.replace(/[ \t]+$/, '');
  } else if (/[ \t]$/.test(before) && /^[ \t]/.test(after)) {
    after = after.replace(/^[ \t]+/, '');
  } else if (/[ \t]$/.test(before) && /^[,.;:!?)\]]/.test(after)) {
    before = before.replace(/[ \t]+$/, '');
  }

  // Drop any lines that became completely empty or marker-only after fragment deletion
  const cleanedLines = (before + after)
    .split('\n')
    .filter((line) => hasVisibleParagraphContent(line, showOriginalTerms));

  const updatedParagraph = cleanedLines.join('\n').trim();
  if (!hasVisibleParagraphContent(updatedParagraph, showOriginalTerms)) {
    return {
      scope: 'paragraph',
      removeEntireParagraph: true,
      updatedParagraph: '',
    };
  }

  return {
    scope: 'fragment',
    removeEntireParagraph: false,
    updatedParagraph,
  };
}

export function detectSelectionRemovalScope(
  rawParagraph: string,
  selectedPlain: string,
  options?: { showOriginalTerms?: boolean; preferredVisibleOffset?: number }
): SelectionRemovalScope | null {
  return (
    removeSelectedTextFromParagraph(rawParagraph, selectedPlain, options)?.scope ??
    null
  );
}

