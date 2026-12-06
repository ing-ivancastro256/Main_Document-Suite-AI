import type {
  CommentDownloadLimit,
  CommentSortMode,
  SubtitleCue,
  YouTubeCommentItem,
  YouTubeLiveMessageItem,
  YouTubeVideoMetadata,
} from '@/lib/yt-extractor/types';

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

function pad3(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(3, '0');
}

export function formatSrtTimestamp(totalMs: number): string {
  const safe = Math.max(0, Math.floor(totalMs));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const ms = safe % 1000;
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)},${pad3(ms)}`;
}

export function formatClockTimestamp(totalMs: number): string {
  const safe = Math.max(0, Math.floor(totalMs));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  if (hours > 0) {
    return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
  }
  return `${pad2(minutes)}:${pad2(seconds)}`;
}

export function formatDurationLabel(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return 'En vivo / N/D';
  return formatClockTimestamp(seconds * 1000);
}

/**
 * Removes repeated overlapping rolling lines commonly emitted by YouTube ASR captions,
 * keeping accurate timestamps for clean TXT reading.
 */
export function deduplicateSubtitleCues(cues: SubtitleCue[]): SubtitleCue[] {
  const result: SubtitleCue[] = [];
  let prevNormalized = '';

  for (const cue of cues) {
    const cleanText = cue.text.replace(/\s+/g, ' ').trim();
    if (!cleanText) continue;
    const norm = cleanText.toLowerCase();

    if (norm === prevNormalized) {
      continue;
    }

    // Check if the previous cue is a strict prefix of this rolling cue
    if (
      prevNormalized &&
      norm.startsWith(prevNormalized) &&
      result.length > 0 &&
      cue.startMs - result[result.length - 1].startMs <= 6000
    ) {
      const suffix = cleanText.slice(result[result.length - 1].text.length).trim();
      if (!suffix) {
        result[result.length - 1] = {
          ...result[result.length - 1],
          endMs: Math.max(result[result.length - 1].endMs, cue.endMs),
        };
        continue;
      }
      result.push({
        ...cue,
        index: result.length + 1,
        text: suffix,
      });
      prevNormalized = norm;
      continue;
    }

    result.push({
      ...cue,
      index: result.length + 1,
      text: cleanText,
    });
    prevNormalized = norm;
  }

  return result;
}

export function formatSubtitlesAsSrt(cues: SubtitleCue[]): string {
  if (cues.length === 0) return '';
  return cues
    .map((cue, idx) => {
      const start = formatSrtTimestamp(cue.startMs);
      const end = formatSrtTimestamp(Math.max(cue.endMs, cue.startMs + 400));
      return `${idx + 1}\n${start} --> ${end}\n${cue.text}`;
    })
    .join('\n\n')
    .concat('\n');
}

export function formatSubtitlesAsTimestampedTxt(
  cues: SubtitleCue[],
  options?: { deduplicate?: boolean }
): string {
  if (cues.length === 0) return '';
  const source = options?.deduplicate ? deduplicateSubtitleCues(cues) : cues;
  return source
    .map((cue) => `[${formatClockTimestamp(cue.startMs)}] ${cue.text}`)
    .join('\n')
    .concat('\n');
}

export function sliceByDownloadLimit<T>(
  items: T[],
  limit: CommentDownloadLimit
): T[] {
  if (limit === 'all') return items;
  return items.slice(0, limit);
}

interface CommentThreadGroup {
  parent: YouTubeCommentItem;
  replies: YouTubeCommentItem[];
}

function groupCommentsForExport(items: YouTubeCommentItem[]): {
  threads: CommentThreadGroup[];
  orphanReplies: YouTubeCommentItem[];
} {
  const parentMap = new Map<string, CommentThreadGroup>();
  const threads: CommentThreadGroup[] = [];
  const orphanReplies: YouTubeCommentItem[] = [];

  for (const item of items) {
    if (!item.isReply) {
      const group: CommentThreadGroup = { parent: item, replies: [] };
      parentMap.set(item.id, group);
      threads.push(group);
    }
  }

  for (const item of items) {
    if (item.isReply) {
      const target = item.parentId ? parentMap.get(item.parentId) : undefined;
      if (target) {
        target.replies.push(item);
      } else {
        orphanReplies.push(item);
      }
    }
  }

  return { threads, orphanReplies };
}

export function formatCommentsAsTxt(
  items: YouTubeCommentItem[],
  video: YouTubeVideoMetadata
): string {
  const parentsTotal = items.filter((c) => !c.isReply).length;
  const repliesTotal = items.filter((c) => c.isReply).length;
  const { threads, orphanReplies } = groupCommentsForExport(items);

  const lines: string[] = [
    `TÍTULO: ${video.title}`,
    `CANAL: ${video.channelName}`,
    `URL: ${video.canonicalUrl}`,
    `COMENTARIOS PRINCIPALES: ${parentsTotal.toLocaleString('es-ES')}`,
    `RESPUESTAS INCLUIDAS: ${repliesTotal.toLocaleString('es-ES')}`,
    `TOTAL EXPORTADO: ${items.length.toLocaleString('es-ES')}`,
    `FECHA DE EXPORTACIÓN: ${new Date().toLocaleString('es-ES')}`,
    '='.repeat(60),
    '',
  ];

  threads.forEach((thread, idx) => {
    const item = thread.parent;
    const flags: string[] = [];
    if (item.isPinned) flags.push('Fijado');
    if (item.isCreator) flags.push('Creador');
    const flagPart = flags.length > 0 ? ` [${flags.join(', ')}]` : '';
    const likesPart = item.likeCountText ? ` · ${item.likeCountText} likes` : '';
    const repliesPart =
      item.replyCount > 0 ? ` · ${item.replyCount} respuestas` : '';

    lines.push(
      `#${idx + 1} ${item.author}${flagPart} (${item.publishedText || 's/f'}${likesPart}${repliesPart})`
    );
    lines.push(item.text);

    thread.replies.forEach((reply, rIdx) => {
      const rFlags: string[] = ['Respuesta'];
      if (reply.isCreator) rFlags.push('Creador');
      const rLikes = reply.likeCountText ? ` · ${reply.likeCountText} likes` : '';
      lines.push('');
      lines.push(
        `   ↳ #${idx + 1}.${rIdx + 1} ${reply.author} [${rFlags.join(', ')}] (${reply.publishedText || 's/f'}${rLikes})`
      );
      lines.push(`     ${reply.text.replace(/\n+/g, '\n     ')}`);
    });

    lines.push('');
    lines.push('-'.repeat(40));
    lines.push('');
  });

  orphanReplies.forEach((reply, idx) => {
    const rFlags: string[] = ['Respuesta'];
    if (reply.isCreator) rFlags.push('Creador');
    const rLikes = reply.likeCountText ? ` · ${reply.likeCountText} likes` : '';
    lines.push(
      `   ↳ [Respuesta #${idx + 1}] ${reply.author} [${rFlags.join(', ')}] (${reply.publishedText || 's/f'}${rLikes})`
    );
    lines.push(`     ${reply.text.replace(/\n+/g, '\n     ')}`);
    lines.push('');
  });

  return lines.join('\n');
}

