import {
  MAX_TRANSCRIPT_FILE_BYTES,
  PERSUADER_MAX_WORD_RATIO,
  PERSUADER_MIN_WORD_RATIO,
} from '@/lib/guion-yt/config';
import type {
  InterventionLevel,
  PersuaderValidationReport,
  PreserveStructureMode,
  RefinementIntensity,
  SubrayadoMode,
  TimestampsMode,
} from '@/lib/guion-yt/types';

export interface LoadedTranscriptFile {
  title: string;
  fileName: string;
  fileType: 'txt' | 'md' | 'srt' | 'pdf';
  text: string;
  wordCount: number;
  charCount: number;
  hasTimestamps: boolean;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function countChars(text: string): number {
  return text.length;
}

export function detectTimestamps(text: string): boolean {
  if (!text) return false;
  return (
    /\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}/.test(text) ||
    /(?:^|[\s\[(])\d{1,2}:\d{2}(?::\d{2})?(?:[\])\s,:]|$)/m.test(text)
  );
}

function fileTitleWithoutExtension(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').trim() || fileName;
}

async function extractPdfTextCleanly(file: File): Promise<string> {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;

  const pageTexts: string[] = [];
  let totalChars = 0;

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();

    interface PositionedItem {
      str: string;
      x: number;
      y: number;
      fontSize: number;
      hasEOL: boolean;
    }

    const items: PositionedItem[] = [];
    for (const rawItem of textContent.items) {
      if (!('str' in rawItem)) continue;
      const str = rawItem.str;
      if (!str && !rawItem.hasEOL) continue;
      const transform = rawItem.transform ?? [1, 0, 0, 12, 0, 0];
      const fontSize = Math.round(
        Math.hypot(transform[0], transform[1]) || transform[3] || 12
      );
      items.push({
        str,
        x: transform[4] ?? 0,
        y: transform[5] ?? 0,
        fontSize,
        hasEOL: Boolean(rawItem.hasEOL),
      });
    }

    const lines: Array<{ y: number; text: string; fontSize: number }> = [];
    let currentLine: PositionedItem[] = [];

    const flushLine = () => {
      if (currentLine.length === 0) return;
      currentLine.sort((a, b) => a.x - b.x);
      let lineText = '';
      let prevEndX = -Infinity;
      for (const item of currentLine) {
        if (
          lineText &&
          item.x - prevEndX > item.fontSize * 0.25 &&
          !lineText.endsWith(' ') &&
          !item.str.startsWith(' ')
        ) {
          lineText += ' ';
        }
        lineText += item.str;
        prevEndX = item.x + item.str.length * item.fontSize * 0.45;
      }
      const trimmed = lineText.replace(/\s+/g, ' ').trim();
      if (trimmed) {
        const avgSize = Math.round(
          currentLine.reduce((acc, it) => acc + it.fontSize, 0) /
            currentLine.length
        );
        lines.push({ y: currentLine[0].y, text: trimmed, fontSize: avgSize });
      }
      currentLine = [];
    };

    for (const item of items) {
      if (currentLine.length === 0) {
        currentLine.push(item);
      } else {
        const refY = currentLine[0].y;
        const tol = Math.max(3, item.fontSize * 0.45);
        if (Math.abs(item.y - refY) <= tol) {
          currentLine.push(item);
        } else {
          flushLine();
          currentLine.push(item);
        }
      }
      if (item.hasEOL) flushLine();
    }
    flushLine();

    const paragraphs: string[] = [];
    let currentPara: string[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (i > 0) {
        const prev = lines[i - 1];
        const gap = Math.abs(prev.y - line.y);
        if (
          gap > Math.max(prev.fontSize, line.fontSize) * 1.55 &&
          currentPara.length > 0
        ) {
          paragraphs.push(currentPara.join(' '));
          currentPara = [];
        }
      }
      currentPara.push(line.text);
    }
    if (currentPara.length > 0) {
      paragraphs.push(currentPara.join(' '));
    }

    const pageBody = paragraphs.join('\n\n').trim();
    if (pageBody) {
      totalChars += pageBody.length;
      pageTexts.push(pageBody);
    }
  }

  if (totalChars < 20) {
    throw new Error(
      'Este PDF no contiene texto seleccionable (podría estar escaneado). Extrae el texto con OCR antes de cargarlo.'
    );
  }

  return pageTexts.join('\n\n').trim();
}

