import type {
  AIModelRate,
  DocumentPage,
  DocumentSection,
  GlossaryTerm,
  InconsistentGlossaryTerm,
} from '@/lib/types/domain';

export function splitIntoParagraphs(text: string): string[] {
  return text
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.replace(/[ \t]+\n/g, '\n').trim())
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
  return paragraph
    .replace(/<\/?[a-zA-Z][^>]*>/g, '')
    .replace(/^\s*```[a-zA-Z]*\s*\n?/gm, '')
    .replace(/\n?\s*```\s*$/gm, '')
    .trim();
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

export function getFullSectionText(
  pages: DocumentPage[],
  section: DocumentSection
): string {
  return pages
    .filter((p) => p.pageNumber >= section.startPage && p.pageNumber <= section.endPage)
    .map((p) => p.text)
    .join('\n\n')
    .trim();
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

export function findMatchingGlossaryTermsForText(
  text: string,
  terms: GlossaryTerm[]
): GlossaryTerm[] {
  const lower = text.toLowerCase();
  return terms.filter((t) => {
    const src = t.sourceTerm.trim().toLowerCase();
    return src.length > 0 && lower.includes(src);
  });
}

export function findInconsistentGlossaryTerms(
  sourceParagraphs: string[],
  translatedParagraphs: string[],
  terms: GlossaryTerm[]
): InconsistentGlossaryTerm[] {
  if (terms.length === 0) return [];
  const sourceFull = sourceParagraphs.join('\n').toLowerCase();
  const translatedFull = translatedParagraphs.join('\n').toLowerCase();
  const missing: InconsistentGlossaryTerm[] = [];

  for (const term of terms) {
    const src = term.sourceTerm.trim();
    const tgt = term.targetTerm.trim();
    if (!src || !tgt) continue;
    if (sourceFull.includes(src.toLowerCase()) && !translatedFull.includes(tgt.toLowerCase())) {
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
  const selected = params.sections.filter((s) => s.selectedForTranslation);
  let totalChars = 0;
  let estimatedBlocks = 0;

  for (const sec of selected) {
    const text = getFullSectionText(params.pages, sec);
    totalChars += text.length;
    const paragraphs = splitIntoParagraphs(text);
    const blocks = groupParagraphsIntoBlocks(paragraphs, 3500);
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
