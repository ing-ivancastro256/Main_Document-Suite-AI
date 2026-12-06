import type { SubtitleCue } from '@/lib/yt-extractor/types';

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(parseInt(dec, 10))
    );
}

function finalizeCues(
  rawCues: Array<{ startMs: number; endMs: number; text: string }>
): SubtitleCue[] {
  const cleaned = rawCues
    .map((c) => ({
      startMs: Math.max(0, Math.round(c.startMs)),
      endMs: Math.max(Math.round(c.startMs) + 250, Math.round(c.endMs)),
      text: c.text.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim(),
    }))
    .filter((c) => Boolean(c.text));

  return cleaned.map((cue, idx) => {
    const next = cleaned[idx + 1];
    const cleanEnd =
      next && next.startMs > cue.startMs && cue.endMs > next.startMs
        ? next.startMs - 10
        : cue.endMs;
    return {
      index: idx + 1,
      startMs: cue.startMs,
      endMs: Math.max(cue.startMs + 250, cleanEnd),
      text: cue.text,
    };
  });
}

export function parseJson3Events(payloadText: string): SubtitleCue[] {
  let data: unknown;
  try {
    data = JSON.parse(payloadText);
  } catch {
    return [];
  }

  const events: unknown[] = (data as { events?: unknown[] })?.events ?? [];
  const rawCues: Array<{ startMs: number; endMs: number; text: string }> = [];

  for (const ev of events) {
    const event = ev as {
      tStartMs?: unknown;
      dDurationMs?: unknown;
      segs?: Array<{ utf8?: unknown }>;
    };
    if (!Array.isArray(event?.segs)) continue;
    const startMs = typeof event.tStartMs === 'number' ? event.tStartMs : 0;
    const durMs =
      typeof event.dDurationMs === 'number' ? event.dDurationMs : 2500;
    const text = event.segs
      .map((seg) => (typeof seg?.utf8 === 'string' ? seg.utf8 : ''))
      .join('')
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!text) continue;
    rawCues.push({
      startMs,
      endMs: startMs + Math.max(400, durMs),
      text,
    });
  }

  return finalizeCues(rawCues);
}

export function parseTimedtextXml(xmlText: string): SubtitleCue[] {
  const rawCues: Array<{ startMs: number; endMs: number; text: string }> = [];

  // Format A: <text start="1.23" dur="2.50">...</text>
  const textTagRegex =
    /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
  let match: RegExpExecArray | null;
  while ((match = textTagRegex.exec(xmlText)) !== null) {
    const attrs = match[1] ?? '';
    const inner = match[2] ?? '';
    const startSec = Number(attrs.match(/\bstart="([^"]+)"/i)?.[1] ?? '0');
    const durSec = Number(attrs.match(/\bdur="([^"]+)"/i)?.[1] ?? '2.5');
    const startMs = Number.isFinite(startSec) ? startSec * 1000 : 0;
    const durMs = Number.isFinite(durSec) && durSec > 0 ? durSec * 1000 : 2500;
    const stripped = decodeHtmlEntities(inner.replace(/<[^>]+>/g, ' ')).trim();
    if (stripped) {
      rawCues.push({
        startMs,
        endMs: startMs + Math.max(400, durMs),
        text: stripped,
      });
    }
  }

  if (rawCues.length > 0) {
    return finalizeCues(rawCues);
  }

  // Format B (srv3): <p t="1230" d="2500"><s>...</s></p>
  // Format C (ttml): <p begin="00:00:01.200" end="00:00:03.400">...</p>
  const pTagRegex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
  while ((match = pTagRegex.exec(xmlText)) !== null) {
    const attrs = match[1] ?? '';
    const inner = match[2] ?? '';

    let startMs: number | null = null;
    let endMs: number | null = null;

    const tAttr = attrs.match(/\bt="([^"]+)"/i)?.[1];
    if (tAttr !== undefined) {
      const startMsRaw = Number(tAttr);
      const durMsRaw = Number(attrs.match(/\bd="([^"]+)"/i)?.[1] ?? '2500');
      startMs = Number.isFinite(startMsRaw) ? startMsRaw : 0;
      const durMs =
        Number.isFinite(durMsRaw) && durMsRaw > 0 ? durMsRaw : 2500;
      endMs = startMs + Math.max(400, durMs);
    } else {
      const beginAttr = attrs.match(/\bbegin="([^"]+)"/i)?.[1];
      const endAttr = attrs.match(/\bend="([^"]+)"/i)?.[1];
      if (beginAttr) {
        startMs = parseClockToMs(beginAttr);
        endMs = endAttr ? parseClockToMs(endAttr) : null;
      }
    }

    if (startMs === null) continue;
    const stripped = decodeHtmlEntities(inner.replace(/<[^>]+>/g, ' ')).trim();
    if (stripped) {
      rawCues.push({
        startMs,
        endMs: endMs !== null && endMs > startMs ? endMs : startMs + 2500,
        text: stripped,
      });
    }
  }

  return finalizeCues(rawCues);
}

