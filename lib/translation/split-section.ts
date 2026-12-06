import { getRepository } from '@/lib/repositories';
import {
  countWordsInText,
  extractUnsplitRangeParagraphs,
} from '@/lib/translation/text-utils';
import type {
  DocumentAnalysis,
  DocumentRecord,
  DocumentSection,
  TranslationBlock,
} from '@/lib/types/domain';
import { generateId } from '@/lib/utils';

export function buildTocTextFromSections(sections: DocumentSection[]): string {
  return [...sections]
    .sort((a, b) => a.order - b.order)
    .map((sec, idx) => {
      const level = sec.level ?? 1;
      const indent = level > 1 ? '  '.repeat(level - 1) : '';
      return `${indent}${idx + 1}. (H${level}) ${sec.title}`;
    })
    .join('\n');
}

function normalizeSectionTitleKey(value: string | undefined): string {
  return (value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sectionsListSignature(sections: DocumentSection[]): string {
  return [...sections]
    .sort((a, b) => a.order - b.order)
    .map(
      (s) =>
        `${s.id}:${s.level ?? 1}:${s.title}:${s.startPage}-${s.endPage}:${s.paragraphStart ?? ''}-${s.paragraphEnd ?? ''}:${s.splitGroupId ?? ''}:${s.selectedForTranslation ? 1 : 0}`
    )
    .join('|');
}

export async function splitDraftSectionIntoParts(params: {
  document: DocumentRecord;
  analysis: DocumentAnalysis | null;
  sections: DocumentSection[];
  targetSection: DocumentSection;
  requestedParts: number;
}): Promise<{ createdCount: number; sections: DocumentSection[] }> {
  const { document: docRecord, analysis, sections, targetSection } = params;
  const requested = Math.max(2, Math.min(20, Math.floor(params.requestedParts)));

  const ordered = [...sections].sort((a, b) => a.order - b.order);
  const targetIdx = ordered.findIndex((s) => s.id === targetSection.id);
  if (targetIdx === -1) {
    throw new Error('No se encontró el capítulo a dividir.');
  }

  const unsplitItems = extractUnsplitRangeParagraphs(
    docRecord.pages,
    targetSection,
    ordered
  );

  const rangeStartOffset =
    targetSection.splitGroupId && typeof targetSection.paragraphStart === 'number'
      ? targetSection.paragraphStart
      : 0;
  const rangeEndOffset =
    targetSection.splitGroupId && typeof targetSection.paragraphEnd === 'number'
      ? targetSection.paragraphEnd
      : unsplitItems.length;

  const targetSlice = unsplitItems.slice(rangeStartOffset, rangeEndOffset);
  if (targetSlice.length < 2) {
    throw new Error(
      'Este capítulo tiene menos de 2 párrafos y no se puede dividir en más partes.'
    );
  }

  const actualParts = Math.min(requested, targetSlice.length);
  const totalWeight = targetSlice.reduce(
    (sum, item) => sum + Math.max(20, item.text.length),
    0
  );

  // Partition targetSlice into `actualParts` contiguous slices balanced by length
  const splitBoundaries: Array<{ startRel: number; endRel: number }> = [];
  let cursor = 0;
  let consumedWeight = 0;

  for (let partIdx = 0; partIdx < actualParts; partIdx += 1) {
    const remainingParts = actualParts - partIdx;
    if (remainingParts === 1) {
      splitBoundaries.push({ startRel: cursor, endRel: targetSlice.length });
      break;
    }

    const targetCumulative = (totalWeight * (partIdx + 1)) / actualParts;
    const maxEnd = targetSlice.length - (remainingParts - 1);
    let endRel = cursor + 1;
    consumedWeight += Math.max(20, targetSlice[cursor].text.length);

    while (endRel < maxEnd) {
      const nextWeight = Math.max(20, targetSlice[endRel].text.length);
      if (
        Math.abs(consumedWeight + nextWeight - targetCumulative) <=
        Math.abs(consumedWeight - targetCumulative)
      ) {
        consumedWeight += nextWeight;
        endRel += 1;
      } else {
        break;
      }
    }

    splitBoundaries.push({ startRel: cursor, endRel });
    cursor = endRel;
  }

  const cleanBaseTitle = targetSection.title
    .replace(/\s*\(Parte\s+\d+\)\s*$/i, '')
    .trim();
  const cleanTranslatedBase = targetSection.translatedTitle
    ?.replace(/\s*\(Parte\s+\d+\)\s*$/i, '')
    .trim();

  const groupId = targetSection.splitGroupId ?? generateId();
  const origStartPage =
    targetSection.splitOriginalStartPage ?? targetSection.startPage;
  const origEndPage =
    targetSection.splitOriginalEndPage ?? targetSection.endPage;

  const replacementSections: DocumentSection[] = splitBoundaries.map(
    (bound, idx) => {
      const sliceItems = targetSlice.slice(bound.startRel, bound.endRel);
      const partStartPage =
        sliceItems[0]?.pageNumber ?? targetSection.startPage;
      const partEndPage =
        sliceItems[sliceItems.length - 1]?.pageNumber ?? partStartPage;
      const sliceText = sliceItems.map((it) => it.text).join('\n\n');

      return {
        id: generateId(),
        documentId: docRecord.id,
        order: 0,
        title: `${cleanBaseTitle} (Parte ${idx + 1})`,
        translatedTitle: cleanTranslatedBase
          ? `${cleanTranslatedBase} (Parte ${idx + 1})`
          : undefined,
        sourceHeading: idx === 0 ? targetSection.sourceHeading : undefined,
        startPage: partStartPage,
        endPage: Math.max(partStartPage, partEndPage),
        level: targetSection.level ?? 1,
        type: targetSection.type,
        selectedForTranslation: targetSection.selectedForTranslation,
        isTranslated: false,
        wordCount: countWordsInText(sliceText),
        splitGroupId: groupId,
        splitOriginalStartPage: origStartPage,
        splitOriginalEndPage: origEndPage,
        paragraphStart: rangeStartOffset + bound.startRel,
        paragraphEnd: rangeStartOffset + bound.endRel,
      };
    }
  );

  const nextOrdered = [
    ...ordered.slice(0, targetIdx),
    ...replacementSections,
    ...ordered.slice(targetIdx + 1),
  ].map((sec, idx) => ({
    ...sec,
    order: idx + 1,
  }));

  const repo = getRepository();
  const resolvedAnalysis =
    analysis ?? (await repo.getAnalysisByDocument(docRecord.id));

  if (resolvedAnalysis) {
    // Stage changes in analysis.draftSections so Traducir only updates when the user clicks "Ir a Traducir por capítulos"
    await repo.saveAnalysis({
      ...resolvedAnalysis,
      draftSections: nextOrdered,
      tableOfContentsText: buildTocTextFromSections(nextOrdered),
    });
  } else {
    await repo.deleteSectionsByDocument(docRecord.id);
    await repo.saveSections(nextOrdered);
  }

  return { createdCount: replacementSections.length, sections: nextOrdered };
}

function matchDraftToCommittedSections(
  draftSections: DocumentSection[],
  committedSections: DocumentSection[]
): {
  mergedSections: DocumentSection[];
  preservedIds: Set<string>;
  removedTranslatedSections: DocumentSection[];
} {
  const orderedDraft = [...draftSections].sort((a, b) => a.order - b.order);
  const usedCommittedIds = new Set<string>();
  const preservedIds = new Set<string>();

  const isExactSameScope = (a: DocumentSection, b: DocumentSection) =>
    a.startPage === b.startPage &&
    a.endPage === b.endPage &&
    (a.paragraphStart ?? -1) === (b.paragraphStart ?? -1) &&
    (a.paragraphEnd ?? -1) === (b.paragraphEnd ?? -1) &&
    (a.splitGroupId ?? '') === (b.splitGroupId ?? '');

  const isSameUnsplitChapter = (a: DocumentSection, b: DocumentSection) => {
    if (a.splitGroupId || b.splitGroupId) return false;
    if (a.startPage !== b.startPage || a.endPage !== b.endPage) return false;
    const titleMatch =
      normalizeSectionTitleKey(a.title) !== '' &&
      normalizeSectionTitleKey(a.title) === normalizeSectionTitleKey(b.title);
    const headingMatch =
      normalizeSectionTitleKey(a.sourceHeading) !== '' &&
      normalizeSectionTitleKey(a.sourceHeading) ===
        normalizeSectionTitleKey(b.sourceHeading);
    return titleMatch || headingMatch;
  };

  const mergedSections: DocumentSection[] = orderedDraft.map((draft, idx) => {
    let matched = committedSections.find(
      (c) =>
        !usedCommittedIds.has(c.id) &&
        c.id === draft.id &&
        isExactSameScope(c, draft)
    );

    if (!matched) {
      matched = committedSections.find(
        (c) => !usedCommittedIds.has(c.id) && isSameUnsplitChapter(c, draft)
      );
    }

    if (matched) {
      usedCommittedIds.add(matched.id);
      preservedIds.add(matched.id);
      return {
        ...draft,
        id: matched.id,
        order: idx + 1,
        translatedTitle: draft.translatedTitle ?? matched.translatedTitle,
        isTranslated: matched.isTranslated,
      };
    }

    return {
      ...draft,
      order: idx + 1,
      isTranslated: false,
    };
  });

  const removedTranslatedSections = committedSections.filter(
    (c) => !preservedIds.has(c.id) && c.isTranslated
  );

  return { mergedSections, preservedIds, removedTranslatedSections };
}

export async function findAffectedTranslatedSectionsOnSync(params: {
  documentId: string;
  draftSections: DocumentSection[];
  committedSections: DocumentSection[];
}): Promise<DocumentSection[]> {
  const { documentId, draftSections, committedSections } = params;
  if (committedSections.length === 0) return [];

  const { preservedIds } = matchDraftToCommittedSections(
    draftSections,
    committedSections
  );

  const repo = getRepository();
  const existingBlocks = await repo.listTranslationBlocksByDocument(documentId);
  const sectionIdsWithBlocks = new Set(
    existingBlocks
      .filter((b) => b.status === 'completed')
      .map((b) => b.sectionId)
  );

  return committedSections.filter(
    (c) =>
      !preservedIds.has(c.id) &&
      (c.isTranslated || sectionIdsWithBlocks.has(c.id))
  );
}

export async function syncDraftIndexToTranslationSections(params: {
  document: DocumentRecord;
  analysis: DocumentAnalysis | null;
  draftSections: DocumentSection[];
  committedSections: DocumentSection[];
}): Promise<{ syncedSections: DocumentSection[]; keptBlockCount: number }> {
  const { document: docRecord, analysis, draftSections, committedSections } =
    params;

  const { mergedSections, preservedIds } = matchDraftToCommittedSections(
    draftSections,
    committedSections
  );

  const repo = getRepository();
  const existingBlocks: TranslationBlock[] =
    await repo.listTranslationBlocksByDocument(docRecord.id);

  let keptBlockCount = existingBlocks.length;

  if (existingBlocks.length > 0) {
    const hasDroppedBlocks = existingBlocks.some(
      (b) => !preservedIds.has(b.sectionId)
    );

    if (hasDroppedBlocks) {
      const keptBlocks = existingBlocks
        .filter((b) => preservedIds.has(b.sectionId))
        .sort((a, b) => a.blockIndex - b.blockIndex)
        .map((b, idx) => ({ ...b, blockIndex: idx }));

      keptBlockCount = keptBlocks.length;
      const jobs = await repo.listTranslationJobs(docRecord.id);
      const activeJob = jobs[0];

      await repo.deleteTranslationDataByDocument(docRecord.id);

      if (keptBlocks.length > 0 && activeJob) {
        const completedCount = keptBlocks.filter(
          (b) => b.status === 'completed'
        ).length;
        await repo.saveTranslationJob({
          ...activeJob,
          totalBlocks: keptBlocks.length,
          completedBlocks: completedCount,
          status: completedCount === keptBlocks.length ? 'completed' : 'idle',
          updatedAt: new Date().toISOString(),
        });
        await repo.saveTranslationBlocks(keptBlocks);
      } else {
        await repo.saveDocument({
          ...docRecord,
          status: mergedSections.length > 0 ? 'analyzed' : 'uploaded',
          updatedAt: new Date().toISOString(),
        });
      }
    }
  }

  await repo.deleteSectionsByDocument(docRecord.id);
  await repo.saveSections(mergedSections);

  const resolvedAnalysis =
    analysis ?? (await repo.getAnalysisByDocument(docRecord.id));
  if (resolvedAnalysis) {
    await repo.saveAnalysis({
      ...resolvedAnalysis,
      draftSections: mergedSections,
      tableOfContentsText: buildTocTextFromSections(mergedSections),
    });
  }

  return { syncedSections: mergedSections, keptBlockCount };
}
