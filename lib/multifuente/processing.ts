import { readDocumentFile } from '@/lib/documents/file-reader';
import { cleanStoredDocumentPages } from '@/lib/documents/page-cleaner';
import { countWords } from '@/lib/guion-yt/processing';
import type {
  MultifuenteChapterDraft,
  MultifuenteImagePrompt,
  MultifuenteIndexNode,
  MultifuenteProject,
  MultifuenteSource,
} from '@/lib/multifuente/types';
import { generateId } from '@/lib/utils';

export function resequenceSources(sources: MultifuenteSource[]): MultifuenteSource[] {
  return sources.map((src, idx) => ({
    ...src,
    order: idx + 1,
    code: `F${idx + 1}`,
  }));
}

export function buildFullTextFromPages(pages: Array<{ pageNumber: number; text: string }>): string {
  return pages
    .map((p) => p.text.trim())
    .filter(Boolean)
    .join('\n\n')
    .trim();
}

export async function readSourceUploadFile(file: File): Promise<MultifuenteSource> {
  const parsed = await readDocumentFile(file);
  const cleanedPages = cleanStoredDocumentPages(parsed.pages);
  const fullText = buildFullTextFromPages(cleanedPages);
  if (!fullText) {
    throw new Error(`El archivo "${file.name}" no contiene texto legible.`);
  }
  return {
    id: generateId(),
    code: 'F1',
    order: 1,
    title: parsed.title,
    fileName: parsed.fileName,
    fileType: parsed.fileType.toUpperCase(),
    originKind: 'upload',
    pageCount: parsed.pageCount,
    wordCount: countWords(fullText),
    charCount: fullText.length,
    cleanedPages,
    fullText,
  };
}

export async function readOutlineFileAsText(file: File): Promise<string> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.markdown')) {
    const text = (await file.text()).replace(/\r\n/g, '\n').trim();
    if (!text) throw new Error('El archivo de índice está vacío.');
    return text;
  }
  const parsed = await readDocumentFile(file);
  const cleanedPages = cleanStoredDocumentPages(parsed.pages);
  const text = buildFullTextFromPages(cleanedPages);
  if (!text) throw new Error('No se encontró texto legible en el archivo de índice.');
  return text;
}

/**
 * Convierte un índice escrito o subido por el usuario (TXT/MD/PDF/DOCX)
 * en nodos jerárquicos H1 / H2 / H3 respetando exactamente sus títulos y orden.
 */
