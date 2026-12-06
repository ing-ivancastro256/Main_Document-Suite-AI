import { NextRequest, NextResponse } from 'next/server';
import { fetchYouTubeLiveChatBatch } from '@/lib/yt-extractor/server-innertube';
import { isValidYouTubeVideoId } from '@/lib/yt-extractor/url';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      videoId?: string;
      cursor?: string | null;
      maxItems?: number;
    };

    const videoId = typeof body?.videoId === 'string' ? body.videoId.trim() : '';
    if (!isValidYouTubeVideoId(videoId)) {
      return NextResponse.json(
        { error: 'ID de video de YouTube inválido.' },
        { status: 400 }
      );
    }

    const maxItems =
      typeof body?.maxItems === 'number' && Number.isFinite(body.maxItems)
        ? body.maxItems
        : 150;

    const batch = await fetchYouTubeLiveChatBatch({
      videoId,
      cursor: typeof body?.cursor === 'string' ? body.cursor : null,
      maxItems,
    });

    return NextResponse.json(batch);
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'No se pudieron extraer los comentarios en vivo del video.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
