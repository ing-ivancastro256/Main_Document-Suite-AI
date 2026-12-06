export interface ParsedYouTubeCookies {
  header: string;
  cookieCount: number;
  hasAuthCookies: boolean;
  sapisid: string | null;
}

const AUTH_COOKIE_NAMES = new Set([
  'SAPISID',
  '__Secure-3PAPISID',
  '__Secure-1PAPISID',
  'SID',
  'SSID',
  'HSID',
  'LOGIN_INFO',
]);

function isRelevantCookieDomain(domain: string): boolean {
  const clean = domain.trim().toLowerCase().replace(/^\./, '');
  if (!clean) return true;
  return (
    clean === 'youtube.com' ||
    clean.endsWith('.youtube.com') ||
    clean === 'google.com' ||
    clean.endsWith('.google.com') ||
    clean === 'youtu.be'
  );
}

/**
 * Parses Netscape cookies.txt, Cookie-Editor JSON arrays, or raw HTTP Cookie header strings
 * into a clean Cookie header string suitable for YouTube requests.
 */
export function parseYouTubeCookies(rawInput?: string | null): ParsedYouTubeCookies {
  const trimmed = (rawInput ?? '').trim();
  if (!trimmed) {
    return {
      header: 'SOCS=CAI',
      cookieCount: 0,
      hasAuthCookies: false,
      sapisid: null,
    };
  }

  const cookieMap = new Map<string, string>();

  // 1. Try JSON cookie array (e.g. Cookie-Editor export)
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as Array<{
        name?: unknown;
        value?: unknown;
        domain?: unknown;
      }>;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (
            typeof item?.name === 'string' &&
            typeof item?.value === 'string' &&
            item.name.trim()
          ) {
            const domain = typeof item.domain === 'string' ? item.domain : '';
            if (!domain || isRelevantCookieDomain(domain)) {
              cookieMap.set(item.name.trim(), item.value.trim());
            }
          }
        }
      }
    } catch {
      // Fall through to line/header parser
    }
  }

  // 2. Try Netscape cookies.txt format (tab-separated 7 columns)
  if (cookieMap.size === 0) {
    const lines = trimmed.split(/\r?\n/);
    let netscapeHits = 0;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) {
        // Handle #HttpOnly_.youtube.com Netscape lines
        if (!line.startsWith('#HttpOnly_')) continue;
      }

      const effective = line.startsWith('#HttpOnly_')
        ? line.slice('#HttpOnly_'.length)
        : line;

      const parts = effective.split('\t');
      if (parts.length >= 7) {
        const domain = parts[0]?.trim() ?? '';
        const name = parts[5]?.trim() ?? '';
        const value = parts.slice(6).join('\t').trim();
        if (name && isRelevantCookieDomain(domain)) {
          cookieMap.set(name, value);
          netscapeHits += 1;
        }
      }
    }

    // 3. Fallback: raw HTTP Cookie header string ("name=val; name2=val2")
    if (netscapeHits === 0) {
      const normalizedHeader = trimmed
        .replace(/^cookie:\s*/i, '')
        .replace(/\r?\n+/g, '; ');
      const pairs = normalizedHeader.split(';');
      for (const pair of pairs) {
        const eqIdx = pair.indexOf('=');
        if (eqIdx <= 0) continue;
        const name = pair.slice(0, eqIdx).trim();
        const value = pair.slice(eqIdx + 1).trim();
        if (!name || /\s/.test(name)) continue;
        cookieMap.set(name, value);
      }
    }
  }

  const cookieCount = cookieMap.size;
  let hasAuthCookies = false;
  for (const key of cookieMap.keys()) {
    if (AUTH_COOKIE_NAMES.has(key)) {
      hasAuthCookies = true;
      break;
    }
  }

  const sapisid =
    cookieMap.get('SAPISID') ??
    cookieMap.get('__Secure-3PAPISID') ??
    cookieMap.get('__Secure-1PAPISID') ??
    null;

  if (!cookieMap.has('SOCS')) {
    cookieMap.set('SOCS', 'CAI');
  }

  const header = Array.from(cookieMap.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');

  return {
    header,
    cookieCount,
    hasAuthCookies,
    sapisid,
  };
}
