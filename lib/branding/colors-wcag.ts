import type {
  BrandingExtractionJSON,
  DominantColor,
  ExtractedColor,
  HtmlCssVarEntry,
  WcagContrastPair,
} from '@/lib/branding/types';

export interface ParsedHexColor {
  hex: string;
  alpha?: number;
}

const HEX_6_RE = /^#[0-9A-F]{6}$/;

export function isValidHex6(value: string | null | undefined): value is string {
  return typeof value === 'string' && HEX_6_RE.test(value.trim().toUpperCase());
}

export function normalizeHex6(value: string): string | null {
  const clean = value.trim().toUpperCase();
  if (/^#[0-9A-F]{6}$/.test(clean)) return clean;
  if (/^#[0-9A-F]{3}$/.test(clean)) {
    const r = clean[1];
    const g = clean[2];
    const b = clean[3];
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  if (/^#[0-9A-F]{8}$/.test(clean)) {
    return clean.slice(0, 7);
  }
  if (/^#[0-9A-F]{4}$/.test(clean)) {
    const r = clean[1];
    const g = clean[2];
    const b = clean[3];
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return null;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbBytesToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function parseAlphaToken(token: string | undefined): number | undefined {
  if (!token) return undefined;
  const clean = token.trim().toLowerCase();
  if (!clean || clean === 'none') return undefined;
  if (clean.endsWith('%')) {
    const v = parseFloat(clean.slice(0, -1));
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v / 100)) : undefined;
  }
  const v = parseFloat(clean);
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : undefined;
}

function parseHueDegrees(token: string): number | null {
  const clean = token.trim().toLowerCase();
  if (clean === 'none') return 0;
  if (clean.endsWith('deg')) {
    const v = parseFloat(clean.slice(0, -3));
    return Number.isFinite(v) ? v : null;
  }
  if (clean.endsWith('rad')) {
    const v = parseFloat(clean.slice(0, -3));
    return Number.isFinite(v) ? (v * 180) / Math.PI : null;
  }
  if (clean.endsWith('grad')) {
    const v = parseFloat(clean.slice(0, -4));
    return Number.isFinite(v) ? v * 0.9 : null;
  }
  if (clean.endsWith('turn')) {
    const v = parseFloat(clean.slice(0, -4));
    return Number.isFinite(v) ? v * 360 : null;
  }
  const v = parseFloat(clean);
  return Number.isFinite(v) ? v : null;
}

function parseRgbChannel(token: string): number | null {
  const clean = token.trim().toLowerCase();
  if (clean === 'none') return 0;
  if (clean.endsWith('%')) {
    const v = parseFloat(clean.slice(0, -1));
    return Number.isFinite(v) ? (v / 100) * 255 : null;
  }
  const v = parseFloat(clean);
  return Number.isFinite(v) ? v : null;
}

function parseRgbFunction(expr: string): ParsedHexColor | null {
  const inner = expr.trim().replace(/^rgba?\(/i, '').replace(/\)$/, '').trim();
  if (!inner) return null;

  let channelsPart = inner;
  let alphaPart: string | undefined;

  if (inner.includes('/')) {
    const slashIdx = inner.indexOf('/');
    channelsPart = inner.slice(0, slashIdx).trim();
    alphaPart = inner.slice(slashIdx + 1).trim();
  }

  const parts = channelsPart.includes(',')
    ? channelsPart.split(',').map((s) => s.trim()).filter(Boolean)
    : channelsPart.split(/\s+/).filter(Boolean);

  if (parts.length < 3) return null;
  const r = parseRgbChannel(parts[0]);
  const g = parseRgbChannel(parts[1]);
  const b = parseRgbChannel(parts[2]);
  if (r === null || g === null || b === null) return null;

  const alpha = alphaPart ? parseAlphaToken(alphaPart) : parseAlphaToken(parts[3]);
  return {
    hex: rgbBytesToHex(r, g, b),
    ...(alpha !== undefined && alpha < 1 ? { alpha } : {}),
  };
}

function parseHslFunction(expr: string): ParsedHexColor | null {
  const inner = expr.trim().replace(/^hsla?\(/i, '').replace(/\)$/, '').trim();
  if (!inner) return null;

  let channelsPart = inner;
  let alphaPart: string | undefined;

  if (inner.includes('/')) {
    const slashIdx = inner.indexOf('/');
    channelsPart = inner.slice(0, slashIdx).trim();
    alphaPart = inner.slice(slashIdx + 1).trim();
  }

  const parts = channelsPart.includes(',')
    ? channelsPart.split(',').map((s) => s.trim()).filter(Boolean)
    : channelsPart.split(/\s+/).filter(Boolean);

  if (parts.length < 3) return null;
  const hDeg = parseHueDegrees(parts[0]);
  const sRaw = parts[1].toLowerCase() === 'none' ? 0 : parseFloat(parts[1].replace('%', ''));
  const lRaw = parts[2].toLowerCase() === 'none' ? 0 : parseFloat(parts[2].replace('%', ''));
  if (hDeg === null || !Number.isFinite(sRaw) || !Number.isFinite(lRaw)) return null;

  const h = (((hDeg % 360) + 360) % 360) / 360;
  const s = Math.max(0, Math.min(1, sRaw / 100));
  const l = Math.max(0, Math.min(1, lRaw / 100));

  let r: number;
  let g: number;
  let b: number;

  if (s === 0) {
    r = g = b = l;
  } else {
    const hue2rgb = (p: number, q: number, tInput: number) => {
      let t = tInput;
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }

  const alpha = alphaPart ? parseAlphaToken(alphaPart) : parseAlphaToken(parts[3]);
  return {
    hex: rgbBytesToHex(r * 255, g * 255, b * 255),
    ...(alpha !== undefined && alpha < 1 ? { alpha } : {}),
  };
}

function linearSrgbToGamma(c: number): number {
  const clamped = Math.max(0, Math.min(1, c));
  if (clamped <= 0.0031308) {
    return 12.92 * clamped;
  }
  return 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
}

export function oklchToHex(expr: string): ParsedHexColor | null {
  const inner = expr.trim().replace(/^oklch\(/i, '').replace(/\)$/, '').trim();
  if (!inner) return null;

  let mainPart = inner;
  let alphaPart: string | undefined;
  if (inner.includes('/')) {
    const slashIdx = inner.indexOf('/');
    mainPart = inner.slice(0, slashIdx).trim();
    alphaPart = inner.slice(slashIdx + 1).trim();
  }

  const tokens = mainPart.split(/\s+/).filter(Boolean);
  if (tokens.length < 3) return null;

  const parseLightness = (t: string): number | null => {
    const clean = t.toLowerCase();
    if (clean === 'none') return 0;
    if (clean.endsWith('%')) {
      const v = parseFloat(clean.slice(0, -1));
      return Number.isFinite(v) ? v / 100 : null;
    }
    const v = parseFloat(clean);
    return Number.isFinite(v) ? v : null;
  };

  const parseChroma = (t: string): number | null => {
    const clean = t.toLowerCase();
    if (clean === 'none') return 0;
    if (clean.endsWith('%')) {
      const v = parseFloat(clean.slice(0, -1));
      return Number.isFinite(v) ? (v / 100) * 0.4 : null;
    }
    const v = parseFloat(clean);
    return Number.isFinite(v) ? v : null;
  };

  const L = parseLightness(tokens[0]);
  const C = parseChroma(tokens[1]);
  const H = parseHueDegrees(tokens[2]);
  if (L === null || C === null || H === null) return null;

  const hRad = (H * Math.PI) / 180;
  const a = C * Math.cos(hRad);
  const b = C * Math.sin(hRad);

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const rLin = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const gLin = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bLin = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;

  const r = linearSrgbToGamma(rLin) * 255;
  const g = linearSrgbToGamma(gLin) * 255;
  const bVal = linearSrgbToGamma(bLin) * 255;

  const alpha = alphaPart ? parseAlphaToken(alphaPart) : undefined;
  return {
    hex: rgbBytesToHex(r, g, bVal),
    ...(alpha !== undefined && alpha < 1 ? { alpha } : {}),
  };
}

export function parseAnyColorToHex(raw: string): ParsedHexColor | null {
  const clean = raw.trim();
  if (!clean) return null;

  if (clean.startsWith('#')) {
    const hex = normalizeHex6(clean);
    if (!hex) return null;
    if (/^#[0-9A-F]{8}$/i.test(clean)) {
      const a = parseInt(clean.slice(7, 9), 16) / 255;
      return a < 1 ? { hex, alpha: Number(a.toFixed(2)) } : { hex };
    }
    if (/^#[0-9A-F]{4}$/i.test(clean)) {
      const a = parseInt(clean[4] + clean[4], 16) / 255;
      return a < 1 ? { hex, alpha: Number(a.toFixed(2)) } : { hex };
    }
    return { hex };
  }

  if (/^rgba?\(/i.test(clean)) {
    return parseRgbFunction(clean);
  }

  if (/^hsla?\(/i.test(clean)) {
    return parseHslFunction(clean);
  }

  if (/^oklch\(/i.test(clean)) {
    return oklchToHex(clean);
  }

  return null;
}

// ---------- CSS Custom Properties & Light/Dark Resolution (§7.3) ----------

export interface CssVarDeclaration {
  name: string;
  value: string;
  scope: 'light' | 'dark' | 'neutral';
}

function splitTopLevelVarArgs(inner: string): [string, string | null] {
  let depth = 0;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      return [inner.slice(0, i).trim(), inner.slice(i + 1).trim()];
    }
  }
  return [inner.trim(), null];
}

function extractBalancedCalls(input: string, fnPrefix: string): Array<{
  fullMatch: string;
  inner: string;
  start: number;
  end: number;
}> {
  const results: Array<{ fullMatch: string; inner: string; start: number; end: number }> = [];
  const lower = input.toLowerCase();
  const target = `${fnPrefix.toLowerCase()}(`;
  let idx = 0;
  while (idx < lower.length) {
    const pos = lower.indexOf(target, idx);
    if (pos === -1) break;
    const prev = pos > 0 ? lower[pos - 1] : '';
    if (prev && /[a-z0-9_-]/i.test(prev)) {
      idx = pos + target.length;
      continue;
    }
    let depth = 1;
    let cursor = pos + target.length;
    while (cursor < input.length && depth > 0) {
      if (input[cursor] === '(') depth += 1;
      else if (input[cursor] === ')') depth -= 1;
      cursor += 1;
    }
    if (depth === 0) {
      const fullMatch = input.slice(pos, cursor);
      const inner = input.slice(pos + target.length, cursor - 1);
      results.push({ fullMatch, inner, start: pos, end: cursor });
      idx = cursor;
    } else {
      break;
    }
  }
  return results;
}

export function resolveCssVarValue(
  rawValue: string,
  lookup: Map<string, string>,
  depth = 0
): string {
  if (depth >= 8 || !rawValue.toLowerCase().includes('var(')) {
    return rawValue.trim();
  }
  const calls = extractBalancedCalls(rawValue, 'var');
  if (calls.length === 0) return rawValue.trim();

  let out = '';
  let lastEnd = 0;
  for (const call of calls) {
    out += rawValue.slice(lastEnd, call.start);
    const [varName, fallback] = splitTopLevelVarArgs(call.inner);
    const defined = lookup.get(varName);
    if (defined !== undefined && defined.trim() !== '') {
      out += resolveCssVarValue(defined, lookup, depth + 1);
    } else if (fallback !== null) {
      out += resolveCssVarValue(fallback, lookup, depth + 1);
    } else {
      out += call.fullMatch;
    }
    lastEnd = call.end;
  }
  out += rawValue.slice(lastEnd);
  return out.trim();
}

function tryExtractLightningCssPair(value: string): { light: string; dark: string } | null {
  if (!value.includes('--lightningcss-light') && !value.includes('--lightningcss-dark')) {
    return null;
  }
  const calls = extractBalancedCalls(value, 'var');
  let lightVal: string | null = null;
  let darkVal: string | null = null;
  for (const call of calls) {
    const [varName, fallback] = splitTopLevelVarArgs(call.inner);
    if (varName === '--lightningcss-light' && fallback !== null) {
      lightVal = fallback.trim();
    } else if (varName === '--lightningcss-dark' && fallback !== null) {
      darkVal = fallback.trim();
    }
  }
  if (lightVal !== null || darkVal !== null) {
    return {
      light: lightVal ?? value,
      dark: darkVal ?? '',
    };
  }
  return null;
}

function tryExtractCsstoolsToggleLight(value: string): string | null {
  if (!value.includes('--csstools-light-dark-toggle--')) return null;
  const calls = extractBalancedCalls(value, 'var');
  for (const call of calls) {
    const [varName, fallback] = splitTopLevelVarArgs(call.inner);
    if (varName.startsWith('--csstools-light-dark-toggle--') && fallback !== null) {
      // §7.3 rule 4: only read the light fallback; do NOT use N to search dark
      return fallback.trim();
    }
  }
  return null;
}

export function resolveDeclaredCssVariables(
  declarations: CssVarDeclaration[]
): HtmlCssVarEntry[] {
  const lightRaw = new Map<string, string>();
  const darkRaw = new Map<string, string>();
  const orderedNames: string[] = [];
  const seenNames = new Set<string>();

  for (const decl of declarations) {
    if (!seenNames.has(decl.name)) {
      seenNames.add(decl.name);
      orderedNames.push(decl.name);
    }

    const lightning = tryExtractLightningCssPair(decl.value);
    if (lightning) {
      if (lightning.light) lightRaw.set(decl.name, lightning.light);
      if (lightning.dark) darkRaw.set(decl.name, lightning.dark);
      continue;
    }

    const csstoolsLight = tryExtractCsstoolsToggleLight(decl.value);
    if (csstoolsLight !== null) {
      lightRaw.set(decl.name, csstoolsLight);
      continue;
    }

    if (decl.scope === 'dark') {
      darkRaw.set(decl.name, decl.value);
    } else if (decl.scope === 'light') {
      lightRaw.set(decl.name, decl.value);
    } else {
      if (!lightRaw.has(decl.name)) {
        lightRaw.set(decl.name, decl.value);
      }
    }
  }

  // Merge maps so dark resolution inherits light vars if not overridden
  const darkCombined = new Map<string, string>(lightRaw);
  for (const [k, v] of darkRaw.entries()) {
    darkCombined.set(k, v);
  }

  const resolved: HtmlCssVarEntry[] = [];
  for (const name of orderedNames) {
    const rawLight = lightRaw.get(name) ?? darkRaw.get(name) ?? '';
    const lightResolved = resolveCssVarValue(rawLight, lightRaw);
    const hasExplicitDark = darkRaw.has(name);
    const candidateDark = hasExplicitDark
      ? resolveCssVarValue(darkRaw.get(name)!, darkCombined)
      : rawLight.toLowerCase().includes('var(') && darkRaw.size > 0
        ? resolveCssVarValue(rawLight, darkCombined)
        : null;

    resolved.push({
      nombre: name,
      claro: lightResolved,
      oscuro:
        candidateDark && candidateDark !== lightResolved ? candidateDark : null,
    });
  }

  return resolved;
}

// ---------- WCAG Contrast Calculations (§7.1) ----------

export function getRelativeLuminance(hex: string): number {
  const clean = normalizeHex6(hex);
  if (!clean) return 0;
  const r8 = parseInt(clean.slice(1, 3), 16) / 255;
  const g8 = parseInt(clean.slice(3, 5), 16) / 255;
  const b8 = parseInt(clean.slice(5, 7), 16) / 255;

  const toLinear = (c: number) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);

  return 0.2126 * toLinear(r8) + 0.7152 * toLinear(g8) + 0.0722 * toLinear(b8);
}

export function calculateContrastRatio(hexA: string, hexB: string): number {
  const lumA = getRelativeLuminance(hexA);
  const lumB = getRelativeLuminance(hexB);
  const light = Math.max(lumA, lumB);
  const dark = Math.min(lumA, lumB);
  const ratio = (light + 0.05) / (dark + 0.05);
  return Math.round(ratio * 100) / 100;
}

export function computeWcagContrasts(
  extraction: BrandingExtractionJSON
): WcagContrastPair[] {
  const colors = (extraction.colores ?? []).filter((c) => isValidHex6(c.hex));
  if (colors.length === 0) return [];

  const byRole = (role: ExtractedColor['rol']) =>
    colors.filter((c) => c.rol === role);

  const fondos = byRole('fondo');
  const superficies = byRole('superficie');
  const textos = byRole('texto');
  const textosSec = byRole('texto_secundario');
  const primarios = byRole('primario');
  const secundarios = byRole('secundario');
  const acentos = byRole('acento');
  const estados: ExtractedColor[] = [
    ...byRole('exito'),
    ...byRole('error'),
    ...byRole('aviso'),
    ...byRole('info'),
  ];

  const candidates: Array<WcagContrastPair & { priority: number }> = [];
  const seen = new Set<string>();

  const pushPair = (
    label: string,
    fgHex: string,
    bgHex: string,
    mode: 'claro' | 'oscuro',
    basePriority: number
  ) => {
    const fg = normalizeHex6(fgHex);
    const bg = normalizeHex6(bgHex);
    if (!fg || !bg) return;
    const key = `${mode}|${fg}|${bg}|${label}`;
    if (seen.has(key)) return;
    seen.add(key);
    const ratio = calculateContrastRatio(fg, bg);
    const passNormalAA = ratio >= 4.5;
    const passLargeAA = ratio >= 3;
    const failBoost = !passNormalAA ? 10 : 0;
    candidates.push({
      label,
      fgHex: fg,
      bgHex: bg,
      ratio,
      passNormalAA,
      passLargeAA,
      mode,
      priority: basePriority + failBoost,
    });
  };

  // 1. Light mode pairs
  const bgTargets = [...fondos, ...superficies];
  for (const fg of [...textos, ...textosSec]) {
    for (const bg of bgTargets) {
      pushPair(`${fg.nombre} sobre ${bg.nombre}`, fg.hex, bg.hex, 'claro', 30);
    }
  }

  for (const actionColor of [...primarios, ...secundarios, ...acentos, ...estados]) {
    pushPair(
      `Blanco (#FFFFFF) sobre ${actionColor.nombre}`,
      '#FFFFFF',
      actionColor.hex,
      'claro',
      25
    );
    pushPair(
      `Negro (#000000) sobre ${actionColor.nombre}`,
      '#000000',
      actionColor.hex,
      'claro',
      15
    );
  }

  for (const brandColor of [...primarios, ...acentos]) {
    for (const bg of fondos) {
      pushPair(`${brandColor.nombre} sobre ${bg.nombre}`, brandColor.hex, bg.hex, 'claro', 22);
    }
  }

  // 2. Dark mode pairs (only when hex_oscuro is present)
  const getDarkHex = (c: ExtractedColor): string | null =>
    isValidHex6(c.hex_oscuro) ? c.hex_oscuro.toUpperCase() : null;

  for (const fg of [...textos, ...textosSec]) {
    const fgDark = getDarkHex(fg);
    for (const bg of bgTargets) {
      const bgDark = getDarkHex(bg);
      if (fgDark || bgDark) {
        pushPair(
          `${fg.nombre} sobre ${bg.nombre} (oscuro)`,
          fgDark ?? fg.hex,
          bgDark ?? bg.hex,
          'oscuro',
          24
        );
      }
    }
  }

  for (const actionColor of [...primarios, ...secundarios, ...acentos, ...estados]) {
    const darkHex = getDarkHex(actionColor);
    if (darkHex) {
      pushPair(
        `Blanco (#FFFFFF) sobre ${actionColor.nombre} (oscuro)`,
        '#FFFFFF',
        darkHex,
        'oscuro',
        20
      );
      pushPair(
        `Negro (#000000) sobre ${actionColor.nombre} (oscuro)`,
        '#000000',
        darkHex,
        'oscuro',
        12
      );
    }
  }

  for (const brandColor of [...primarios, ...acentos]) {
    const brandDark = getDarkHex(brandColor);
    for (const bg of fondos) {
      const bgDark = getDarkHex(bg);
      if (brandDark || bgDark) {
        pushPair(
          `${brandColor.nombre} sobre ${bg.nombre} (oscuro)`,
          brandDark ?? brandColor.hex,
          bgDark ?? bg.hex,
          'oscuro',
          18
        );
      }
    }
  }

  return candidates
    .sort((a, b) => b.priority - a.priority || a.ratio - b.ratio)
    .slice(0, 30)
    .map(({ priority: _p, ...pair }) => pair);
}

export function computeWcagContrastsFromHexList(hexList: string[]): WcagContrastPair[] {
  const uniqueHexes: string[] = [];
  const seenHex = new Set<string>();
  for (const raw of hexList) {
    const norm = normalizeHex6(raw);
    if (norm && !seenHex.has(norm)) {
      seenHex.add(norm);
      uniqueHexes.push(norm);
    }
  }
  if (uniqueHexes.length === 0) return [];

  const top = uniqueHexes.slice(0, 10);
  const lightSeeds = top.filter((h) => getRelativeLuminance(h) >= 0.5);
  const darkSeeds = top.filter((h) => getRelativeLuminance(h) < 0.5);
  const bgPool = Array.from(new Set([...lightSeeds.slice(0, 3), '#FFFFFF', '#0F172A'])).slice(0, 4);
  const fgPool = Array.from(new Set([...darkSeeds.slice(0, 4), ...top.slice(0, 5), '#FFFFFF', '#000000'])).slice(0, 8);

  const pairs: WcagContrastPair[] = [];
  const seenPair = new Set<string>();

  for (const fg of fgPool) {
    for (const bg of bgPool) {
      if (fg === bg) continue;
      const key = `${fg}|${bg}`;
      if (seenPair.has(key)) continue;
      seenPair.add(key);
      const ratio = calculateContrastRatio(fg, bg);
      pairs.push({
        label: `${fg} sobre ${bg}`,
        fgHex: fg,
        bgHex: bg,
        ratio,
        passNormalAA: ratio >= 4.5,
        passLargeAA: ratio >= 3,
        mode: getRelativeLuminance(bg) < 0.25 ? 'oscuro' : 'claro',
      });
    }
  }

  return pairs.slice(0, 20);
}

// ---------- Median-Cut Quantization for Image Dominant Colors (§5.2) ----------

interface RgbPixel {
  r: number;
  g: number;
  b: number;
}

function medianCutBuckets(pixels: RgbPixel[], depth: number): RgbPixel[][] {
  if (depth === 0 || pixels.length <= 1) {
    return pixels.length > 0 ? [pixels] : [];
  }

  let rMin = 255, rMax = 0, gMin = 255, gMax = 0, bMin = 255, bMax = 0;
  for (const p of pixels) {
    if (p.r < rMin) rMin = p.r;
    if (p.r > rMax) rMax = p.r;
    if (p.g < gMin) gMin = p.g;
    if (p.g > gMax) gMax = p.g;
    if (p.b < bMin) bMin = p.b;
    if (p.b > bMax) bMax = p.b;
  }

  const rRange = rMax - rMin;
  const gRange = gMax - gMin;
  const bRange = bMax - bMin;

  const channel: 'r' | 'g' | 'b' =
    rRange >= gRange && rRange >= bRange
      ? 'r'
      : gRange >= bRange
        ? 'g'
        : 'b';

  const sorted = [...pixels].sort((a, b) => a[channel] - b[channel]);
  const mid = Math.floor(sorted.length / 2);
  if (mid === 0 || mid === sorted.length) {
    return [sorted];
  }

  return [
    ...medianCutBuckets(sorted.slice(0, mid), depth - 1),
    ...medianCutBuckets(sorted.slice(mid), depth - 1),
  ];
}

export function extractDominantColorsFromImageData(
  data: Uint8ClampedArray,
  targetCount = 8
): DominantColor[] {
  const pixels: RgbPixel[] = [];
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 128) continue;
    pixels.push({ r: data[i], g: data[i + 1], b: data[i + 2] });
  }

  if (pixels.length === 0) return [];

  const buckets = medianCutBuckets(pixels, 3); // up to 8 buckets
  const rawColors: Array<{ hex: string; count: number }> = [];

  for (const bucket of buckets) {
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    for (const p of bucket) {
      sumR += p.r;
      sumG += p.g;
      sumB += p.b;
    }
    const len = bucket.length;
    rawColors.push({
      hex: rgbBytesToHex(sumR / len, sumG / len, sumB / len),
      count: len,
    });
  }

  // Merge exact duplicate hexes if median cut produced identical rounded buckets
  const merged = new Map<string, number>();
  for (const item of rawColors) {
    merged.set(item.hex, (merged.get(item.hex) ?? 0) + item.count);
  }

  const total = pixels.length;
  return Array.from(merged.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, Math.min(10, Math.max(6, targetCount)))
    .map(([hex, count]) => ({
      hex,
      percent: Math.round((count / total) * 1000) / 10,
    }));
}