export async function readTranscriptUploadFile(
  file: File
): Promise<LoadedTranscriptFile> {
  if (file.size > MAX_TRANSCRIPT_FILE_BYTES) {
    throw new Error(
      `El archivo "${file.name}" supera el límite máximo de 15 MB.`
    );
  }

  const lower = file.name.toLowerCase();
  let fileType: LoadedTranscriptFile['fileType'] | null = null;

  if (lower.endsWith('.txt')) fileType = 'txt';
  else if (lower.endsWith('.md') || lower.endsWith('.markdown')) fileType = 'md';
  else if (lower.endsWith('.srt')) fileType = 'srt';
  else if (lower.endsWith('.pdf')) fileType = 'pdf';

  if (!fileType) {
    throw new Error(
      'Formato no compatible. Sube un archivo TXT (.txt), Markdown (.md), subtítulos (.srt) o PDF (.pdf).'
    );
  }

  let text = '';
  if (fileType === 'pdf') {
    text = await extractPdfTextCleanly(file);
  } else {
    const raw = await file.text();
    text = raw.replace(/\r\n/g, '\n').trim();
    if (!text) {
      throw new Error(`El archivo "${file.name}" está vacío.`);
    }
  }

  return {
    title: fileTitleWithoutExtension(file.name),
    fileName: file.name,
    fileType,
    text,
    wordCount: countWords(text),
    charCount: countChars(text),
    hasTimestamps: detectTimestamps(text),
  };
}

function splitSingleLongSegment(
  segment: string,
  maxWords: number,
  maxChars: number
): string[] {
  // Split at sentence endings or timestamp lines, never mid-sentence when possible
  const units = segment
    .split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÑ0-9(\["'¿¡])|\n(?=\[?\d{1,2}:\d{2})/g)
    .map((u) => u.trim())
    .filter(Boolean);

  if (units.length <= 1) {
    // Fallback by lines or words
    const words = segment.split(/\s+/).filter(Boolean);
    const chunks: string[] = [];
    let current: string[] = [];
    let currentChars = 0;

    for (const w of words) {
      if (
        current.length > 0 &&
        (current.length + 1 > maxWords || currentChars + w.length + 1 > maxChars)
      ) {
        chunks.push(current.join(' '));
        current = [w];
        currentChars = w.length;
      } else {
        current.push(w);
        currentChars += w.length + 1;
      }
    }
    if (current.length > 0) chunks.push(current.join(' '));
    return chunks;
  }

  const out: string[] = [];
  let buf: string[] = [];
  let bufWords = 0;
  let bufChars = 0;

  for (const unit of units) {
    const w = countWords(unit);
    const c = unit.length;
    if (buf.length > 0 && (bufWords + w > maxWords || bufChars + c + 1 > maxChars)) {
      out.push(buf.join(' '));
      buf = [unit];
      bufWords = w;
      bufChars = c;
    } else {
      buf.push(unit);
      bufWords += w;
      bufChars += c + 1;
    }
  }
  if (buf.length > 0) out.push(buf.join(' '));
  return out;
}

export function splitTranscriptIntoNaturalBlocks(
  text: string,
  safeMaxWords: number,
  safeMaxChars: number
): string[] {
  const clean = text.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];

  if (countWords(clean) <= safeMaxWords && clean.length <= safeMaxChars) {
    return [clean];
  }

  const isSrt = /\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}/.test(
    clean
  );

  // For SRT files, keep complete cues intact; otherwise split by blank lines or headings
  let atomicUnits: string[];
  if (isSrt) {
    atomicUnits = clean
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean);
  } else {
    const paragraphs = clean
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);

    if (paragraphs.length > 1) {
      atomicUnits = paragraphs;
    } else {
      const lines = clean
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      atomicUnits = lines.length > 1 ? lines : [clean];
    }
  }

  const expandedUnits: string[] = [];
  for (const unit of atomicUnits) {
    if (countWords(unit) > safeMaxWords || unit.length > safeMaxChars) {
      expandedUnits.push(
        ...splitSingleLongSegment(unit, safeMaxWords, safeMaxChars)
      );
    } else {
      expandedUnits.push(unit);
    }
  }

  const blocks: string[] = [];
  let currentParts: string[] = [];
  let currentWords = 0;
  let currentChars = 0;

  for (const part of expandedUnits) {
    const w = countWords(part);
    const c = part.length;
    const sepCost = currentParts.length > 0 ? 2 : 0;

    if (
      currentParts.length > 0 &&
      (currentWords + w > safeMaxWords || currentChars + c + sepCost > safeMaxChars)
    ) {
      blocks.push(currentParts.join('\n\n'));
      currentParts = [part];
      currentWords = w;
      currentChars = c;
    } else {
      currentParts.push(part);
      currentWords += w;
      currentChars += c + sepCost;
    }
  }

  if (currentParts.length > 0) {
    blocks.push(currentParts.join('\n\n'));
  }

  return blocks;
}

