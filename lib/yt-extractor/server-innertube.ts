import type {
  CommentSortMode,
  CommentsBatchResponse,
  DiscoveredTranscriptTrack,
  InspectVideoResponse,
  LiveChatBatchResponse,
  SubtitleCue,
  SubtitleExtractionResult,
  SubtitleTrackOption,
  TranslationLanguageOption,
  TranscriptSegment,
  YouTubeCommentItem,
  YouTubeLiveMessageItem,
  YouTubeVideoMetadata,
} from '@/lib/yt-extractor/types';
import { formatClockTimestamp } from '@/lib/yt-extractor/formatters';
import {
  discoverTranscriptLanguages,
  extractTranscriptTrack,
} from '@/lib/yt-extractor/youtube-transcript-engine';

const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const ANDROID_CLIENT_VERSION = '20.10.38';

interface RawCaptionTrack {
  baseUrl?: string;
  vssId?: string;
  languageCode?: string;
  kind?: string;
  isTranslatable?: boolean;
  name?: {
    simpleText?: string;
    runs?: Array<{ text?: string }>;
  };
}

interface RawTranslationLanguage {
  languageCode?: string;
  languageName?: {
    simpleText?: string;
    runs?: Array<{ text?: string }>;
  };
}

interface WatchSessionContext {
  apiKey: string;
  clientVersion: string;
  visitorData: string;
  video: YouTubeVideoMetadata;
  commentsContinuation: string | null;
  liveChatContinuation: string | null;
  liveChatIsReplay: boolean;
}

interface AndroidCaptionsPayload {
  tracks: Array<SubtitleTrackOption & { baseUrl: string }>;
  translationLanguages: TranslationLanguageOption[];
}

interface CommentsCursorPayload {
  apiKey: string;
  clientVersion: string;
  visitorData: string;
  token: string;
  sortBy: CommentSortMode;
  sortApplied: boolean;
}

interface LiveChatCursorPayload {
  apiKey: string;
  clientVersion: string;
  visitorData: string;
  token: string;
  isReplay: boolean;
  playerOffsetMs: string;
  seenIds: string[];
}

function readRunsOrSimple(node?: {
  simpleText?: string;
  runs?: Array<{ text?: string }>;
}): string {
  if (!node) return '';
  if (typeof node.simpleText === 'string' && node.simpleText.trim()) {
    return node.simpleText.trim();
  }
  if (Array.isArray(node.runs)) {
    return node.runs
      .map((r) => r.text ?? '')
      .join('')
      .trim();
  }
  return '';
}

function extractJsonObjectAfter(
  source: string,
  marker: string
): Record<string, unknown> | null {
  const idx = source.indexOf(marker);
  if (idx === -1) return null;
  const start = source.indexOf('{', idx);
  if (start === -1) return null;

  let depth = 0;
  let inStr = false;
  let esc = false;

  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (esc) {
      esc = false;
      continue;
    }
    if (ch === '\\' && inStr) {
      esc = true;
      continue;
    }
    if (ch === '"') {
      inStr = !inStr;
      continue;
    }
    if (!inStr) {
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          try {
            return JSON.parse(source.slice(start, i + 1)) as Record<string, unknown>;
          } catch {
            return null;
          }
        }
      }
    }
  }
  return null;
}

function parseApproxCount(raw: string | null): number | null {
  if (!raw) return null;
  const compact = raw.replace(/\s+/g, '').toUpperCase();
  const suffixMatch = compact.match(/([\d.,]+)([KM])/);
  if (suffixMatch) {
    const num = Number(suffixMatch[1].replace(/,/g, '.'));
    if (!Number.isFinite(num)) return null;
    const mult = suffixMatch[2] === 'M' ? 1_000_000 : 1_000;
    return Math.round(num * mult);
  }
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return null;
  const parsed = Number(digits);
  return Number.isFinite(parsed) ? parsed : null;
}

function findInitialCommentsToken(initialData: Record<string, unknown> | null): {
  token: string | null;
  countText: string | null;
} {
  if (!initialData) return { token: null, countText: null };

  const data = initialData as any;
  const sections: unknown[] =
    data?.contents?.twoColumnWatchNextResults?.results?.results?.contents ?? [];

  let token: string | null = null;
  for (const s of sections) {
      const section = s as any;
    const targetId = section?.itemSectionRenderer?.targetId;
    const items: unknown[] = section?.itemSectionRenderer?.contents ?? [];
    for (const item of items) {
          const c = item as any;
      const t =
        c?.continuationItemRenderer?.continuationEndpoint?.continuationCommand
          ?.token;
      if (
        typeof t === 'string' &&
        t &&
        (targetId === 'comments-section' ||
          section?.itemSectionRenderer?.sectionIdentifier === 'comment-item-section' ||
          sections.indexOf(s) === sections.length - 1)
      ) {
        token = t;
      }
    }
  }

  let countText: string | null = null;
  const panels: unknown[] = data?.engagementPanels ?? [];
  for (const p of panels) {
      const panel = p as any;
    const renderer = panel?.engagementPanelSectionListRenderer;
    if (renderer?.panelIdentifier === 'engagement-panel-comments-section') {
      const headerCount = readRunsOrSimple(
        renderer?.header?.engagementPanelTitleHeaderRenderer?.contextualInfo
      );
      if (headerCount) countText = headerCount;
      if (!token) {
        const panelContents: unknown[] =
          renderer?.content?.sectionListRenderer?.contents ?? [];
        for (const pc of panelContents) {
                  const subItems: unknown[] = (pc as any)?.itemSectionRenderer?.contents ?? [];
          for (const si of subItems) {
                      const t = (si as any)?.continuationItemRenderer?.continuationEndpoint
              ?.continuationCommand?.token;
            if (typeof t === 'string' && t) {
              token = t;
            }
          }
        }
      }
    }
  }

  return { token, countText };
}

function normalizeSubtitleTrack(raw: RawCaptionTrack, idx: number): (SubtitleTrackOption & { baseUrl: string }) | null {
  if (!raw.baseUrl || !raw.languageCode) return null;
  const isAutoGenerated = raw.kind === 'asr' || (raw.vssId ?? '').startsWith('a.');
  const rawName = readRunsOrSimple(raw.name) || raw.languageCode;
  const languageName =
    isAutoGenerated && !rawName.toLowerCase().includes('autom')
      ? `${rawName} (automático)`
      : rawName;
  const trackKey = raw.vssId || `${raw.languageCode}:${raw.kind ?? 'manual'}:${idx}`;
  return {
    trackKey,
    languageCode: raw.languageCode,
    languageName,
    isAutoGenerated,
    isTranslatable: raw.isTranslatable !== false,
    vssId: raw.vssId ?? trackKey,
    baseUrl: raw.baseUrl,
  };
}