export function parseUserOutlineToNodes(
  rawOutline: string,
  availableSourceCodes: string[]
): MultifuenteIndexNode[] {
  const lines = rawOutline
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => ({
      indent: line.match(/^\s*/)?.[0].length ?? 0,
      text: line.trim(),
    }))
    .filter((entry) => entry.text.length > 0);

  const nodes: MultifuenteIndexNode[] = [];
  const defaultSources = availableSourceCodes.slice(0, 3);

  for (const entry of lines) {
    let level: 1 | 2 | 3 = 1;
    let cleanTitle = entry.text;

    if (/^###\s+/.test(cleanTitle)) {
      level = 3;
      cleanTitle = cleanTitle.replace(/^###+\s+/, '').trim();
    } else if (/^##\s+/.test(cleanTitle)) {
      level = 2;
      cleanTitle = cleanTitle.replace(/^##\s+/, '').trim();
    } else if (/^#\s+/.test(cleanTitle)) {
      level = 1;
      cleanTitle = cleanTitle.replace(/^#\s+/, '').trim();
    } else if (/^\d+\.\d+\.\d+\b/.test(cleanTitle)) {
      level = 3;
    } else if (/^\d+\.\d+\b/.test(cleanTitle)) {
      level = 2;
    } else if (/^(?:cap[ií]tulo|chapter|parte|part|m[oó]dulo|secci[oó]n)\b/i.test(cleanTitle)) {
      level = 1;
    } else if (/^[-*•]\s+/.test(cleanTitle)) {
      cleanTitle = cleanTitle.replace(/^[-*•]\s+/, '').trim();
      level = entry.indent >= 4 ? 3 : 2;
    } else if (entry.indent >= 4) {
      level = 3;
    } else if (entry.indent >= 2) {
      level = 2;
    } else if (/^\d+[.)]\s+/.test(cleanTitle)) {
      level = 1;
    }

    cleanTitle = cleanTitle
      .replace(/^\*{1,3}(.+?)\*{1,3}$/, '$1')
      .replace(/\s+\.{2,}\s*\d+$/, '')
      .trim();

    if (!cleanTitle || /^(?:[ií]ndice|tabla de contenidos|table of contents)$/i.test(cleanTitle)) {
      continue;
    }

    if (nodes.length === 0) {
      level = 1;
    }

    nodes.push({
      id: generateId(),
      order: nodes.length + 1,
      level,
      title: cleanTitle,
      editorialGoal: '',
      sourceCodes: [...defaultSources],
    });
  }

  return nodes;
}

export interface ChapterGroupSpec {
  chapterNode: MultifuenteIndexNode;
  children: MultifuenteIndexNode[];
  sourceCodes: string[];
  syncSignature: string;
}

export function groupIndexNodesIntoChapters(
  nodes: MultifuenteIndexNode[],
  allSourceCodes: string[]
): ChapterGroupSpec[] {
  const ordered = [...nodes].sort((a, b) => a.order - b.order);
  const groups: ChapterGroupSpec[] = [];
  let current: { chapterNode: MultifuenteIndexNode; children: MultifuenteIndexNode[] } | null = null;

  for (const node of ordered) {
    if (node.level === 1 || !current) {
      const normalizedTop: MultifuenteIndexNode =
        node.level === 1 ? node : { ...node, level: 1 };
      current = { chapterNode: normalizedTop, children: [] };
      groups.push({
        chapterNode: current.chapterNode,
        children: current.children,
        sourceCodes: [],
        syncSignature: '',
      });
    } else {
      current.children.push(node);
    }
  }

  return groups.map((g) => {
    const codeSet = new Set<string>(g.chapterNode.sourceCodes);
    for (const child of g.children) {
      for (const code of child.sourceCodes) codeSet.add(code);
    }
    const resolvedCodes =
      codeSet.size > 0
        ? Array.from(codeSet).filter((c) => allSourceCodes.includes(c))
        : allSourceCodes;
    const finalCodes = resolvedCodes.length > 0 ? resolvedCodes : allSourceCodes;

    const sigParts = [
      g.chapterNode.title.trim(),
      g.chapterNode.editorialGoal.trim(),
      finalCodes.join(','),
      ...g.children.map((c) => `${c.level}:${c.title.trim()}:${c.editorialGoal.trim()}:${c.sourceCodes.join(',')}`),
    ];

    return {
      ...g,
      sourceCodes: finalCodes,
      syncSignature: sigParts.join('||'),
    };
  });
}

/**
 * Sincroniza el Índice Maestro aprobado con los capítulos de redacción
 * conservando intactos los capítulos ya redactados que no cambiaron.
 */
export function syncMasterIndexToChapters(
  project: MultifuenteProject
): {
  chapters: MultifuenteChapterDraft[];
  preservedCount: number;
  updatedCount: number;
  addedCount: number;
} {
  const sourceCodes = project.sources.map((s) => s.code);
  const groups = groupIndexNodesIntoChapters(project.indexNodes, sourceCodes);
  const existingByNodeId = new Map(project.chapters.map((c) => [c.chapterNodeId, c]));
  const existingByTitle = new Map(
    project.chapters.map((c) => [c.title.trim().toLowerCase(), c])
  );

  let preservedCount = 0;
  let updatedCount = 0;
  let addedCount = 0;

  const nextChapters: MultifuenteChapterDraft[] = groups.map((group, idx) => {
    const prev =
      existingByNodeId.get(group.chapterNode.id) ??
      existingByTitle.get(group.chapterNode.title.trim().toLowerCase());

    if (prev) {
      const hasContent = Boolean(prev.markdownBody.trim() || prev.polishedMarkdownBody.trim());
      const changed = prev.syncSignature !== group.syncSignature;
      if (hasContent && !changed) {
        preservedCount += 1;
      } else if (hasContent && changed) {
        updatedCount += 1;
      }
      return {
        ...prev,
        chapterNodeId: group.chapterNode.id,
        order: idx + 1,
        title: group.chapterNode.title,
        editorialGoal: group.chapterNode.editorialGoal,
        sourceCodes: group.sourceCodes,
        syncSignature: group.syncSignature,
        status:
          hasContent && changed
            ? 'needs_update'
            : prev.status,
      };
    }

    addedCount += 1;
    return {
      chapterNodeId: group.chapterNode.id,
      order: idx + 1,
      title: group.chapterNode.title,
      editorialGoal: group.chapterNode.editorialGoal,
      sourceCodes: group.sourceCodes,
      syncSignature: group.syncSignature,
      status: 'pending',
      allowAiEnrichment: project.globalAllowAiEnrichment,
      markdownBody: '',
      polishedMarkdownBody: '',
      polishNotes: '',
      imagePrompts: [],
      wordCount: 0,
      charCount: 0,
      tokensUsed: 0,
    };
  });

  return { chapters: nextChapters, preservedCount, updatedCount, addedCount };
}

export function buildSourcesContextForChapter(
  sources: MultifuenteSource[],
  assignedCodes: string[],
  keywordsSource: string,
  maxTotalChars = 36000
): string {
  const chosen = sources.filter((s) => assignedCodes.includes(s.code));
  const pool = chosen.length > 0 ? chosen : sources;
  if (pool.length === 0) return '';

  const stopWords = new Set([
    'para',
    'como',
    'sobre',
    'entre',
    'desde',
    'hasta',
    'donde',
    'cuando',
    'capitulo',
    'capítulo',
    'parte',
    'guia',
    'guía',
    'paso',
    'sistema',
    'metodo',
    'método',
  ]);

  const keywords = keywordsSource
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !stopWords.has(w));

  const perSourceBudget = Math.max(4500, Math.floor(maxTotalChars / pool.length));

  return pool
    .map((src) => {
      const text = src.fullText;
      if (text.length <= perSourceBudget) {
        return `=== FUENTE ${src.code}: ${src.title} (${src.pageCount} págs.) ===\n${text}`;
      }

      const paragraphs = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
      const scored = paragraphs.map((para, idx) => {
        const norm = para
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        let score = idx < 3 ? 2 : 0;
        for (const kw of keywords) {
          if (norm.includes(kw)) score += 3;
        }
        return { idx, para, score };
      });

      const pickedIndices = new Set<number>();
      let usedChars = 0;

      // Include opening context + highest-scoring paragraphs in original order
      const byScore = [...scored].sort((a, b) => b.score - a.score || a.idx - b.idx);
      for (const item of byScore) {
        if (usedChars + item.para.length + 2 > perSourceBudget) continue;
        pickedIndices.add(item.idx);
        usedChars += item.para.length + 2;
      }

      const orderedExcerpt = Array.from(pickedIndices)
        .sort((a, b) => a - b)
        .map((idx) => paragraphs[idx])
        .join('\n\n');

      const summaryHeader = src.analysis?.executiveSummary
        ? `[Resumen fuente: ${src.analysis.executiveSummary}]\n\n`
        : '';

      return `=== FUENTE ${src.code}: ${src.title} (extracto curado de ${src.pageCount} págs.) ===\n${summaryHeader}${orderedExcerpt}`;
    })
    .join('\n\n');
}