export function buildFormatterUserMessage(params: {
  title?: string;
  interventionLevel: InterventionLevel;
  timestampsMode: TimestampsMode;
  transcript: string;
  blockIndex?: number;
  totalBlocks?: number;
}): string {
  const lines: string[] = [];
  const trimmedTitle = params.title?.trim();
  const total = params.totalBlocks ?? 1;
  const idx = params.blockIndex ?? 0;

  if (trimmedTitle && idx === 0) {
    lines.push(`Título: ${trimmedTitle}`);
  }
  lines.push(`Nivel de intervención: ${params.interventionLevel}`);
  lines.push(`Timestamps: ${params.timestampsMode}`);

  if (total > 1 && idx > 0) {
    lines.push(
      `Nota de bloque: Este es el bloque ${idx + 1} de ${total} de la misma transcripción. Continúa formateando sin repetir el título del documento ni el índice.`
    );
  }

  lines.push('');
  lines.push('<TRANSCRIPCIÓN>');
  lines.push(params.transcript);
  lines.push('</TRANSCRIPCIÓN>');

  return lines.join('\n');
}

export function buildRefinerUserMessage(params: {
  intensity: RefinementIntensity;
  preserveStructure: PreserveStructureMode;
  targetLanguage: string;
  documentText: string;
  blockIndex?: number;
  totalBlocks?: number;
}): string {
  const lines: string[] = [];
  const total = params.totalBlocks ?? 1;
  const idx = params.blockIndex ?? 0;

  lines.push(`Intensidad: ${params.intensity}`);
  // Regla explícita: cuando es Automático se OMITE esta línea para que Prompt 2.1 decida
  if (params.preserveStructure === 'si') {
    lines.push('Conservar cantidad de párrafos y oraciones: sí');
  } else if (params.preserveStructure === 'no') {
    lines.push('Conservar cantidad de párrafos y oraciones: no');
  }
  lines.push(`Idioma de destino: ${params.targetLanguage}`);

  if (total > 1 && idx > 0) {
    lines.push(
      `Nota de bloque: Este es el bloque ${idx + 1} de ${total} del mismo documento. Continúa refinando con fluidez sin repetir el título principal ni el índice.`
    );
  }

  lines.push('');
  lines.push('<DOCUMENTO>');
  lines.push(params.documentText);
  lines.push('</DOCUMENTO>');

  return lines.join('\n');
}

export function buildPersuaderUserMessage(params: {
  subrayado: SubrayadoMode;
  text: string;
  blockIndex?: number;
  totalBlocks?: number;
}): string {
  const lines: string[] = [];
  const total = params.totalBlocks ?? 1;
  const idx = params.blockIndex ?? 0;

  lines.push(`Subrayado: ${params.subrayado === 'si' ? 'sí' : 'no'}`);
  if (total > 1 && idx > 0) {
    lines.push(
      `Nota de bloque: Este es el bloque ${idx + 1} de ${total} del mismo texto. Continúa editando línea por línea sin repetir el título ni el índice.`
    );
  }
  lines.push('');
  lines.push('<TEXTO>');
  lines.push(params.text);
  lines.push('</TEXTO>');

  return lines.join('\n');
}

export function splitOnDocumentEnd(rawResponse: string): {
  documentBody: string;
  note: string;
  foundSeparator: boolean;
} {
  const regex = /^[ \t]*===\s*FIN DEL DOCUMENTO\s*===[ \t]*$/im;
  const match = regex.exec(rawResponse);
  if (!match || match.index === undefined) {
    return {
      documentBody: rawResponse.trim(),
      note: '',
      foundSeparator: false,
    };
  }

  const before = rawResponse.slice(0, match.index).trim();
  const after = rawResponse.slice(match.index + match[0].length).trim();

  return {
    documentBody: before,
    note: after,
    foundSeparator: true,
  };
}

