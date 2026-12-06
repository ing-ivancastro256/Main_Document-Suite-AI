import { NextRequest, NextResponse } from 'next/server';
import {
  fetchYouTubeCommentRepliesBatch,
  fetchYouTubeCommentsBatch,
} from '@/lib/yt-extractor/server-innertube';
import type { CommentSortMode } from '@/lib/yt-extractor/types';
import { isValidYouTubeVideoId } from '@/lib/yt-extractor/url';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      videoId?: string;
      cursor?: string | null;
      repliesCursor?: string | null;
      parentId?: string | null;
      sortBy?: CommentSortMode;
      includeReplies?: boolean;
      maxItems?: number;
    };

    const videoId = typeof body?.videoId === 'string' ? body.videoId.trim() : '';
    if (!isValidYouTubeVideoId(videoId)) {
      return NextResponse.json(
        { error: 'ID de video de YouTube inválido.' },
        { status: 400 }
      );
    }

    if (typeof body?.repliesCursor === 'string' && body.repliesCursor.trim()) {
      const parentId =
        typeof body?.parentId === 'string' ? body.parentId.trim() : '';
      if (!parentId) {
        return NextResponse.json(
          { error: 'Se requiere parentId para cargar más respuestas.' },
          { status: 400 }
        );
      }
      const replyBatch = await fetchYouTubeCommentRepliesBatch({
        videoId,
        parentId,
        repliesCursor: body.repliesCursor,
      });
      return NextResponse.json(replyBatch);
    }

    const sortBy: CommentSortMode =
      body?.sortBy === 'newest' ? 'newest' : 'top';
    const maxItems =
      typeof body?.maxItems === 'number' && Number.isFinite(body.maxItems)
        ? body.maxItems
        : 120;

    const batch = await fetchYouTubeCommentsBatch({
      videoId,
      cursor: typeof body?.cursor === 'string' ? body.cursor : null,
      sortBy,
      includeReplies: body?.includeReplies !== false,
      maxItems,
    });

    return NextResponse.json(batch);
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'No se pudieron extraer los comentarios del video.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
