import { NextRequest, NextResponse } from 'next/server';
import {
  GeminiSchemaType,
  invokeWithRateLimitRetry,
} from '@/lib/ai/server-providers';
import {
  buildAnalysisPrompt,
  renderAnalysisPromptTemplate,
} from '@/lib/prompts/translation-prompts';
import type { ProviderId, SectionType } from '@/lib/types/domain';

interface RawSection {
  titulo?: string;
  titulo_es?: string;
  titulo_original?: string;
  pagina_inicio?: number;
  pagina_fin?: number;
  nivel?: number;
  tipo?: string;
}

interface RawAnalysisJson {
  titulo?: string;
  titulo_es?: string | null;
  subtitulo_es?: string | null;
  autor?: string | null;
  idioma?: string;
  tipo_documento?: string;
  tema_principal?: string;
  resumen_general?: string;
  cliente_ideal?: string;
  problema_resuelve?: string;
  promesa_resultado?: string;
  metodo_mecanismo?: string;
  indice_origen?: string;
  indice_texto?: string;
  secciones?: RawSection[];
}

const VALID_TYPES: SectionType[] = [
  'portada',
  'copyright',
  'descargo',
  'indice',
  'capitulo',
  'anexo',
  'otro',
];

function tryParseJsonCandidate(candidate: string): RawAnalysisJson | null {
  try {
    return JSON.parse(candidate) as RawAnalysisJson;
  } catch {
    const repaired = candidate
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
    try {
      return JSON.parse(repaired) as RawAnalysisJson;
    } catch {
      return null;
    }
  }
}

