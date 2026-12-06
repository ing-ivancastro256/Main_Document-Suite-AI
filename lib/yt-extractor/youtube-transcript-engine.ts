import { Innertube, ClientType, Log } from 'youtubei.js';
import {
  fetchTranscript,
  listLanguages,
  YoutubeTranscriptNotAvailableLanguageError,
} from 'youtube-transcript-plus';
import type {
  DiscoveredTranscriptTrack,
  TranscriptExtractResponse,
  TranscriptLanguagesResponse,
  TranscriptSegment,
} from '@/lib/yt-extractor/types';

const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const STATIC_INVIDIOUS_HOSTS: string[] = [
  'https://yt.chocolatemoo53.com',
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://invidious.f5.si',
  'https://yewtu.be',
  'https://invidious.privacyredirect.com',
  'https://vid.puffyan.us',
  'https://invidious.jing.rocks',
  'https://iv.melmac.space',
];

const INVIDIOUS_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedInvidiousHosts: { hosts: string[]; expiresAt: number } | null = null;

function ensureQuietYoutubeiLogger() {
  try {
    Log.setLevel(Log.Level.NONE);
  } catch {
    // Ignore logger config errors
  }
}

export function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  let text = input;
  // Run twice to handle double-encoded entities (e.g. &amp;#39;)
  for (let pass = 0; pass < 2; pass += 1) {
    text = text
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&apos;/gi, "'")
      .replace(/&#39;/g, "'")
      .replace(/&nbsp;/gi, ' ')
      .replace(/&#(\d+);/g, (_, dec) => {
        const code = Number(dec);
        return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
      })
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
        const code = Number.parseInt(hex, 16);
        return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
      });
  }
  return text;
}

function parseVttTimestampToSeconds(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  const parts = cleaned.split(':');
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

  return Math.max(0, hours * 3600 + minutes * 60 + seconds);
}

/**
 * Clean WebVTT parser tailored for YouTube ASR rolling captions:
 * - Strips inline `<...>` tags (`<c>`, `<00:00:01.200>`, etc.)
 * - Decodes HTML entities
 * - Discards frozen cues with duration <= 0.05s
 * - Deduplicates sliding lines by comparing the first line of the current cue
 *   against the last emitted line of the previous cue.
 */
export function parseWebVttToSegments(vttText: string): TranscriptSegment[] {
  if (!vttText) return [];
  const normalized = vttText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n{2,}/);

  const segments: TranscriptSegment[] = [];
  let lastEmittedLine = '';

  for (const rawBlock of blocks) {
    const lines = rawBlock
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim().length > 0);

    if (lines.length === 0) continue;
    const first = lines[0].trim();
    if (
      first.startsWith('WEBVTT') ||
      first.startsWith('Kind:') ||
      first.startsWith('Language:') ||
      first.startsWith('NOTE') ||
      first.startsWith('STYLE') ||
      first.startsWith('REGION')
    ) {
      continue;
    }

    const timingIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingIdx === -1) continue;

    const timingLine = lines[timingIdx];
    const arrowParts = timingLine.split('-->');
    if (arrowParts.length < 2) continue;

    const startToken = arrowParts[0].trim().split(/\s+/)[0] ?? '';
    const endToken = arrowParts[1].trim().split(/\s+/)[0] ?? '';

    const startSec = parseVttTimestampToSeconds(startToken);
    const endSec = parseVttTimestampToSeconds(endToken);
    if (startSec === null || endSec === null) continue;

    const durationSec = endSec - startSec;
    if (durationSec <= 0.05) {
      // Discard frozen / zero-duration transition cues common in YouTube ASR WebVTT
      continue;
    }

    const payloadLines = lines.slice(timingIdx + 1);
    if (payloadLines.length === 0) continue;

    const cleanedLines = payloadLines
      .map((line) =>
        decodeHtmlEntities(line.replace(/<[^>]+>/g, ''))
          .replace(/\s+/g, ' ')
          .trim()
      )
      .filter((line) => line.length > 0);

    if (cleanedLines.length === 0) continue;

    // Deduplicate sliding lines: drop first line if it repeats the last emitted line
    const dedupedLines = [...cleanedLines];
    if (
      lastEmittedLine &&
      dedupedLines.length > 0 &&
      dedupedLines[0].toLowerCase() === lastEmittedLine.toLowerCase()
    ) {
      dedupedLines.shift();
    }

    // Collapse any adjacent duplicate lines within the same cue
    const finalCueLines: string[] = [];
    for (const line of dedupedLines) {
      const prev = finalCueLines[finalCueLines.length - 1];
      if (!prev || prev.toLowerCase() !== line.toLowerCase()) {
        finalCueLines.push(line);
      }
    }

    if (finalCueLines.length === 0) continue;

    lastEmittedLine = finalCueLines[finalCueLines.length - 1];
    const text = finalCueLines.join(' ').replace(/\s+/g, ' ').trim();
    if (!text) continue;

    segments.push({
      start: Number(startSec.toFixed(3)),
      duration: Number(durationSec.toFixed(3)),
      text,
    });
  }

  return segments;
}

