'use client';

import * as React from 'react';
import Image from 'next/image';
import {
  Captions,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  CornerDownRight,
  Download,
  FileText,
  History,
  Languages,
  Loader2,
  MessageCircle,
  MessageSquare,
  Play,
  Radio,
  Search,
  Square,
  ThumbsUp,
  Trash2,
  Youtube,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { useApp } from '@/components/providers/AppProviders';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState } from '@/components/ui/EmptyState';
import {
  FieldLabel,
  SelectInput,
  TextArea,
  TextInput,
} from '@/components/ui/FormControls';
import { downloadTextFile } from '@/lib/guion-yt/export';
import {
  formatCommentsAsMarkdown,
  formatCommentsAsTxt,
  formatDurationLabel,
  formatLiveMessagesAsMarkdown,
  formatLiveMessagesAsTxt,
  formatSubtitlesAsSrt,
  formatSubtitlesAsTimestampedTxt,
  sliceByDownloadLimit,
} from '@/lib/yt-extractor/formatters';
import {
  clearYtExtractionHistory,
  deleteYtExtractionHistory,
  listYtExtractionHistory,
  saveYtExtractionHistory,
} from '@/lib/yt-extractor/storage';
import type {
  CommentDownloadLimit,
  CommentSortMode,
  CommentsBatchResponse,
  InspectVideoResponse,
  LiveChatBatchResponse,
  SubtitleExtractionResult,
  SubtitleTrackOption,
  TranslationLanguageOption,
  YouTubeCommentItem,
  YouTubeLiveMessageItem,
  YouTubeVideoMetadata,
  YtExtractionHistoryRecord,
  YtExtractionMode,
} from '@/lib/yt-extractor/types';
import { buildYtExportSlug, parseYouTubeUrl } from '@/lib/yt-extractor/url';
import {
  cn,
  formatDateTime,
  formatNumber,
  parseJsonResponseSafely,
} from '@/lib/utils';

type WorkspaceViewTab = 'extractor' | 'history';
type SubtitlePreviewFormat = 'txt' | 'srt';

const MODE_OPTIONS: Array<{
  id: YtExtractionMode;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'subtitles',
    label: 'Subtítulos / Guiones',
    description: 'Pistas originales, automáticas y traducciones en TXT / SRT',
    icon: Captions,
  },
  {
    id: 'comments',
    label: 'Comentarios normales',
    description: 'Vista previa de 50 y descarga de 100, 500, 1,000 o todos',
    icon: MessageSquare,
  },
  {
    id: 'live',
    label: 'Comentarios en vivo',
    description: 'Chat de transmisiones en vivo o repeticiones guardadas',
    icon: Radio,
  },
];

const DOWNLOAD_LIMIT_OPTIONS: Array<{
  value: CommentDownloadLimit;
  label: string;
}> = [
  { value: 100, label: 'Primeros 100' },
  { value: 500, label: 'Primeros 500' },
  { value: 1000, label: 'Primeros 1,000' },
  { value: 'all', label: 'Todos' },
];

const PREVIEW_PAGE_SIZE = 50;
const COMMENT_THREADS_PER_LOT = 20;
const LIVE_MESSAGES_PER_LOT = 50;

interface CommentThreadView {
  parent: YouTubeCommentItem;
  replies: YouTubeCommentItem[];
}

interface LiveThreadView {
  parent: YouTubeLiveMessageItem;
  replies: YouTubeLiveMessageItem[];
}

