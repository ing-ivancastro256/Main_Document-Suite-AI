import {
  parseAnyColorToHex,
  resolveDeclaredCssVariables,
  type CssVarDeclaration,
} from '@/lib/branding/colors-wcag';
import type {
  HtmlColorEntry,
  HtmlCountEntry,
  HtmlCssVarEntry,
  HtmlTechnicalDigest,
} from '@/lib/branding/types';

export const NO_STYLES_HTML_ERROR =
  'El archivo no contiene los estilos de la página. Guarda la página completa (con la sesión abierta) o sube capturas.';

export function stripEmbeddedBase64DataUris(rawHtml: string): string {
  // Replace data:*;base64,... inside quotes, url(...), or standalone tokens before any DOM parsing
  return rawHtml.replace(/data:[^"'()\s<>]+;base64,[A-Za-z0-9+/=_-]+/gi, 'data:stripped;base64,');
}

const TAILWIND_DEFAULT_PALETTE_RE =
  /^--color-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}$/i;

const PRIORITY_VAR_RE = /(color|font|radius|shadow|spacing|text|container|bg|surface|border|primary|accent)/i;

const UTILITY_PREFIX_RE =
  /^(?:[a-z0-9-]+:)*(?:bg-|text-|border-|ring-|shadow-|rounded-|font-|tracking-|leading-|p[xytrblse]?-|m[xytrblse]?-|-m[xytrblse]?-|gap-|space-[xy]-|w-|h-|max-w-)/;

function incrementMap(map: Map<string, number>, key: string, by = 1) {
  const clean = key.trim();
  if (!clean) return;
  map.set(clean, (map.get(clean) ?? 0) + by);
}

function mapToSortedEntries(map: Map<string, number>, limit: number): HtmlCountEntry[] {
  return Array.from(map.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([valor, conteo]) => ({ valor, conteo }));
}

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function detectScopeFromContext(stack: string[]): 'light' | 'dark' | 'neutral' {
  const joined = stack.join(' ').toLowerCase();
  if (
    joined.includes('prefers-color-scheme: dark') ||
    joined.includes('prefers-color-scheme:dark') ||
    /\.dark\b/.test(joined) ||
    /\[data-theme=["']?dark["']?\]/.test(joined) ||
    /\[data-mode=["']?dark["']?\]/.test(joined) ||
    /\.theme-dark\b/.test(joined)
  ) {
    return 'dark';
  }
  if (
    joined.includes(':root') ||
    joined.includes(':host') ||
    /\[data-theme=["']?light["']?\]/.test(joined) ||
    /prefers-color-scheme:\s*light/.test(joined)
  ) {
    return 'light';
  }
  return 'neutral';
}

function splitCssDeclarations(blockBody: string): Array<{ prop: string; val: string }> {
  const results: Array<{ prop: string; val: string }> = [];
  let current = '';
  let parenDepth = 0;
  let quote: string | null = null;

  for (let i = 0; i < blockBody.length; i += 1) {
    const ch = blockBody[i];
    if (quote) {
      current += ch;
      if (ch === quote && blockBody[i - 1] !== '\\') {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') parenDepth += 1;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);

    if (ch === ';' && parenDepth === 0) {
      const colonIdx = current.indexOf(':');
      if (colonIdx > 0) {
        const prop = current.slice(0, colonIdx).trim();
        const val = current.slice(colonIdx + 1).trim();
        if (prop && val) results.push({ prop, val });
      }
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) {
    const colonIdx = current.indexOf(':');
    if (colonIdx > 0) {
      const prop = current.slice(0, colonIdx).trim();
      const val = current.slice(colonIdx + 1).trim();
      if (prop && val) results.push({ prop, val });
    }
  }
  return results;
}

function walkCssBlocks(
  cssText: string,
  onRule: (scopeStack: string[], body: string) => void,
  onMediaHeader: (header: string) => void
) {
  const clean = stripCssComments(cssText);
  const stack: string[] = [];
  let buffer = '';
  let quote: string | null = null;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (quote) {
      buffer += ch;
      if (ch === quote && clean[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      buffer += ch;
      continue;
    }
    if (ch === '{') {
      const header = buffer.trim();
      if (/^@media\b/i.test(header)) {
        onMediaHeader(header);
      }
      stack.push(header);
      buffer = '';
    } else if (ch === '}') {
      const body = buffer.trim();
      if (body && body.includes(':')) {
        onRule([...stack], body);
      }
      stack.pop();
      buffer = '';
    } else {
      buffer += ch;
    }
  }
}

function extractBalancedColorTokens(text: string): string[] {
  const found: string[] = [];
  // 1. Hex colors
  const hexMatches = text.match(/#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b/g);
  if (hexMatches) {
    found.push(...hexMatches);
  }

  // 2. Functional colors: rgb(...), rgba(...), hsl(...), hsla(...), oklch(...)
  const fnRe = /\b(rgba?|hsla?|oklch)\(/gi;
  let match: RegExpExecArray | null;
  while ((match = fnRe.exec(text)) !== null) {
    const start = match.index;
    let cursor = start + match[0].length;
    let depth = 1;
    while (cursor < text.length && depth > 0) {
      if (text[cursor] === '(') depth += 1;
      else if (text[cursor] === ')') depth -= 1;
      cursor += 1;
    }
    if (depth === 0) {
      found.push(text.slice(start, cursor));
    }
  }
  return found;
}

function isLikelyPersonalOrNoisyText(text: string): boolean {
  if (text.length < 2 || text.length > 55) return true;
  if (/[\w.+-]+@[\w-]+\.[\w.-]+/.test(text)) return true; // email
  if (/https?:\/\//i.test(text)) return true;
  if (/^[\d\s.,:%$€£+-]+$/.test(text)) return true;
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length > 7) return true;
  return false;
}

function trimDigestToLimit(digest: HtmlTechnicalDigest, maxChars = 30000): HtmlTechnicalDigest {
  const clone: HtmlTechnicalDigest = {
    ...digest,
    variables_css: [...digest.variables_css],
    colores_hex_por_uso: [...digest.colores_hex_por_uso],
    clases_utilitarias: [...digest.clases_utilitarias],
    textos_de_interfaz: [...digest.textos_de_interfaz],
    box_shadow: [...digest.box_shadow],
    font_family: [...digest.font_family],
  };

  const size = () => JSON.stringify(clone).length;
  if (size() <= maxChars) return clone;

  while (size() > maxChars && clone.clases_utilitarias.length > 25) {
    clone.clases_utilitarias = clone.clases_utilitarias.slice(0, clone.clases_utilitarias.length - 10);
  }
  while (size() > maxChars && clone.variables_css.length > 25) {
    clone.variables_css = clone.variables_css.slice(0, clone.variables_css.length - 10);
  }
  while (size() > maxChars && clone.colores_hex_por_uso.length > 15) {
    clone.colores_hex_por_uso = clone.colores_hex_por_uso.slice(0, clone.colores_hex_por_uso.length - 5);
  }
  while (size() > maxChars && clone.textos_de_interfaz.length > 10) {
    clone.textos_de_interfaz = clone.textos_de_interfaz.slice(0, clone.textos_de_interfaz.length - 5);
  }
  while (size() > maxChars && clone.box_shadow.length > 5) {
    clone.box_shadow = clone.box_shadow.slice(0, clone.box_shadow.length - 2);
  }

  return clone;
}

export function buildHtmlTechnicalDigest(
  rawHtml: string,
  fileName: string,
  parseHtml?: (html: string) => Document
): HtmlTechnicalDigest {
  const cleanedHtml = stripEmbeddedBase64DataUris(rawHtml);
  const parse =
    parseHtml ??
    ((html: string) => new DOMParser().parseFromString(html, 'text/html'));

  const outerDoc = parse(cleanedHtml);
  let targetDoc = outerDoc;
  let analyzedLabel = 'Documento HTML principal';

  // §5.1 rule 2: if iframe[srcdoc] is large (e.g. AI Studio preview), analyze the largest srcdoc
  const iframes = Array.from(outerDoc.querySelectorAll('iframe[srcdoc]'));
  if (iframes.length > 0) {
    let bestSrcdoc = '';
    for (const iframe of iframes) {
      const srcdoc = iframe.getAttribute('srcdoc') ?? '';
      if (srcdoc.length > bestSrcdoc.length) {
        bestSrcdoc = srcdoc;
      }
    }
    if (
      bestSrcdoc.length > 1200 ||
      /<style[\s>]|style=|class=/i.test(bestSrcdoc)
    ) {
      targetDoc = parse(bestSrcdoc);
      analyzedLabel = `iframe[srcdoc] más grande (${Math.round(bestSrcdoc.length / 1024)} KB aprox., contenedor externo descartado)`;
    }
  }

  const titulo =
    targetDoc.querySelector('title')?.textContent?.trim() ||
    outerDoc.querySelector('title')?.textContent?.trim() ||
    fileName;

  const styleTexts: string[] = Array.from(targetDoc.querySelectorAll('style'))
    .map((el) => el.textContent ?? '')
    .filter((t) => t.trim().length > 0);

  const cssVarDecls: CssVarDeclaration[] = [];
  const colorCounts = new Map<
    string,
    { count: number; originals: Set<string>; notes: Set<string> }
  >();
  const fontFamilyMap = new Map<string, number>();
  const borderRadiusMap = new Map<string, number>();
  const boxShadowMap = new Map<string, number>();
  const fontSizeMap = new Map<string, number>();
  const fontWeightMap = new Map<string, number>();
  const letterSpacingMap = new Map<string, number>();
  const maxWidthMap = new Map<string, number>();
  const breakpointsMap = new Map<string, number>();
  const utilityClassMap = new Map<string, number>();

  const recordColorToken = (token: string) => {
    const parsed = parseAnyColorToHex(token);
    if (!parsed) return;
    const entry = colorCounts.get(parsed.hex) ?? {
      count: 0,
      originals: new Set<string>(),
      notes: new Set<string>(),
    };
    entry.count += 1;
    entry.originals.add(token.trim());
    if (parsed.alpha !== undefined && parsed.alpha < 1) {
      entry.notes.add(`alpha ${parsed.alpha}`);
    }
    colorCounts.set(parsed.hex, entry);
  };

  const recordCssDeclaration = (propRaw: string, valRaw: string, scope: 'light' | 'dark' | 'neutral') => {
    const prop = propRaw.trim().toLowerCase();
    const val = valRaw.trim();
    if (!val) return;

    if (prop.startsWith('--')) {
      cssVarDecls.push({ name: propRaw.trim(), value: val, scope });
      return;
    }

    for (const colorToken of extractBalancedColorTokens(val)) {
      recordColorToken(colorToken);
    }

    if (prop === 'font-family') incrementMap(fontFamilyMap, val);
    else if (prop === 'border-radius') incrementMap(borderRadiusMap, val);
    else if (prop === 'box-shadow') incrementMap(boxShadowMap, val);
    else if (prop === 'font-size') incrementMap(fontSizeMap, val);
    else if (prop === 'font-weight') incrementMap(fontWeightMap, val);
    else if (prop === 'letter-spacing') incrementMap(letterSpacingMap, val);
    else if (prop === 'max-width') incrementMap(maxWidthMap, val);
  };

  for (const css of styleTexts) {
    walkCssBlocks(
      css,
      (scopeStack, body) => {
        const scope = detectScopeFromContext(scopeStack);
        const decls = splitCssDeclarations(body);
        for (const d of decls) {
          recordCssDeclaration(d.prop, d.val, scope);
        }
      },
      (mediaHeader) => {
        const bpMatches = mediaHeader.match(/\b\d+(?:\.\d+)?(?:px|rem|em)\b/gi);
        if (bpMatches) {
          for (const bp of bpMatches) {
            incrementMap(breakpointsMap, bp);
          }
        }
      }
    );
  }

  // Inline styles & utility classes
  let inlineStyleCount = 0;
  const allElements = Array.from(targetDoc.querySelectorAll('*'));
  for (const el of allElements) {
    const inlineStyle = el.getAttribute('style');
    if (inlineStyle && inlineStyle.trim()) {
      inlineStyleCount += 1;
      for (const d of splitCssDeclarations(inlineStyle)) {
        recordCssDeclaration(d.prop, d.val, 'neutral');
      }
    }

    const classAttr = el.getAttribute('class');
    if (classAttr && classAttr.trim()) {
      const tokens = classAttr.trim().split(/\s+/);
      for (const tok of tokens) {
        if (!tok) continue;
        // Arbitrary value colors like bg-[#2848F0], text-[oklch(...)], border-[rgb(...)]
        const arbMatch = /\[([^\]]+)\]/.exec(tok);
        if (arbMatch) {
          for (const colorTok of extractBalancedColorTokens(arbMatch[1])) {
            recordColorToken(colorTok);
          }
        }
        if (UTILITY_PREFIX_RE.test(tok)) {
          incrementMap(utilityClassMap, tok);
        }
      }
    }
  }

  // Resolve CSS vars & filter per §5.1 rule 4
  const resolvedVars = resolveDeclaredCssVariables(cssVarDecls);
  const filteredVars = resolvedVars.filter(
    (v) => !v.nombre.startsWith('--tw-') && !TAILWIND_DEFAULT_PALETTE_RE.test(v.nombre)
  );

  // Also count colors resolved from CSS variables that represent colors
  for (const v of filteredVars) {
    for (const cTok of extractBalancedColorTokens(v.claro)) {
      recordColorToken(cTok);
    }
    if (v.oscuro) {
      for (const cTok of extractBalancedColorTokens(v.oscuro)) {
        recordColorToken(cTok);
      }
    }
  }

  const prioritizedVars: HtmlCssVarEntry[] = [
    ...filteredVars.filter((v) => PRIORITY_VAR_RE.test(v.nombre)),
    ...filteredVars.filter((v) => !PRIORITY_VAR_RE.test(v.nombre)),
  ].slice(0, 80);

  const coloresHexPorUso: HtmlColorEntry[] = Array.from(colorCounts.entries())
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 35)
    .map(([hex, info]) => ({
      hex,
      conteo: info.count,
      originales: Array.from(info.originals).slice(0, 4),
      ...(info.notes.size > 0 ? { notas: Array.from(info.notes) } : {}),
    }));

  // Short UI texts (headings, buttons, links, labels)
  const uiTextSet = new Set<string>();
  const uiNodes = Array.from(
    targetDoc.querySelectorAll('h1, h2, h3, h4, button, a, label, [role="button"], th, summary')
  );
  for (const node of uiNodes) {
    if (uiTextSet.size >= 30) break;
    const rawText = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!isLikelyPersonalOrNoisyText(rawText)) {
      uiTextSet.add(rawText);
    }
  }

  // §5.1 rule 7: abort if no readable CSS/styles exist
  const hasAnyStyles =
    styleTexts.length > 0 ||
    inlineStyleCount > 0 ||
    utilityClassMap.size > 0 ||
    prioritizedVars.length > 0 ||
    coloresHexPorUso.length > 0;

  if (!hasAnyStyles) {
    throw new Error(NO_STYLES_HTML_ERROR);
  }

  const digest: HtmlTechnicalDigest = {
    archivo: fileName,
    analizado: analyzedLabel,
    titulo,
    variables_css: prioritizedVars,
    colores_hex_por_uso: coloresHexPorUso,
    font_family: mapToSortedEntries(fontFamilyMap, 15),
    border_radius: mapToSortedEntries(borderRadiusMap, 15),
    box_shadow: mapToSortedEntries(boxShadowMap, 12),
    font_size: mapToSortedEntries(fontSizeMap, 20),
    font_weight: mapToSortedEntries(fontWeightMap, 12),
    letter_spacing: mapToSortedEntries(letterSpacingMap, 12),
    max_width: mapToSortedEntries(maxWidthMap, 12),
    breakpoints: mapToSortedEntries(breakpointsMap, 12),
    clases_utilitarias: mapToSortedEntries(utilityClassMap, 90),
    textos_de_interfaz: Array.from(uiTextSet),
  };

  return trimDigestToLimit(digest, 30000);
}
