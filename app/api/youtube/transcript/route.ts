import { NextRequest, NextResponse } from 'next/server';
import {
  discoverTranscriptLanguages,
  extractTranscriptTrack,
} from '@/lib/yt-extractor/youtube-transcript-engine';
import { isValidYouTubeVideoId, parseYouTubeUrl } from '@/lib/yt-extractor/url';

export const runtime = 'nodejs';

function resolveVideoId(rawId?: string | null, rawUrl?: string | null): string | null {
  const candidateId = typeof rawId === 'string' ? rawId.trim() : '';
  if (candidateId && isValidYouTubeVideoId(candidateId)) {
    return candidateId;
  }
  const candidateUrl = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (candidateUrl) {
    const parsed = parseYouTubeUrl(candidateUrl);
    if (parsed) return parsed.videoId;
  }
  if (candidateId) {
    const parsedFromIdField = parseYouTubeUrl(candidateId);
    if (parsedFromIdField) return parsedFromIdField.videoId;
  }
  return null;
}

async function handleTranscriptRequest(params: {
  videoId?: string | null;
  url?: string | null;
  action?: string | null;
  lang?: string | null;
  kind?: string | null;
  label?: string | null;
}) {
  const videoId = resolveVideoId(params.videoId, params.url);
  if (!videoId) {
    return NextResponse.json(
      { error: 'Se requiere un videoId o URL válida de YouTube.' },
      { status: 400 }
    );
  }

  if (params.action === 'languages') {
    const languages = await discoverTranscriptLanguages(videoId);
    return NextResponse.json(languages);
  }

  const kindNormalized =
    params.kind === 'asr'
      ? 'asr'
      : params.kind === 'manual'
        ? 'manual'
        : undefined;

  const result = await extractTranscriptTrack({
    videoId,
    lang: params.lang?.trim() || undefined,
    kind: kindNormalized,
    label: params.label?.trim() || undefined,
  });

  return NextResponse.json(result);
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    return await handleTranscriptRequest({
      videoId: searchParams.get('videoId'),
      url: searchParams.get('url'),
      action: searchParams.get('action'),
      lang: searchParams.get('lang'),
      kind: searchParams.get('kind'),
      label: searchParams.get('label'),
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'No se pudo obtener la transcripción de YouTube.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      videoId?: string;
      url?: string;
      action?: string;
      lang?: string;
      kind?: string;
      label?: string;
    };

    return await handleTranscriptRequest({
      videoId: body?.videoId ?? null,
      url: body?.url ?? null,
      action: body?.action ?? null,
      lang: body?.lang ?? null,
      kind: body?.kind ?? null,
      label: body?.label ?? null,
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'No se pudo obtener la transcripción de YouTube.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