export function parseTimedTextXmlToSegments(xmlText: string): TranscriptSegment[] {
  if (!xmlText || !xmlText.includes('<')) return [];
  const segments: TranscriptSegment[] = [];

  // Format 1: <text start="1.23" dur="3.45">...</text>
  const textRegex = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
  let match: RegExpExecArray | null;
  while ((match = textRegex.exec(xmlText)) !== null) {
    const attrs = match[1] ?? '';
    const inner = match[2] ?? '';
    const startMatch = attrs.match(/\bstart="([^"]+)"/i);
    const durMatch = attrs.match(/\bdur="([^"]+)"/i);
    const start = Number(startMatch?.[1] ?? 0);
    const duration = Number(durMatch?.[1] ?? 2.5);
    const cleanText = decodeHtmlEntities(inner.replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleanText || !Number.isFinite(start)) continue;
    segments.push({
      start: Number(Math.max(0, start).toFixed(3)),
      duration: Number(
        Math.max(0.2, Number.isFinite(duration) && duration > 0 ? duration : 2.5).toFixed(3)
      ),
      text: cleanText,
    });
  }

  if (segments.length > 0) {
    return segments;
  }

  // Format 2 (srv3): <p t="1230" d="3450"><s>...</s></p>
  const pRegex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
  while ((match = pRegex.exec(xmlText)) !== null) {
    const attrs = match[1] ?? '';
    const inner = match[2] ?? '';
    const tMatch = attrs.match(/\bt="([^"]+)"/i);
    const dMatch = attrs.match(/\bd="([^"]+)"/i);
    if (!tMatch) continue;
    const startMs = Number(tMatch[1]);
    const durMs = Number(dMatch?.[1] ?? 2500);
    const cleanText = decodeHtmlEntities(inner.replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleanText || !Number.isFinite(startMs)) continue;
    segments.push({
      start: Number(Math.max(0, startMs / 1000).toFixed(3)),
      duration: Number(
        Math.max(0.2, (Number.isFinite(durMs) && durMs > 0 ? durMs : 2500) / 1000).toFixed(3)
      ),
      text: cleanText,
    });
  }

  return segments;
}