async function fetchAndroidCaptions(
  videoId: string,
  apiKey: string
): Promise<AndroidCaptionsPayload> {
  const res = await fetch(
    `https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'ANDROID',
            clientVersion: ANDROID_CLIENT_VERSION,
            hl: 'es',
          },
        },
        videoId,
      }),
      cache: 'no-store',
    }
  );

  if (!res.ok) {
    return { tracks: [], translationLanguages: [] };
  }

  const json = (await res.json()) as any;
  const listRenderer = json?.captions?.playerCaptionsTracklistRenderer;
  const rawTracks: RawCaptionTrack[] = listRenderer?.captionTracks ?? [];
  const rawTrans: RawTranslationLanguage[] = listRenderer?.translationLanguages ?? [];

  const tracks = rawTracks
    .map((t, idx) => normalizeSubtitleTrack(t, idx))
    .filter((t): t is SubtitleTrackOption & { baseUrl: string } => Boolean(t));

  const translationLanguages: TranslationLanguageOption[] = rawTrans
    .map((tl) => ({
      languageCode: tl.languageCode ?? '',
      languageName: readRunsOrSimple(tl.languageName) || tl.languageCode || '',
    }))
    .filter((tl) => Boolean(tl.languageCode));

  return { tracks, translationLanguages };
}

export async function fetchYouTubeWatchSession(
  videoId: string
): Promise<{
  session: WatchSessionContext;
  captions: AndroidCaptionsPayload;
}> {
  const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=es&bpctr=9999999999`;
  const res = await fetch(watchUrl, {
    headers: {
      'User-Agent': DESKTOP_UA,
      'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
      Cookie: 'SOCS=CAI',
    },
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(
      `No se pudo acceder al video de YouTube (HTTP ${res.status}). Verifica que el enlace sea público.`
    );
  }

  const html = await res.text();
  const apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1] ?? '';
  const clientVersion =
    html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1] ?? '2.20261202.10.00';
  const visitorData = html.match(/"VISITOR_DATA":"([^"]+)"/)?.[1] ?? '';

  if (!apiKey) {
    throw new Error(
      'YouTube no devolvió la configuración del reproductor. Intenta de nuevo en unos segundos.'
    );
  }

  const playerResponse = extractJsonObjectAfter(html, 'ytInitialPlayerResponse =');
  const initialData = extractJsonObjectAfter(html, 'ytInitialData =');

  const player = playerResponse as any;
  const playStatus = player?.playabilityStatus?.status;
  const details = player?.videoDetails ?? {};

  // Extract fallback title/channel from ytInitialData or HTML when player stream triggers datacenter bot-check (LOGIN_REQUIRED)
  const watchContents: any[] =
      (initialData as any)?.contents?.twoColumnWatchNextResults?.results?.results
      ?.contents ?? [];
  const primaryInfo = watchContents.find(
    (c) => c?.videoPrimaryInfoRenderer
  )?.videoPrimaryInfoRenderer;
  const secondaryInfo = watchContents.find(
    (c) => c?.videoSecondaryInfoRenderer
  )?.videoSecondaryInfoRenderer;

  const fallbackTitle =
    readRunsOrSimple(primaryInfo?.title) ||
    html.match(/<meta\s+name="title"\s+content="([^"]+)"/i)?.[1]?.trim() ||
    html.match(/<title>([^<]+)<\/title>/i)?.[1]?.replace(/\s*-\s*YouTube\s*$/i, '').trim() ||
    '';
  const fallbackChannel =
    readRunsOrSimple(secondaryInfo?.owner?.videoOwnerRenderer?.title) || '';

  const { token: commentsContinuation, countText: panelCountText } =
    findInitialCommentsToken(initialData);

  const lcRenderer = (initialData as any)?.contents?.twoColumnWatchNextResults
    ?.conversationBar?.liveChatRenderer;
  const liveChatIsReplay = Boolean(lcRenderer?.isReplay);
  const liveChatContinuation: string | null =
    lcRenderer?.continuations?.[0]?.reloadContinuationData?.continuation ?? null;

  if (
    (playStatus === 'ERROR' || playStatus === 'LOGIN_REQUIRED') &&
    !details?.title &&
    !fallbackTitle &&
    !commentsContinuation &&
    !liveChatContinuation
  ) {
    const reason =
      player?.playabilityStatus?.reason ||
      'Este video es privado, no existe o requiere inicio de sesión.';
    throw new Error(reason);
  }

  const thumbs: Array<{ url?: string }> = details?.thumbnail?.thumbnails ?? [];
  const bestThumb =
    thumbs[thumbs.length - 1]?.url ||
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  const durationNum = Number(details?.lengthSeconds);
  const durationSeconds =
    Number.isFinite(durationNum) && durationNum > 0 ? durationNum : null;

  const androidCaptions = await fetchAndroidCaptions(videoId, apiKey);
  const webFallbackTracks: Array<SubtitleTrackOption & { baseUrl: string }> =
    androidCaptions.tracks.length > 0
      ? androidCaptions.tracks
      : ((player?.captions?.playerCaptionsTracklistRenderer?.captionTracks ??
          []) as RawCaptionTrack[])
          .map((t, idx) => normalizeSubtitleTrack(t, idx))
          .filter((t): t is SubtitleTrackOption & { baseUrl: string } => Boolean(t));

  const webTransList = (
    (player?.captions?.playerCaptionsTracklistRenderer?.translationLanguages ??
      []) as RawTranslationLanguage[]
  )
    .map((tl) => ({
      languageCode: tl.languageCode ?? '',
      languageName: readRunsOrSimple(tl.languageName) || tl.languageCode || '',
    }))
    .filter((tl) => Boolean(tl.languageCode));

  const mergedTransMap = new Map<string, TranslationLanguageOption>();
  for (const tl of [...androidCaptions.translationLanguages, ...webTransList]) {
    if (!mergedTransMap.has(tl.languageCode)) {
      mergedTransMap.set(tl.languageCode, tl);
    }
  }
  const webFallbackTrans: TranslationLanguageOption[] = Array.from(
    mergedTransMap.values()
  ).sort((a, b) => a.languageName.localeCompare(b.languageName, 'es'));

  const video: YouTubeVideoMetadata = {
    videoId,
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
    title: details?.title || fallbackTitle || `Video de YouTube (${videoId})`,
    channelName: details?.author || fallbackChannel || 'Canal de YouTube',
    thumbnailUrl: bestThumb,
    durationSeconds,
    isLiveOrBroadcast: Boolean(
      details?.isLiveContent || details?.isLive || liveChatContinuation
    ),
    approxCommentCountText: panelCountText,
    approxCommentCount: parseApproxCount(panelCountText),
    hasCommentsSection: Boolean(commentsContinuation),
    hasLiveChat: Boolean(liveChatContinuation),
    liveChatIsReplay,
  };

  return {
    session: {
      apiKey,
      clientVersion,
      visitorData,
      video,
      commentsContinuation,
      liveChatContinuation,
      liveChatIsReplay,
    },
    captions: {
      tracks: webFallbackTracks,
      translationLanguages: webFallbackTrans,
    },
  };
}

