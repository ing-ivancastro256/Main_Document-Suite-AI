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

function extractJsonObject(raw: string): RawAnalysisJson {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  try {
    return JSON.parse(cleaned) as RawAnalysisJson;
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as RawAnalysisJson;
    }
    throw new Error('La respuesta del modelo no devolvió un JSON de análisis válido.');
  }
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

    return NextResponse.json({
      analysis: {
        title: parsed.titulo?.trim() || 'Sin título',
        author: parsed.autor ? String(parsed.autor).trim() : undefined,
        detectedLanguage: parsed.idioma?.trim() || 'Desconocido',
        documentType: parsed.tipo_documento?.trim() || 'Documento',
        mainTopic: parsed.tema_principal?.trim() || 'Sin descripción disponible.',
      },
      sections: normalizedSections,
      tokensIn: response.tokensIn,
      tokensOut: response.tokensOut,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Error al analizar el documento.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
