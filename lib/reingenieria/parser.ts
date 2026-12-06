import type {
  ReengineeringMatrixRow,
  ReengineeringStructuredBreakdown,
  ReengineeringSwipeBlock,
} from '@/lib/reingenieria/types';

export function unwrapOuterMarkdownFence(raw: string): string {
  const lines = raw.split('\n');
  const startIdx = lines.findIndex((l) => /^```(?:markdown|md)\s*$/i.test(l.trim()));
  if (startIdx === -1 || startIdx > 6) return raw.trim();

  let depth = 1;
  let endIdx = -1;
  for (let i = startIdx + 1; i < lines.length; i += 1) {
    const t = lines[i].trim();
    if (/^```[a-z0-9_-]+/i.test(t)) {
      depth += 1;
    } else if (t === '```') {
      depth -= 1;
      if (depth === 0) {
        endIdx = i;
        break;
      }
    }
  }
  if (endIdx > startIdx) {
    return lines.slice(startIdx + 1, endIdx).join('\n').trim();
  }
  return lines.slice(startIdx + 1).join('\n').trim();
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);
}

function normalizeStructured(raw: unknown): ReengineeringStructuredBreakdown | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const cabecera = (obj.cabecera as Record<string, unknown> | undefined) ?? {};
  const lead = (obj.lead as Record<string, unknown> | undefined) ?? {};
  const cuerpo = (obj.cuerpo as Record<string, unknown> | undefined) ?? {};
  const mecanismos = (obj.mecanismos as Record<string, unknown> | undefined) ?? {};
  const oferta = (obj.oferta as Record<string, unknown> | undefined) ?? {};
  const clienteIdeal = (obj.clienteIdeal as Record<string, unknown> | undefined) ?? {};
  const historias = (obj.historias as Record<string, unknown> | undefined) ?? {};
  const psicologia = (obj.psicologia as Record<string, unknown> | undefined) ?? {};

  const matrizRaw = Array.isArray(obj.matriz) ? obj.matriz : [];
  const matriz: ReengineeringMatrixRow[] = matrizRaw
    .map((row) => {
      if (!row || typeof row !== 'object') return null;
      const r = row as Record<string, unknown>;
      const promesa = asString(r.promesa);
      const prueba = asString(r.prueba);
      const objecion = asString(r.objecion);
      const respuesta = asString(r.respuesta);
      if (!promesa && !prueba && !objecion && !respuesta) return null;
      return { promesa, prueba, objecion, respuesta };
    })
    .filter((r): r is ReengineeringMatrixRow => r !== null);

  const swipeRaw = Array.isArray(obj.swipeAccionable) ? obj.swipeAccionable : [];
  const swipeAccionable: ReengineeringSwipeBlock[] = swipeRaw
    .map((item): ReengineeringSwipeBlock | null => {
      if (!item || typeof item !== 'object') return null;
      const s = item as Record<string, unknown>;
      const titulo = asString(s.titulo);
      const categoria = asString(s.categoria) || 'Swipe';
      const ejemploDetectado = asString(s.ejemploDetectado);
      const formulaReutilizable = asString(s.formulaReutilizable);
      const swipeAdaptable = asString(s.swipeAdaptable);
      if (!titulo && !formulaReutilizable && !swipeAdaptable) return null;
      return {
        titulo: titulo || categoria,
        categoria,
        ejemploDetectado: ejemploDetectado || undefined,
        formulaReutilizable,
        swipeAdaptable,
      };
    })
    .filter((s): s is ReengineeringSwipeBlock => s !== null);

  const structured: ReengineeringStructuredBreakdown = {
    resumenEjecutivo: asString(obj.resumenEjecutivo),
    cabecera: {
      titularPrincipal: asString(cabecera.titularPrincipal),
      subtitular: asString(cabecera.subtitular),
      promesaCentral: asString(cabecera.promesaCentral),
      analisis: asString(cabecera.analisis),
    },
    lead: {
      tipoDeLead: asString(lead.tipoDeLead),
      ganchoInicial: asString(lead.ganchoInicial),
      ideaDominante: asString(lead.ideaDominante),
      analisis: asString(lead.analisis),
    },
    cuerpo: {
      estructuraNarrativa: asString(cuerpo.estructuraNarrativa),
      bloquesArgumentales: asStringArray(cuerpo.bloquesArgumentales),
      transicionesClave: asString(cuerpo.transicionesClave),
    },
    mecanismos: {
      mecanismoProblema: asString(mecanismos.mecanismoProblema),
      mecanismoSolucion: asString(mecanismos.mecanismoSolucion),
      nombreMecanismoUnico: asString(mecanismos.nombreMecanismoUnico),
      porQueFunciona: asString(mecanismos.porQueFunciona),
    },
    oferta: {
      propuestaValor: asString(oferta.propuestaValor),
      componentesStack: asStringArray(oferta.componentesStack),
      precioYAnclaje: asString(oferta.precioYAnclaje),
      bonos: asStringArray(oferta.bonos),
      garantia: asString(oferta.garantia),
      urgenciaEscasez: asString(oferta.urgenciaEscasez),
    },
    clienteIdeal: {
      perfilAvatar: asString(clienteIdeal.perfilAvatar),
      nivelConsciencia: asString(clienteIdeal.nivelConsciencia),
      sofisticacionMercado: asString(clienteIdeal.sofisticacionMercado),
      creenciasPrevias: asString(clienteIdeal.creenciasPrevias),
    },
    historias: {
      historiaPrincipal: asString(historias.historiaPrincipal),
      microHistorias: asStringArray(historias.microHistorias),
      funcionPersuasiva: asString(historias.funcionPersuasiva),
    },
    psicologia: {
      dolores: asStringArray(psicologia.dolores),
      problemas: asStringArray(psicologia.problemas),
      suenos: asStringArray(psicologia.suenos),
      deseos: asStringArray(psicologia.deseos),
    },
    matriz,
    swipeAccionable,
    hallazgosCriticos: asStringArray(obj.hallazgosCriticos),
  };

  const hasAnyContent = Boolean(
    structured.resumenEjecutivo ||
      structured.cabecera.titularPrincipal ||
      structured.lead.ganchoInicial ||
      structured.mecanismos.mecanismoSolucion ||
      structured.oferta.propuestaValor ||
      structured.clienteIdeal.perfilAvatar ||
      structured.matriz.length > 0 ||
      structured.swipeAccionable.length > 0
  );

  return hasAnyContent ? structured : null;
}