function parseClockToMs(raw: string): number | null {
  const clean = raw.trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length < 2 || parts.length > 3) return null;

  let hours = 0;
  let minutes = 0;
  let seconds = 0;

  if (parts.length === 3) {
    hours = Number(parts[0]);
    minutes = Number(parts[1]);
    seconds = Number(parts[2]);
  } else {
    minutes = Number(parts[0]);
    seconds = Number(parts[1]);
  }

  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds)
  ) {
    return null;
  }

  return Math.max(0, Math.round((hours * 3600 + minutes * 60 + seconds) * 1000));
}

export function parseSrtOrVttToCues(rawText: string): SubtitleCue[] {
  const normalized = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const rawCues: Array<{ startMs: number; endMs: number; text: string }> = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx === -1) continue;

    const timeLine = lines[timeLineIdx];
    const [rawStart, rawEndRest] = timeLine.split('-->');
    if (!rawStart || !rawEndRest) continue;

    const startMs = parseClockToMs(rawStart.trim().split(/\s+/)[0] ?? '');
    const endMs = parseClockToMs(rawEndRest.trim().split(/\s+/)[0] ?? '');
    if (startMs === null || endMs === null) continue;

    const bodyLines = lines.slice(timeLineIdx + 1);
    const bodyText = decodeHtmlEntities(
      bodyLines
        .join(' ')
        .replace(/<\d{2}:\d{2}:\d{2}\.\d{3}>/g, '')
        .replace(/<\/?[^>]+>/g, '')
    ).trim();

    if (!bodyText) continue;
    rawCues.push({
      startMs,
      endMs: Math.max(startMs + 400, endMs),
      text: bodyText,
    });
  }

  return finalizeCues(rawCues);
}

export function parseTimestampedTxtToCues(rawText: string): SubtitleCue[] {
  const lines = rawText.replace(/^\uFEFF/, '').split(/\r?\n/);
  const rawCues: Array<{ startMs: number; endMs: number; text: string }> = [];

  for (const line of lines) {
    const m = line.trim().match(/^\[(\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?)\]\s+(.+)$/);
    if (!m) continue;
    const startMs = parseClockToMs(m[1]);
    const text = m[2]?.trim() ?? '';
    if (startMs === null || !text) continue;
    rawCues.push({
      startMs,
      endMs: startMs + 3000,
      text,
    });
  }

  // Adjust endMs to match next cue start cleanly
  for (let i = 0; i < rawCues.length - 1; i += 1) {
    const nextStart = rawCues[i + 1].startMs;
    if (nextStart > rawCues[i].startMs) {
      rawCues[i].endMs = Math.max(rawCues[i].startMs + 400, nextStart - 10);
    }
  }

  return finalizeCues(rawCues);
}

/**
 * Auto-detects JSON3, XML (srv1/srv3), SRT, WebVTT, or timestamped TXT subtitle formats.
 */
export function parseAnySubtitlePayload(
  rawText: string,
  fileName?: string
): SubtitleCue[] {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('{')) {
    const cues = parseJson3Events(trimmed);
    if (cues.length > 0) return cues;
  }

  if (trimmed.startsWith('<')) {
    const cues = parseTimedtextXml(trimmed);
    if (cues.length > 0) return cues;
  }

  const lowerName = (fileName ?? '').toLowerCase();
  if (
    lowerName.endsWith('.srt') ||
    lowerName.endsWith('.vtt') ||
    trimmed.startsWith('WEBVTT') ||
    trimmed.includes('-->')
  ) {
    const cues = parseSrtOrVttToCues(trimmed);
    if (cues.length > 0) return cues;
  }

  const txtCues = parseTimestampedTxtToCues(trimmed);
  if (txtCues.length > 0) return txtCues;

  // Last resort: plain lines without timestamps -> assign sequential 3s blocks
  const plainLines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (plainLines.length > 0 && fileName) {
    return finalizeCues(
      plainLines.map((line, idx) => ({
        startMs: idx * 3000,
        endMs: (idx + 1) * 3000 - 50,
        text: line,
      }))
    );
  }

  return [];
}