function buildFullText(segments: TranscriptSegment[]): string {
  return segments
    .map((s) => s.text.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function getHealthyInvidiousHosts(): Promise<string[]> {
  const now = Date.now();
  if (cachedInvidiousHosts && cachedInvidiousHosts.expiresAt > now) {
    return cachedInvidiousHosts.hosts;
  }

  const dynamicHosts: string[] = [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);

  try {
    const res = await fetch('https://api.invidious.io/instances.json?sort_by=health', {
      headers: { 'User-Agent': DESKTOP_UA, Accept: 'application/json' },
      signal: controller.signal,
      cache: 'no-store',
    });

    if (res.ok) {
      const list = (await res.json()) as unknown;
      if (Array.isArray(list)) {
        for (const entry of list) {
          if (!Array.isArray(entry) || entry.length < 2) continue;
          const domain = typeof entry[0] === 'string' ? entry[0].trim() : '';
          const meta = entry[1] as {
            type?: string;
            uri?: string;
            api?: boolean | null;
            monitor?: { uptime?: number } | null;
          };
          if (!domain || !meta) continue;
          if (meta.type !== 'https') continue;
          if (meta.api === false) continue;

          const rawUri =
            typeof meta.uri === 'string' && meta.uri.startsWith('https://')
              ? meta.uri.replace(/\/+$/, '')
              : `https://${domain}`;
          dynamicHosts.push(rawUri);
          if (dynamicHosts.length >= 12) break;
        }
      }
    }
  } catch {
    // Fallback cleanly to static hosts
  } finally {
    clearTimeout(timer);
  }

  const merged = Array.from(new Set([...dynamicHosts, ...STATIC_INVIDIOUS_HOSTS]));
  cachedInvidiousHosts = {
    hosts: merged,
    expiresAt: now + INVIDIOUS_CACHE_TTL_MS,
  };
  return merged;
}

function readProtobufStringFields(buf: Buffer): Array<{ fieldNumber: number; value: Buffer }> {
  const fields: Array<{ fieldNumber: number; value: Buffer }> = [];
  let offset = 0;

  while (offset < buf.length) {
    let key = 0;
    let shift = 0;
    while (offset < buf.length) {
      const byte = buf[offset++];
      key |= (byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) break;
      shift += 7;
    }

    const fieldNumber = key >>> 3;
    const wireType = key & 0x07;

    if (wireType === 2) {
      let len = 0;
      let lenShift = 0;
      while (offset < buf.length) {
        const byte = buf[offset++];
        len |= (byte & 0x7f) << lenShift;
        if ((byte & 0x80) === 0) break;
        lenShift += 7;
      }
      if (len < 0 || offset + len > buf.length) break;
      fields.push({ fieldNumber, value: buf.subarray(offset, offset + len) });
      offset += len;
    } else if (wireType === 0) {
      while (offset < buf.length && (buf[offset++] & 0x80) !== 0) {
        // skip varint
      }
    } else if (wireType === 5) {
      offset += 4;
    } else if (wireType === 1) {
      offset += 8;
    } else {
      break;
    }
  }

  return fields;
}

export function decodeSerializedTranscriptRequestParams(
  serialized: string
): { isAutoGenerated: boolean; languageCode: string } | null {
  if (!serialized || typeof serialized !== 'string') return null;

  try {
    let outerStr = serialized.trim();
    try {
      outerStr = decodeURIComponent(outerStr);
    } catch {
      // keep raw
    }

    const outerBuf = Buffer.from(outerStr, 'base64');
    const outerFields = readProtobufStringFields(outerBuf);
    const field2 = outerFields.find((f) => f.fieldNumber === 2);
    if (!field2) return null;

    let innerStr = field2.value.toString('utf8').trim();
    try {
      innerStr = decodeURIComponent(innerStr);
    } catch {
      // keep raw
    }

    const innerBuf = Buffer.from(innerStr, 'base64');
    const innerFields = readProtobufStringFields(innerBuf);
    const kindVal = innerFields
      .find((f) => f.fieldNumber === 1)
      ?.value.toString('utf8')
      .trim();
    const langVal = innerFields
      .find((f) => f.fieldNumber === 2)
      ?.value.toString('utf8')
      .trim();

    if (!langVal || !/^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]+)*$/.test(langVal)) {
      return null;
    }

    return {
      isAutoGenerated: kindVal === 'asr',
      languageCode: langVal,
    };
  } catch {
    return null;
  }
}

function findTranscriptEngagementInfo(root: unknown): Array<{
  serializedParams: string;
  languageName?: string;
}> {
  const results: Array<{ serializedParams: string; languageName?: string }> = [];
  const visited = new Set<unknown>();

  function walk(node: unknown, insideTranscriptPanel: boolean) {
    if (!node || typeof node !== 'object' || visited.has(node)) return;
    visited.add(node);

    if (Array.isArray(node)) {
      for (const item of node) walk(item, insideTranscriptPanel);
      return;
    }

    const record = node as Record<string, unknown>;
    const panelId =
      typeof record.panelIdentifier === 'string' ? record.panelIdentifier : '';
    const isTranscriptPanel =
      insideTranscriptPanel ||
      panelId === 'engagement-panel-searchable-transcript';

    if (
      typeof record.serializedTranscriptRequestParams === 'string' &&
      record.serializedTranscriptRequestParams.trim()
    ) {
      results.push({
        serializedParams: record.serializedTranscriptRequestParams.trim(),
      });
    }

    if (
      isTranscriptPanel &&
      record.getTranscriptEndpoint &&
      typeof record.getTranscriptEndpoint === 'object'
    ) {
      const ep = record.getTranscriptEndpoint as Record<string, unknown>;
      if (typeof ep.params === 'string' && ep.params.trim()) {
        results.push({ serializedParams: ep.params.trim() });
      }
    }

    for (const key of Object.keys(record)) {
      walk(record[key], isTranscriptPanel);
    }
  }

  walk(root, false);
  return results;
}

