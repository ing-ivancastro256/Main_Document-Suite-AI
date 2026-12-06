import { NextRequest, NextResponse } from 'next/server';
import { inspectYouTubeVideo } from '@/lib/yt-extractor/server-innertube';
import { parseYouTubeUrl } from '@/lib/yt-extractor/url';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { url?: string };
    const rawUrl = typeof body?.url === 'string' ? body.url : '';
    const parsed = parseYouTubeUrl(rawUrl);

    if (!parsed) {
      return NextResponse.json(
        {
          error:
            'El enlace no parece una URL válida de YouTube. Acepta watch?v=, youtu.be/, /live/, /shorts/ o el ID de 11 caracteres.',
        },
        { status: 400 }
      );
    }

    const data = await inspectYouTubeVideo(parsed.videoId);
    return NextResponse.json(data);
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'No se pudo inspeccionar el video de YouTube.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
