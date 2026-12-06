import { NextRequest, NextResponse } from 'next/server';
import { extractYouTubeSubtitles } from '@/lib/yt-extractor/server-innertube';
import { isValidYouTubeVideoId } from '@/lib/yt-extractor/url';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      videoId?: string;
      trackKey?: string;
      targetLanguageCode?: string | null;
    };

    const videoId = typeof body?.videoId === 'string' ? body.videoId.trim() : '';
    if (!isValidYouTubeVideoId(videoId)) {
      return NextResponse.json(
        { error: 'ID de video de YouTube inválido.' },
        { status: 400 }
      );
    }

    const result = await extractYouTubeSubtitles({
      videoId,
      trackKey: typeof body?.trackKey === 'string' ? body.trackKey : undefined,
      targetLanguageCode:
        typeof body?.targetLanguageCode === 'string'
          ? body.targetLanguageCode
          : null,
    });

    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'No se pudieron extraer los subtítulos del video.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
