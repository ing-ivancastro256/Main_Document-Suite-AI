import { NextRequest, NextResponse } from 'next/server';

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&laquo;/gi, '«')
    .replace(/&raquo;/gi, '»')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 ? String.fromCharCode(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCharCode(code) : '';
    });
}

function stripInlineTags(fragment: string): string {
  return decodeHtmlEntities(
    fragment
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?(?:strong|b)\b[^>]*>/gi, '**')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .trim();
}

function extractReadableCopyFromServerHtml(rawHtml: string): {
  title: string;
  text: string;
} {
  const titleMatch = rawHtml.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripInlineTags(titleMatch[1]).replace(/\*\*/g, '') : '';

  let cleaned = rawHtml
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, ' ');

  // Preserve semantic heading & block boundaries
  cleaned = cleaned
    .replace(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi, (_m, inner) => `\n\n# ${stripInlineTags(inner)}\n\n`)
    .replace(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi, (_m, inner) => `\n\n## ${stripInlineTags(inner)}\n\n`)
    .replace(/<h[3-6]\b[^>]*>([\s\S]*?)<\/h[3-6]>/gi, (_m, inner) => `\n\n### ${stripInlineTags(inner)}\n\n`)
    .replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner) => `\n• ${stripInlineTags(inner)}`)
    .replace(/<(?:p|div|section|article|blockquote|tr|header|main|button)\b[^>]*>/gi, '\n')
    .replace(/<\/(?:p|div|section|article|blockquote|tr|header|main|button)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n');

  const stripped = decodeHtmlEntities(cleaned.replace(/<[^>]+>/g, ' '));
  const lines = stripped
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter((l) => l.length > 0 && l !== '**');

  const deduped: string[] = [];
  for (const line of lines) {
    if (deduped[deduped.length - 1] !== line) {
      deduped.push(line);
    }
  }

  return {
    title,
    text: deduped.join('\n\n').replace(/\n{3,}/g, '\n\n').trim(),
  };
}

function isBlockedPrivateHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.local')
  ) {
    return true;
  }
  return /^(?:10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(lower);
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { url?: string };
    const rawUrl = body.url?.trim() ?? '';

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      return NextResponse.json(
        { error: 'La URL ingresada no es válida. Asegúrate de incluir https:// o http://.' },
        { status: 400 }
      );
    }

    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      return NextResponse.json(
        { error: 'Solo se admiten direcciones http:// o https://.' },
        { status: 400 }
      );
    }

    if (isBlockedPrivateHost(parsedUrl.hostname)) {
      return NextResponse.json(
        { error: 'No se pueden escanear direcciones privadas o locales desde el servidor.' },
        { status: 400 }
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);

    let res: Response;
    try {
      res = await fetch(parsedUrl.toString(), {
        method: 'GET',
        signal: controller.signal,
        redirect: 'follow',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept:
            'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5',
          'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
        },
      });
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      return NextResponse.json({
        ok: false,
        partialUrlFallback: true,
        status: res.status,
        url: parsedUrl.toString(),
        title: parsedUrl.hostname,
        extractedText: '',
        wordCount: 0,
        warning: `El sitio devolvió HTTP ${res.status}. Es probable que tenga protección anti-bots; puedes intentar analizar la URL directamente con Gemini o guardar la página como .html / copiar y pegar el texto.`,
      });
    }

    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    const rawBody = await res.text();

    if (contentType.includes('text/plain') || contentType.includes('text/markdown')) {
      const clean = rawBody.replace(/\r\n/g, '\n').trim();
      const wordCount = clean ? clean.split(/\s+/).length : 0;
      return NextResponse.json({
        ok: wordCount >= 15,
        url: res.url || parsedUrl.toString(),
        title: parsedUrl.hostname,
        extractedText: clean,
        wordCount,
      });
    }

    const { title, text } = extractReadableCopyFromServerHtml(rawBody);
    const wordCount = text ? text.split(/\s+/).length : 0;
    const looksProtected =
      wordCount < 40 &&
      /cloudflare|just a moment|enable javascript|captcha|access denied|checking your browser/i.test(
        rawBody
      );

    if (wordCount < 25 || looksProtected) {
      return NextResponse.json({
        ok: false,
        partialUrlFallback: true,
        url: res.url || parsedUrl.toString(),
        title: title || parsedUrl.hostname,
        extractedText: text,
        wordCount,
        warning:
          'Esta página carga su contenido mediante JavaScript o protege el HTML contra descargas directas. Con Gemini intentaremos lectura por contexto de URL, o bien sube el archivo .html guardado / pega el texto.',
      });
    }

    return NextResponse.json({
      ok: true,
      url: res.url || parsedUrl.toString(),
      title: title || parsedUrl.hostname,
      extractedText: text,
      wordCount,
    });
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.name === 'AbortError'
          ? 'La página tardó demasiado en responder (timeout).'
          : err.message
        : 'No se pudo consultar la URL.';
    return NextResponse.json(
      {
        ok: false,
        partialUrlFallback: true,
        extractedText: '',
        wordCount: 0,
        warning: `${msg} Puedes guardar la página como .html o pegar el copy directamente.`,
      },
      { status: 200 }
    );
  }
}