export function formatCommentsAsMarkdown(
  items: YouTubeCommentItem[],
  video: YouTubeVideoMetadata,
  options?: { sortBy?: CommentSortMode; totalAvailableText?: string | null }
): string {
  const sortLabel =
    options?.sortBy === 'newest' ? 'Más recientes' : 'Destacados';
  const parentsTotal = items.filter((c) => !c.isReply).length;
  const repliesTotal = items.filter((c) => c.isReply).length;
  const { threads, orphanReplies } = groupCommentsForExport(items);

  const lines: string[] = [
    `# Comentarios de YouTube: ${video.title}`,
    '',
    `- **Canal:** ${video.channelName}`,
    `- **URL:** ${video.canonicalUrl}`,
    `- **Orden:** ${sortLabel}`,
    ...(options?.totalAvailableText
      ? [`- **Total reportado en YouTube:** ${options.totalAvailableText}`]
      : []),
    `- **Comentarios principales:** ${parentsTotal.toLocaleString('es-ES')}`,
    `- **Respuestas incluidas:** ${repliesTotal.toLocaleString('es-ES')}`,
    `- **Total exportado:** ${items.length.toLocaleString('es-ES')}`,
    `- **Fecha de extracción:** ${new Date().toLocaleString('es-ES')}`,
    '',
    '---',
    '',
  ];

  threads.forEach((thread, idx) => {
    const item = thread.parent;
    const badges: string[] = [];
    if (item.isPinned) badges.push('Fijado');
    if (item.isCreator) badges.push('Creador');
    const meta = [
      item.publishedText || 'Sin fecha',
      ...(item.likeCountText ? [`${item.likeCountText} likes`] : []),
      ...(item.replyCount > 0 ? [`${item.replyCount} respuestas`] : []),
      ...badges,
    ].join(' · ');

    lines.push(`### ${idx + 1}. ${item.author}`);
    lines.push(`_${meta}_`);
    lines.push('');
    lines.push(item.text);

    if (thread.replies.length > 0) {
      lines.push('');
      thread.replies.forEach((reply) => {
        const rBadges: string[] = ['Respuesta'];
        if (reply.isCreator) rBadges.push('Creador');
        const rMeta = [
          reply.publishedText || 'Sin fecha',
          ...(reply.likeCountText ? [`${reply.likeCountText} likes`] : []),
          ...rBadges,
        ].join(' · ');
        lines.push(`  - **↳ ${reply.author}** _(${rMeta})_`);
        lines.push(`    > ${reply.text.replace(/\n+/g, '\n    > ')}`);
      });
    }

    lines.push('');
  });

  if (orphanReplies.length > 0) {
    lines.push('### Respuestas seleccionadas individualmente');
    lines.push('');
    orphanReplies.forEach((reply) => {
      const rBadges: string[] = ['Respuesta'];
      if (reply.isCreator) rBadges.push('Creador');
      const rMeta = [
        reply.publishedText || 'Sin fecha',
        ...(reply.likeCountText ? [`${reply.likeCountText} likes`] : []),
        ...rBadges,
      ].join(' · ');
      lines.push(`  - **↳ ${reply.author}** _(${rMeta})_`);
      lines.push(`    > ${reply.text.replace(/\n+/g, '\n    > ')}`);
      lines.push('');
    });
  }

  return lines.join('\n');
}