async function discoverFromInnertubeAndroidNext(
  videoId: string
): Promise<DiscoveredTranscriptTrack[]> {
  try {
    ensureQuietYoutubeiLogger();
    const yt = await Innertube.create({
      client_type: ClientType.ANDROID,
      retrieve_player: false,
    });
    const nextRes = await yt.actions.execute('/next', { videoId });
    const rawData = nextRes?.data ?? nextRes;
    const foundParams = findTranscriptEngagementInfo(rawData);

    const tracks: DiscoveredTranscriptTrack[] = [];
    const seen = new Set<string>();

    for (const item of foundParams) {
      const decoded = decodeSerializedTranscriptRequestParams(item.serializedParams);
      if (!decoded) continue;
      const dedupKey = `${decoded.languageCode}:${decoded.isAutoGenerated ? 'asr' : 'manual'}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      tracks.push({
        languageCode: decoded.languageCode,
        languageName: decoded.isAutoGenerated
          ? `${decoded.languageCode} (automático)`
          : decoded.languageCode,
        label: '',
        isAutoGenerated: decoded.isAutoGenerated,
        isOriginal: false,
        kind: decoded.isAutoGenerated ? 'asr' : 'manual',
        vssId: `${decoded.isAutoGenerated ? 'a.' : '.'}${decoded.languageCode}`,
        source: 'innertube',
      });
    }

    return tracks;
  } catch {
    return [];
  }
}

interface RawInvidiousCaption {
  label?: string;
  language_code?: string;
  languageCode?: string;
  url?: string;
}

async function fetchInvidiousCaptionsFromHost(
  host: string,
  videoId: string
): Promise<DiscoveredTranscriptTrack[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3800);
  try {
    const res = await fetch(
      `${host}/api/v1/captions/${encodeURIComponent(videoId)}`,
      {
        headers: { 'User-Agent': DESKTOP_UA, Accept: 'application/json' },
        signal: controller.signal,
        cache: 'no-store',
      }
    );
    if (!res.ok) return [];
    const contentType = res.headers.get('content-type') ?? '';
    const text = await res.text();
    if (!text || text.trim().startsWith('<')) return [];
    if (contentType && !contentType.includes('json') && !text.trim().startsWith('{')) {
      return [];
    }

    const parsed = JSON.parse(text) as { captions?: RawInvidiousCaption[] };
    if (!Array.isArray(parsed?.captions) || parsed.captions.length === 0) {
      return [];
    }

    const tracks: DiscoveredTranscriptTrack[] = [];
    for (const cap of parsed.captions) {
      const languageCode = (cap.languageCode ?? cap.language_code ?? '').trim();
      const rawLabel = (cap.label ?? '').trim();
      if (!languageCode && !rawLabel) continue;
      const lowerLabel = rawLabel.toLowerCase();
      const lowerUrl = (cap.url ?? '').toLowerCase();
      const isAutoGenerated =
        lowerLabel.includes('auto-generated') ||
        lowerLabel.includes('autogenerated') ||
        lowerLabel.includes('automático') ||
        lowerLabel.includes('(auto)') ||
        lowerUrl.includes('a.') ||
        lowerUrl.includes('kind=asr');

      tracks.push({
        languageCode: languageCode || rawLabel,
        languageName: rawLabel || languageCode,
        label: rawLabel,
        isAutoGenerated,
        isOriginal: false,
        kind: isAutoGenerated ? 'asr' : 'manual',
        vssId: `${isAutoGenerated ? 'a.' : '.'}${languageCode || rawLabel}`,
        source: 'invidious',
      });
    }
    return tracks;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function discoverFromInvidiousParallel(
  videoId: string
): Promise<DiscoveredTranscriptTrack[]> {
  const hosts = await getHealthyInvidiousHosts();
  const candidateHosts = hosts.slice(0, 8);
  if (candidateHosts.length === 0) return [];

  try {
    const firstValid = await Promise.any(
      candidateHosts.map(async (host) => {
        const tracks = await fetchInvidiousCaptionsFromHost(host, videoId);
        if (tracks.length === 0) {
          throw new Error('No captions from host');
        }
        return tracks;
      })
    );
    return firstValid;
  } catch {
    return [];
  }
}

async function discoverFromTranscriptPlus(
  videoId: string
): Promise<DiscoveredTranscriptTrack[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const langs = await listLanguages(videoId, { signal: controller.signal });
    return langs.map((item) => ({
      languageCode: item.languageCode,
      languageName: item.languageName || item.languageCode,
      label: item.languageName || '',
      isAutoGenerated: item.isAutoGenerated,
      isOriginal: false,
      kind: item.isAutoGenerated ? 'asr' : 'manual',
      vssId: `${item.isAutoGenerated ? 'a.' : '.'}${item.languageCode}`,
      source: 'transcript-plus',
    }));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function normalizeLanguageKey(code: string): string {
  return code.trim().toLowerCase();
}

function baseLanguage(code: string): string {
  return normalizeLanguageKey(code).split('-')[0] ?? normalizeLanguageKey(code);
}

/**
 * Discovers available subtitle/transcript tracks in parallel using:
 * 1. Healthy HTTPS Invidious instances (`/api/v1/captions/{videoId}`)
 * 2. `Innertube.create({ client_type: ClientType.ANDROID })` `/next` engagement panel
 * 3. `youtube-transcript-plus` `listLanguages`
 *
 * Deduplicates tracks, marks the track matching the auto-generated (ASR) track
 * as the original language, and sorts: original first, then manual, then ASR.
 */
export async function discoverTranscriptLanguages(
  videoId: string
): Promise<TranscriptLanguagesResponse> {
  const [invidiousTracks, innertubeTracks, transcriptPlusTracks] = await Promise.all([
    discoverFromInvidiousParallel(videoId),
    discoverFromInnertubeAndroidNext(videoId),
    discoverFromTranscriptPlus(videoId),
  ]);

  // Merge prioritizing transcript-plus & invidious labels, then innertube fallback
  const mergedMap = new Map<string, DiscoveredTranscriptTrack>();
  const combined = [...invidiousTracks, ...transcriptPlusTracks, ...innertubeTracks];

  for (const track of combined) {
    const key = `${normalizeLanguageKey(track.languageCode)}:${track.isAutoGenerated ? 'asr' : 'manual'}`;
    const existing = mergedMap.get(key);
    if (!existing) {
      mergedMap.set(key, { ...track });
    } else {
      mergedMap.set(key, {
        ...existing,
        label: existing.label || track.label,
        languageName:
          existing.languageName && existing.languageName !== existing.languageCode
            ? existing.languageName
            : track.languageName,
      });
    }
  }

  const deduped = Array.from(mergedMap.values());

  // Determine original language from any auto-generated (ASR) track
  const asrTrack =
    deduped.find((t) => t.isAutoGenerated && t.source === 'innertube') ??
    deduped.find((t) => t.isAutoGenerated);

  const innertubeHint = innertubeTracks[0]?.languageCode ?? null;
  const originalLanguageCode = asrTrack?.languageCode ?? innertubeHint ?? null;

  if (originalLanguageCode) {
    const origNorm = normalizeLanguageKey(originalLanguageCode);
    const origBase = baseLanguage(originalLanguageCode);
    for (const track of deduped) {
      const tNorm = normalizeLanguageKey(track.languageCode);
      if (tNorm === origNorm || baseLanguage(track.languageCode) === origBase) {
        track.isOriginal = true;
      }
    }
  }

  deduped.sort((a, b) => {
    if (a.isOriginal !== b.isOriginal) return a.isOriginal ? -1 : 1;
    if (a.isAutoGenerated !== b.isAutoGenerated) {
      return a.isAutoGenerated ? 1 : -1;
    }
    return a.languageName.localeCompare(b.languageName, 'es');
  });

  return {
    videoId,
    originalLanguageCode,
    tracks: deduped,
  };
}

async function tryFetchViaTranscriptPlus(
  videoId: string,
  lang?: string
): Promise<{ lang: string; segments: TranscriptSegment[] } | null> {
  const trySingle = async (targetLang?: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const config = targetLang
        ? { lang: targetLang, signal: controller.signal }
        : { signal: controller.signal };
      const rows = await fetchTranscript(videoId, config);
      if (!Array.isArray(rows) || rows.length === 0) return null;

      const segments: TranscriptSegment[] = rows
        .map((r) => ({
          start: Number(Math.max(0, r.offset).toFixed(3)),
          duration: Number(Math.max(0.2, r.duration || 2.5).toFixed(3)),
          text: decodeHtmlEntities(r.text).replace(/\s+/g, ' ').trim(),
        }))
        .filter((s) => s.text.length > 0);

      if (segments.length === 0) return null;
      return {
        lang: rows[0]?.lang || targetLang || 'und',
        segments,
      };
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    return await trySingle(lang);
  } catch (err) {
    if (
      lang &&
      err instanceof YoutubeTranscriptNotAvailableLanguageError &&
      Array.isArray(err.availableLangs)
    ) {
      const reqBase = baseLanguage(lang);
      const matchedVariant = err.availableLangs.find(
        (candidate) =>
          normalizeLanguageKey(candidate) === normalizeLanguageKey(lang) ||
          baseLanguage(candidate) === reqBase
      );
      if (matchedVariant) {
        try {
          return await trySingle(matchedVariant);
        } catch {
          return null;
        }
      }
    }
    return null;
  }
}

function parseRawCaptionPayload(raw: string): TranscriptSegment[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const lower = trimmed.slice(0, 200).toLowerCase();
  if (lower.startsWith('<!doctype') || lower.startsWith('<html')) {
    return [];
  }
  if (trimmed.startsWith('WEBVTT') || trimmed.includes('-->')) {
    return parseWebVttToSegments(trimmed);
  }
  if (trimmed.includes('<text') || trimmed.includes('<p ')) {
    return parseTimedTextXmlToSegments(trimmed);
  }
  return [];
}

async function fetchInvidiousSubtitleFromHost(
  host: string,
  videoId: string,
  queryParams: URLSearchParams
): Promise<TranscriptSegment[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const url = `${host}/api/v1/captions/${encodeURIComponent(videoId)}?${queryParams.toString()}`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': DESKTOP_UA,
        Accept: 'text/vtt, text/xml, application/xml, text/plain;q=0.9',
      },
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const text = await res.text();
    return parseRawCaptionPayload(text);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function tryFetchViaInvidious(params: {
  videoId: string;
  lang?: string;
  label?: string;
}): Promise<TranscriptSegment[] | null> {
  const hosts = await getHealthyInvidiousHosts();
  const candidates = hosts.slice(0, 8);
  if (candidates.length === 0) return null;

  const queryAttempts: URLSearchParams[] = [];
  if (params.label) {
    queryAttempts.push(new URLSearchParams({ label: params.label }));
  }
  if (params.lang) {
    queryAttempts.push(new URLSearchParams({ lang: params.lang }));
  }

  for (const query of queryAttempts) {
    try {
      const segs = await Promise.any(
        candidates.map(async (host) => {
          const parsed = await fetchInvidiousSubtitleFromHost(
            host,
            params.videoId,
            query
          );
          if (parsed.length === 0) {
            throw new Error('Empty Invidious subtitle payload');
          }
          return parsed;
        })
      );
      if (segs.length > 0) return segs;
    } catch {
      // Try next query parameter variant (e.g. ?lang= after ?label=)
    }
  }

  return null;
}

async function tryFetchViaTimedTextFallback(params: {
  videoId: string;
  lang?: string;
  kind?: string;
  signedBaseUrl?: string;
}): Promise<TranscriptSegment[] | null> {
  const urls: string[] = [];

  if (params.signedBaseUrl) {
    try {
      const cleanSigned = new URL(params.signedBaseUrl);
      cleanSigned.searchParams.delete('fmt');
      urls.push(cleanSigned.toString());
    } catch {
      // ignore invalid URL
    }
  }

  const lang = params.lang || 'en';
  const kindQuery = params.kind === 'asr' ? '&kind=asr' : '';
  urls.push(
    `https://video.google.com/timedtext?lang=${encodeURIComponent(lang)}&v=${encodeURIComponent(params.videoId)}${kindQuery}`,
    `https://www.youtube.com/api/timedtext?lang=${encodeURIComponent(lang)}&v=${encodeURIComponent(params.videoId)}${kindQuery}`,
    `https://www.youtube.com/api/timedtext?lang=${encodeURIComponent(lang)}&v=${encodeURIComponent(params.videoId)}&fmt=vtt${kindQuery}`
  );

  for (const url of urls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': DESKTOP_UA,
          'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
        },
        signal: controller.signal,
        cache: 'no-store',
      });
      if (!res.ok) continue;
      const body = await res.text();
      const segs = parseRawCaptionPayload(body);
      if (segs.length > 0) return segs;
    } catch {
      // continue to next fallback URL
    } finally {
      clearTimeout(timer);
    }
  }

  return null;
}