const DEFAULT_TRANSLATION_LANGUAGES: TranslationLanguageOption[] = [
  { languageCode: 'es', languageName: 'Español' },
  { languageCode: 'en', languageName: 'Inglés' },
  { languageCode: 'pt', languageName: 'Portugués' },
  { languageCode: 'fr', languageName: 'Francés' },
  { languageCode: 'de', languageName: 'Alemán' },
  { languageCode: 'it', languageName: 'Italiano' },
  { languageCode: 'ja', languageName: 'Japonés' },
  { languageCode: 'ko', languageName: 'Coreano' },
  { languageCode: 'zh-Hans', languageName: 'Chino (simplificado)' },
  { languageCode: 'ru', languageName: 'Ruso' },
  { languageCode: 'ar', languageName: 'Árabe' },
  { languageCode: 'hi', languageName: 'Hindi' },
];

type MergedSubtitleTrack = SubtitleTrackOption & {
  baseUrl: string;
};

function mergePlayerAndDiscoveredTracks(
  playerTracks: Array<SubtitleTrackOption & { baseUrl: string }>,
  discoveredTracks: DiscoveredTranscriptTrack[]
): MergedSubtitleTrack[] {
  const result: MergedSubtitleTrack[] = [];
  const usedPlayerIndexes = new Set<number>();

  for (const disc of discoveredTracks) {
    const discNorm = disc.languageCode.trim().toLowerCase();
    const matchIdx = playerTracks.findIndex(
      (pt, idx) =>
        !usedPlayerIndexes.has(idx) &&
        pt.languageCode.trim().toLowerCase() === discNorm &&
        pt.isAutoGenerated === disc.isAutoGenerated
    );

    if (matchIdx !== -1) {
      usedPlayerIndexes.add(matchIdx);
      const pt = playerTracks[matchIdx];
      result.push({
        ...pt,
        languageName:
          pt.languageName && pt.languageName !== pt.languageCode
            ? pt.languageName
            : disc.languageName,
        isOriginal: disc.isOriginal,
        rawLabel: disc.label || undefined,
      });
    } else {
      const kindTag = disc.isAutoGenerated ? 'asr' : 'manual';
      result.push({
        trackKey: disc.vssId || `${disc.languageCode}:${kindTag}`,
        languageCode: disc.languageCode,
        languageName:
          disc.isAutoGenerated &&
          !disc.languageName.toLowerCase().includes('autom')
            ? `${disc.languageName} (automático)`
            : disc.languageName,
        isAutoGenerated: disc.isAutoGenerated,
        isTranslatable: true,
        vssId: disc.vssId || `${disc.languageCode}:${kindTag}`,
        isOriginal: disc.isOriginal,
        rawLabel: disc.label || undefined,
        baseUrl: '',
      });
    }
  }

  for (let i = 0; i < playerTracks.length; i += 1) {
    if (!usedPlayerIndexes.has(i)) {
      result.push({ ...playerTracks[i] });
    }
  }

  result.sort((a, b) => {
    if (Boolean(a.isOriginal) !== Boolean(b.isOriginal)) {
      return a.isOriginal ? -1 : 1;
    }
    if (a.isAutoGenerated !== b.isAutoGenerated) {
      return a.isAutoGenerated ? 1 : -1;
    }
    return a.languageName.localeCompare(b.languageName, 'es');
  });

  return result;
}

export async function inspectYouTubeVideo(
  videoId: string
): Promise<InspectVideoResponse> {
  const [watchResult, discovered] = await Promise.allSettled([
    fetchYouTubeWatchSession(videoId),
    discoverTranscriptLanguages(videoId),
  ]);

  if (watchResult.status === 'rejected' && discovered.status === 'rejected') {
    throw watchResult.reason;
  }

  const sessionVideo: YouTubeVideoMetadata =
    watchResult.status === 'fulfilled'
      ? watchResult.value.session.video
      : {
          videoId,
          canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
          title: `Video de YouTube (${videoId})`,
          channelName: 'Canal de YouTube',
          thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          durationSeconds: null,
          isLiveOrBroadcast: false,
          approxCommentCountText: null,
          approxCommentCount: null,
          hasCommentsSection: false,
          hasLiveChat: false,
          liveChatIsReplay: false,
        };

  const playerTracks =
    watchResult.status === 'fulfilled' ? watchResult.value.captions.tracks : [];
  const discoveredTracks =
    discovered.status === 'fulfilled' ? discovered.value.tracks : [];

  const mergedTracks = mergePlayerAndDiscoveredTracks(
    playerTracks,
    discoveredTracks
  );

  const translationLanguages =
    watchResult.status === 'fulfilled' &&
    watchResult.value.captions.translationLanguages.length > 0
      ? watchResult.value.captions.translationLanguages
      : DEFAULT_TRANSLATION_LANGUAGES;

  return {
    video: sessionVideo,
    subtitleTracks: mergedTracks.map((t) => ({
      trackKey: t.trackKey,
      languageCode: t.languageCode,
      languageName: t.languageName,
      isAutoGenerated: t.isAutoGenerated,
      isTranslatable: t.isTranslatable,
      vssId: t.vssId,
      isOriginal: t.isOriginal,
      rawLabel: t.rawLabel,
    })),
    translationLanguages,
  };
}