export function getNextImageNumberForChapter(
  chapters: MultifuenteChapterDraft[],
  targetChapterNodeId: string
): number {
  let maxMarker = 0;
  for (const ch of chapters) {
    if (ch.chapterNodeId === targetChapterNodeId) continue;
    for (const img of ch.imagePrompts) {
      if (img.markerNumber > maxMarker) maxMarker = img.markerNumber;
    }
    const text = ch.polishedMarkdownBody || ch.markdownBody;
    const matches = text.matchAll(/\[Imagen\s+(\d+)\]/gi);
    for (const m of matches) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxMarker) maxMarker = n;
    }
  }
  return maxMarker + 1;
}

export function splitChapterAndImageBank(
  rawText: string,
  fallbackNextNumber: number
): {
  markdownBody: string;
  imagePrompts: MultifuenteImagePrompt[];
} {
  const cleaned = rawText.replace(/\r\n/g, '\n').trim();
  const separatorRe = /^={3,}\s*BANCO\s+DE\s+IM[ÁA]GENES\s*={3,}$/im;
  const match = separatorRe.exec(cleaned);

  if (!match) {
    return {
      markdownBody: cleaned,
      imagePrompts: [],
    };
  }

  const body = cleaned.slice(0, match.index).trim();
  const rawBank = cleaned.slice(match.index + match[0].length).trim();

  const jsonCandidate = rawBank
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  let imagePrompts: MultifuenteImagePrompt[] = [];
  const arrStart = jsonCandidate.indexOf('[');
  const arrEnd = jsonCandidate.lastIndexOf(']');
  if (arrStart >= 0 && arrEnd > arrStart) {
    try {
      const parsed = JSON.parse(jsonCandidate.slice(arrStart, arrEnd + 1)) as Array<{
        markerNumber?: number;
        anchorHeading?: string;
        visualConcept?: string;
        imagePrompt?: string;
      }>;
      if (Array.isArray(parsed)) {
        imagePrompts = parsed
          .filter((item) => item && typeof item.imagePrompt === 'string' && item.imagePrompt.trim())
          .map((item, idx) => ({
            id: generateId(),
            markerNumber:
              typeof item.markerNumber === 'number' && Number.isFinite(item.markerNumber)
                ? item.markerNumber
                : fallbackNextNumber + idx,
            anchorHeading: item.anchorHeading?.trim() || 'Dentro del capítulo',
            visualConcept: item.visualConcept?.trim() || 'Ilustración de apoyo editorial',
            imagePrompt: item.imagePrompt?.trim() || '',
          }));
      }
    } catch {
      imagePrompts = [];
    }
  }

  return { markdownBody: body, imagePrompts };
}