export function splitOnObservations(rawResponse: string): {
  body: string;
  observations: string;
  foundSeparator: boolean;
} {
  const regex = /^[ \t]*===\s*OBSERVACIONES\s*===[ \t]*$/im;
  const match = regex.exec(rawResponse);
  if (!match || match.index === undefined) {
    return {
      body: rawResponse.trim(),
      observations: '',
      foundSeparator: false,
    };
  }

  const before = rawResponse.slice(0, match.index).trim();
  const after = rawResponse.slice(match.index + match[0].length).trim();

  return {
    body: before,
    observations: after,
    foundSeparator: true,
  };
}

export function rebuildUnifiedTocForMultiBlock(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const cleanedLines: string[] = [];

  // Strip any partial TOC blocks generated inside individual blocks
  let skippingToc = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    if (/^#{1,3}\s+(Índice|Tabla de contenidos|Contenido)\b/i.test(trimmed)) {
      skippingToc = true;
      continue;
    }
    if (skippingToc) {
      if (
        trimmed === '' ||
        /^[-*•]\s+/.test(trimmed) ||
        /^\d+\.\s+/.test(trimmed)
      ) {
        continue;
      }
      if (/^---\s*$/.test(trimmed)) {
        skippingToc = false;
        continue;
      }
      skippingToc = false;
    }
    cleanedLines.push(line);
  }

  const headings: Array<{ level: number; text: string }> = [];
  for (const line of cleanedLines) {
    const match = line.match(/^(#{2,3})\s+(.+)$/);
    if (match) {
      const headingText = match[2].replace(/\s+#*$/, '').trim();
      if (
        headingText &&
        !/^(Índice|Tabla de contenidos)$/i.test(headingText)
      ) {
        headings.push({ level: match[1].length, text: headingText });
      }
    }
  }

  if (headings.length < 2) {
    return cleanedLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  const tocLines = ['## Índice', ''];
  let sectionCounter = 0;
  for (const h of headings) {
    if (h.level === 2) {
      sectionCounter += 1;
      tocLines.push(`${sectionCounter}. ${h.text}`);
    } else {
      tocLines.push(`   - ${h.text}`);
    }
  }
  tocLines.push('');

  // Insert right after the first H1 (and optional subtitle lines before first H2/paragraph), or at the top
  const firstH1Index = cleanedLines.findIndex((l) => /^#\s+\S+/.test(l.trim()));
  if (firstH1Index >= 0) {
    const before = cleanedLines.slice(0, firstH1Index + 1);
    const after = cleanedLines.slice(firstH1Index + 1);
    return [...before, '', ...tocLines, ...after]
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  return [...tocLines, ...cleanedLines]
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function stripVerificarMarkers(text: string): string {
  return text.replace(/\(\s*verificar\s*\)/gi, '');
}

function extractUniqueNumbers(text: string): Set<string> {
  const cleaned = stripVerificarMarkers(text);
  const matches = cleaned.match(/(?:\$|€|£)?\d[\d.,]*(?:%)?/g) ?? [];
  const normalized = new Set<string>();
  for (const m of matches) {
    const token = m.replace(/^[$€£]/, '').replace(/[.,]+$/, '');
    if (token) normalized.add(token);
  }
  return normalized;
}

function countMarkdownHeadings(text: string): number {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let count = 0;
  for (const line of lines) {
    if (/^\s*#{1,3}\s+\S+/.test(line)) {
      count += 1;
    }
  }
  return count;
}

export function validatePersuaderOutput(
  inputText: string,
  outputBody: string
): PersuaderValidationReport {
  const cleanInput = stripVerificarMarkers(inputText);
  const cleanOutput = stripVerificarMarkers(outputBody);

  const inNums = extractUniqueNumbers(cleanInput);
  const outNums = extractUniqueNumbers(cleanOutput);

  const missingNumbers = Array.from(inNums).filter((n) => !outNums.has(n));
  const addedNumbers = Array.from(outNums).filter((n) => !inNums.has(n));

  const inputWords = countWords(cleanInput);
  const outputWords = countWords(cleanOutput);
  const wordRatio = inputWords > 0 ? outputWords / inputWords : 1;
  const wordCountWarning =
    inputWords > 0 &&
    (wordRatio < PERSUADER_MIN_WORD_RATIO ||
      wordRatio > PERSUADER_MAX_WORD_RATIO);

  const inputHeadingsCount = countMarkdownHeadings(cleanInput);
  const outputHeadingsCount = countMarkdownHeadings(cleanOutput);

  return {
    missingNumbers,
    addedNumbers,
    inputWords,
    outputWords,
    wordRatio,
    wordCountWarning,
    inputHeadingsCount,
    outputHeadingsCount,
    headingsChanged: inputHeadingsCount !== outputHeadingsCount,
  };
}