function parseJson3Events(payloadText: string): SubtitleCue[] {
  let data: any;
  try {
    data = JSON.parse(payloadText);
  } catch {
    return [];
  }

  const events: unknown[] = data?.events ?? [];
  const rawCues: Array<{ startMs: number; endMs: number; text: string }> = [];

  for (const ev of events) {
      const event = ev as any;
    if (!Array.isArray(event?.segs)) continue;
    const startMs = typeof event.tStartMs === 'number' ? event.tStartMs : 0;
    const durMs = typeof event.dDurationMs === 'number' ? event.dDurationMs : 2500;
    const text = event.segs
          .map((seg: any) => (typeof seg?.utf8 === 'string' ? seg.utf8 : ''))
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

  // Clamp overlapping end times gently so SRT players never flicker
  return rawCues.map((cue, idx) => {
    const next = rawCues[idx + 1];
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

export async function translateCuesViaGtx(
  cues: SubtitleCue[],
  sourceLang: string,
  targetLang: string
): Promise<SubtitleCue[]> {
  if (cues.length === 0) return [];
  const sl = sourceLang.split('-')[0] || 'auto';
  const tl = targetLang;
  const translatedTexts: string[] = [];
  const BATCH_SIZE = 32;

  for (let offset = 0; offset < cues.length; offset += BATCH_SIZE) {
    const chunk = cues.slice(offset, offset + BATCH_SIZE);
    const joined = chunk.map((c) => c.text.replace(/\n+/g, ' ')).join('\n');

    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(joined)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': DESKTOP_UA },
      cache: 'no-store',
    });

    if (!res.ok) {
      for (const c of chunk) translatedTexts.push(c.text);
      continue;
    }

      const data = (await res.json()) as any;
    const segments: unknown[] = Array.isArray(data?.[0]) ? data[0] : [];

    // Reconstruct per-input-line translations by counting line breaks in the echoed source segments
    const lines: string[] = [];
    let currentLine = '';

    for (const seg of segments) {
      if (!Array.isArray(seg)) continue;
      const trPart = typeof seg[0] === 'string' ? seg[0] : '';
      const srcPart = typeof seg[1] === 'string' ? seg[1] : '';

      const srcNewlineCount = (srcPart.match(/\n/g) ?? []).length;
      if (srcNewlineCount === 0) {
        currentLine += trPart;
      } else {
        const splitTr = trPart.split('\n');
        currentLine += splitTr[0] ?? '';
        lines.push(currentLine.trim());
        for (let k = 1; k < srcNewlineCount; k += 1) {
          lines.push((splitTr[k] ?? '').trim());
        }
        currentLine = splitTr.slice(srcNewlineCount).join(' ');
      }
    }
    if (currentLine.trim()) {
      lines.push(currentLine.trim());
    }

    for (let idx = 0; idx < chunk.length; idx += 1) {
      const candidate = lines[idx]?.trim();
      translatedTexts.push(candidate || chunk[idx].text);
    }
  }

  return cues.map((cue, idx) => ({
    ...cue,
    text: translatedTexts[idx] ?? cue.text,
  }));
}

function segmentsToSubtitleCues(segments: TranscriptSegment[]): SubtitleCue[] {
  const rawCues = segments
    .map((seg) => ({
      startMs: Math.max(0, Math.round(seg.start * 1000)),
      endMs: Math.max(
        250,
        Math.round((seg.start + Math.max(0.25, seg.duration || 2.5)) * 1000)
      ),
      text: seg.text.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim(),
    }))
    .filter((c) => c.text.length > 0);

  return rawCues.map((cue, idx) => {
    const next = rawCues[idx + 1];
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

export async function extractYouTubeSubtitles(params: {
  videoId: string;
  trackKey?: string;
  targetLanguageCode?: string | null;
}): Promise<SubtitleExtractionResult> {
  const [watchResult, discovered] = await Promise.all([
    fetchYouTubeWatchSession(params.videoId).catch(() => null),
    discoverTranscriptLanguages(params.videoId),
  ]);

  const playerTracks = watchResult?.captions.tracks ?? [];
  const mergedTracks = mergePlayerAndDiscoveredTracks(
    playerTracks,
    discovered.tracks
  );

  if (mergedTracks.length === 0) {
    throw new Error(
      'Este video no tiene subtítulos manuales ni transcripción automática disponibles en YouTube.'
    );
  }

  const chosenTrack =
    (params.trackKey
      ? mergedTracks.find((t) => t.trackKey === params.trackKey)
      : undefined) ??
    mergedTracks.find((t) => t.isOriginal && !t.isAutoGenerated) ??
    mergedTracks.find((t) => t.isOriginal) ??
    mergedTracks.find(
      (t) => t.languageCode.startsWith('es') && !t.isAutoGenerated
    ) ??
    mergedTracks.find((t) => t.languageCode.startsWith('es')) ??
    mergedTracks.find((t) => !t.isAutoGenerated) ??
    mergedTracks[0];

  const availableTranslationLangs =
    watchResult && watchResult.captions.translationLanguages.length > 0
      ? watchResult.captions.translationLanguages
      : DEFAULT_TRANSLATION_LANGUAGES;

  const targetLang = params.targetLanguageCode?.trim() || null;
  const needsTranslation =
    Boolean(targetLang) && targetLang !== chosenTrack.languageCode;

  const targetLangMeta = targetLang
    ? availableTranslationLangs.find((l) => l.languageCode === targetLang)
    : undefined;

  let cues: SubtitleCue[] = [];
  let usedTranslationFallback = false;

  if (needsTranslation && targetLang && chosenTrack.baseUrl) {
    try {
      const translatedUrl = new URL(chosenTrack.baseUrl);
      translatedUrl.searchParams.set('fmt', 'json3');
      translatedUrl.searchParams.set('tlang', targetLang);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      try {
        const trRes = await fetch(translatedUrl.toString(), {
          headers: { 'User-Agent': DESKTOP_UA },
          signal: controller.signal,
          cache: 'no-store',
        });
        if (trRes.ok) {
          const trText = await trRes.text();
          cues = parseJson3Events(trText);
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // Fall back cleanly to hybrid extraction + translation
    }
  }

  if (cues.length === 0) {
    const extracted = await extractTranscriptTrack({
      videoId: params.videoId,
      lang: chosenTrack.languageCode,
      kind: chosenTrack.isAutoGenerated ? 'asr' : 'manual',
      label: chosenTrack.rawLabel,
      signedBaseUrl: chosenTrack.baseUrl || undefined,
      knownTracks: discovered.tracks,
    });

    const baseCues = segmentsToSubtitleCues(extracted.segments);
    if (baseCues.length === 0) {
      throw new Error('No se encontraron líneas de subtítulos válidas en esta pista.');
    }

    if (needsTranslation && targetLang) {
      cues = await translateCuesViaGtx(
        baseCues,
        chosenTrack.languageCode,
        targetLang
      );
      usedTranslationFallback = true;
    } else {
      cues = baseCues;
    }
  }

  if (cues.length === 0) {
    throw new Error('No se encontraron líneas de subtítulos válidas en esta pista.');
  }

  return {
    videoId: params.videoId,
    trackKey: chosenTrack.trackKey,
    sourceLanguageCode: chosenTrack.languageCode,
    sourceLanguageName: chosenTrack.languageName,
    targetLanguageCode: needsTranslation ? targetLang : null,
    targetLanguageName: needsTranslation
      ? targetLangMeta?.languageName ?? targetLang
      : null,
    isAutoGenerated: chosenTrack.isAutoGenerated,
    isTranslated: needsTranslation,
    usedTranslationFallback,
    cues,
  };
}

function extractContinuationTokenFromItem(item: any): string | null {
  const token =
    item?.continuationItemRenderer?.continuationEndpoint?.continuationCommand
      ?.token ??
    item?.continuationItemRenderer?.button?.buttonRenderer?.command
      ?.continuationCommand?.token ??
    item?.continuationEndpoint?.continuationCommand?.token ??
    item?.button?.buttonRenderer?.command?.continuationCommand?.token;
  return typeof token === 'string' && token.trim() ? token.trim() : null;
}

function parseCommentEntityMap(json: any): Map<string, any> {
  const map = new Map<string, unknown>();
  const mutations: unknown[] =
    json?.frameworkUpdates?.entityBatchUpdate?.mutations ?? [];
  for (const m of mutations) {
    const payload = (m as any)?.payload?.commentEntityPayload;
    if (!payload) continue;
    if (typeof payload.key === 'string') {
      map.set(payload.key, payload);
    }
    const cid = payload?.properties?.commentId;
    if (typeof cid === 'string') {
      map.set(cid, payload);
    }
  }
  return map;
}

function parseThreadComment(
  entry: any,
  entityMap: Map<string, any>,
  isReply = false,
  parentId?: string
): {
  item: YouTubeCommentItem | null;
  repliesToken: string | null;
  inlineReplies: YouTubeCommentItem[];
} {
  let item: YouTubeCommentItem | null = null;

  // Support both commentThreadRenderer.commentViewModel.commentViewModel AND direct commentViewModel (used inside reply continuations)
  const vm =
    entry?.commentViewModel?.commentViewModel ?? entry?.commentViewModel;
  const legacyRenderer =
    entry?.comment?.commentRenderer ?? entry?.commentRenderer;

  const pinned = Boolean(
    vm?.pinnedText ||
      entry?.commentViewModel?.commentViewModel?.pinnedText ||
      legacyRenderer?.pinnedCommentBadge
  );

  if (vm && (vm.commentKey || vm.commentId)) {
    const entity =
      entityMap.get(vm.commentKey) ?? entityMap.get(vm.commentId);
    if (entity) {
      const props = entity.properties ?? {};
      const author = entity.author ?? {};
      const toolbar = entity.toolbar ?? {};
      const text = (props.content?.content ?? '').trim();
      if (text) {
        const replyCountNum = parseApproxCount(toolbar.replyCount ?? null) ?? 0;
        item = {
          id: props.commentId || vm.commentId || vm.commentKey,
          author: author.displayName || props.authorButtonA11y || 'Usuario',
          publishedText: props.publishedTime || '',
          likeCountText:
            toolbar.likeCountNotliked && toolbar.likeCountNotliked !== '0'
              ? String(toolbar.likeCountNotliked)
              : '',
          replyCount: replyCountNum,
          isPinned: pinned,
          isCreator: Boolean(author.isCreator),
          isReply,
          parentId,
          text,
        };
      }
    }
  }

  // Legacy fallback renderer
  if (!item && legacyRenderer) {
    const text = readRunsOrSimple(legacyRenderer.contentText);
    if (text) {
      item = {
        id: legacyRenderer.commentId || `${Date.now()}-${Math.random()}`,
        author: readRunsOrSimple(legacyRenderer.authorText) || 'Usuario',
        publishedText: readRunsOrSimple(legacyRenderer.publishedTimeText),
        likeCountText: readRunsOrSimple(legacyRenderer.voteCountText),
        replyCount:
          typeof legacyRenderer.replyCount === 'number'
            ? legacyRenderer.replyCount
            : 0,
        isPinned: pinned,
        isCreator: Boolean(legacyRenderer.authorIsChannelOwner),
        isReply,
        parentId,
        text,
      };
    }
  }

  const inlineReplies: YouTubeCommentItem[] = [];
  let repliesToken: string | null = null;
  const cReplies = entry?.replies?.commentRepliesRenderer;

  if (cReplies && item) {
    const replyContents: unknown[] = Array.isArray(cReplies.contents)
      ? cReplies.contents
      : [];
    for (const rc of replyContents) {
      const cont = extractContinuationTokenFromItem(rc);
      if (cont && !repliesToken) {
        repliesToken = cont;
      } else if (
        (rc as any)?.commentViewModel ||
        (rc as any)?.commentRenderer ||
        (rc as any)?.comment?.commentRenderer
      ) {
        const parsedInline = parseThreadComment(
          rc,
          entityMap,
          true,
          item.id
        );
        if (parsedInline.item) {
          inlineReplies.push(parsedInline.item);
        }
      }
    }

    if (!repliesToken && Array.isArray(cReplies.subThreads)) {
      for (const st of cReplies.subThreads) {
        const cont = extractContinuationTokenFromItem(st);
        if (cont && !repliesToken) {
          repliesToken = cont;
        } else {
          const parsedSub = parseThreadComment(
            (st as any)?.commentThreadRenderer ?? st,
            entityMap,
            true,
            item.id
          );
          if (parsedSub.item) {
            inlineReplies.push(parsedSub.item);
          }
        }
      }
    }

    if (!repliesToken) {
      repliesToken = extractContinuationTokenFromItem(cReplies.viewReplies);
    }
  }

  return { item, repliesToken, inlineReplies };
}

async function callInnertubeNext(
  apiKey: string,
  clientVersion: string,
  visitorData: string,
  continuation: string,
  videoId: string
): Promise<any> {
  const res = await fetch(
    `https://www.youtube.com/youtubei/v1/next?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': DESKTOP_UA,
        Origin: 'https://www.youtube.com',
        Referer: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
        Cookie: 'SOCS=CAI',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB',
            clientVersion,
            visitorData,
            hl: 'es',
          },
        },
        continuation,
      }),
      cache: 'no-store',
    }
  );

  if (res.status === 429) {
    throw new Error(
      'YouTube limitó temporalmente las peticiones rápidas. Puedes descargar lo extraído hasta ahora o reintentar en unos segundos.'
    );
  }
  if (!res.ok) {
    throw new Error(`Error al consultar comentarios en YouTube (HTTP ${res.status}).`);
  }
  return res.json();
}

async function fetchRepliesPages(params: {
  apiKey: string;
  clientVersion: string;
  visitorData: string;
  videoId: string;
  parentId: string;
  initialToken: string;
  maxPages: number;
}): Promise<{ replies: YouTubeCommentItem[]; nextToken: string | null }> {
  const replies: YouTubeCommentItem[] = [];
  const seenIds = new Set<string>();
  let token: string | null = params.initialToken;

  for (let p = 0; p < params.maxPages && token; p += 1) {
    const replyJson = await callInnertubeNext(
      params.apiKey,
      params.clientVersion,
      params.visitorData,
      token,
      params.videoId
    );
    const replyEntities = parseCommentEntityMap(replyJson);
    const replyEps: unknown[] = replyJson?.onResponseReceivedEndpoints ?? [];
    let nextReplyToken: string | null = null;

    for (const rep of replyEps) {
      const repItems: unknown[] =
        (rep as any)?.appendContinuationItemsAction?.continuationItems ??
        (rep as any)?.reloadContinuationItemsCommand?.continuationItems ??
        [];

      for (const rEntry of repItems) {
        const re = rEntry as any;
        const cont = extractContinuationTokenFromItem(re);
        if (cont) {
          nextReplyToken = cont;
          continue;
        }

        const candidate = re?.commentThreadRenderer ?? re;
        if (
          candidate?.commentViewModel ||
          candidate?.comment?.commentRenderer ||
          candidate?.commentRenderer
        ) {
          const { item: replyItem } = parseThreadComment(
            candidate,
            replyEntities,
            true,
            params.parentId
          );
          if (replyItem && !seenIds.has(replyItem.id)) {
            seenIds.add(replyItem.id);
            replies.push(replyItem);
          }
        }
      }
    }

    if (!nextReplyToken || nextReplyToken === token) {
      token = null;
      break;
    }
    token = nextReplyToken;
  }

  return { replies, nextToken: token };
}

export async function fetchYouTubeCommentRepliesBatch(params: {
  videoId: string;
  parentId: string;
  repliesCursor: string;
}): Promise<{
  parentId: string;
  items: YouTubeCommentItem[];
  repliesCursor: string | null;
  hasMoreReplies: boolean;
}> {
  let state: {
    apiKey: string;
    clientVersion: string;
    visitorData: string;
    token: string;
  };
  try {
    state = JSON.parse(params.repliesCursor);
  } catch {
    throw new Error('Cursor de respuestas inválido.');
  }

  const { replies, nextToken } = await fetchRepliesPages({
    apiKey: state.apiKey,
    clientVersion: state.clientVersion,
    visitorData: state.visitorData,
    videoId: params.videoId,
    parentId: params.parentId,
    initialToken: state.token,
    maxPages: 4,
  });

  const nextCursor = nextToken
    ? JSON.stringify({
        apiKey: state.apiKey,
        clientVersion: state.clientVersion,
        visitorData: state.visitorData,
        token: nextToken,
      })
    : null;

  return {
    parentId: params.parentId,
    items: replies,
    repliesCursor: nextCursor,
    hasMoreReplies: Boolean(nextCursor),
  };
}

export async function fetchYouTubeCommentsBatch(params: {
  videoId: string;
  cursor?: string | null;
  sortBy?: CommentSortMode;
  includeReplies?: boolean;
  maxItems?: number;
}): Promise<CommentsBatchResponse> {
  const sortBy: CommentSortMode = params.sortBy === 'newest' ? 'newest' : 'top';
  const maxItems = Math.min(200, Math.max(20, params.maxItems ?? 120));
  const includeReplies = params.includeReplies !== false;

  let state: CommentsCursorPayload;
  let totalCountText: string | null = null;

  if (params.cursor) {
    try {
      state = JSON.parse(params.cursor) as CommentsCursorPayload;
    } catch {
      throw new Error('Cursor de paginación de comentarios inválido.');
    }
  } else {
    const { session } = await fetchYouTubeWatchSession(params.videoId);
    totalCountText = session.video.approxCommentCountText;
    if (!session.commentsContinuation) {
      return {
        items: [],
        nextCursor: null,
        hasMore: false,
        totalCountText,
        sortBy,
      };
    }
    state = {
      apiKey: session.apiKey,
      clientVersion: session.clientVersion,
      visitorData: session.visitorData,
      token: session.commentsContinuation,
      sortBy,
      sortApplied: sortBy === 'top',
    };
  }

  const collected: YouTubeCommentItem[] = [];
  let parentCount = 0;
  let currentToken: string | null = state.token;
  let sortApplied = state.sortApplied;
  const MAX_PAGES_PER_CALL = 5;

  for (let page = 0; page < MAX_PAGES_PER_CALL && currentToken; page += 1) {
    const json = await callInnertubeNext(
      state.apiKey,
      state.clientVersion,
      state.visitorData,
      currentToken,
      params.videoId
    );

    const endpoints: unknown[] = json?.onResponseReceivedEndpoints ?? [];

    // Check if header has countText and sortMenu (Top vs Newest)
    if (!sortApplied || !totalCountText) {
      for (const ep of endpoints) {
        const endpoint = ep as any;
        const headerItems: unknown[] =
          endpoint?.reloadContinuationItemsCommand?.continuationItems ?? [];
        for (const hi of headerItems) {
          const header = (hi as any)?.commentsHeaderRenderer;
          if (!header) continue;
          const headerCount = readRunsOrSimple(header.countText);
          if (headerCount) totalCountText = headerCount;
          if (!sortApplied && state.sortBy === 'newest') {
            const subItems: Array<{
              selected?: boolean;
              serviceEndpoint?: {
                continuationCommand?: { token?: string };
              };
            }> = header?.sortMenu?.sortFilterSubMenuRenderer?.subMenuItems ?? [];
            const newestEntry = subItems[1];
            const newestToken =
              newestEntry?.serviceEndpoint?.continuationCommand?.token;
            if (newestToken && !newestEntry?.selected) {
              currentToken = newestToken;
              sortApplied = true;
              break;
            }
          }
          sortApplied = true;
        }
      }
      // If we switched sort order to Newest, fetch again from the Newest token before collecting items
      if (state.sortBy === 'newest' && currentToken !== state.token && page === 0) {
        state = { ...state, token: currentToken, sortApplied: true };
        continue;
      }
    }

    const entityMap = parseCommentEntityMap(json);
    let nextToken: string | null = null;
    const pageThreads: Array<{
      parent: YouTubeCommentItem;
      repliesToken: string | null;
      inlineReplies: YouTubeCommentItem[];
    }> = [];

    for (const ep of endpoints) {
      const endpoint = ep as any;
      const items: unknown[] =
        endpoint?.reloadContinuationItemsCommand?.continuationItems ??
        endpoint?.appendContinuationItemsAction?.continuationItems ??
        [];

      for (const entry of items) {
        const e = entry as any;
        if (e?.commentThreadRenderer) {
          const { item, repliesToken, inlineReplies } = parseThreadComment(
            e.commentThreadRenderer,
            entityMap
          );
          if (item) {
            pageThreads.push({
              parent: item,
              repliesToken,
              inlineReplies,
            });
          }
        } else if (e?.continuationItemRenderer) {
          const t = extractContinuationTokenFromItem(e);
          if (t) {
            nextToken = t;
          }
        }
      }
    }

    // Fetch replies concurrently in small pools so threads remain crisp and fast
    const threadRepliesMap = new Map<
      string,
      { replies: YouTubeCommentItem[]; nextCursor: string | null }
    >();

    if (includeReplies) {
      const threadsWithTokens = pageThreads.filter((t) => Boolean(t.repliesToken));
      const CONCURRENCY = 5;
      for (let i = 0; i < threadsWithTokens.length; i += CONCURRENCY) {
        const slice = threadsWithTokens.slice(i, i + CONCURRENCY);
        await Promise.all(
          slice.map(async (t) => {
            if (!t.repliesToken) return;
            try {
              const { replies, nextToken: nextReplyTok } =
                await fetchRepliesPages({
                  apiKey: state.apiKey,
                  clientVersion: state.clientVersion,
                  visitorData: state.visitorData,
                  videoId: params.videoId,
                  parentId: t.parent.id,
                  initialToken: t.repliesToken,
                  maxPages: 3,
                });
              const nextCursor = nextReplyTok
                ? JSON.stringify({
                    apiKey: state.apiKey,
                    clientVersion: state.clientVersion,
                    visitorData: state.visitorData,
                    token: nextReplyTok,
                  })
                : null;
              threadRepliesMap.set(t.parent.id, { replies, nextCursor });
            } catch {
              // Skip individual reply thread failures gracefully
            }
          })
        );
      }
    }

    for (const t of pageThreads) {
      const replyData = threadRepliesMap.get(t.parent.id);
      const mergedReplies = [...t.inlineReplies];
      const seenReplyIds = new Set(mergedReplies.map((r) => r.id));
      for (const r of replyData?.replies ?? []) {
        if (!seenReplyIds.has(r.id)) {
          seenReplyIds.add(r.id);
          mergedReplies.push(r);
        }
      }

      const parentWithCursor: YouTubeCommentItem = {
        ...t.parent,
        repliesCursor: replyData?.nextCursor ?? null,
        hasMoreReplies: Boolean(replyData?.nextCursor),
      };

      collected.push(parentWithCursor);
      parentCount += 1;
      for (const r of mergedReplies) {
        collected.push(r);
      }
    }

    currentToken = nextToken;
    if (parentCount >= maxItems || !currentToken) {
      break;
    }
  }

  const nextCursor: string | null = currentToken
    ? JSON.stringify({
        ...state,
        token: currentToken,
        sortApplied: true,
      } satisfies CommentsCursorPayload)
    : null;

  return {
    items: collected,
    nextCursor,
    hasMore: Boolean(nextCursor),
    totalCountText,
    sortBy: state.sortBy,
  };
}

function extractLiveMessageItem(
  renderer: any,
  kind: 'text' | 'paid' | 'member',
  offsetMs: number | null
): YouTubeLiveMessageItem | null {
  if (!renderer) return null;
  const id: string = renderer.id || `${Date.now()}-${Math.random()}`;
  const author = readRunsOrSimple(renderer.authorName) || 'Usuario';

  const runs: any[] =
    renderer?.message?.runs ?? renderer?.headerSubtext?.runs ?? [];
  const messageText = runs
    .map((r) => {
      if (typeof r?.text === 'string') return r.text;
      if (r?.emoji?.shortcuts?.[0]) return r.emoji.shortcuts[0];
      return '';
    })
    .join('')
    .trim();

  const superChatAmount =
    kind === 'paid' ? readRunsOrSimple(renderer.purchaseAmountText) : undefined;
  const finalMessage =
    kind === 'member' && !messageText
      ? 'Se unió como miembro del canal'
      : messageText || (superChatAmount ? `SuperChat ${superChatAmount}` : '');

  if (!finalMessage) return null;

  const badges: string[] = [];
  const rawBadges: unknown[] = renderer.authorBadges ?? [];
  for (const b of rawBadges) {
    const label = (b as any)?.liveChatAuthorBadgeRenderer?.tooltip;
    if (typeof label === 'string' && label.trim()) {
      badges.push(label.trim());
    }
  }

  const timestampText =
    offsetMs !== null
      ? formatClockTimestamp(offsetMs)
      : readRunsOrSimple(renderer.timestampText);

  // Detect @mention reply target if message starts with @Author
  const mentionMatch = finalMessage.match(/^@([^\s,.:;!?]+(?:\s[^\s,.:;!?]+){0,2})/);
  const replyToAuthor = mentionMatch ? mentionMatch[1].trim() : undefined;

  return {
    id,
    author,
    timestampText,
    offsetMs,
    badges,
    superChatAmount,
    message: finalMessage,
    replyToAuthor,
    isReply: Boolean(replyToAuthor),
  };
}

export async function fetchYouTubeLiveChatBatch(params: {
  videoId: string;
  cursor?: string | null;
  maxItems?: number;
}): Promise<LiveChatBatchResponse> {
  const maxItems = Math.min(250, Math.max(30, params.maxItems ?? 150));

  let state: LiveChatCursorPayload;
  if (params.cursor) {
    try {
      state = JSON.parse(params.cursor) as LiveChatCursorPayload;
    } catch {
      throw new Error('Cursor de chat en vivo inválido.');
    }
  } else {
    const { session } = await fetchYouTubeWatchSession(params.videoId);
    if (!session.liveChatContinuation) {
      return {
        available: false,
        isReplay: false,
        items: [],
        nextCursor: null,
        hasMore: false,
      };
    }
    state = {
      apiKey: session.apiKey,
      clientVersion: session.clientVersion,
      visitorData: session.visitorData,
      token: session.liveChatContinuation,
      isReplay: session.liveChatIsReplay,
      playerOffsetMs: '0',
      seenIds: [],
    };
  }

  const seenSet = new Set<string>(state.seenIds);
  const collected: YouTubeLiveMessageItem[] = [];
  let currentToken: string | null = state.token;
  let playerOffsetMs = state.playerOffsetMs;
  const MAX_PAGES_PER_CALL = 5;

  const endpointName = state.isReplay
    ? 'get_live_chat_replay'
    : 'get_live_chat';

  for (let page = 0; page < MAX_PAGES_PER_CALL && currentToken; page += 1) {
      const body: Record<string, any> = {
      context: {
        client: {
          clientName: 'WEB',
          clientVersion: state.clientVersion,
          visitorData: state.visitorData,
          hl: 'es',
        },
      },
      continuation: currentToken,
    };

    if (state.isReplay) {
      body.currentPlayerState = { playerOffsetMs };
    }

    const res = await fetch(
      `https://www.youtube.com/youtubei/v1/live_chat/${endpointName}?key=${encodeURIComponent(state.apiKey)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': DESKTOP_UA,
          Origin: 'https://www.youtube.com',
          Referer: `https://www.youtube.com/watch?v=${encodeURIComponent(params.videoId)}`,
          Cookie: 'SOCS=CAI',
        },
        body: JSON.stringify(body),
        cache: 'no-store',
      }
    );

    if (res.status === 429) {
      throw new Error(
        'YouTube limitó temporalmente las peticiones de chat en vivo. Conservamos los mensajes ya extraídos.'
      );
    }
    if (!res.ok) {
      throw new Error(`Error al consultar chat en vivo (HTTP ${res.status}).`);
    }

      const json = (await res.json()) as any;
    const lcCont = json?.continuationContents?.liveChatContinuation;
    const actions: unknown[] = lcCont?.actions ?? [];

    let newItemsInPage = 0;

    for (const act of actions) {
          const action = act as any;
      let offsetMs: number | null = null;
          let innerActions: any[] = [];

      if (action?.replayChatItemAction) {
        const rawOffset = action.replayChatItemAction.videoOffsetTimeMsec;
        if (rawOffset !== undefined) {
          const parsedOffset = Number(rawOffset);
          if (Number.isFinite(parsedOffset) && parsedOffset >= 0) {
            offsetMs = parsedOffset;
            playerOffsetMs = String(parsedOffset);
          }
        }
        innerActions = action.replayChatItemAction.actions ?? [];
      } else {
        innerActions = [action];
      }

      for (const inner of innerActions) {
        const item = inner?.addChatItemAction?.item;
        if (!item) continue;

        let parsed: YouTubeLiveMessageItem | null = null;
        if (item.liveChatTextMessageRenderer) {
          parsed = extractLiveMessageItem(
            item.liveChatTextMessageRenderer,
            'text',
            offsetMs
          );
        } else if (item.liveChatPaidMessageRenderer) {
          parsed = extractLiveMessageItem(
            item.liveChatPaidMessageRenderer,
            'paid',
            offsetMs
          );
        } else if (item.liveChatMembershipItemRenderer) {
          parsed = extractLiveMessageItem(
            item.liveChatMembershipItemRenderer,
            'member',
            offsetMs
          );
        }

        if (parsed && !seenSet.has(parsed.id)) {
          seenSet.add(parsed.id);
          collected.push(parsed);
          newItemsInPage += 1;
        }
      }
    }

    const nextConts: unknown[] = lcCont?.continuations ?? [];
    let nextToken: string | null = null;
    for (const nc of nextConts) {
          const c = nc as any;
      const cand =
        c?.liveChatReplayContinuationData?.continuation ??
        c?.timedContinuationData?.continuation ??
        c?.invalidationContinuationData?.continuation ??
        c?.reloadContinuationData?.continuation;
      if (typeof cand === 'string' && cand) {
        nextToken = cand;
        break;
      }
    }

    if (nextToken === currentToken) {
      currentToken = null;
      break;
    }
    currentToken = nextToken;

    // For active non-replay streams, if a poll yielded no new messages, return control to UI
    if (!state.isReplay && newItemsInPage === 0) {
      break;
    }
    // For replay, if page yielded 0 items and 0 actions, we reached end
    if (state.isReplay && actions.length === 0) {
      currentToken = null;
      break;
    }
    if (collected.length >= maxItems || !currentToken) {
      break;
    }
  }

  // Keep seenIds compact across batches (last 200 IDs prevents boundary duplicates cleanly)
  const compactSeen = Array.from(seenSet).slice(-200);
  const nextCursor: string | null = currentToken
    ? JSON.stringify({
        ...state,
        token: currentToken,
        playerOffsetMs,
        seenIds: compactSeen,
      } satisfies LiveChatCursorPayload)
    : null;

  return {
    available: true,
    isReplay: state.isReplay,
    items: collected,
    nextCursor,
    hasMore: Boolean(nextCursor),
  };
}
