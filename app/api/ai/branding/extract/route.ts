import { NextRequest, NextResponse } from 'next/server';
import {
  GeminiSchemaType,
  invokeGeminiBrandingStep1,
  type BrandingStep1Part,
} from '@/lib/ai/server-providers';
import { isValidHex6, parseAnyColorToHex } from '@/lib/branding/colors-wcag';
import { STEP1_EXTRACTION_PROMPT } from '@/lib/branding/prompts-matrix';
import type {
  BrandingExtractionJSON,
  BrandingSourceType,
  DominantColor,
  HtmlTechnicalDigest,
} from '@/lib/branding/types';
import type { Schema } from '@google/genai';
import type { ProviderId } from '@/lib/types/domain';

const URL_FALLBACK_ERROR =
  'No se pudo leer esa página. Abre la web, guárdala con «Guardar como» y sube el HTML, o sube una captura.';

const STEP1_RESPONSE_SCHEMA: Schema = {
  type: GeminiSchemaType.OBJECT,
  properties: {
    fuente: {
      type: GeminiSchemaType.OBJECT,
      properties: {
        tipo: { type: GeminiSchemaType.STRING },
        analizado: { type: GeminiSchemaType.STRING },
        confianza_general: { type: GeminiSchemaType.STRING },
        limitaciones: {
          type: GeminiSchemaType.ARRAY,
          items: { type: GeminiSchemaType.STRING },
        },
      },
      required: ['tipo', 'analizado', 'confianza_general', 'limitaciones'],
    },
    colores: {
      type: GeminiSchemaType.ARRAY,
      items: {
        type: GeminiSchemaType.OBJECT,
        properties: {
          nombre: { type: GeminiSchemaType.STRING },
          hex: { type: GeminiSchemaType.STRING },
          original: { type: GeminiSchemaType.STRING, nullable: true },
          rol: { type: GeminiSchemaType.STRING },
          uso: { type: GeminiSchemaType.STRING },
          origen: { type: GeminiSchemaType.STRING },
          confianza: { type: GeminiSchemaType.STRING },
          hex_oscuro: { type: GeminiSchemaType.STRING, nullable: true },
        },
        required: ['nombre', 'hex', 'rol', 'uso', 'origen', 'confianza'],
      },
    },
    proporcion_uso: { type: GeminiSchemaType.STRING, nullable: true },
    tipografias: {
      type: GeminiSchemaType.ARRAY,
      items: {
        type: GeminiSchemaType.OBJECT,
        properties: {
          uso: { type: GeminiSchemaType.STRING },
          fuente: { type: GeminiSchemaType.STRING, nullable: true },
          peso: { type: GeminiSchemaType.STRING, nullable: true },
          tamano_px: { type: GeminiSchemaType.NUMBER, nullable: true },
          interlineado: { type: GeminiSchemaType.STRING, nullable: true },
          letter_spacing: { type: GeminiSchemaType.STRING, nullable: true },
          origen: { type: GeminiSchemaType.STRING },
          confianza: { type: GeminiSchemaType.STRING },
          alternativas: {
            type: GeminiSchemaType.ARRAY,
            items: { type: GeminiSchemaType.STRING },
          },
        },
        required: ['uso', 'origen', 'confianza', 'alternativas'],
      },
    },
    espaciados: {
      type: GeminiSchemaType.OBJECT,
      properties: {
        unidad_base_px: { type: GeminiSchemaType.NUMBER, nullable: true },
        escala_px: {
          type: GeminiSchemaType.ARRAY,
          items: { type: GeminiSchemaType.NUMBER },
        },
        contenedor_max_px: { type: GeminiSchemaType.NUMBER, nullable: true },
        rejilla: { type: GeminiSchemaType.STRING, nullable: true },
        breakpoints_px: {
          type: GeminiSchemaType.ARRAY,
          items: { type: GeminiSchemaType.NUMBER },
        },
        densidad: { type: GeminiSchemaType.STRING, nullable: true },
      },
      required: ['escala_px', 'breakpoints_px'],
    },
    radios_px: {
      type: GeminiSchemaType.ARRAY,
      items: {
        type: GeminiSchemaType.OBJECT,
        properties: {
          nombre: { type: GeminiSchemaType.STRING },
          valor_px: { type: GeminiSchemaType.NUMBER },
          uso: { type: GeminiSchemaType.STRING },
        },
        required: ['nombre', 'valor_px', 'uso'],
      },
    },
    bordes_px: {
      type: GeminiSchemaType.ARRAY,
      items: {
        type: GeminiSchemaType.OBJECT,
        properties: {
          nombre: { type: GeminiSchemaType.STRING },
          valor_px: { type: GeminiSchemaType.NUMBER },
          color_hex: { type: GeminiSchemaType.STRING, nullable: true },
          uso: { type: GeminiSchemaType.STRING },
        },
        required: ['nombre', 'valor_px', 'uso'],
      },
    },
    sombras: {
      type: GeminiSchemaType.ARRAY,
      items: {
        type: GeminiSchemaType.OBJECT,
        properties: {
          nombre: { type: GeminiSchemaType.STRING },
          valor: { type: GeminiSchemaType.STRING },
          uso: { type: GeminiSchemaType.STRING },
        },
        required: ['nombre', 'valor', 'uso'],
      },
    },
    componentes: {
      type: GeminiSchemaType.OBJECT,
      properties: {
        botones: {
          type: GeminiSchemaType.ARRAY,
          items: {
            type: GeminiSchemaType.OBJECT,
            properties: {
              variante: { type: GeminiSchemaType.STRING },
              fondo: { type: GeminiSchemaType.STRING, nullable: true },
              texto: { type: GeminiSchemaType.STRING, nullable: true },
              borde: { type: GeminiSchemaType.STRING, nullable: true },
              radio_px: { type: GeminiSchemaType.NUMBER, nullable: true },
              relleno: { type: GeminiSchemaType.STRING, nullable: true },
              hover: { type: GeminiSchemaType.STRING, nullable: true },
            },
            required: ['variante'],
          },
        },
        campos: { type: GeminiSchemaType.STRING, nullable: true },
        tarjetas: { type: GeminiSchemaType.STRING, nullable: true },
        navegacion: { type: GeminiSchemaType.STRING, nullable: true },
        tablas_listas: { type: GeminiSchemaType.STRING, nullable: true },
        badges: { type: GeminiSchemaType.STRING, nullable: true },
        iconos: { type: GeminiSchemaType.STRING, nullable: true },
        imagenes: { type: GeminiSchemaType.STRING, nullable: true },
      },
      required: ['botones'],
    },
    tono: {
      type: GeminiSchemaType.OBJECT,
      properties: {
        adjetivos: {
          type: GeminiSchemaType.ARRAY,
          items: { type: GeminiSchemaType.STRING },
        },
        emocion: { type: GeminiSchemaType.STRING, nullable: true },
        publico: { type: GeminiSchemaType.STRING, nullable: true },
        microcopy: { type: GeminiSchemaType.STRING, nullable: true },
      },
      required: ['adjetivos'],
    },
    composicion: { type: GeminiSchemaType.STRING, nullable: true },
    especifico_del_formato: {
      type: GeminiSchemaType.ARRAY,
      items: { type: GeminiSchemaType.STRING },
    },
  },
  required: [
    'fuente',
    'colores',
    'tipografias',
    'espaciados',
    'radios_px',
    'bordes_px',
    'sombras',
    'componentes',
    'tono',
    'especifico_del_formato',
  ],
};