export function splitPolishAndNotes(rawText: string): {
  polishedMarkdownBody: string;
  polishNotes: string;
} {
  const cleaned = rawText.replace(/\r\n/g, '\n').trim();
  const sepRe = /^={3,}\s*NOTAS\s+EDITORIALES\s*={3,}$/im;
  const match = sepRe.exec(cleaned);
  if (!match) {
    return { polishedMarkdownBody: cleaned, polishNotes: '' };
  }
  return {
    polishedMarkdownBody: cleaned.slice(0, match.index).trim(),
    polishNotes: cleaned.slice(match.index + match[0].length).trim(),
  };
}

export function getEffectiveChapterMarkdown(ch: MultifuenteChapterDraft): string {
  return (ch.polishedMarkdownBody || ch.markdownBody || '').trim();
}

export function buildUnifiedBookMarkdown(project: MultifuenteProject): string {
  const parts: string[] = [];
  if (project.title.trim()) {
    parts.push(`# ${project.title.trim()}`);
  }
  if (project.subtitle.trim()) {
    parts.push(`*${project.subtitle.trim()}*`);
  }

  const orderedNodes = [...project.indexNodes].sort((a, b) => a.order - b.order);
  if (orderedNodes.length > 0) {
    const tocLines = ['## Tabla de contenidos', ''];
    for (const node of orderedNodes) {
      const indent = node.level === 1 ? '' : node.level === 2 ? '  ' : '    ';
      tocLines.push(`${indent}- ${node.title}`);
    }
    parts.push(tocLines.join('\n'));
  }

  const orderedChapters = [...project.chapters].sort((a, b) => a.order - b.order);
  for (const ch of orderedChapters) {
    const md = getEffectiveChapterMarkdown(ch);
    if (!md) continue;
    const hasTopH1 = /^#\s+/m.test(md.split('\n')[0] ?? '');
    parts.push(hasTopH1 ? md : `# ${ch.title}\n\n${md}`);
  }

  return parts.join('\n\n---\n\n').trim();
}

export function buildUnifiedVisualBankText(project: MultifuenteProject): string {
  const lines: string[] = [
    `BANCO DE PROMPTS VISUALES — ${project.title || 'Proyecto multifuente'}`,
    '',
  ];

  if (project.coverPrompt) {
    lines.push('==================================================');
    lines.push('PORTADA DEL LIBRO');
    lines.push('==================================================');
    lines.push(`Prompt principal:\n${project.coverPrompt.primaryPrompt}`);
    if (project.coverPrompt.alternativePrompt) {
      lines.push(`\nVariante alternativa:\n${project.coverPrompt.alternativePrompt}`);
    }
    if (project.coverPrompt.paletteSuggestion) {
      lines.push(`\nPaleta sugerida: ${project.coverPrompt.paletteSuggestion}`);
    }
    if (project.coverPrompt.typographyLayoutNote) {
      lines.push(`Tipografía y composición: ${project.coverPrompt.typographyLayoutNote}`);
    }
    lines.push('');
  }

  const orderedChapters = [...project.chapters].sort((a, b) => a.order - b.order);
  for (const ch of orderedChapters) {
    if (ch.imagePrompts.length === 0) continue;
    lines.push('--------------------------------------------------');
    lines.push(`CAPÍTULO ${ch.order}: ${ch.title}`);
    lines.push('--------------------------------------------------');
    for (const img of ch.imagePrompts) {
      lines.push(`[Imagen ${img.markerNumber}] (${img.anchorHeading})`);
      lines.push(`Concepto: ${img.visualConcept}`);
      lines.push(`Prompt:\n${img.imagePrompt}`);
      lines.push('');
    }
  }

  return lines.join('\n').trim();
}
