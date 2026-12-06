import { NextRequest, NextResponse } from 'next/server';
import {
  GeminiSchemaType,
  invokeWithRateLimitRetry,
} from '@/lib/ai/server-providers';
import type { ProviderId, SectionType } from '@/lib/types/domain';

interface TitleInputSection {
  id: string;
  title: string;
  type?: SectionType;
}

interface RawTranslatedTitlesResponse {
  titleEs?: string;
  subtitleEs?: string | null;
  sections?: Array<{
    id?: string;
    translatedTitle?: string;
  }>;
}

function parseJsonSafe(raw: string): RawTranslatedTitlesResponse | null {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  try {
    return JSON.parse(cleaned) as RawTranslatedTitlesResponse;
  } catch {
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');
    if (first >= 0 && last > first) {
      try {
        return JSON.parse(
          cleaned.slice(first, last + 1)
        ) as RawTranslatedTitlesResponse;
      } catch {
        return null;
      }
    }
    return null;
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      providerId?: ProviderId;
      modelId?: string;
      apiKey?: string;
      targetLanguage?: string;
      documentTitle?: string;
      documentSubtitle?: string;
      sections?: TitleInputSection[];
    };

    if (!body.providerId || !body.modelId) {
      return NextResponse.json(
        { error: 'Falta configurar el proveedor y modelo de IA.' },
        { status: 400 }
      );
    }

    const targetLanguage = body.targetLanguage?.trim() || 'Español';
    const docTitle = body.documentTitle?.trim() || '';
    const sections = Array.isArray(body.sections) ? body.sections : [];

    if (!docTitle && sections.length === 0) {
      return NextResponse.json(
        { error: 'No hay títulos para traducir.' },
        { status: 400 }
      );
    }

    const sectionsJson = JSON.stringify(
      sections.map((s) => ({
        id: s.id,
        title: s.title,
        type: s.type ?? 'capitulo',
      })),
      null,
      2
    );

    const prompt = `Eres un editor editorial profesional especializado en libros de no-ficción en ${targetLanguage}.
Tu única tarea es traducir al ${targetLanguage} natural y atractivo:
1. El título principal del libro (y subtítulo si existe), para que la portada y el archivo exportado salgan correctamente en ${targetLanguage}.
2. Cada título de capítulo o sección para el Índice (Tabla de Contenidos) y los encabezados de exportación.

REGLAS ESTRICTAS:
- Nunca dejes palabras estructurales en inglés como "Chapter", "Part", "Cover", "Table of Contents", "Introduction", "Conclusion", "Preface", "Appendix", "Copyright" o "Disclaimer". Tradúcelas con precisión ("Capítulo", "Parte", "Portada", "Índice", "Introducción", "Conclusión", "Prefacio", "Anexo", "Derechos de autor", "Descargo de responsabilidad").
- Si un capítulo es tipo "portada" o su título dice "Cover" / "Portada", devuelve "Portada".
- Si un título tiene "(Parte 1)", "(Parte 2)", etc., conserva ese sufijo "(Parte N)" al final del título traducido.
- NO inventes ni agregues prefijos como "(H1)" o "#" aquí; devuelve únicamente el título limpio en ${targetLanguage}.
- Conserva intactos los nombres propios de personas, empresas o marcas registradas.
- Devuelve ÚNICAMENTE un JSON válido respetando exactamente los "id" entregados.

DATOS A TRADUCIR:
- Título del libro: ${JSON.stringify(docTitle)}
- Subtítulo opcional: ${JSON.stringify(body.documentSubtitle ?? null)}
- Secciones:
${sectionsJson}`;

    const response = await invokeWithRateLimitRetry({
      providerId: body.providerId,
      modelId: body.modelId,
      apiKey: body.apiKey,
      systemInstruction:
        'Responde exclusivamente con JSON válido con las claves titleEs, subtitleEs y sections.',
      prompt,
      jsonSchema:
        body.providerId === 'gemini'
          ? {
              type: GeminiSchemaType.OBJECT,
              properties: {
                titleEs: { type: GeminiSchemaType.STRING },
                subtitleEs: { type: GeminiSchemaType.STRING, nullable: true },
                sections: {
                  type: GeminiSchemaType.ARRAY,
                  items: {
                    type: GeminiSchemaType.OBJECT,
                    properties: {
                      id: { type: GeminiSchemaType.STRING },
                      translatedTitle: { type: GeminiSchemaType.STRING },
                    },
                    required: ['id', 'translatedTitle'],
                  },
                },
              },
              required: ['titleEs', 'sections'],
            }
          : undefined,
    });

    const parsed = parseJsonSafe(response.text);
    if (!parsed) {
      return NextResponse.json(
        { error: 'No se pudo interpretar la traducción de títulos devuelta por el modelo.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      titleEs: parsed.titleEs?.trim() || docTitle,
      subtitleEs: parsed.subtitleEs ? String(parsed.subtitleEs).trim() : undefined,
      sections: Array.isArray(parsed.sections)
        ? parsed.sections
            .filter((s) => s.id && s.translatedTitle)
            .map((s) => ({
              id: String(s.id),
              translatedTitle: String(s.translatedTitle).trim(),
            }))
        : [],
      tokensIn: response.tokensIn,
      tokensOut: response.tokensOut,
      usedModelId: response.usedModelId,
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Error al traducir títulos e índice al español.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
