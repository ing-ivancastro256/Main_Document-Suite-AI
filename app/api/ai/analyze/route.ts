import { NextRequest, NextResponse } from 'next/server';
import {
  GeminiSchemaType,
  invokeWithRateLimitRetry,
} from '@/lib/ai/server-providers';
import { buildAnalysisPrompt } from '@/lib/prompts/translation-prompts';
import type { ProviderId, SectionType } from '@/lib/types/domain';

interface RawSection {
  titulo?: string;
  pagina_inicio?: number;
  pagina_fin?: number;
  nivel?: number;
  tipo?: string;
}

interface RawAnalysisJson {
  titulo?: string;
  autor?: string | null;
  idioma?: string;
  tipo_documento?: string;
  tema_principal?: string;
  resumen_general?: string;
  metodo_mecanismo?: string;
  cliente_ideal?: string;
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
    };

    if (!body.providerId || !body.modelId || !body.pageCount || !body.startText) {
      return NextResponse.json(
        { error: 'Datos incompletos para ejecutar el análisis del documento.' },
        { status: 400 }
      );
    }

    const prompt = buildAnalysisPrompt({
      pageCount: body.pageCount,
      startText: body.startText,
      candidatesText: body.candidatesText || 'p1: Inicio del documento',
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
                autor: { type: GeminiSchemaType.STRING, nullable: true },
                idioma: { type: GeminiSchemaType.STRING },
                tipo_documento: { type: GeminiSchemaType.STRING },
                tema_principal: { type: GeminiSchemaType.STRING },
                resumen_general: { type: GeminiSchemaType.STRING },
                metodo_mecanismo: { type: GeminiSchemaType.STRING },
                cliente_ideal: { type: GeminiSchemaType.STRING },
                indice_origen: { type: GeminiSchemaType.STRING },
                indice_texto: { type: GeminiSchemaType.STRING },
                secciones: {
                  type: GeminiSchemaType.ARRAY,
                  items: {
                    type: GeminiSchemaType.OBJECT,
                    properties: {
                      titulo: { type: GeminiSchemaType.STRING },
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
                'metodo_mecanismo',
                'cliente_ideal',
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
    const normalizedSections = rawSections
      .map((s, idx) => {
        const start = Math.max(1, Math.min(maxPage, Number(s.pagina_inicio) || 1));
        const end = Math.max(start, Math.min(maxPage, Number(s.pagina_fin) || start));
        const rawLevel = Number(s.nivel) || 1;
        const level: 1 | 2 | 3 = rawLevel >= 3 ? 3 : rawLevel === 2 ? 2 : 1;
        const rawType = (s.tipo ?? 'otro').toLowerCase().trim() as SectionType;
        const type: SectionType = VALID_TYPES.includes(rawType) ? rawType : 'otro';
        return {
          order: idx + 1,
          title: (s.titulo ?? `Sección ${idx + 1}`).trim(),
          startPage: start,
          endPage: end,
          level,
          type,
        };
      })
      .sort((a, b) => a.startPage - b.startPage);

    // Ensure full coverage from page 1 to maxPage without gaps
    if (normalizedSections.length === 0) {
      normalizedSections.push({
        order: 1,
        title: parsed.titulo?.trim() || 'Documento completo',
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
      .map((s, idx) => `${s.level > 1 ? '   ' : ''}${idx + 1}. ${s.title}`)
      .join('\n');

    const rawTocSource = (parsed.indice_origen ?? '').toLowerCase().trim();
    const tocSource: 'original' | 'generado' =
      rawTocSource === 'original' ? 'original' : 'generado';
    const tableOfContentsText = parsed.indice_texto?.trim() || fallbackTocText;

    return NextResponse.json({
      analysis: {
        title: parsed.titulo?.trim() || 'Sin título',
        author: parsed.autor ? String(parsed.autor).trim() : undefined,
        detectedLanguage: parsed.idioma?.trim() || 'Desconocido',
        documentType: parsed.tipo_documento?.trim() || 'Documento',
        mainTopic: parsed.tema_principal?.trim() || 'Sin descripción disponible.',
        bookSummary: parsed.resumen_general?.trim() || undefined,
        methodology: parsed.metodo_mecanismo?.trim() || undefined,
        idealClient: parsed.cliente_ideal?.trim() || undefined,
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