export function formatLiveMessagesAsTxt(
  items: YouTubeLiveMessageItem[],
  video: YouTubeVideoMetadata,
  isReplay: boolean
): string {
  const lines: string[] = [
    `TÍTULO: ${video.title}`,
    `CANAL: ${video.channelName}`,
    `URL: ${video.canonicalUrl}`,
    `TIPO: ${isReplay ? 'Repetición de Chat en Vivo' : 'Chat en Vivo Activo'}`,
    `MENSAJES EXPORTADOS: ${items.length.toLocaleString('es-ES')}`,
    `FECHA DE EXPORTACIÓN: ${new Date().toLocaleString('es-ES')}`,
    '='.repeat(60),
    '',
  ];

  items.forEach((item, idx) => {
    const badgeStr = item.badges.length > 0 ? ` [${item.badges.join(', ')}]` : '';
    const superChatStr = item.superChatAmount ? ` [SuperChat ${item.superChatAmount}]` : '';
    const replyStr = item.replyToAuthor ? ` [En respuesta a @${item.replyToAuthor}]` : '';
    const prefix = item.parentId ? '   ↳ ' : '';
    const timePart = item.timestampText || (item.offsetMs !== null ? formatClockTimestamp(item.offsetMs) : '--:--');
    lines.push(
      `${prefix}#${idx + 1} [${timePart}] ${item.author}${badgeStr}${superChatStr}${replyStr}: ${item.message}`
    );
  });

  lines.push('');
  return lines.join('\n');
}

export function formatLiveMessagesAsMarkdown(
  items: YouTubeLiveMessageItem[],
  video: YouTubeVideoMetadata,
  isReplay: boolean
): string {
  const lines: string[] = [
    `# Comentarios en Vivo de YouTube: ${video.title}`,
    '',
    `- **Canal:** ${video.channelName}`,
    `- **URL:** ${video.canonicalUrl}`,
    `- **Fuente:** ${isReplay ? 'Repetición de transmisión en vivo' : 'Transmisión en vivo activa'}`,
    `- **Mensajes incluidos:** ${items.length.toLocaleString('es-ES')}`,
    `- **Fecha de extracción:** ${new Date().toLocaleString('es-ES')}`,
    '',
    '---',
    '',
  ];

  items.forEach((item, idx) => {
    const timePart =
      item.timestampText ||
      (item.offsetMs !== null ? formatClockTimestamp(item.offsetMs) : '--:--');
    const extras = [
      ...item.badges,
      ...(item.superChatAmount ? [`SuperChat ${item.superChatAmount}`] : []),
      ...(item.replyToAuthor ? [`En respuesta a @${item.replyToAuthor}`] : []),
    ];
    const extraMeta = extras.length > 0 ? ` · ${extras.join(' · ')}` : '';
    const indent = item.parentId ? '  ' : '';
    const prefix = item.parentId ? '↳ ' : '';
    lines.push(
      `${indent}- **${prefix}${idx + 1}. [${timePart}] ${item.author}**${extraMeta ? ` _(${extraMeta})_` : ''}: ${item.message.replace(/\n+/g, ' ')}`
    );
  });

  lines.push('');
  return lines.join('\n');
}