function extractJsonObject(raw: string): RawAnalysisJson {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  const direct = tryParseJsonCandidate(cleaned);
  if (direct) return direct;

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const sliced = tryParseJsonCandidate(cleaned.slice(firstBrace, lastBrace + 1));
    if (sliced) return sliced;
  }

  if (cleaned.startsWith('<')) {
    throw Object.assign(
      new Error('El modelo o el servicio devolvió HTML en lugar de JSON válido durante el análisis.'),
      { statusCode: 502 }
    );
  }

  throw Object.assign(
    new Error('La respuesta del modelo no devolvió un JSON de análisis válido.'),
    { statusCode: 502 }
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      providerId?: ProviderId;
      modelId?: string;
      apiKey?: string;
      pageCount?: number;
      startText?: string;
      candidatesText?: string;
      documentTitle?: string;
      customPromptTemplate?: string;
    };

    if (!body.providerId || !body.modelId || !body.pageCount || !body.startText) {
      return NextResponse.json(
        { error: 'Datos incompletos para ejecutar el análisis del documento.' },
        { status: 400 }
      );
    }

    const prompt = body.customPromptTemplate?.trim()
      ? renderAnalysisPromptTemplate(body.customPromptTemplate, {
          pageCount: body.pageCount,
          startText: body.startText,
          candidatesText: body.candidatesText || 'p1: Inicio del documento',
          documentTitle: body.documentTitle,
        })
      : buildAnalysisPrompt({
          pageCount: body.pageCount,
          startText: body.startText,
          candidatesText: body.candidatesText || 'p1: Inicio del documento',
          documentTitle: body.documentTitle,
        });

    const response = await invokeWithRateLimitRetry({
      providerId: body.providerId,
      modelId: body.modelId,
      apiKey: body.apiKey,
      systemInstruction:
        'Responde exclusivamente con un objeto JSON válido que cumpla el esquema solicitado. No incluyas HTML, etiquetas ni texto adicional.',
      prompt,
      jsonSchema:
        body.providerId === 'gemini'
          ? {
              type: GeminiSchemaType.OBJECT,
              properties: {
                titulo: { type: GeminiSchemaType.STRING },
                titulo_es: { type: GeminiSchemaType.STRING, nullable: true },
                subtitulo_es: { type: GeminiSchemaType.STRING, nullable: true },
                autor: { type: GeminiSchemaType.STRING, nullable: true },
                idioma: { type: GeminiSchemaType.STRING },
                tipo_documento: { type: GeminiSchemaType.STRING },
                tema_principal: { type: GeminiSchemaType.STRING },
                resumen_general: { type: GeminiSchemaType.STRING },
                cliente_ideal: { type: GeminiSchemaType.STRING },
                problema_resuelve: { type: GeminiSchemaType.STRING },
                promesa_resultado: { type: GeminiSchemaType.STRING },
                metodo_mecanismo: { type: GeminiSchemaType.STRING },
                indice_origen: { type: GeminiSchemaType.STRING },
                indice_texto: { type: GeminiSchemaType.STRING },
                secciones: {
                  type: GeminiSchemaType.ARRAY,
                  items: {
                    type: GeminiSchemaType.OBJECT,
                    properties: {
                      titulo: { type: GeminiSchemaType.STRING },
                      titulo_es: { type: GeminiSchemaType.STRING, nullable: true },
                      titulo_original: { type: GeminiSchemaType.STRING, nullable: true },
                      pagina_inicio: { type: GeminiSchemaType.INTEGER },
                      pagina_fin: { type: GeminiSchemaType.INTEGER },
                      nivel: { type: GeminiSchemaType.INTEGER },
                      tipo: { type: GeminiSchemaType.STRING },
                    },
                    required: ['titulo', 'pagina_inicio', 'pagina_fin', 'nivel', 'tipo'],
                  },
                },
              },
              required: [
                'titulo',
                'idioma',
                'tipo_documento',
                'tema_principal',
                'resumen_general',
                'cliente_ideal',
                'problema_resuelve',
                'promesa_resultado',
                'metodo_mecanismo',
                'indice_origen',
                'indice_texto',
                'secciones',
              ],
            }
          : undefined,
    });

    const parsed = extractJsonObject(response.text);
    const maxPage = Math.max(1, body.pageCount);

    const rawSections = Array.isArray(parsed.secciones) ? parsed.secciones : [];
    const sortedSections = rawSections
      .map((s, idx) => {
        const start = Math.max(1, Math.min(maxPage, Number(s.pagina_inicio) || 1));
        const end = Math.max(start, Math.min(maxPage, Number(s.pagina_fin) || start));
        const rawLevel = Number(s.nivel) || 1;
        const level: 1 | 2 | 3 | 4 =
          rawLevel >= 4 ? 4 : rawLevel === 3 ? 3 : rawLevel === 2 ? 2 : 1;
        const rawType = (s.tipo ?? 'otro').toLowerCase().trim() as SectionType;
        const type: SectionType = VALID_TYPES.includes(rawType) ? rawType : 'otro';
        const rawHeading = typeof s.titulo_original === 'string' ? s.titulo_original.trim() : '';
        const rawTitleEs = typeof s.titulo_es === 'string' ? s.titulo_es.trim() : '';
        return {
          origIdx: idx,
          title: (s.titulo ?? `Sección ${idx + 1}`).trim(),
          translatedTitle:
            rawTitleEs || (type === 'portada' ? 'Portada' : undefined),
          sourceHeading: rawHeading || undefined,
          startPage: start,
          endPage: end,
          level,
          type,
        };
      })
      .sort((a, b) => a.startPage - b.startPage || a.origIdx - b.origIdx);

    // Only prepend an opening cover/intro entry if the first detected chapter starts on page 2 or later
    const page1Match = body.startText.match(/⟦P1⟧\s*([\s\S]*?)(?=⟦P2⟧|$)/);
    const page1Text = page1Match?.[1]?.trim() ?? '';
    if (
      sortedSections.length > 0 &&
      sortedSections[0].startPage > 1 &&
      page1Text.length > 40
    ) {
      const isCoverOpening = page1Text.length < 350;
      const openingTitle = isCoverOpening
        ? 'Portada'
        : body.documentTitle?.trim() || parsed.titulo?.trim() || 'Introducción';
      const openingTranslatedTitle = isCoverOpening
        ? 'Portada'
        : parsed.titulo_es?.trim() || 'Introducción';
      sortedSections.unshift({
        origIdx: -1,
        title: openingTitle,
        translatedTitle: openingTranslatedTitle,
        sourceHeading: undefined,
        startPage: 1,
        endPage: sortedSections[0].startPage - 1,
        level: 1,
        type: isCoverOpening ? 'portada' : 'capitulo',
      });
    }

    const normalizedSections = sortedSections.map((s, idx) => ({
      order: idx + 1,
      title: s.title,
      translatedTitle: s.translatedTitle,
      sourceHeading: s.sourceHeading,
      startPage: s.startPage,
      endPage: s.endPage,
      level: s.level,
      type: s.type,
    }));

    // Ensure full coverage from page 1 to maxPage without gaps
    if (normalizedSections.length === 0) {
      normalizedSections.push({
        order: 1,
        title:
          body.documentTitle?.trim() ||
          parsed.titulo?.trim() ||
          'Documento completo',
        translatedTitle: parsed.titulo_es?.trim() || 'Documento completo',
        sourceHeading: undefined,
        startPage: 1,
        endPage: maxPage,
        level: 1,
        type: 'capitulo',
      });
    } else {
      normalizedSections[0].startPage = 1;
      for (let i = 0; i < normalizedSections.length - 1; i += 1) {
        const curr = normalizedSections[i];
        const next = normalizedSections[i + 1];
        if (next.startPage > curr.endPage + 1) {
          curr.endPage = next.startPage - 1;
        }
      }
      const last = normalizedSections[normalizedSections.length - 1];
      if (last.endPage < maxPage) {
        last.endPage = maxPage;
      }
    }

    const fallbackTocText = normalizedSections
      .map(
        (s, idx) =>
          `${s.level > 1 ? '  '.repeat(s.level - 1) : ''}${idx + 1}. (H${s.level}) ${s.title}`
      )
      .join('\n');

    const rawTocSource = (parsed.indice_origen ?? '').toLowerCase().trim();
    const tocSource: 'original' | 'generado' =
      rawTocSource === 'original' ? 'original' : 'generado';
    const rawTocLines = (parsed.indice_texto ?? '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const tableOfContentsText =
      rawTocLines.length === normalizedSections.length
        ? rawTocLines.join('\n')
        : fallbackTocText;

    return NextResponse.json({
      analysis: {
        title: parsed.titulo?.trim() || body.documentTitle?.trim() || 'Sin título',
        titleEs: parsed.titulo_es ? String(parsed.titulo_es).trim() : undefined,
        subtitleEs: parsed.subtitulo_es ? String(parsed.subtitulo_es).trim() : undefined,
        author: parsed.autor ? String(parsed.autor).trim() : undefined,
        detectedLanguage: parsed.idioma?.trim() || 'Desconocido',
        documentType: parsed.tipo_documento?.trim() || 'Documento',
        mainTopic: parsed.tema_principal?.trim() || 'Sin descripción disponible.',
        bookSummary: parsed.resumen_general?.trim() || undefined,
        idealClient: parsed.cliente_ideal?.trim() || undefined,
        problemSolved: parsed.problema_resuelve?.trim() || undefined,
        readerPromise: parsed.promesa_resultado?.trim() || undefined,
        methodology: parsed.metodo_mecanismo?.trim() || undefined,
        tableOfContentsText,
        tocSource,
      },
      sections: normalizedSections,
      tokensIn: response.tokensIn,
      tokensOut: response.tokensOut,
      requestedModelId: response.requestedModelId,
      usedModelId: response.usedModelId,
      fallbackTriggered: response.fallbackTriggered,
      fallbackReason: response.fallbackReason,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Error al analizar el documento.';
    const explicitStatus = (err as { statusCode?: number } | null)?.statusCode;
    const status =
      explicitStatus && explicitStatus >= 400
        ? explicitStatus
        : message.includes('(503)')
          ? 503
          : message.includes('(429)')
            ? 429
            : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
