import type { ParsedYouTubeTarget } from '@/lib/yt-extractor/types';

const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

export function isValidYouTubeVideoId(candidate: string): boolean {
  return VIDEO_ID_REGEX.test(candidate.trim());
}

/**
 * Parses any YouTube video URL format (standard watch, youtu.be, /live/, /shorts/, /embed/, mobile, music,
 * with or without extra query parameters like &t=, &list=, &si=, or direct 11-char ID).
 */
export function parseYouTubeUrl(rawInput: string): ParsedYouTubeTarget | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (isValidYouTubeVideoId(trimmed)) {
    return {
      videoId: trimmed,
      sourceKind: 'id',
      canonicalUrl: `https://www.youtube.com/watch?v=${trimmed}`,
    };
  }

  let normalized = trimmed;
  if (!/^https?:\/\//i.test(normalized)) {
    if (
      /^(?:www\.|m\.|music\.)?youtube\.com\//i.test(normalized) ||
      /^youtu\.be\//i.test(normalized) ||
      /^youtube-nocookie\.com\//i.test(normalized)
    ) {
      normalized = `https://${normalized}`;
    } else {
      return null;
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const allowedHosts = new Set([
    'youtube.com',
    'm.youtube.com',
    'music.youtube.com',
    'youtube-nocookie.com',
    'youtu.be',
  ]);

  if (!allowedHosts.has(host)) {
    return null;
  }

  const segments = parsed.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be') {
    const id = segments[0] ?? '';
    if (!isValidYouTubeVideoId(id)) return null;
    return {
      videoId: id,
      sourceKind: 'short_link',
      canonicalUrl: `https://www.youtube.com/watch?v=${id}`,
    };
  }

  const vParam = parsed.searchParams.get('v')?.trim() ?? '';
  if (vParam && isValidYouTubeVideoId(vParam)) {
    return {
      videoId: vParam,
      sourceKind: 'watch',
      canonicalUrl: `https://www.youtube.com/watch?v=${vParam}`,
    };
  }

  // Handle /live/<id>, /shorts/<id>, /embed/<id>, /v/<id>
  if (segments.length >= 2) {
    const prefix = segments[0].toLowerCase();
    const candidateId = segments[1];
    if (isValidYouTubeVideoId(candidateId)) {
      if (prefix === 'live') {
        return {
          videoId: candidateId,
          sourceKind: 'live',
          canonicalUrl: `https://www.youtube.com/watch?v=${candidateId}`,
        };
      }
      if (prefix === 'shorts') {
        return {
          videoId: candidateId,
          sourceKind: 'shorts',
          canonicalUrl: `https://www.youtube.com/watch?v=${candidateId}`,
        };
      }
      if (prefix === 'embed' || prefix === 'v') {
        return {
          videoId: candidateId,
          sourceKind: 'embed',
          canonicalUrl: `https://www.youtube.com/watch?v=${candidateId}`,
        };
      }
    }
  }

  return null;
}

export function buildYtExportSlug(title: string, fallback = 'youtube-video'): string {
  const clean = title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return clean || fallback;
}