function tryCoerceHex6(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (isValidHex6(trimmed)) return trimmed.toUpperCase();
  const parsed = parseAnyColorToHex(trimmed);
  return parsed?.hex ?? null;
}

function extractAndValidateStep1Json(raw: string): BrandingExtractionJSON {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        throw new Error('El modelo no devolvió un JSON válido en el paso de extracción.');
      }
    } else {
      throw new Error('El modelo no devolvió un JSON válido en el paso de extracción.');
    }
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('La respuesta JSON del paso 1 está vacía.');
  }

  const obj = parsed as BrandingExtractionJSON;
  if (!obj.fuente || !Array.isArray(obj.colores)) {
    throw new Error('El JSON devuelto no contiene las claves obligatorias "fuente" o "colores".');
  }

  for (const color of obj.colores) {
    const normalizedHex = tryCoerceHex6(color.hex);
    if (!normalizedHex) {
      throw new Error(
        `El color "${color.nombre}" tiene un valor HEX inválido ("${color.hex}"). Se requiere formato #RRGGBB.`
      );
    }
    if (!color.original && normalizedHex !== color.hex.trim().toUpperCase()) {
      color.original = color.hex;
    }
    color.hex = normalizedHex;

    if (color.hex_oscuro !== null && color.hex_oscuro !== undefined) {
      const normalizedDark = tryCoerceHex6(color.hex_oscuro);
      if (normalizedDark) {
        color.hex_oscuro = normalizedDark;
      } else {
        const lowerDark = String(color.hex_oscuro).trim().toLowerCase();
        if (!lowerDark || lowerDark === 'null' || lowerDark === 'none' || lowerDark === 'transparent') {
          color.hex_oscuro = null;
        } else {
          throw new Error(
            `El color oscuro de "${color.nombre}" tiene un valor HEX inválido ("${color.hex_oscuro}").`
          );
        }
      }
    }
  }

  if (Array.isArray(obj.bordes_px)) {
    for (const border of obj.bordes_px) {
      if (border.color_hex !== null && border.color_hex !== undefined) {
        const normalizedBorderHex = tryCoerceHex6(border.color_hex);
        if (normalizedBorderHex) {
          border.color_hex = normalizedBorderHex;
        } else {
          border.color_hex = null;
        }
      }
    }
  }

  return obj;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      providerId?: ProviderId;
      modelId?: string;
      apiKey?: string;
      sourceType?: BrandingSourceType;
      digest?: HtmlTechnicalDigest;
      imageBase64?: string;
      imageMimeType?: string;
      dominantColors?: DominantColor[];
      url?: string;
      customSystemPrompt?: string;
    };

    const providerId: ProviderId = body.providerId ?? 'gemini';
    const modelId = body.modelId?.trim() || 'gemini-3.1-flash-lite';
    const sourceType = body.sourceType;
    if (!sourceType) {
      return NextResponse.json(
        { error: 'Falta especificar el tipo de fuente visual.' },
        { status: 400 }
      );
    }

    const parts: BrandingStep1Part[] = [];
    let useUrlContext = false;

    if (sourceType === 'html') {
      if (!body.digest) {
        return NextResponse.json(
          { error: 'No se recibió el resumen técnico del archivo HTML.' },
          { status: 400 }
        );
      }
      parts.push({
        text: `FUENTE (tipo: html — resumen técnico extraído en navegador):\n${JSON.stringify(
          body.digest,
          null,
          2
        )}`,
      });
    } else if (sourceType === 'imagen' || sourceType === 'portada') {
      if (!body.imageBase64 || !body.imageMimeType) {
        return NextResponse.json(
          { error: 'No se recibió la imagen procesada para analizar.' },
          { status: 400 }
        );
      }
      parts.push({
        inlineData: {
          mimeType: body.imageMimeType,
          data: body.imageBase64,
        },
      });
      const dominantSummary =
        Array.isArray(body.dominantColors) && body.dominantColors.length > 0
          ? `\nColores dominantes detectados por cuantización de imagen (referencia aproximada): ${JSON.stringify(
              body.dominantColors
            )}`
          : '';
      parts.push({
        text: `FUENTE (tipo: ${sourceType}). Observa la imagen adjunta y extrae únicamente los datos visuales observables según el esquema, marcando todo lo visualmente estimado como "aproximado".${dominantSummary}`,
      });
    } else if (sourceType === 'url') {
      const targetUrl = body.url?.trim() ?? '';
      if (!/^https?:\/\/.+/i.test(targetUrl)) {
        return NextResponse.json(
          { error: 'Ingresa una URL válida que empiece por https:// o http://.' },
          { status: 400 }
        );
      }
      useUrlContext = providerId === 'gemini';
      parts.push({
        text: `FUENTE (tipo: url): ${targetUrl}
Intenta leer los estilos CSS y tokens visuales reales de esa URL.
IMPORTANTE: Si la página no expone sus estilos/CSS o solo devuelve texto sin información visual real, NO inventes colores ni tipografías: devuelve colores: [] y anota la falla en limitaciones.
Devuelve ÚNICAMENTE un JSON válido que cumpla exactamente este esquema:
{
  "fuente": { "tipo": "url", "analizado": "string", "confianza_general": "alta|media|baja", "limitaciones": ["string"] },
  "colores": [{ "nombre": "string", "hex": "#RRGGBB", "original": "string|null", "rol": "fondo|superficie|texto|texto_secundario|borde|primario|secundario|acento|exito|error|aviso|info|otro", "uso": "string", "origen": "extraido|aproximado", "confianza": "alta|media|baja", "hex_oscuro": "#RRGGBB|null" }],
  "proporcion_uso": "string|null",
  "tipografias": [{ "uso": "string", "fuente": "string|null", "peso": "string|null", "tamano_px": "number|null", "interlineado": "string|null", "letter_spacing": "string|null", "origen": "extraido|aproximado", "confianza": "alta|media|baja", "alternativas": ["string"] }],
  "espaciados": { "unidad_base_px": "number|null", "escala_px": ["number"], "contenedor_max_px": "number|null", "rejilla": "string|null", "breakpoints_px": ["number"], "densidad": "aireada|equilibrada|compacta|null" },
  "radios_px": [{ "nombre": "string", "valor_px": "number", "uso": "string" }],
  "bordes_px": [{ "nombre": "string", "valor_px": "number", "color_hex": "#RRGGBB|null", "uso": "string" }],
  "sombras": [{ "nombre": "string", "valor": "string", "uso": "string" }],
  "componentes": { "botones": [{ "variante": "string", "fondo": "string|null", "texto": "string|null", "borde": "string|null", "radio_px": "number|null", "relleno": "string|null", "hover": "string|null" }], "campos": "string|null", "tarjetas": "string|null", "navegacion": "string|null", "tablas_listas": "string|null", "badges": "string|null", "iconos": "string|null", "imagenes": "string|null" },
  "tono": { "adjetivos": ["string"], "emocion": "string|null", "publico": "string|null", "microcopy": "string|null" },
  "composicion": "string|null",
  "especifico_del_formato": ["string"]
}`,
      });
    }

    let extraction: BrandingExtractionJSON | null = null;
    let lastValidationError: Error | null = null;
    let tokensIn = 0;
    let tokensOut = 0;
    let usedModelId = modelId;
    let fallbackTriggered = false;
    let fallbackReason: string | undefined;

    // §6.1: validate JSON + #RRGGBB format; retry once if invalid
    for (let validationAttempt = 1; validationAttempt <= 2; validationAttempt += 1) {
      const attemptParts: BrandingStep1Part[] =
        validationAttempt === 1
          ? parts
          : [
              ...parts,
              {
                text: `REINTENTO POR ERROR DE VALIDACIÓN ANTERIOR (${lastValidationError?.message ?? 'JSON inválido'}). Responde ÚNICAMENTE con un JSON válido y asegúrate de que TODOS los colores usen estrictamente el formato HEX de 6 dígitos #RRGGBB (por ejemplo #FFFFFF).`,
              },
            ];

      let result;
      try {
        result = await invokeGeminiBrandingStep1({
          providerId,
          modelId: usedModelId,
          apiKey: body.apiKey,
          systemInstruction:
            body.customSystemPrompt?.trim() || STEP1_EXTRACTION_PROMPT,
          parts: attemptParts,
          jsonSchema: useUrlContext ? undefined : STEP1_RESPONSE_SCHEMA,
          useUrlContext,
        });
      } catch (err) {
        if (sourceType === 'url') {
          return NextResponse.json({ error: URL_FALLBACK_ERROR }, { status: 422 });
        }
        throw err;
      }

      if (result.fallbackTriggered) {
        fallbackTriggered = true;
        fallbackReason = result.fallbackReason;
        usedModelId = result.usedModelId;
      }
      tokensIn += result.tokensIn;
      tokensOut += result.tokensOut;

      try {
        extraction = extractAndValidateStep1Json(result.text);
        break;
      } catch (validationErr) {
        lastValidationError =
          validationErr instanceof Error
            ? validationErr
            : new Error('JSON inválido devuelto por el modelo.');
      }
    }

    if (!extraction) {
      return NextResponse.json(
        {
          error:
            sourceType === 'url'
              ? URL_FALLBACK_ERROR
              : `El modelo devolvió un JSON inválido tras el reintento (${lastValidationError?.message ?? 'formato incorrecto'}). Vuelve a intentarlo o prueba otro modelo de Gemini.`,
        },
        { status: 422 }
      );
    }

    if (sourceType === 'url' && extraction.colores.length === 0) {
      return NextResponse.json({ error: URL_FALLBACK_ERROR }, { status: 422 });
    }

    return NextResponse.json({
      extraction,
      tokensIn,
      tokensOut,
      requestedModelId: modelId,
      usedModelId,
      fallbackTriggered,
      fallbackReason,
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Error inesperado al extraer la identidad visual.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
