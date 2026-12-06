import { NextRequest, NextResponse } from 'next/server';
import { translateCuesViaGtx } from '@/lib/yt-extractor/server-innertube';
import type { SubtitleCue } from '@/lib/yt-extractor/types';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      cues?: SubtitleCue[];
      sourceLanguageCode?: string;
      targetLanguageCode?: string;
    };

    const cues = Array.isArray(body?.cues) ? body.cues : [];
    const sourceLang =
      typeof body?.sourceLanguageCode === 'string' &&
      body.sourceLanguageCode.trim()
        ? body.sourceLanguageCode.trim()
        : 'auto';
    const targetLang =
      typeof body?.targetLanguageCode === 'string'
        ? body.targetLanguageCode.trim()
        : '';

    if (cues.length === 0 || !targetLang) {
      return NextResponse.json(
        { error: 'Faltan subtítulos o idioma destino para traducir.' },
        { status: 400 }
      );
    }

    const translated = await translateCuesViaGtx(cues, sourceLang, targetLang);
    return NextResponse.json({ cues: translated });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'No se pudieron traducir los subtítulos.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