export function ExtractorYtView() {
  const { notify } = useApp();

  const [viewTab, setViewTab] = React.useState<WorkspaceViewTab>('extractor');
  const [urlInput, setUrlInput] = React.useState('');
  const [mode, setMode] = React.useState<YtExtractionMode>('subtitles');

  // Inspected video session
  const [inspecting, setInspecting] = React.useState(false);
  const [extractError, setExtractError] = React.useState<string | null>(null);
  const [video, setVideo] = React.useState<YouTubeVideoMetadata | null>(null);
  const [thumbFailed, setThumbFailed] = React.useState(false);

  // Subtitles state
  const [subtitleTracks, setSubtitleTracks] = React.useState<SubtitleTrackOption[]>(
    []
  );
  const [translationLanguages, setTranslationLanguages] = React.useState<
    TranslationLanguageOption[]
  >([]);
  const [selectedTrackKey, setSelectedTrackKey] = React.useState('');
  const [selectedTargetLang, setSelectedTargetLang] = React.useState('');
  const [loadingSubtitles, setLoadingSubtitles] = React.useState(false);
  const [subtitleResult, setSubtitleResult] =
    React.useState<SubtitleExtractionResult | null>(null);
  const [subtitlePreviewFormat, setSubtitlePreviewFormat] =
    React.useState<SubtitlePreviewFormat>('txt');
  const [dedupeTxtCues, setDedupeTxtCues] = React.useState(true);
  const [subtitleDraftText, setSubtitleDraftText] = React.useState('');
  const [copiedSubtitles, setCopiedSubtitles] = React.useState(false);

  // Comments state
  const [commentTargetLimit, setCommentTargetLimit] =
    React.useState<CommentDownloadLimit>(500);
  const [commentSortBy, setCommentSortBy] = React.useState<CommentSortMode>('top');
  const [includeReplies, setIncludeReplies] = React.useState(true);
  const [comments, setComments] = React.useState<YouTubeCommentItem[]>([]);
  const [commentsCursor, setCommentsCursor] = React.useState<string | null>(null);
  const [commentsHasMore, setCommentsHasMore] = React.useState(false);
  const [commentsTotalText, setCommentsTotalText] = React.useState<string | null>(
    null
  );
  const [commentsVisibleCount, setCommentsVisibleCount] = React.useState(
    COMMENT_THREADS_PER_LOT
  );
  const [commentsSearch, setCommentsSearch] = React.useState('');
  const [loadingComments, setLoadingComments] = React.useState(false);
  const [commentsBatchCount, setCommentsBatchCount] = React.useState(0);
  const [commentDownloadLimit, setCommentDownloadLimit] =
    React.useState<CommentDownloadLimit>('all');
  const [selectedCommentIds, setSelectedCommentIds] = React.useState<Set<string>>(
    () => new Set()
  );
  const [collapsedThreads, setCollapsedThreads] = React.useState<Set<string>>(
    () => new Set()
  );
  const [loadingRepliesForId, setLoadingRepliesForId] = React.useState<
    string | null
  >(null);

  // Live chat state
  const [liveTargetLimit, setLiveTargetLimit] =
    React.useState<CommentDownloadLimit>(500);
  const [liveMessages, setLiveMessages] = React.useState<YouTubeLiveMessageItem[]>(
    []
  );
  const [liveCursor, setLiveCursor] = React.useState<string | null>(null);
  const [liveHasMore, setLiveHasMore] = React.useState(false);
  const [liveAvailable, setLiveAvailable] = React.useState<boolean | null>(null);
  const [liveIsReplay, setLiveIsReplay] = React.useState(false);
  const [liveVisibleCount, setLiveVisibleCount] =
    React.useState(LIVE_MESSAGES_PER_LOT);
  const [liveSearch, setLiveSearch] = React.useState('');
  const [loadingLive, setLoadingLive] = React.useState(false);
  const [liveBatchCount, setLiveBatchCount] = React.useState(0);
  const [liveDownloadLimit, setLiveDownloadLimit] =
    React.useState<CommentDownloadLimit>('all');
  const [selectedLiveIds, setSelectedLiveIds] = React.useState<Set<string>>(
    () => new Set()
  );
  const [collapsedLiveThreads, setCollapsedLiveThreads] = React.useState<
    Set<string>
  >(() => new Set());

  // History state
  const [history, setHistory] = React.useState<YtExtractionHistoryRecord[]>([]);
  const [clearHistoryOpen, setClearHistoryOpen] = React.useState(false);

  const stopLoopRef = React.useRef(false);
  const masterCommentsCheckboxRef = React.useRef<HTMLInputElement | null>(null);
  const masterLiveCheckboxRef = React.useRef<HTMLInputElement | null>(null);

  const parsedTarget = React.useMemo(
    () => parseYouTubeUrl(urlInput),
    [urlInput]
  );

  // Load local history once
  React.useEffect(() => {
    let active = true;
    listYtExtractionHistory()
      .then((rows) => {
        if (active) setHistory(rows);
      })
      .catch(() => {
        // IndexedDB optional warning only if user opens history
      });
    return () => {
      active = false;
    };
  }, []);

  // Recompute subtitle preview textarea when cues, view format, or deduplication option change
  React.useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      if (!subtitleResult) {
        setSubtitleDraftText('');
        return;
      }
      const next =
        subtitlePreviewFormat === 'srt'
          ? formatSubtitlesAsSrt(subtitleResult.cues)
          : formatSubtitlesAsTimestampedTxt(subtitleResult.cues, {
              deduplicate: dedupeTxtCues,
            });
      setSubtitleDraftText(next);
    });
    return () => {
      active = false;
    };
  }, [subtitleResult, subtitlePreviewFormat, dedupeTxtCues]);

  const persistHistorySnapshot = React.useCallback(
    async (partial: {
      video: YouTubeVideoMetadata;
      mode: YtExtractionMode;
      subtitleData?: SubtitleExtractionResult;
      subtitleTracks?: SubtitleTrackOption[];
      translationLanguages?: TranslationLanguageOption[];
      comments?: YouTubeCommentItem[];
      commentSortBy?: CommentSortMode;
      includeReplies?: boolean;
      commentsTotalText?: string | null;
      liveMessages?: YouTubeLiveMessageItem[];
      liveAvailable?: boolean;
      liveIsReplay?: boolean;
    }) => {
      try {
        const now = new Date().toISOString();
        const recordId = `${partial.video.videoId}:${partial.mode}`;
        const existing = history.find((h) => h.id === recordId);
        const record: YtExtractionHistoryRecord = {
          id: recordId,
          video: partial.video,
          mode: partial.mode,
          subtitleData: partial.subtitleData,
          subtitleTracks: partial.subtitleTracks,
          translationLanguages: partial.translationLanguages,
          comments: partial.comments,
          commentSortBy: partial.commentSortBy,
          includeReplies: partial.includeReplies,
          commentsTotalText: partial.commentsTotalText,
          liveMessages: partial.liveMessages,
          liveAvailable: partial.liveAvailable,
          liveIsReplay: partial.liveIsReplay,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        };
        await saveYtExtractionHistory(record);
        const updated = await listYtExtractionHistory();
        setHistory(updated);
      } catch {
        // Ignore storage quota errors silently so extraction still succeeds
      }
    },
    [history]
  );

  const loadSubtitleTrack = React.useCallback(
    async (
      videoMeta: YouTubeVideoMetadata,
      trackKey: string,
      targetLangCode: string,
      tracksList: SubtitleTrackOption[],
      transList: TranslationLanguageOption[]
    ) => {
      setLoadingSubtitles(true);
      setExtractError(null);
      try {
        const res = await fetch('/api/yt-extractor/subtitles', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            videoId: videoMeta.videoId,
            trackKey,
            targetLanguageCode: targetLangCode || null,
          }),
        });
        const data = await parseJsonResponseSafely<
          SubtitleExtractionResult & { error?: string }
        >(res);
        if (!res.ok || data.error) {
          throw new Error(
            data.error || 'No se pudieron cargar los subtítulos seleccionados.'
          );
        }

        setSubtitleResult(data);
        setSelectedTrackKey(data.trackKey);
        await persistHistorySnapshot({
          video: videoMeta,
          mode: 'subtitles',
          subtitleData: data,
          subtitleTracks: tracksList,
          translationLanguages: transList,
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Error al extraer subtítulos.';
        setExtractError(message);
        notify({ tone: 'error', title: 'Error de subtítulos', description: message });
      } finally {
        setLoadingSubtitles(false);
      }
    },
    [notify, persistHistorySnapshot]
  );

  const runCommentsExtractionLoop = React.useCallback(
    async (params: {
      videoMeta: YouTubeVideoMetadata;
      targetLimit: CommentDownloadLimit;
      sortBy: CommentSortMode;
      withReplies: boolean;
      initialItems: YouTubeCommentItem[];
      initialCursor: string | null;
    }) => {
      stopLoopRef.current = false;
      setLoadingComments(true);
      setExtractError(null);

      let accumulated = [...params.initialItems];
      if (params.initialItems.length === 0) {
        setSelectedCommentIds(new Set());
        setCollapsedThreads(new Set());
      }
      let cursor = params.initialCursor;
      let hasMore = Boolean(cursor) || accumulated.length === 0;
      let latestTotalText = params.videoMeta.approxCommentCountText;
      let batches = 0;

      const numericTarget =
        params.targetLimit === 'all' ? Number.POSITIVE_INFINITY : params.targetLimit;

      const countParents = (list: YouTubeCommentItem[]) =>
        list.filter((c) => !c.isReply).length;

      try {
        while (
          !stopLoopRef.current &&
          countParents(accumulated) < numericTarget &&
          hasMore
        ) {
          const remainingParents =
            numericTarget === Number.POSITIVE_INFINITY
              ? 100
              : Math.min(100, Math.max(20, numericTarget - countParents(accumulated)));

          const res = await fetch('/api/yt-extractor/comments', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              videoId: params.videoMeta.videoId,
              cursor,
              sortBy: params.sortBy,
              includeReplies: params.withReplies,
              maxItems: remainingParents,
            }),
          });

          const batch = await parseJsonResponseSafely<
            CommentsBatchResponse & { error?: string }
          >(res);
          if (!res.ok || batch.error) {
            throw new Error(batch.error || 'Error al obtener lote de comentarios.');
          }

          batches += 1;
          setCommentsBatchCount(batches);

          if (batch.totalCountText) {
            latestTotalText = batch.totalCountText;
            setCommentsTotalText(batch.totalCountText);
          }

          const seen = new Set(accumulated.map((c) => c.id));
          let fresh = batch.items.filter((c) => !seen.has(c.id));

          // Trim cleanly by parent thread boundary so a parent comment never loses its replies
          if (numericTarget !== Number.POSITIVE_INFINITY) {
            const currentParents = countParents(accumulated);
            let allowedParents = Math.max(0, numericTarget - currentParents);
            const trimmedFresh: YouTubeCommentItem[] = [];
            let keepingRepliesForLastParent = false;
            for (const item of fresh) {
              if (!item.isReply) {
                if (allowedParents > 0) {
                  allowedParents -= 1;
                  keepingRepliesForLastParent = true;
                  trimmedFresh.push(item);
                } else {
                  keepingRepliesForLastParent = false;
                }
              } else if (keepingRepliesForLastParent) {
                trimmedFresh.push(item);
              }
            }
            fresh = trimmedFresh;
          }

          accumulated = [...accumulated, ...fresh];
          setComments(accumulated);
          // Default: select all newly extracted comments and replies automatically
          setSelectedCommentIds((prev) => {
            const next = new Set(prev);
            for (const item of fresh) next.add(item.id);
            return next;
          });

          cursor = batch.nextCursor;
          hasMore = batch.hasMore && Boolean(batch.nextCursor);
          setCommentsCursor(cursor);
          setCommentsHasMore(hasMore);

          if (fresh.length === 0 && !hasMore) {
            break;
          }
          if (fresh.length === 0 && batches > 1) {
            break;
          }
        }

        await persistHistorySnapshot({
          video: params.videoMeta,
          mode: 'comments',
          comments: accumulated,
          commentSortBy: params.sortBy,
          includeReplies: params.withReplies,
          commentsTotalText: latestTotalText,
        });

        const totalParents = accumulated.filter((c) => !c.isReply).length;
        const totalReplies = accumulated.filter((c) => c.isReply).length;

        if (accumulated.length === 0) {
          notify({
            tone: 'info',
            title: 'Sin comentarios disponibles',
            description:
              'Este video no tiene comentarios públicos o están desactivados.',
          });
        } else {
          notify({
            tone: 'success',
            title: `${formatNumber(totalParents)} comentarios y ${formatNumber(totalReplies)} respuestas listos`,
            description: stopLoopRef.current
              ? 'Extracción detenida manualmente. Ya puedes revisar, seleccionar o descargar.'
              : undefined,
          });
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Error durante la extracción de comentarios.';
        setExtractError(message);
        if (accumulated.length > 0) {
          await persistHistorySnapshot({
            video: params.videoMeta,
            mode: 'comments',
            comments: accumulated,
            commentSortBy: params.sortBy,
            includeReplies: params.withReplies,
            commentsTotalText: latestTotalText,
          });
        }
        notify({
          tone: accumulated.length > 0 ? 'warning' : 'error',
          title:
            accumulated.length > 0
              ? `Extracción pausada con ${formatNumber(accumulated.length)} registros`
              : 'Error al extraer comentarios',
          description: message,
        });
      } finally {
        setLoadingComments(false);
      }
    },
    [notify, persistHistorySnapshot]
  );

  const handleLoadMoreRepliesForParent = React.useCallback(
    async (parent: YouTubeCommentItem) => {
      if (!video || !parent.repliesCursor || loadingRepliesForId) return;
      setLoadingRepliesForId(parent.id);
      try {
        const res = await fetch('/api/yt-extractor/comments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            videoId: video.videoId,
            parentId: parent.id,
            repliesCursor: parent.repliesCursor,
          }),
        });
        const data = await parseJsonResponseSafely<{
          parentId: string;
          items: YouTubeCommentItem[];
          repliesCursor: string | null;
          hasMoreReplies: boolean;
          error?: string;
        }>(res);
        if (!res.ok || data.error) {
          throw new Error(data.error || 'No se pudieron cargar más respuestas.');
        }

        setComments((prev) => {
          const existingIds = new Set(prev.map((c) => c.id));
          const freshReplies = data.items.filter((r) => !existingIds.has(r.id));
          // Insert fresh replies right after the last reply of this parent
          let insertIdx = prev.findIndex((c) => c.id === parent.id);
          if (insertIdx === -1) return prev;
          while (
            insertIdx + 1 < prev.length &&
            prev[insertIdx + 1].isReply &&
            prev[insertIdx + 1].parentId === parent.id
          ) {
            insertIdx += 1;
          }
          const updated = prev.map((c) =>
            c.id === parent.id
              ? {
                  ...c,
                  repliesCursor: data.repliesCursor,
                  hasMoreReplies: data.hasMoreReplies,
                }
              : c
          );
          updated.splice(insertIdx + 1, 0, ...freshReplies);
          return updated;
        });

        setSelectedCommentIds((prev) => {
          const next = new Set(prev);
          for (const r of data.items) next.add(r.id);
          return next;
        });
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'No se pudieron cargar más respuestas.';
        notify({ tone: 'error', title: 'Error en respuestas', description: message });
      } finally {
        setLoadingRepliesForId(null);
      }
    },
    [loadingRepliesForId, notify, video]
  );

  const runLiveChatExtractionLoop = React.useCallback(
    async (params: {
      videoMeta: YouTubeVideoMetadata;
      targetLimit: CommentDownloadLimit;
      initialItems: YouTubeLiveMessageItem[];
      initialCursor: string | null;
    }) => {
      stopLoopRef.current = false;
      setLoadingLive(true);
      setExtractError(null);

      let accumulated = [...params.initialItems];
      if (params.initialItems.length === 0) {
        setSelectedLiveIds(new Set());
        setCollapsedLiveThreads(new Set());
      }
      let cursor = params.initialCursor;
      let hasMore = Boolean(cursor) || accumulated.length === 0;
      let isReplayFlag = params.videoMeta.liveChatIsReplay;
      let availableFlag = true;
      let batches = 0;

      const numericTarget =
        params.targetLimit === 'all' ? Number.POSITIVE_INFINITY : params.targetLimit;

      try {
        while (
          !stopLoopRef.current &&
          accumulated.length < numericTarget &&
          hasMore
        ) {
          const remaining =
            numericTarget === Number.POSITIVE_INFINITY
              ? 180
              : Math.min(180, Math.max(30, numericTarget - accumulated.length));

          const res = await fetch('/api/yt-extractor/live-chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              videoId: params.videoMeta.videoId,
              cursor,
              maxItems: remaining,
            }),
          });

          const batch = await parseJsonResponseSafely<
            LiveChatBatchResponse & { error?: string }
          >(res);
          if (!res.ok || batch.error) {
            throw new Error(
              batch.error || 'Error al obtener mensajes del chat en vivo.'
            );
          }

          batches += 1;
          setLiveBatchCount(batches);

          if (!batch.available) {
            availableFlag = false;
            setLiveAvailable(false);
            setLiveHasMore(false);
            setLiveCursor(null);
            break;
          }

          availableFlag = true;
          isReplayFlag = batch.isReplay;
          setLiveAvailable(true);
          setLiveIsReplay(batch.isReplay);

          const seen = new Set(accumulated.map((m) => m.id));
          let fresh = batch.items.filter((m) => !seen.has(m.id));
          if (numericTarget !== Number.POSITIVE_INFINITY) {
            const room = Math.max(0, numericTarget - accumulated.length);
            if (fresh.length > room) fresh = fresh.slice(0, room);
          }
          accumulated = [...accumulated, ...fresh];

          setLiveMessages(accumulated);
          // Default: select all newly extracted live chat messages
          setSelectedLiveIds((prev) => {
            const next = new Set(prev);
            for (const m of fresh) next.add(m.id);
            return next;
          });

          cursor = batch.nextCursor;
          hasMore = batch.hasMore && Boolean(batch.nextCursor);
          setLiveCursor(cursor);
          setLiveHasMore(hasMore);

          // For active real-time streams (non-replay), stop if YouTube returned no new lines this poll
          if (!batch.isReplay && fresh.length === 0) {
            break;
          }
          if (fresh.length === 0 && !hasMore) {
            break;
          }
        }

        await persistHistorySnapshot({
          video: params.videoMeta,
          mode: 'live',
          liveMessages: accumulated,
          liveAvailable: availableFlag,
          liveIsReplay: isReplayFlag,
        });

        if (!availableFlag) {
          notify({
            tone: 'info',
            title: 'Sin chat en vivo disponible',
            description:
              'Este video no corresponde a una transmisión con chat en vivo o repetición archivada.',
          });
        } else {
          notify({
            tone: 'success',
            title: `${formatNumber(accumulated.length)} mensajes en vivo extraídos`,
          });
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Error durante la extracción del chat en vivo.';
        setExtractError(message);
        if (accumulated.length > 0) {
          await persistHistorySnapshot({
            video: params.videoMeta,
            mode: 'live',
            liveMessages: accumulated,
            liveAvailable: availableFlag,
            liveIsReplay: isReplayFlag,
          });
        }
        notify({
          tone: accumulated.length > 0 ? 'warning' : 'error',
          title:
            accumulated.length > 0
              ? `Chat detenido con ${formatNumber(accumulated.length)} mensajes`
              : 'Error al extraer chat en vivo',
          description: message,
        });
      } finally {
        setLoadingLive(false);
      }
    },
    [notify, persistHistorySnapshot]
  );

  const handleInspectAndExtract = async (overrideMode?: YtExtractionMode) => {
    const targetMode = overrideMode ?? mode;
    if (!parsedTarget) {
      setExtractError(
        'Ingresa un enlace válido de YouTube (watch?v=, youtu.be/, /live/, /shorts/ o el ID del video).'
      );
      return;
    }

    stopLoopRef.current = true;
    setExtractError(null);
    setInspecting(true);
    setThumbFailed(false);

    // Clear stale results for fresh video inspection if video ID changed
    const isSameVideo = video?.videoId === parsedTarget.videoId;
    if (!isSameVideo) {
      setSubtitleResult(null);
      setSubtitleTracks([]);
      setTranslationLanguages([]);
      setSelectedTrackKey('');
      setSelectedTargetLang('');
      setComments([]);
      setSelectedCommentIds(new Set());
      setCollapsedThreads(new Set());
      setCommentsCursor(null);
      setCommentsHasMore(false);
      setCommentsTotalText(null);
      setCommentsVisibleCount(COMMENT_THREADS_PER_LOT);
      setCommentsSearch('');
      setLiveMessages([]);
      setSelectedLiveIds(new Set());
      setCollapsedLiveThreads(new Set());
      setLiveCursor(null);
      setLiveHasMore(false);
      setLiveAvailable(null);
      setLiveVisibleCount(LIVE_MESSAGES_PER_LOT);
      setLiveSearch('');
    }

    try {
      let currentVideo = video;
      let currentTracks = subtitleTracks;
      let currentTransLangs = translationLanguages;

      if (!isSameVideo || !currentVideo) {
        const res = await fetch('/api/yt-extractor/inspect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: urlInput.trim() }),
        });
        const inspected = await parseJsonResponseSafely<
          InspectVideoResponse & { error?: string }
        >(res);
        if (!res.ok || inspected.error) {
          throw new Error(
            inspected.error || 'No se pudo cargar la información del video.'
          );
        }

        currentVideo = inspected.video;
        currentTracks = inspected.subtitleTracks;
        currentTransLangs = inspected.translationLanguages;

        setVideo(currentVideo);
        setSubtitleTracks(currentTracks);
        setTranslationLanguages(currentTransLangs);
        setCommentsTotalText(currentVideo.approxCommentCountText);
        setLiveIsReplay(currentVideo.liveChatIsReplay);
      }

      setInspecting(false);

      if (targetMode === 'subtitles') {
        if (currentTracks.length === 0) {
          setSubtitleResult(null);
          notify({
            tone: 'info',
            title: 'Sin subtítulos disponibles',
            description:
              'YouTube no reporta pistas manuales ni subtítulos generados automáticamente para este video.',
          });
          return;
        }
        const preferredTrack =
          (selectedTrackKey &&
            currentTracks.find((t) => t.trackKey === selectedTrackKey)) ||
          currentTracks.find((t) => t.isOriginal && !t.isAutoGenerated) ||
          currentTracks.find((t) => t.isOriginal) ||
          currentTracks.find(
            (t) => t.languageCode.startsWith('es') && !t.isAutoGenerated
          ) ||
          currentTracks.find((t) => t.languageCode.startsWith('es')) ||
          currentTracks.find((t) => !t.isAutoGenerated) ||
          currentTracks[0];

        setSelectedTrackKey(preferredTrack.trackKey);
        await loadSubtitleTrack(
          currentVideo,
          preferredTrack.trackKey,
          selectedTargetLang,
          currentTracks,
          currentTransLangs
        );
      } else if (targetMode === 'comments') {
        setComments([]);
        setSelectedCommentIds(new Set());
        setCollapsedThreads(new Set());
        setCommentsCursor(null);
        setCommentsHasMore(true);
        setCommentsVisibleCount(COMMENT_THREADS_PER_LOT);
        setCommentsBatchCount(0);
        await runCommentsExtractionLoop({
          videoMeta: currentVideo,
          targetLimit: commentTargetLimit,
          sortBy: commentSortBy,
          withReplies: includeReplies,
          initialItems: [],
          initialCursor: null,
        });
      } else {
        if (!currentVideo.hasLiveChat) {
          setLiveAvailable(false);
          setLiveMessages([]);
          setSelectedLiveIds(new Set());
          setCollapsedLiveThreads(new Set());
          setLiveHasMore(false);
          notify({
            tone: 'info',
            title: 'Sin chat en vivo',
            description:
              'Este video no es una transmisión con chat en vivo ni repetición de chat guardada.',
          });
          return;
        }
        setLiveAvailable(true);
        setLiveMessages([]);
        setSelectedLiveIds(new Set());
        setCollapsedLiveThreads(new Set());
        setLiveCursor(null);
        setLiveHasMore(true);
        setLiveVisibleCount(LIVE_MESSAGES_PER_LOT);
        setLiveBatchCount(0);
        await runLiveChatExtractionLoop({
          videoMeta: currentVideo,
          targetLimit: liveTargetLimit,
          initialItems: [],
          initialCursor: null,
        });
      }
    } catch (err) {
      setInspecting(false);
      const message =
        err instanceof Error
          ? err.message
          : 'No se pudo procesar el enlace de YouTube.';
      setExtractError(message);
      notify({ tone: 'error', title: 'Error al cargar video', description: message });
    }
  };

  const handleTrackOrTranslationChange = async (
    nextTrackKey: string,
    nextTargetLang: string
  ) => {
    setSelectedTrackKey(nextTrackKey);
    setSelectedTargetLang(nextTargetLang);
    if (!video || !nextTrackKey) return;
    await loadSubtitleTrack(
      video,
      nextTrackKey,
      nextTargetLang,
      subtitleTracks,
      translationLanguages
    );
  };

  const handleCopySubtitles = async () => {
    if (!subtitleDraftText.trim()) return;
    try {
      await navigator.clipboard.writeText(subtitleDraftText);
      setCopiedSubtitles(true);
      window.setTimeout(() => setCopiedSubtitles(false), 1800);
      notify({ tone: 'success', title: 'Subtítulos copiados al portapapeles' });
    } catch {
      notify({
        tone: 'error',
        title: 'No se pudo copiar al portapapeles',
      });
    }
  };

  const handleDownloadSubtitles = (format: 'txt' | 'srt') => {
    if (!video || !subtitleResult) return;
    const slug = buildYtExportSlug(video.title);
    const langTag =
      subtitleResult.targetLanguageCode || subtitleResult.sourceLanguageCode;

    if (format === 'srt') {
      const content =
        subtitlePreviewFormat === 'srt' && subtitleDraftText.trim()
          ? subtitleDraftText
          : formatSubtitlesAsSrt(subtitleResult.cues);
      downloadTextFile(
        content,
        `${slug}-subtitulos-${langTag}.srt`,
        'application/x-subrip;charset=utf-8'
      );
      notify({ tone: 'success', title: 'Archivo SRT descargado' });
      return;
    }

    const content =
      subtitlePreviewFormat === 'txt' && subtitleDraftText.trim()
        ? subtitleDraftText
        : formatSubtitlesAsTimestampedTxt(subtitleResult.cues, {
            deduplicate: dedupeTxtCues,
          });
    downloadTextFile(
      content,
      `${slug}-subtitulos-${langTag}.txt`,
      'text/plain;charset=utf-8'
    );
    notify({ tone: 'success', title: 'Archivo TXT descargado' });
  };

  // Group normal comments into YouTube-style parent -> replies threads
  const commentThreads = React.useMemo<CommentThreadView[]>(() => {
    const parentMap = new Map<string, CommentThreadView>();
    const threads: CommentThreadView[] = [];
    const orphanReplies: YouTubeCommentItem[] = [];

    for (const item of comments) {
      if (!item.isReply) {
        const entry: CommentThreadView = { parent: item, replies: [] };
        parentMap.set(item.id, entry);
        threads.push(entry);
      }
    }

    for (const item of comments) {
      if (item.isReply) {
        const target = item.parentId ? parentMap.get(item.parentId) : undefined;
        if (target) {
          target.replies.push(item);
        } else {
          orphanReplies.push(item);
        }
      }
    }

    for (const orphan of orphanReplies) {
      threads.push({ parent: orphan, replies: [] });
    }

    return threads;
  }, [comments]);

  const filteredCommentThreads = React.useMemo<CommentThreadView[]>(() => {
    const q = commentsSearch.trim().toLowerCase();
    if (!q) return commentThreads;

    const matched: CommentThreadView[] = [];
    for (const thread of commentThreads) {
      const parentMatches =
        thread.parent.author.toLowerCase().includes(q) ||
        thread.parent.text.toLowerCase().includes(q);
      const matchingReplies = thread.replies.filter(
        (r) =>
          r.author.toLowerCase().includes(q) || r.text.toLowerCase().includes(q)
      );
      if (parentMatches) {
        matched.push(thread);
      } else if (matchingReplies.length > 0) {
        matched.push({ parent: thread.parent, replies: matchingReplies });
      }
    }
    return matched;
  }, [commentThreads, commentsSearch]);

  const allVisibleCommentIds = React.useMemo(() => {
    const ids: string[] = [];
    for (const t of filteredCommentThreads) {
      ids.push(t.parent.id);
      for (const r of t.replies) ids.push(r.id);
    }
    return ids;
  }, [filteredCommentThreads]);

  const selectedVisibleCommentsCount = React.useMemo(() => {
    let count = 0;
    for (const id of allVisibleCommentIds) {
      if (selectedCommentIds.has(id)) count += 1;
    }
    return count;
  }, [allVisibleCommentIds, selectedCommentIds]);

  const allCommentsSelected =
    allVisibleCommentIds.length > 0 &&
    selectedVisibleCommentsCount === allVisibleCommentIds.length;
  const someCommentsSelected =
    selectedVisibleCommentsCount > 0 && !allCommentsSelected;

  React.useEffect(() => {
    if (masterCommentsCheckboxRef.current) {
      masterCommentsCheckboxRef.current.indeterminate = someCommentsSelected;
    }
  }, [someCommentsSelected]);

  const handleToggleAllComments = () => {
    setSelectedCommentIds((prev) => {
      const next = new Set(prev);
      if (allCommentsSelected) {
        for (const id of allVisibleCommentIds) next.delete(id);
      } else {
        for (const id of allVisibleCommentIds) next.add(id);
      }
      return next;
    });
  };

  const handleToggleThreadSelection = (thread: CommentThreadView) => {
    const threadIds = [thread.parent.id, ...thread.replies.map((r) => r.id)];
    const parentChecked = selectedCommentIds.has(thread.parent.id);
    setSelectedCommentIds((prev) => {
      const next = new Set(prev);
      if (parentChecked) {
        for (const id of threadIds) next.delete(id);
      } else {
        for (const id of threadIds) next.add(id);
      }
      return next;
    });
  };

  const handleToggleSingleCommentId = (id: string) => {
    setSelectedCommentIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleThreadCollapse = (parentId: string) => {
    setCollapsedThreads((prev) => {
      const next = new Set(prev);
      if (next.has(parentId)) next.delete(parentId);
      else next.add(parentId);
      return next;
    });
  };

  // Group live messages, linking @author replies to the latest matching parent message if present
  const liveThreads = React.useMemo<LiveThreadView[]>(() => {
    const threads: LiveThreadView[] = [];
    const byId = new Map<string, LiveThreadView>();
    const authorLatest = new Map<string, LiveThreadView>();

    for (const msg of liveMessages) {
      const explicitParent = msg.parentId ? byId.get(msg.parentId) : undefined;
      let targetParent = explicitParent;

      if (!targetParent && msg.replyToAuthor) {
        const mentionKey = msg.replyToAuthor.trim().toLowerCase().replace(/^@/, '');
        if (authorLatest.has(mentionKey)) {
          targetParent = authorLatest.get(mentionKey);
        } else {
          for (const [authKey, view] of authorLatest.entries()) {
            if (authKey.startsWith(mentionKey) || mentionKey.startsWith(authKey)) {
              targetParent = view;
              break;
            }
          }
        }
      }

      if (targetParent && targetParent.parent.id !== msg.id) {
        targetParent.replies.push({
          ...msg,
          isReply: true,
          parentId: targetParent.parent.id,
        });
      } else {
        const entry: LiveThreadView = { parent: msg, replies: [] };
        threads.push(entry);
        byId.set(msg.id, entry);
        const normAuthor = msg.author.trim().toLowerCase().replace(/^@/, '');
        if (normAuthor) authorLatest.set(normAuthor, entry);
      }
    }

    return threads;
  }, [liveMessages]);

  const filteredLiveThreads = React.useMemo<LiveThreadView[]>(() => {
    const q = liveSearch.trim().toLowerCase();
    if (!q) return liveThreads;

    const matched: LiveThreadView[] = [];
    for (const thread of liveThreads) {
      const parentMatches =
        thread.parent.author.toLowerCase().includes(q) ||
        thread.parent.message.toLowerCase().includes(q);
      const matchingReplies = thread.replies.filter(
        (r) =>
          r.author.toLowerCase().includes(q) ||
          r.message.toLowerCase().includes(q)
      );
      if (parentMatches) {
        matched.push(thread);
      } else if (matchingReplies.length > 0) {
        matched.push({ parent: thread.parent, replies: matchingReplies });
      }
    }
    return matched;
  }, [liveSearch, liveThreads]);

  const allVisibleLiveIds = React.useMemo(() => {
    const ids: string[] = [];
    for (const t of filteredLiveThreads) {
      ids.push(t.parent.id);
      for (const r of t.replies) ids.push(r.id);
    }
    return ids;
  }, [filteredLiveThreads]);

  const selectedVisibleLiveCount = React.useMemo(() => {
    let count = 0;
    for (const id of allVisibleLiveIds) {
      if (selectedLiveIds.has(id)) count += 1;
    }
    return count;
  }, [allVisibleLiveIds, selectedLiveIds]);

  const allLiveSelected =
    allVisibleLiveIds.length > 0 &&
    selectedVisibleLiveCount === allVisibleLiveIds.length;
  const someLiveSelected = selectedVisibleLiveCount > 0 && !allLiveSelected;

  React.useEffect(() => {
    if (masterLiveCheckboxRef.current) {
      masterLiveCheckboxRef.current.indeterminate = someLiveSelected;
    }
  }, [someLiveSelected]);

  const handleToggleAllLive = () => {
    setSelectedLiveIds((prev) => {
      const next = new Set(prev);
      if (allLiveSelected) {
        for (const id of allVisibleLiveIds) next.delete(id);
      } else {
        for (const id of allVisibleLiveIds) next.add(id);
      }
      return next;
    });
  };

  const handleToggleLiveThreadSelection = (thread: LiveThreadView) => {
    const ids = [thread.parent.id, ...thread.replies.map((r) => r.id)];
    const parentChecked = selectedLiveIds.has(thread.parent.id);
    setSelectedLiveIds((prev) => {
      const next = new Set(prev);
      if (parentChecked) {
        for (const id of ids) next.delete(id);
      } else {
        for (const id of ids) next.add(id);
      }
      return next;
    });
  };

  const handleToggleSingleLiveId = (id: string) => {
    setSelectedLiveIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleLiveThreadCollapse = (parentId: string) => {
    setCollapsedLiveThreads((prev) => {
      const next = new Set(prev);
      if (next.has(parentId)) next.delete(parentId);
      else next.add(parentId);
      return next;
    });
  };

  const handleDownloadComments = (format: 'txt' | 'md') => {
    if (!video || comments.length === 0) return;

    const limitedThreads = sliceByDownloadLimit(
      filteredCommentThreads.filter(
        (t) =>
          selectedCommentIds.has(t.parent.id) ||
          t.replies.some((r) => selectedCommentIds.has(r.id))
      ),
      commentDownloadLimit
    );

    const exportItems: YouTubeCommentItem[] = [];
    for (const thread of limitedThreads) {
      if (selectedCommentIds.has(thread.parent.id)) {
        exportItems.push(thread.parent);
      }
      for (const reply of thread.replies) {
        if (selectedCommentIds.has(reply.id)) {
          exportItems.push(reply);
        }
      }
    }

    if (exportItems.length === 0) {
      notify({
        tone: 'info',
        title: 'Selecciona al menos un comentario para descargar',
      });
      return;
    }

    const slug = buildYtExportSlug(video.title);
    const limitSuffix =
      commentDownloadLimit === 'all' ? 'todos' : String(commentDownloadLimit);

    if (format === 'txt') {
      const text = formatCommentsAsTxt(exportItems, video);
      downloadTextFile(
        text,
        `${slug}-comentarios-${limitSuffix}.txt`,
        'text/plain;charset=utf-8'
      );
      notify({
        tone: 'success',
        title: `TXT descargado (${formatNumber(exportItems.length)} registros)`,
      });
      return;
    }

    const md = formatCommentsAsMarkdown(exportItems, video, {
      sortBy: commentSortBy,
      totalAvailableText: commentsTotalText,
    });
    downloadTextFile(
      md,
      `${slug}-comentarios-${limitSuffix}.md`,
      'text/markdown;charset=utf-8'
    );
    notify({
      tone: 'success',
      title: `Markdown descargado (${formatNumber(exportItems.length)} registros)`,
    });
  };

  const handleDownloadLiveMessages = (format: 'txt' | 'md') => {
    if (!video || liveMessages.length === 0) return;

    const limitedThreads = sliceByDownloadLimit(
      filteredLiveThreads.filter(
        (t) =>
          selectedLiveIds.has(t.parent.id) ||
          t.replies.some((r) => selectedLiveIds.has(r.id))
      ),
      liveDownloadLimit
    );

    const exportItems: YouTubeLiveMessageItem[] = [];
    for (const thread of limitedThreads) {
      if (selectedLiveIds.has(thread.parent.id)) {
        exportItems.push(thread.parent);
      }
      for (const reply of thread.replies) {
        if (selectedLiveIds.has(reply.id)) {
          exportItems.push(reply);
        }
      }
    }

    if (exportItems.length === 0) {
      notify({
        tone: 'info',
        title: 'Selecciona al menos un mensaje en vivo para descargar',
      });
      return;
    }

    const slug = buildYtExportSlug(video.title);
    const limitSuffix =
      liveDownloadLimit === 'all' ? 'todos' : String(liveDownloadLimit);

    if (format === 'txt') {
      const text = formatLiveMessagesAsTxt(exportItems, video, liveIsReplay);
      downloadTextFile(
        text,
        `${slug}-live-chat-${limitSuffix}.txt`,
        'text/plain;charset=utf-8'
      );
      notify({
        tone: 'success',
        title: `TXT descargado (${formatNumber(exportItems.length)} mensajes)`,
      });
      return;
    }

    const md = formatLiveMessagesAsMarkdown(exportItems, video, liveIsReplay);
    downloadTextFile(
      md,
      `${slug}-live-chat-${limitSuffix}.md`,
      'text/markdown;charset=utf-8'
    );
    notify({
      tone: 'success',
      title: `Markdown descargado (${formatNumber(exportItems.length)} mensajes)`,
    });
  };

  const handleOpenHistoryRecord = (rec: YtExtractionHistoryRecord) => {
    stopLoopRef.current = true;
    setExtractError(null);
    setThumbFailed(false);
    setUrlInput(rec.video.canonicalUrl);
    setVideo(rec.video);
    setMode(rec.mode);

    if (rec.subtitleTracks) setSubtitleTracks(rec.subtitleTracks);
    if (rec.translationLanguages)
      setTranslationLanguages(rec.translationLanguages);

    if (rec.mode === 'subtitles' && rec.subtitleData) {
      setSubtitleResult(rec.subtitleData);
      setSelectedTrackKey(rec.subtitleData.trackKey);
      setSelectedTargetLang(rec.subtitleData.targetLanguageCode ?? '');
    } else if (rec.mode === 'comments') {
      const loaded = rec.comments ?? [];
      setComments(loaded);
      setSelectedCommentIds(new Set(loaded.map((c) => c.id)));
      setCollapsedThreads(new Set());
      setCommentSortBy(rec.commentSortBy ?? 'top');
      setIncludeReplies(rec.includeReplies !== false);
      setCommentsTotalText(rec.commentsTotalText ?? rec.video.approxCommentCountText);
      setCommentsCursor(null);
      setCommentsHasMore(false);
      setCommentsVisibleCount(COMMENT_THREADS_PER_LOT);
    } else if (rec.mode === 'live') {
      const loadedLive = rec.liveMessages ?? [];
      setLiveMessages(loadedLive);
      setSelectedLiveIds(new Set(loadedLive.map((m) => m.id)));
      setCollapsedLiveThreads(new Set());
      setLiveAvailable(rec.liveAvailable ?? true);
      setLiveIsReplay(Boolean(rec.liveIsReplay));
      setLiveCursor(null);
      setLiveHasMore(false);
      setLiveVisibleCount(LIVE_MESSAGES_PER_LOT);
    }

    setViewTab('extractor');
    notify({ tone: 'info', title: 'Extracción cargada desde el historial' });
  };

  const handleDeleteHistoryItem = async (id: string) => {
    try {
      await deleteYtExtractionHistory(id);
      const next = await listYtExtractionHistory();
      setHistory(next);
    } catch {
      notify({ tone: 'error', title: 'No se pudo eliminar del historial' });
    }
  };

  const handleClearHistory = async () => {
    try {
      await clearYtExtractionHistory();
      setHistory([]);
      setClearHistoryOpen(false);
      notify({ tone: 'success', title: 'Historial limpiado' });
    } catch {
      notify({ tone: 'error', title: 'No se pudo limpiar el historial' });
    }
  };

  const handleResetWorkspace = () => {
    stopLoopRef.current = true;
    setUrlInput('');
    setVideo(null);
    setExtractError(null);
    setSubtitleResult(null);
    setSubtitleTracks([]);
    setTranslationLanguages([]);
    setSelectedTrackKey('');
    setSelectedTargetLang('');
    setComments([]);
    setSelectedCommentIds(new Set());
    setCollapsedThreads(new Set());
    setCommentsCursor(null);
    setCommentsHasMore(false);
    setCommentsTotalText(null);
    setLiveMessages([]);
    setSelectedLiveIds(new Set());
    setCollapsedLiveThreads(new Set());
    setLiveCursor(null);
    setLiveHasMore(false);
    setLiveAvailable(null);
  };

  const isBusy = inspecting || loadingSubtitles || loadingComments || loadingLive;
  const visibleThreadsSlice = filteredCommentThreads.slice(
    0,
    commentsVisibleCount
  );
  const totalCommentLots = Math.max(
    1,
    Math.ceil(filteredCommentThreads.length / COMMENT_THREADS_PER_LOT)
  );
  const visibleLiveThreadsSlice = filteredLiveThreads.slice(0, liveVisibleCount);
  const totalLiveLots = Math.max(
    1,
    Math.ceil(filteredLiveThreads.length / LIVE_MESSAGES_PER_LOT)
  );

  return (
    <div>
      <PageHeader
        title="Extractor YT Contenido"
        subtitle="Extrae subtítulos originales o traducidos con marcas de tiempo (TXT y SRT), comentarios normales y chats en vivo desde cualquier enlace de YouTube."
        actions={
          <div className="inline-flex items-center p-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] gap-1">
            <button
              type="button"
              onClick={() => setViewTab('extractor')}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                viewTab === 'extractor'
                  ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              )}
            >
              <Youtube className="w-3.5 h-3.5" />
              <span>Extractor</span>
            </button>
            <button
              type="button"
              onClick={() => setViewTab('history')}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                viewTab === 'history'
                  ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              )}
            >
              <History className="w-3.5 h-3.5" />
              <span className="tabular-nums">
                Historial reciente ({history.length})
              </span>
            </button>
          </div>
        }
      />

      {viewTab === 'history' ? (
        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border)]">
            <div>
              <h2 className="text-base font-medium text-[var(--text)]">
                Historial reciente guardado localmente
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Se conservan hasta las últimas 30 extracciones en este navegador para reabrir o descargar sin volver a consultar YouTube.
              </p>
            </div>
            {history.length > 0 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setClearHistoryOpen(true)}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Limpiar historial</span>
              </Button>
            )}
          </div>

          {history.length === 0 ? (
            <EmptyState
              icon={History}
              title="Sin extracciones guardadas"
              description="Cuando extraigas subtítulos, comentarios normales o chats en vivo aparecerán aquí para consultarlos al instante."
              action={
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setViewTab('extractor')}
                >
                  Ir al extractor
                </Button>
              }
            />
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {history.map((item) => {
                const modeLabel =
                  item.mode === 'subtitles'
                    ? 'Subtítulos'
                    : item.mode === 'comments'
                      ? 'Comentarios'
                      : 'Chat en vivo';
                const detailLabel =
                  item.mode === 'subtitles' && item.subtitleData
                    ? `${item.subtitleData.targetLanguageName ?? item.subtitleData.sourceLanguageName} · ${formatNumber(item.subtitleData.cues.length)} líneas`
                    : item.mode === 'comments'
                      ? `${formatNumber(item.comments?.length ?? 0)} comentarios`
                      : `${formatNumber(item.liveMessages?.length ?? 0)} mensajes`;

                return (
                  <div
                    key={item.id}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[var(--text)] truncate">
                        {item.video.title}
                      </p>
                      <p className="text-xs text-[var(--text-muted)] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                        <span>{item.video.channelName}</span>
                        <span aria-hidden="true">·</span>
                        <span>{modeLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span>{detailLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDateTime(item.updatedAt)}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => handleOpenHistoryRecord(item)}
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Abrir</span>
                      </Button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteHistoryItem(item.id)}
                        aria-label={`Eliminar ${item.video.title}`}
                        className="p-2 rounded-[6px] text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--surface-secondary)] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Primary URL + Mode Selector Surface */}
          <section className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-5 space-y-5">
            <div>
              <FieldLabel htmlFor="yt-url-input">
                Enlace del video o transmisión de YouTube
              </FieldLabel>
              <div className="mt-1.5 flex flex-col sm:flex-row gap-2.5">
                <TextInput
                  id="yt-url-input"
                  value={urlInput}
                  onChange={(e) => {
                    setUrlInput(e.target.value);
                    if (extractError) setExtractError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !isBusy) {
                      e.preventDefault();
                      void handleInspectAndExtract();
                    }
                  }}
                  placeholder="https://www.youtube.com/watch?v=...  |  youtu.be/...  |  youtube.com/live/..."
                  className="flex-1 font-mono-code text-[13px]"
                />
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    variant="primary"
                    loading={inspecting}
                    disabled={!urlInput.trim() || inspecting}
                    onClick={() => void handleInspectAndExtract()}
                  >
                    <Download className="w-4 h-4" />
                    <span>Cargar y extraer</span>
                  </Button>
                  {(video || urlInput) && (
                    <Button
                      variant="secondary"
                      disabled={isBusy}
                      onClick={handleResetWorkspace}
                    >
                      Limpiar
                    </Button>
                  )}
                </div>
              </div>
              {urlInput.trim() && (
                <p className="mt-1.5 text-xs text-[var(--text-muted)] tabular-nums">
                  {parsedTarget
                    ? `Video detectado: ${parsedTarget.videoId} · Tipo de enlace: ${parsedTarget.sourceKind}`
                    : 'Formato no reconocido aún. Acepta enlaces watch?v=, youtu.be/, /live/, /shorts/ o ID de 11 caracteres.'}
                </p>
              )}
            </div>

            {/* Mode Selector */}
            <div>
              <FieldLabel>Qué deseas extraer</FieldLabel>
              <div className="mt-1.5 grid grid-cols-1 md:grid-cols-3 gap-2.5">
                {MODE_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = mode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMode(opt.id)}
                      className={cn(
                        'text-left rounded-[6px] border p-3.5 transition-colors cursor-pointer flex items-start gap-3',
                        active
                          ? 'border-[var(--primary)] bg-[var(--active-bg)]/45 text-[var(--text)]'
                          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-hover)] hover:text-[var(--text)]'
                      )}
                    >
                      <Icon
                        className={cn(
                          'w-4 h-4 mt-0.5 shrink-0',
                          active ? 'text-[var(--primary)]' : 'text-[var(--text-muted)]'
                        )}
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[var(--text)] whitespace-nowrap">
                          {opt.label}
                        </div>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-snug">
                          {opt.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {extractError && (
              <AlertBanner
                tone="error"
                title="Aviso durante la extracción"
              >
                {extractError}
              </AlertBanner>
            )}
          </section>

          {/* Inspected Video Metadata Strip */}
          {video && (
            <section className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="relative w-full sm:w-40 aspect-video rounded-[4px] overflow-hidden bg-[var(--surface-secondary)] border border-[var(--border)] shrink-0 flex items-center justify-center">
                {!thumbFailed && video.thumbnailUrl ? (
                  <Image
                    src={video.thumbnailUrl}
                    alt={video.title}
                    fill
                    sizes="160px"
                    referrerPolicy="no-referrer"
                    onError={() => setThumbFailed(true)}
                    className="object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center gap-1 text-[var(--text-muted)] p-2">
                    <Youtube className="w-6 h-6" />
                    <span className="text-[11px] font-mono-code">
                      {video.videoId}
                    </span>
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-1.5">
                <h2 className="text-base font-medium text-[var(--text)] leading-snug">
                  {video.title}
                </h2>
                <div className="text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
                  <span>{video.channelName}</span>
                  <span aria-hidden="true">·</span>
                  <span>Duración: {formatDurationLabel(video.durationSeconds)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-code">ID: {video.videoId}</span>
                  {video.approxCommentCountText && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Comentarios: {video.approxCommentCountText}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>
                    {video.hasLiveChat
                      ? video.liveChatIsReplay
                        ? 'Repetición con chat en vivo'
                        : 'Transmisión en vivo con chat'
                      : 'Video estándar'}
                  </span>
                </div>
              </div>
            </section>
          )}

          {/* MODE A: SUBTITLES / SCRIPTS */}
          {video && mode === 'subtitles' && (
            <section className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border)]">
                <div>
                  <h3 className="text-base font-medium text-[var(--text)]">
                    Subtítulos disponibles y vista previa
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                    {subtitleTracks.length > 0
                      ? `${subtitleTracks.length} pista(s) detectadas y ${translationLanguages.length} idiomas de traducción automática.`
                      : 'No se detectaron pistas de subtítulos en este video.'}
                  </p>
                </div>

                {subtitleResult && (
                  <div className="inline-flex items-center p-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] gap-1">
                    <button
                      type="button"
                      onClick={() => setSubtitlePreviewFormat('txt')}
                      className={cn(
                        'px-2.5 py-1 rounded-[4px] text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors',
                        subtitlePreviewFormat === 'txt'
                          ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                      )}
                    >
                      Vista TXT [mm:ss]
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubtitlePreviewFormat('srt')}
                      className={cn(
                        'px-2.5 py-1 rounded-[4px] text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors',
                        subtitlePreviewFormat === 'srt'
                          ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                      )}
                    >
                      Vista SRT
                    </button>
                  </div>
                )}
              </div>

              {subtitleTracks.length === 0 ? (
                <EmptyState
                  icon={Captions}
                  title="Sin subtítulos disponibles"
                  description="Este video no cuenta con subtítulos manuales ni generados automáticamente por YouTube."
                />
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <FieldLabel htmlFor="yt-track-select">
                        Pista original o generada automáticamente
                      </FieldLabel>
                      <SelectInput
                        id="yt-track-select"
                        value={selectedTrackKey}
                        disabled={loadingSubtitles}
                        onChange={(e) =>
                          void handleTrackOrTranslationChange(
                            e.target.value,
                            selectedTargetLang
                          )
                        }
                        className="mt-1.5"
                      >
                        {subtitleTracks.map((track) => (
                          <option key={track.trackKey} value={track.trackKey}>
                            {track.languageName} ({track.languageCode})
                            {track.isOriginal ? ' · Idioma original' : ''}
                          </option>
                        ))}
                      </SelectInput>
                    </div>

                    <div>
                      <FieldLabel htmlFor="yt-tlang-select">
                        Traducir automáticamente con YouTube
                      </FieldLabel>
                      <SelectInput
                        id="yt-tlang-select"
                        value={selectedTargetLang}
                        disabled={loadingSubtitles || translationLanguages.length === 0}
                        onChange={(e) =>
                          void handleTrackOrTranslationChange(
                            selectedTrackKey,
                            e.target.value
                          )
                        }
                        className="mt-1.5"
                      >
                        <option value="">
                          Sin traducir (usar idioma de la pista elegida)
                        </option>
                        {translationLanguages.map((lang) => (
                          <option key={lang.languageCode} value={lang.languageCode}>
                            {lang.languageName} ({lang.languageCode})
                          </option>
                        ))}
                      </SelectInput>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="inline-flex items-center gap-2 text-xs text-[var(--text)] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={dedupeTxtCues}
                        onChange={(e) => setDedupeTxtCues(e.target.checked)}
                        className="h-4 w-4 rounded border-[var(--border)] accent-[var(--primary)] cursor-pointer"
                      />
                      <span>
                        Limpiar líneas repetidas de YouTube automático al exportar TXT (el SRT conserva cada bloque original)
                      </span>
                    </label>

                    {!subtitleResult && !loadingSubtitles && (
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() =>
                          void handleTrackOrTranslationChange(
                            selectedTrackKey || subtitleTracks[0].trackKey,
                            selectedTargetLang
                          )
                        }
                      >
                        <Captions className="w-3.5 h-3.5" />
                        <span>Cargar vista previa</span>
                      </Button>
                    )}
                  </div>

                  {loadingSubtitles ? (
                    <div className="py-10 flex items-center justify-center gap-2.5 text-sm text-[var(--text-muted)]">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Extrayendo subtítulos con marcas de tiempo…</span>
                    </div>
                  ) : subtitleResult ? (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)] tabular-nums">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="inline-flex items-center gap-1">
                            <Languages className="w-3.5 h-3.5" />
                            <span>
                              Idioma activo:{' '}
                              <strong className="text-[var(--text)]">
                                {subtitleResult.targetLanguageName ??
                                  subtitleResult.sourceLanguageName}
                              </strong>
                            </span>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {formatNumber(subtitleResult.cues.length)} bloques con tiempo
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {formatNumber(subtitleDraftText.length)} caracteres
                          </span>
                        </div>
                      </div>

                      <TextArea
                        aria-label="Vista previa de subtítulos con marcas de tiempo"
                        rows={15}
                        value={subtitleDraftText}
                        onChange={(e) => setSubtitleDraftText(e.target.value)}
                        className="font-mono-code text-[13px] leading-[1.6] resize-y"
                      />

                      <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void handleCopySubtitles()}
                        >
                          {copiedSubtitles ? (
                            <Check className="w-3.5 h-3.5 text-[var(--success-text)]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {copiedSubtitles ? 'Copiado' : 'Copiar vista previa'}
                          </span>
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => handleDownloadSubtitles('txt')}
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>Descargar TXT (con tiempos)</span>
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => handleDownloadSubtitles('srt')}
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Descargar SRT (con tiempos)</span>
                        </Button>
                      </div>
                    </>
                  ) : null}
                </>
              )}
            </section>
          )}

          {/* MODE B: NORMAL COMMENTS */}
          {video && mode === 'comments' && (
            <section className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border)]">
                <div>
                  <h3 className="text-base font-medium text-[var(--text)]">
                    Comentarios normales y respuestas
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                    {commentsTotalText
                      ? `Reportados por YouTube: ${commentsTotalText} · `
                      : ''}
                    {`Hilos extraídos: ${formatNumber(commentThreads.length)} · Respuestas: ${formatNumber(comments.filter((c) => c.isReply).length)}`}
                  </p>
                </div>

                {loadingComments ? (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      stopLoopRef.current = true;
                    }}
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>Detener extracción</span>
                  </Button>
                ) : (
                  <div className="flex items-center gap-2">
                    {commentsHasMore && commentsCursor && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          void runCommentsExtractionLoop({
                            videoMeta: video,
                            targetLimit: commentTargetLimit,
                            sortBy: commentSortBy,
                            withReplies: includeReplies,
                            initialItems: comments,
                            initialCursor: commentsCursor,
                          })
                        }
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Continuar extrayendo</span>
                      </Button>
                    )}
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() =>
                        void runCommentsExtractionLoop({
                          videoMeta: video,
                          targetLimit: commentTargetLimit,
                          sortBy: commentSortBy,
                          withReplies: includeReplies,
                          initialItems: [],
                          initialCursor: null,
                        })
                      }
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>
                        {comments.length > 0
                          ? 'Volver a extraer'
                          : 'Extraer comentarios'}
                      </span>
                    </Button>
                  </div>
                )}
              </div>

              {/* Extraction controls */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                <div>
                  <FieldLabel>Cantidad de comentarios a extraer</FieldLabel>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {DOWNLOAD_LIMIT_OPTIONS.map((opt) => (
                      <button
                        key={String(opt.value)}
                        type="button"
                        disabled={loadingComments}
                        onClick={() => setCommentTargetLimit(opt.value)}
                        className={cn(
                          'px-2.5 py-1.5 rounded-[5px] border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-50',
                          commentTargetLimit === opt.value
                            ? 'border-[var(--primary)] bg-[var(--active-bg)] text-[var(--active-text)]'
                            : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)]'
                        )}
                      >
                        {opt.value === 'all'
                          ? 'Todos'
                          : formatNumber(opt.value)}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <FieldLabel htmlFor="yt-comment-sort">Orden</FieldLabel>
                  <SelectInput
                    id="yt-comment-sort"
                    value={commentSortBy}
                    disabled={loadingComments}
                    onChange={(e) =>
                      setCommentSortBy(
                        e.target.value === 'newest' ? 'newest' : 'top'
                      )
                    }
                    className="mt-1.5"
                  >
                    <option value="top">Comentarios destacados</option>
                    <option value="newest">Más recientes primero</option>
                  </SelectInput>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-[var(--text)] pb-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeReplies}
                    disabled={loadingComments}
                    onChange={(e) => setIncludeReplies(e.target.checked)}
                    className="h-4 w-4 rounded border-[var(--border)] accent-[var(--primary)] cursor-pointer"
                  />
                  <span>Extraer respuestas de cada comentario (hilos)</span>
                </label>
              </div>

              {loadingComments && (
                <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text)] tabular-nums">
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--primary)]" />
                    <span>
                      Extrayendo lote {commentsBatchCount + 1}…{' '}
                      <strong>{formatNumber(commentThreads.length)}</strong>{' '}
                      comentarios y{' '}
                      <strong>
                        {formatNumber(comments.filter((c) => c.isReply).length)}
                      </strong>{' '}
                      respuestas capturadas
                    </span>
                  </span>
                  <span className="text-[var(--text-muted)]">
                    Meta:{' '}
                    {commentTargetLimit === 'all'
                      ? 'Todos los disponibles'
                      : formatNumber(commentTargetLimit)}
                  </span>
                </div>
              )}

              {comments.length > 0 ? (
                <>
                  {/* Filter + Download Bar */}
                  <div className="pt-2 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="relative flex-1 max-w-md">
                      <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <TextInput
                        value={commentsSearch}
                        onChange={(e) => {
                          setCommentsSearch(e.target.value);
                          setCommentsVisibleCount(COMMENT_THREADS_PER_LOT);
                        }}
                        placeholder="Filtrar comentarios o respuestas por palabra clave o autor…"
                        className="pl-8 text-xs h-9"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <SelectInput
                        aria-label="Cantidad de hilos a descargar"
                        value={String(commentDownloadLimit)}
                        onChange={(e) => {
                          const v = e.target.value;
                          setCommentDownloadLimit(
                            v === 'all'
                              ? 'all'
                              : (Number(v) as 100 | 500 | 1000)
                          );
                        }}
                        className="w-48 h-9 text-xs"
                      >
                        {DOWNLOAD_LIMIT_OPTIONS.map((opt) => (
                          <option key={String(opt.value)} value={String(opt.value)}>
                            {opt.value === 'all'
                              ? `Todos los seleccionados (${formatNumber(selectedVisibleCommentsCount)})`
                              : `${opt.label} hilos`}
                          </option>
                        ))}
                      </SelectInput>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={selectedVisibleCommentsCount === 0}
                        onClick={() => handleDownloadComments('txt')}
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Descargar TXT</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={selectedVisibleCommentsCount === 0}
                        onClick={() => handleDownloadComments('md')}
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Descargar Markdown</span>
                      </Button>
                    </div>
                  </div>

                  {/* Lot Summary */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)] tabular-nums">
                    <span>
                      Mostrando{' '}
                      <strong className="text-[var(--text)]">
                        {formatNumber(visibleThreadsSlice.length)}
                      </strong>{' '}
                      de{' '}
                      <strong className="text-[var(--text)]">
                        {formatNumber(filteredCommentThreads.length)}
                      </strong>{' '}
                      hilos ({totalCommentLots}{' '}
                      {totalCommentLots === 1 ? 'lote' : 'lotes'} de{' '}
                      {COMMENT_THREADS_PER_LOT})
                      {commentsSearch.trim() ? ' · filtrados' : ''}.
                    </span>
                    <span>
                      <strong className="text-[var(--text)]">
                        {formatNumber(selectedVisibleCommentsCount)}
                      </strong>{' '}
                      de {formatNumber(allVisibleCommentIds.length)} seleccionados
                    </span>
                  </div>

                  {/* YouTube-style Threaded List with Left Checkbox Column */}
                  <div className="rounded-[6px] border border-[var(--border)] overflow-hidden">
                    {/* Sticky Header with Check All Column */}
                    <div className="flex items-center border-b border-[var(--border)] bg-[var(--surface-secondary)] px-3 py-2.5 text-xs font-medium text-[var(--text)]">
                      <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                        <input
                          ref={masterCommentsCheckboxRef}
                          type="checkbox"
                          checked={allCommentsSelected}
                          onChange={handleToggleAllComments}
                          aria-label="Seleccionar todos los comentarios y respuestas"
                          className="h-4 w-4 rounded border-[var(--border)] accent-[var(--primary)] cursor-pointer"
                        />
                        <span>Todos</span>
                      </label>
                      <span className="ml-4 text-[var(--text-muted)] font-normal">
                        Comentario y sus respuestas (estilo YouTube)
                      </span>
                    </div>

                    <div className="divide-y divide-[var(--border)] max-h-[600px] overflow-y-auto">
                      {visibleThreadsSlice.map((thread, tIdx) => {
                        const parent = thread.parent;
                        const parentChecked = selectedCommentIds.has(parent.id);
                        const isCollapsed = collapsedThreads.has(parent.id);
                        const initial = parent.author
                          .replace(/^@/, '')
                          .slice(0, 1)
                          .toUpperCase() || 'U';
                        const isLotStart = tIdx % COMMENT_THREADS_PER_LOT === 0;
                        const lotNumber =
                          Math.floor(tIdx / COMMENT_THREADS_PER_LOT) + 1;
                        const lotEnd = Math.min(
                          lotNumber * COMMENT_THREADS_PER_LOT,
                          filteredCommentThreads.length
                        );

                        return (
                          <React.Fragment key={parent.id}>
                            {isLotStart && (
                              <div className="bg-[var(--surface-secondary)]/70 px-3 py-1.5 text-[11px] font-medium text-[var(--text-muted)] flex items-center justify-between tabular-nums">
                                <span>
                                  Lote {lotNumber} · Comentarios {tIdx + 1}–{lotEnd}
                                </span>
                                <span>
                                  de {totalCommentLots}{' '}
                                  {totalCommentLots === 1 ? 'lote' : 'lotes'}
                                </span>
                              </div>
                            )}

                            <div className="flex items-start gap-3 px-3 py-3.5 hover:bg-[var(--surface-secondary)]/25 transition-colors">
                              {/* Left Checkbox Column */}
                              <div className="w-6 shrink-0 flex items-center justify-center pt-1.5">
                                <input
                                  type="checkbox"
                                  checked={parentChecked}
                                  onChange={() =>
                                    handleToggleThreadSelection(thread)
                                  }
                                  aria-label={`Seleccionar comentario de ${parent.author}`}
                                  className="h-4 w-4 rounded border-[var(--border)] accent-[var(--primary)] cursor-pointer"
                                />
                              </div>

                              {/* YouTube-style Avatar + Thread Content */}
                              <div className="min-w-0 flex-1">
                                <div className="flex items-start gap-3">
                                  <div
                                    aria-hidden="true"
                                    className={cn(
                                      'w-8 h-8 rounded-full shrink-0 flex items-center justify-center text-xs font-semibold border',
                                      parent.isCreator
                                        ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                                        : 'bg-[var(--surface-secondary)] text-[var(--text)] border-[var(--border)]'
                                    )}
                                  >
                                    {initial}
                                  </div>

                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                                      <span className="font-mono-code">
                                        #{tIdx + 1}
                                      </span>
                                      <span
                                        className={cn(
                                          'font-medium',
                                          parent.isCreator
                                            ? 'px-1.5 py-0.5 rounded bg-[var(--active-bg)] text-[var(--active-text)]'
                                            : 'text-[var(--text)]'
                                        )}
                                      >
                                        {parent.author}
                                      </span>
                                      {parent.isCreator && (
                                        <span className="text-[var(--primary)] font-medium">
                                          Creador
                                        </span>
                                      )}
                                      {parent.isPinned && (
                                        <span>· Fijado</span>
                                      )}
                                      {parent.publishedText && (
                                        <span>· {parent.publishedText}</span>
                                      )}
                                    </div>

                                    <p className="mt-1 text-[13.5px] leading-relaxed text-[var(--text)] whitespace-pre-wrap break-words">
                                      {parent.text}
                                    </p>

                                    <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-[var(--text-muted)] tabular-nums">
                                      {parent.likeCountText && (
                                        <span className="inline-flex items-center gap-1">
                                          <ThumbsUp className="w-3.5 h-3.5" />
                                          <span>{parent.likeCountText}</span>
                                        </span>
                                      )}
                                      {(thread.replies.length > 0 ||
                                        parent.replyCount > 0) && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleToggleThreadCollapse(parent.id)
                                          }
                                          className="inline-flex items-center gap-1 font-medium text-[var(--primary)] hover:underline cursor-pointer"
                                        >
                                          <MessageCircle className="w-3.5 h-3.5" />
                                          <span>
                                            {isCollapsed ? 'Ver' : 'Ocultar'}{' '}
                                            {formatNumber(
                                              Math.max(
                                                thread.replies.length,
                                                parent.replyCount
                                              )
                                            )}{' '}
                                            {Math.max(
                                              thread.replies.length,
                                              parent.replyCount
                                            ) === 1
                                              ? 'respuesta'
                                              : 'respuestas'}
                                          </span>
                                          {isCollapsed ? (
                                            <ChevronDown className="w-3.5 h-3.5" />
                                          ) : (
                                            <ChevronUp className="w-3.5 h-3.5" />
                                          )}
                                        </button>
                                      )}
                                    </div>

                                    {/* Nested YouTube-style Replies */}
                                    {!isCollapsed &&
                                      (thread.replies.length > 0 ||
                                        parent.hasMoreReplies) && (
                                        <div className="mt-3 ml-1 pl-4 border-l-2 border-[var(--border)] space-y-3">
                                          {thread.replies.map((reply, rIdx) => {
                                            const replyChecked =
                                              selectedCommentIds.has(reply.id);
                                            const replyInitial = reply.author
                                              .replace(/^@/, '')
                                              .slice(0, 1)
                                              .toUpperCase() || 'R';

                                            return (
                                              <div
                                                key={reply.id}
                                                className="flex items-start gap-2.5"
                                              >
                                                <div className="w-5 shrink-0 flex items-center justify-center pt-1">
                                                  <input
                                                    type="checkbox"
                                                    checked={replyChecked}
                                                    onChange={() =>
                                                      handleToggleSingleCommentId(
                                                        reply.id
                                                      )
                                                    }
                                                    aria-label={`Seleccionar respuesta de ${reply.author}`}
                                                    className="h-3.5 w-3.5 rounded border-[var(--border)] accent-[var(--primary)] cursor-pointer"
                                                  />
                                                </div>

                                                <div
                                                  aria-hidden="true"
                                                  className={cn(
                                                    'w-6 h-6 rounded-full shrink-0 flex items-center justify-center text-[11px] font-semibold border mt-0.5',
                                                    reply.isCreator
                                                      ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                                                      : 'bg-[var(--surface-secondary)] text-[var(--text)] border-[var(--border)]'
                                                  )}
                                                >
                                                  {replyInitial}
                                                </div>

                                                <div className="min-w-0 flex-1">
                                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                                                    <span className="font-mono-code">
                                                      #{tIdx + 1}.{rIdx + 1}
                                                    </span>
                                                    <span
                                                      className={cn(
                                                        'font-medium',
                                                        reply.isCreator
                                                          ? 'px-1.5 py-0.5 rounded bg-[var(--active-bg)] text-[var(--active-text)]'
                                                          : 'text-[var(--text)]'
                                                      )}
                                                    >
                                                      {reply.author}
                                                    </span>
                                                    {reply.isCreator && (
                                                      <span className="text-[var(--primary)] font-medium">
                                                        Creador
                                                      </span>
                                                    )}
                                                    {reply.publishedText && (
                                                      <span>
                                                        · {reply.publishedText}
                                                      </span>
                                                    )}
                                                    {reply.likeCountText && (
                                                      <span className="inline-flex items-center gap-1">
                                                        ·{' '}
                                                        <ThumbsUp className="w-3 h-3" />
                                                        {reply.likeCountText}
                                                      </span>
                                                    )}
                                                  </div>
                                                  <p className="mt-0.5 text-[13px] leading-relaxed text-[var(--text)] whitespace-pre-wrap break-words">
                                                    {reply.text}
                                                  </p>
                                                </div>
                                              </div>
                                            );
                                          })}

                                          {parent.hasMoreReplies &&
                                            parent.repliesCursor && (
                                              <div className="pt-1">
                                                <Button
                                                  size="sm"
                                                  variant="secondary"
                                                  loading={
                                                    loadingRepliesForId ===
                                                    parent.id
                                                  }
                                                  disabled={
                                                    loadingRepliesForId !== null
                                                  }
                                                  onClick={() =>
                                                    void handleLoadMoreRepliesForParent(
                                                      parent
                                                    )
                                                  }
                                                >
                                                  <CornerDownRight className="w-3.5 h-3.5" />
                                                  <span>
                                                    Cargar más respuestas
                                                    {parent.replyCount >
                                                    thread.replies.length
                                                      ? ` (${formatNumber(parent.replyCount - thread.replies.length)} restantes aprox.)`
                                                      : ''}
                                                  </span>
                                                </Button>
                                              </div>
                                            )}
                                        </div>
                                      )}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </React.Fragment>
                        );
                      })}
                    </div>
                  </div>

                  {commentsVisibleCount < filteredCommentThreads.length && (
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          setCommentsVisibleCount(
                            (c) => c + COMMENT_THREADS_PER_LOT
                          )
                        }
                      >
                        <ChevronDown className="w-4 h-4" />
                        <span>
                          Mostrar siguiente lote (+
                          {Math.min(
                            COMMENT_THREADS_PER_LOT,
                            filteredCommentThreads.length - commentsVisibleCount
                          )}{' '}
                          hilos)
                        </span>
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          setCommentsVisibleCount(filteredCommentThreads.length)
                        }
                      >
                        <span>
                          Ver todos los lotes cargados (
                          {formatNumber(filteredCommentThreads.length)})
                        </span>
                      </Button>
                    </div>
                  )}
                </>
              ) : !loadingComments ? (
                <EmptyState
                  icon={MessageSquare}
                  title="Sin comentarios cargados aún"
                  description="Selecciona la cantidad a extraer (100, 500, 1,000 o todos) y pulsa Extraer comentarios."
                />
              ) : null}
            </section>
          )}

          {/* MODE C: LIVE CHAT / REPLAY */}
          {video && mode === 'live' && (
            <section className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border)]">
                <div>
                  <h3 className="text-base font-medium text-[var(--text)]">
                    Comentarios en vivo (Live Chat)
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                    {liveAvailable === false
                      ? 'No disponible en este video'
                      : `${liveIsReplay ? 'Repetición archivada' : 'Transmisión en vivo'} · Mensajes extraídos: ${formatNumber(liveMessages.length)}`}
                  </p>
                </div>

                {video.hasLiveChat && (
                  loadingLive ? (
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => {
                        stopLoopRef.current = true;
                      }}
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>Detener extracción</span>
                    </Button>
                  ) : (
                    <div className="flex items-center gap-2">
                      {liveHasMore && liveCursor && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            void runLiveChatExtractionLoop({
                              videoMeta: video,
                              targetLimit: liveTargetLimit,
                              initialItems: liveMessages,
                              initialCursor: liveCursor,
                            })
                          }
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>Cargar más lotes</span>
                        </Button>
                      )}
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() =>
                          void runLiveChatExtractionLoop({
                            videoMeta: video,
                            targetLimit: liveTargetLimit,
                            initialItems: [],
                            initialCursor: null,
                          })
                        }
                      >
                        <Radio className="w-3.5 h-3.5" />
                        <span>
                          {liveMessages.length > 0
                            ? 'Volver a extraer'
                            : 'Extraer chat en vivo'}
                        </span>
                      </Button>
                    </div>
                  )
                )}
              </div>

              {!video.hasLiveChat || liveAvailable === false ? (
                <EmptyState
                  icon={Radio}
                  title="Este video no tiene comentarios en vivo"
                  description="El video no corresponde a una transmisión en vivo o el creador deshabilitó la repetición del chat. Puedes cambiar a Comentarios normales o Subtítulos arriba."
                />
              ) : (
                <>
                  <div>
                    <FieldLabel>Cantidad a extraer</FieldLabel>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {DOWNLOAD_LIMIT_OPTIONS.map((opt) => (
                        <button
                          key={String(opt.value)}
                          type="button"
                          disabled={loadingLive}
                          onClick={() => setLiveTargetLimit(opt.value)}
                          className={cn(
                            'px-2.5 py-1.5 rounded-[5px] border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-50',
                            liveTargetLimit === opt.value
                              ? 'border-[var(--primary)] bg-[var(--active-bg)] text-[var(--active-text)]'
                              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)]'
                          )}
                        >
                          {opt.value === 'all'
                            ? 'Todos'
                            : formatNumber(opt.value)}
                        </button>
                      ))}
                    </div>
                  </div>

                  {loadingLive && (
                    <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-secondary)] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text)] tabular-nums">
                      <span className="inline-flex items-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--primary)]" />
                        <span>
                          Extrayendo lote {liveBatchCount + 1}…{' '}
                          <strong>{formatNumber(liveMessages.length)}</strong>{' '}
                          mensajes en vivo capturados
                        </span>
                      </span>
                      <span className="text-[var(--text-muted)]">
                        Meta:{' '}
                        {liveTargetLimit === 'all'
                          ? 'Todos los disponibles'
                          : formatNumber(liveTargetLimit)}
                      </span>
                    </div>
                  )}

                  {liveMessages.length > 0 ? (
                    <>
                      <div className="pt-2 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="relative flex-1 max-w-md">
                          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <TextInput
                            value={liveSearch}
                            onChange={(e) => {
                              setLiveSearch(e.target.value);
                              setLiveVisibleCount(LIVE_MESSAGES_PER_LOT);
                            }}
                            placeholder="Filtrar mensajes en vivo por palabra clave o autor…"
                            className="pl-8 text-xs h-9"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <SelectInput
                            aria-label="Cantidad de mensajes en vivo a descargar"
                            value={String(liveDownloadLimit)}
                            onChange={(e) => {
                              const v = e.target.value;
                              setLiveDownloadLimit(
                                v === 'all'
                                  ? 'all'
                                  : (Number(v) as 100 | 500 | 1000)
                              );
                            }}
                            className="w-48 h-9 text-xs"
                          >
                            {DOWNLOAD_LIMIT_OPTIONS.map((opt) => (
                              <option
                                key={String(opt.value)}
                                value={String(opt.value)}
                              >
                                {opt.value === 'all'
                                  ? `Todos los seleccionados (${formatNumber(selectedVisibleLiveCount)})`
                                  : `${opt.label} mensajes`}
                              </option>
                            ))}
                          </SelectInput>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={selectedVisibleLiveCount === 0}
                            onClick={() => handleDownloadLiveMessages('txt')}
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>Descargar TXT</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={selectedVisibleLiveCount === 0}
                            onClick={() => handleDownloadLiveMessages('md')}
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Descargar Markdown</span>
                          </Button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)] tabular-nums">
                        <span>
                          Mostrando{' '}
                          <strong className="text-[var(--text)]">
                            {formatNumber(visibleLiveThreadsSlice.length)}
                          </strong>{' '}
                          de{' '}
                          <strong className="text-[var(--text)]">
                            {formatNumber(filteredLiveThreads.length)}
                          </strong>{' '}
                          mensajes principales ({totalLiveLots}{' '}
                          {totalLiveLots === 1 ? 'lote' : 'lotes'} de{' '}
                          {LIVE_MESSAGES_PER_LOT})
                          {liveSearch.trim() ? ' · filtrados' : ''}.
                        </span>
                        <span>
                          <strong className="text-[var(--text)]">
                            {formatNumber(selectedVisibleLiveCount)}
                          </strong>{' '}
                          de {formatNumber(allVisibleLiveIds.length)} seleccionados
                        </span>
                      </div>

                      <div className="rounded-[6px] border border-[var(--border)] overflow-hidden">
                        {/* Sticky Header with Check All Column */}
                        <div className="flex items-center border-b border-[var(--border)] bg-[var(--surface-secondary)] px-3 py-2.5 text-xs font-medium text-[var(--text)]">
                          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                            <input
                              ref={masterLiveCheckboxRef}
                              type="checkbox"
                              checked={allLiveSelected}
                              onChange={handleToggleAllLive}
                              aria-label="Seleccionar todos los mensajes en vivo"
                              className="h-4 w-4 rounded border-[var(--border)] accent-[var(--primary)] cursor-pointer"
                            />
                            <span>Todos</span>
                          </label>
                          <span className="ml-4 text-[var(--text-muted)] font-normal">
                            Mensajes en vivo y respuestas (@menciones)
                          </span>
                        </div>

                        <div className="divide-y divide-[var(--border)] max-h-[600px] overflow-y-auto">
                          {visibleLiveThreadsSlice.map((thread, idx) => {
                            const msg = thread.parent;
                            const msgChecked = selectedLiveIds.has(msg.id);
                            const isCollapsed = collapsedLiveThreads.has(msg.id);
                            const isLotStart = idx % LIVE_MESSAGES_PER_LOT === 0;
                            const lotNumber =
                              Math.floor(idx / LIVE_MESSAGES_PER_LOT) + 1;
                            const lotEnd = Math.min(
                              lotNumber * LIVE_MESSAGES_PER_LOT,
                              filteredLiveThreads.length
                            );

                            return (
                              <React.Fragment key={msg.id}>
                                {isLotStart && (
                                  <div className="bg-[var(--surface-secondary)]/70 px-3 py-1.5 text-[11px] font-medium text-[var(--text-muted)] flex items-center justify-between tabular-nums">
                                    <span>
                                      Lote {lotNumber} · Mensajes {idx + 1}–
                                      {lotEnd}
                                    </span>
                                    <span>
                                      de {totalLiveLots}{' '}
                                      {totalLiveLots === 1 ? 'lote' : 'lotes'}
                                    </span>
                                  </div>
                                )}

                                <div className="flex items-start gap-3 px-3 py-2.5 text-sm hover:bg-[var(--surface-secondary)]/25 transition-colors">
                                  <div className="w-6 shrink-0 flex items-center justify-center pt-1">
                                    <input
                                      type="checkbox"
                                      checked={msgChecked}
                                      onChange={() =>
                                        handleToggleLiveThreadSelection(thread)
                                      }
                                      aria-label={`Seleccionar mensaje de ${msg.author}`}
                                      className="h-4 w-4 rounded border-[var(--border)] accent-[var(--primary)] cursor-pointer"
                                    />
                                  </div>

                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                                      <span className="font-mono-code">
                                        #{idx + 1}
                                      </span>
                                      {msg.timestampText && (
                                        <span className="font-mono-code text-[var(--text)]">
                                          [{msg.timestampText}]
                                        </span>
                                      )}
                                      <span className="font-medium text-[var(--text)]">
                                        {msg.author}
                                      </span>
                                      {msg.badges.length > 0 && (
                                        <span>· {msg.badges.join(' · ')}</span>
                                      )}
                                      {msg.superChatAmount && (
                                        <span className="font-medium text-[var(--primary)]">
                                          · SuperChat {msg.superChatAmount}
                                        </span>
                                      )}
                                      {msg.replyToAuthor && (
                                        <span className="text-[var(--primary)]">
                                          · En respuesta a @{msg.replyToAuthor}
                                        </span>
                                      )}
                                    </div>
                                    <p className="mt-1 text-[13.5px] leading-relaxed text-[var(--text)] whitespace-pre-wrap break-words">
                                      {msg.message}
                                    </p>

                                    {thread.replies.length > 0 && (
                                      <div className="mt-2">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleToggleLiveThreadCollapse(msg.id)
                                          }
                                          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary)] hover:underline cursor-pointer"
                                        >
                                          <MessageCircle className="w-3.5 h-3.5" />
                                          <span>
                                            {isCollapsed ? 'Ver' : 'Ocultar'}{' '}
                                            {formatNumber(thread.replies.length)}{' '}
                                            {thread.replies.length === 1
                                              ? 'respuesta'
                                              : 'respuestas'}
                                          </span>
                                        </button>

                                        {!isCollapsed && (
                                          <div className="mt-2 ml-1 pl-4 border-l-2 border-[var(--border)] space-y-2">
                                            {thread.replies.map((reply, rIdx) => {
                                              const replyChecked =
                                                selectedLiveIds.has(reply.id);
                                              return (
                                                <div
                                                  key={reply.id}
                                                  className="flex items-start gap-2.5"
                                                >
                                                  <div className="w-5 shrink-0 flex items-center justify-center pt-1">
                                                    <input
                                                      type="checkbox"
                                                      checked={replyChecked}
                                                      onChange={() =>
                                                        handleToggleSingleLiveId(
                                                          reply.id
                                                        )
                                                      }
                                                      aria-label={`Seleccionar respuesta en vivo de ${reply.author}`}
                                                      className="h-3.5 w-3.5 rounded border-[var(--border)] accent-[var(--primary)] cursor-pointer"
                                                    />
                                                  </div>
                                                  <div className="min-w-0 flex-1">
                                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                                                      <span className="font-mono-code">
                                                        #{idx + 1}.{rIdx + 1}
                                                      </span>
                                                      {reply.timestampText && (
                                                        <span className="font-mono-code text-[var(--text)]">
                                                          [{reply.timestampText}]
                                                        </span>
                                                      )}
                                                      <span className="font-medium text-[var(--text)]">
                                                        {reply.author}
                                                      </span>
                                                      {reply.badges.length > 0 && (
                                                        <span>
                                                          ·{' '}
                                                          {reply.badges.join(
                                                            ' · '
                                                          )}
                                                        </span>
                                                      )}
                                                    </div>
                                                    <p className="mt-0.5 text-[13px] leading-relaxed text-[var(--text)] whitespace-pre-wrap break-words">
                                                      {reply.message}
                                                    </p>
                                                  </div>
                                                </div>
                                              );
                                            })}
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </React.Fragment>
                            );
                          })}
                        </div>
                      </div>

                      {liveVisibleCount < filteredLiveThreads.length && (
                        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              setLiveVisibleCount(
                                (c) => c + LIVE_MESSAGES_PER_LOT
                              )
                            }
                          >
                            <ChevronDown className="w-4 h-4" />
                            <span>
                              Mostrar siguiente lote (+
                              {Math.min(
                                LIVE_MESSAGES_PER_LOT,
                                filteredLiveThreads.length - liveVisibleCount
                              )}
                              )
                            </span>
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              setLiveVisibleCount(filteredLiveThreads.length)
                            }
                          >
                            <span>
                              Ver todos los lotes cargados (
                              {formatNumber(filteredLiveThreads.length)})
                            </span>
                          </Button>
                        </div>
                      )}
                    </>
                  ) : !loadingLive ? (
                    <EmptyState
                      icon={Radio}
                      title="Sin mensajes cargados aún"
                      description="Selecciona el límite y pulsa Extraer chat en vivo para cargar los mensajes."
                    />
                  ) : null}
                </>
              )}
            </section>
          )}
        </div>
      )}

      <ConfirmModal
        open={clearHistoryOpen}
        title="Limpiar historial de extracciones"
        description="Se eliminarán todas las extracciones de YouTube guardadas localmente en este navegador. Los archivos que ya hayas descargado no se verán afectados."
        confirmLabel="Sí, limpiar todo"
        danger
        onConfirm={() => void handleClearHistory()}
        onCancel={() => setClearHistoryOpen(false)}
      />
    </div>
  );
}