export async function extractTranscriptTrack(params: {
  videoId: string;
  lang?: string;
  kind?: 'asr' | 'manual';
  label?: string;
  signedBaseUrl?: string;
  knownTracks?: DiscoveredTranscriptTrack[];
}): Promise<TranscriptExtractResponse> {
  let tracks = params.knownTracks;
  let targetLang = params.lang?.trim() || undefined;
  let targetLabel = params.label?.trim() || undefined;
  let targetKind = params.kind;

  // If no lang/label specified or we need metadata to decide whether manual exists alongside ASR
  if (!tracks && (!targetLang || targetKind === 'asr' || !targetLabel)) {
    const discovered = await discoverTranscriptLanguages(params.videoId);
    tracks = discovered.tracks;
  }

  let matchedTrack: DiscoveredTranscriptTrack | undefined;
  if (tracks && tracks.length > 0) {
    if (targetLang) {
      const targetNorm = normalizeLanguageKey(targetLang);
      matchedTrack =
        tracks.find(
          (t) =>
            normalizeLanguageKey(t.languageCode) === targetNorm &&
            (!targetKind || t.kind === targetKind)
        ) ??
        tracks.find(
          (t) =>
            baseLanguage(t.languageCode) === baseLanguage(targetLang!) &&
            (!targetKind || t.kind === targetKind)
        ) ??
        tracks.find((t) => normalizeLanguageKey(t.languageCode) === targetNorm);
    } else if (targetLabel) {
      matchedTrack = tracks.find(
        (t) => t.label.toLowerCase() === targetLabel!.toLowerCase()
      );
    } else {
      matchedTrack = tracks[0];
    }

    if (matchedTrack) {
      targetLang = targetLang || matchedTrack.languageCode;
      targetLabel = targetLabel || matchedTrack.label;
      targetKind = targetKind || matchedTrack.kind;
    }
  }

  const resolvedLang = matchedTrack?.languageCode || targetLang || 'en';
  const resolvedName =
    matchedTrack?.languageName || targetLabel || resolvedLang;
  const isAuto =
    targetKind === 'asr' || Boolean(matchedTrack?.isAutoGenerated);

  // Check if manual track also exists for the exact same language when kind=asr was explicitly requested
  const manualExistsForSameLang = Boolean(
    tracks?.some(
      (t) =>
        !t.isAutoGenerated &&
        baseLanguage(t.languageCode) === baseLanguage(resolvedLang)
    )
  );
  const shouldSkipTranscriptPlus =
    targetKind === 'asr' && manualExistsForSameLang;

  let segments: TranscriptSegment[] | null = null;
  let finalLang = resolvedLang;

  // 1. Primary: youtube-transcript-plus (3.5s timeout), unless ASR specifically requested while manual exists
  if (!shouldSkipTranscriptPlus) {
    const plusResult = await tryFetchViaTranscriptPlus(
      params.videoId,
      resolvedLang
    );
    if (plusResult && plusResult.segments.length > 0) {
      segments = plusResult.segments;
      finalLang = plusResult.lang || resolvedLang;
    }
  }

  // 2. Secondary: Healthy Invidious instances (?label=... then ?lang=...)
  if (!segments || segments.length === 0) {
    const invidiousSegs = await tryFetchViaInvidious({
      videoId: params.videoId,
      lang: resolvedLang,
      label: targetLabel,
    });
    if (invidiousSegs && invidiousSegs.length > 0) {
      segments = invidiousSegs;
    }
  }

  // 3. Final fallback: video.google.com/timedtext & www.youtube.com/api/timedtext
  if (!segments || segments.length === 0) {
    const fallbackSegs = await tryFetchViaTimedTextFallback({
      videoId: params.videoId,
      lang: resolvedLang,
      kind: isAuto ? 'asr' : undefined,
      signedBaseUrl: params.signedBaseUrl,
    });
    if (fallbackSegs && fallbackSegs.length > 0) {
      segments = fallbackSegs;
    }
  }

  if (!segments || segments.length === 0) {
    throw new Error(
      'No se pudo extraer la transcripción de esta pista en ninguno de los proveedores disponibles (youtube-transcript-plus, Invidious y timedtext).'
    );
  }

  return {
    videoId: params.videoId,
    language: finalLang,
    languageName: resolvedName,
    isAutoGenerated: isAuto,
    segments,
    fullText: buildFullText(segments),
  };
}