export function parseReengineeringOutput(rawOutput: string): {
  cleanMarkdown: string;
  structured: ReengineeringStructuredBreakdown | null;
} {
  const unwrapped = unwrapOuterMarkdownFence(rawOutput);
  const jsonFenceRe = /```json\s*([\s\S]*?)```/gi;
  let lastMatch: RegExpExecArray | null = null;
  let match: RegExpExecArray | null;

  while ((match = jsonFenceRe.exec(unwrapped)) !== null) {
    lastMatch = match;
  }

  if (!lastMatch) {
    return {
      cleanMarkdown: unwrapped,
      structured: null,
    };
  }

  let parsedJson: unknown = null;
  try {
    parsedJson = JSON.parse(lastMatch[1].trim());
  } catch {
    parsedJson = null;
  }

  const structured = normalizeStructured(parsedJson);
  if (!structured) {
    return {
      cleanMarkdown: unwrapped,
      structured: null,
    };
  }

  const cleanMarkdown = (
    unwrapped.slice(0, lastMatch.index) +
    unwrapped.slice(lastMatch.index + lastMatch[0].length)
  )
    .replace(/\n---\s*$/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return {
    cleanMarkdown: cleanMarkdown || unwrapped,
    structured,
  };
}

export function extractCopyFromHtmlClient(rawHtml: string): {
  title: string;
  text: string;
} {
  if (typeof DOMParser === 'undefined') {
    const plain = rawHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return { title: '', text: plain };
  }

  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
  const title = doc.title?.trim() ?? '';

  doc
    .querySelectorAll('script, style, noscript, svg, template, iframe')
    .forEach((el) => el.remove());

  const body = doc.body ?? doc.documentElement;
  if (!body) return { title, text: '' };

  const lines: string[] = [];
  const blockTags = new Set([
    'H1',
    'H2',
    'H3',
    'H4',
    'H5',
    'H6',
    'P',
    'LI',
    'BLOCKQUOTE',
    'PRE',
    'BUTTON',
    'A',
  ]);

  const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

  const walk = (node: Element) => {
    const tag = node.tagName.toUpperCase();
    if (tag === 'UL' || tag === 'OL') {
      const items = Array.from(node.children).filter(
        (c) => c.tagName.toUpperCase() === 'LI'
      );
      items.forEach((li, idx) => {
        const txt = clean(li.textContent ?? '');
        if (txt) lines.push(`${tag === 'OL' ? `${idx + 1}. ` : '• '}${txt}`);
      });
      return;
    }

    if (tag === 'H1' || tag === 'H2' || tag === 'H3' || tag === 'H4') {
      const txt = clean(node.textContent ?? '');
      if (txt) {
        const hashes = tag === 'H1' ? '#' : tag === 'H2' ? '##' : '###';
        lines.push(`${hashes} ${txt}`);
      }
      return;
    }

    if (tag === 'P' || tag === 'BLOCKQUOTE' || tag === 'LI') {
      const txt = clean(node.textContent ?? '');
      if (txt) lines.push(tag === 'BLOCKQUOTE' ? `> ${txt}` : txt);
      return;
    }

    const children = Array.from(node.children);
    if (children.length === 0) {
      const txt = clean(node.textContent ?? '');
      if (txt && (txt.length >= 2 || blockTags.has(tag))) {
        lines.push(txt);
      }
      return;
    }

    for (const child of children) {
      walk(child);
    }
  };

  for (const child of Array.from(body.children)) {
    walk(child);
  }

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
