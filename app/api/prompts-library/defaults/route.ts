import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import {
  ANALYSIS_PROMPT_TEMPLATE,
  BLOCK_TRANSLATION_PROMPT_TEMPLATE,
  SECTION_SUMMARY_PROMPT_TEMPLATE,
} from '@/lib/prompts/translation-prompts';
import {
  MULTIFUENTE_CHAPTER_WRITER_TEMPLATE,
  MULTIFUENTE_COVER_PROMPT_TEMPLATE,
  MULTIFUENTE_EDITORIAL_POLISHER_TEMPLATE,
  MULTIFUENTE_MASTER_INDEX_TEMPLATE,
  MULTIFUENTE_SOURCE_ANALYZER_TEMPLATE,
} from '@/lib/prompts/multifuente-prompts';
import { SEARCH_QUERY_ARCHITECT_TEMPLATE } from '@/lib/prompts/search-prompts';
import { REINGENIERIA_MASTER_PROMPT_TEMPLATE } from '@/lib/prompts/reingenieria-prompts';
import type { BuiltInPromptSlug } from '@/lib/prompts-library/types';

export interface FactoryPromptDefinition {
  id: string;
  slug: BuiltInPromptSlug;
  name: string;
  description: string;
  category: string;
  origin: string;
  versionLabel: string;
  defaultFileKey: string;
  content: string;
}

const FILE_BACKED_PROMPTS: Array<Omit<FactoryPromptDefinition, 'content'>> = [
  {
    id: 'prompt-branding-extractor',
    slug: 'branding-extractor',
    name: 'Extractor de branding — Brand Starter Kit',
    description:
      'Analiza HTML guardado, imagen, portada PDF o URL y entrega directamente el Brand Starter Kit completo en Markdown adaptado al destino elegido.',
    category: 'Extractor de branding',
    origin: 'Módulo Extractor de branding · extractor-de-branding-prompt__251126_c55c7c75.md',
    versionLabel: '1.0',
    defaultFileKey: 'extractor-de-branding-prompt__251126_c55c7c75.md',
  },
  {
    id: 'prompt-script-formatter-2',
    slug: 'script-formatter-2',
    name: 'Prompt 2 — Script Formatter',
    description:
      'Limpia muletillas, corrige errores evidentes de transcripción y organiza el texto en su idioma original sin resumir ni traducir.',
    category: 'Guión YT a PDF',
    origin: 'Módulo Guión YT a PDF · prompt-2-script-formatter.md',
    versionLabel: '2.0',
    defaultFileKey: 'prompt-2-script-formatter_abb2bab9.md',
  },
  {
    id: 'prompt-script-refiner-2-1',
    slug: 'script-refiner-2-1',
    name: 'Prompt 2.1 — Script Refiner',
    description:
      'Traduce si hace falta, mejora la continuidad entre ideas y entrega un documento editorial fluido sin timestamps.',
    category: 'Guión YT a PDF',
    origin: 'Módulo Guión YT a PDF · prompt-2-1-script-refiner.md',
    versionLabel: '2.0',
    defaultFileKey: 'prompt-2-1-script-refiner_dfed4d67.md',
  },
  {
    id: 'prompt-script-persuader-2-2',
    slug: 'script-persuader-2-2',
    name: 'Prompt 2.2 — Script Persuader',
    description:
      'Pule el texto editorial línea por línea con ritmo persuasivo directo conservando intactas cifras, hechos e ideas.',
    category: 'Guión YT a PDF',
    origin: 'Módulo Guión YT a PDF · prompt-2-2-script-persuader.md',
    versionLabel: '1.1',
    defaultFileKey: 'prompt-2-2-script-persuader_2ac9497a.md',
  },
];

const INLINE_PROMPTS: FactoryPromptDefinition[] = [
  {
    id: 'prompt-doc-analysis',
    slug: 'doc-analysis-prompt',
    name: 'Análisis de documento (Estructura, resumen e índice)',
    description:
      'Analiza las primeras páginas y encabezados principales para detectar idioma, tema, resumen ejecutivo, persona (cliente ideal), problema, promesa, solución (método), portada y títulos en original y español.',
    category: 'Análisis y Traducción',
    origin: 'Módulo Análisis de documentos · lib/prompts/translation-prompts.ts',
    versionLabel: '1.6',
    defaultFileKey: 'inline:doc-analysis',
    content: ANALYSIS_PROMPT_TEMPLATE,
  },
  {
    id: 'prompt-doc-section-summary',
    slug: 'doc-section-summary-prompt',
    name: 'Resumen de sección de documento',
    description:
      'Genera un resumen editorial breve (2 a 3 líneas) en español para una sección o capítulo del documento.',
    category: 'Análisis y Traducción',
    origin: 'Módulo Resúmenes de documento · lib/prompts/translation-prompts.ts',
    versionLabel: '1.0',
    defaultFileKey: 'inline:doc-section-summary',
    content: SECTION_SUMMARY_PROMPT_TEMPLATE,
  },
  {
    id: 'prompt-doc-translation',
    slug: 'doc-translation-prompt',
    name: 'Traducción editorial por capítulos y estructura exacta',
    description:
      'Traduce al español latino neutro con tuteo directo, fluidez sin calcos, ritmo editorial fiel, portada, jerarquía H1/H2/H3/H4 y notas opcionales de término original.',
    category: 'Análisis y Traducción',
    origin: 'Módulo Traducción · lib/prompts/translation-prompts.ts',
    versionLabel: '2.6',
    defaultFileKey: 'inline:doc-translation',
    content: BLOCK_TRANSLATION_PROMPT_TEMPLATE,
  },
  {
    id: 'prompt-multifuente-source-analyzer',
    slug: 'multifuente-source-analyzer',
    name: 'Prompt 1 — Analizador por Fuente (PDF multifuente)',
    description:
      'Analiza una fuente individual para extraer resumen ejecutivo, método, ideas clave, audiencia e índice interno.',
    category: 'PDF multifuente',
    origin: 'Módulo PDF multifuente · lib/prompts/multifuente-prompts.ts',
    versionLabel: '1.0',
    defaultFileKey: 'inline:multifuente-source-analyzer',
    content: MULTIFUENTE_SOURCE_ANALYZER_TEMPLATE,
  },
  {
    id: 'prompt-multifuente-master-index',
    slug: 'multifuente-master-index',
    name: 'Prompt 2 — Arquitecto de Índice Único (PDF multifuente)',
    description:
      'Genera un Índice Maestro H1/H2/H3 combinando todas las fuentes, o mapea fuentes respetando estrictamente tu índice propio.',
    category: 'PDF multifuente',
    origin: 'Módulo PDF multifuente · lib/prompts/multifuente-prompts.ts',
    versionLabel: '1.0',
    defaultFileKey: 'inline:multifuente-master-index',
    content: MULTIFUENTE_MASTER_INDEX_TEMPLATE,
  },
  {
    id: 'prompt-multifuente-chapter-writer',
    slug: 'multifuente-chapter-writer',
    name: 'Prompt 3 — Redactor de Capítulo e Imágenes (PDF multifuente)',
    description:
      'Redacta cada capítulo sintetizando las fuentes asignadas con continuidad, marcadores [Imagen N] y banco de prompts visuales aparte.',
    category: 'PDF multifuente',
    origin: 'Módulo PDF multifuente · lib/prompts/multifuente-prompts.ts',
    versionLabel: '1.0',
    defaultFileKey: 'inline:multifuente-chapter-writer',
    content: MULTIFUENTE_CHAPTER_WRITER_TEMPLATE,
  },
  {
    id: 'prompt-multifuente-editorial-polisher',
    slug: 'multifuente-editorial-polisher',
    name: 'Prompt 4 — Pulidor Editorial y de Continuidad (PDF multifuente)',
    description:
      'Pule estilo, transiciones y fuerza persuasiva de un capítulo redactado conservando encabezados H1/H2/H3 y marcadores [Imagen N].',
    category: 'PDF multifuente',
    origin: 'Módulo PDF multifuente · lib/prompts/multifuente-prompts.ts',
    versionLabel: '1.0',
    defaultFileKey: 'inline:multifuente-editorial-polisher',
    content: MULTIFUENTE_EDITORIAL_POLISHER_TEMPLATE,
  },
  {
    id: 'prompt-multifuente-cover-prompt',
    slug: 'multifuente-cover-prompt',
    name: 'Prompt 5 — Director de Portada (PDF multifuente)',
    description:
      'Genera prompts detallados, jerarquía H1/H2 en el idioma final y paleta sugerida para crear la portada del libro o reporte final.',
    category: 'PDF multifuente',
    origin: 'Módulo PDF multifuente · lib/prompts/multifuente-prompts.ts',
    versionLabel: '1.1',
    defaultFileKey: 'inline:multifuente-cover-prompt',
    content: MULTIFUENTE_COVER_PROMPT_TEMPLATE,
  },
  {
    id: 'prompt-search-query-architect',
    slug: 'search-query-architect',
    name: 'Arquitecto de Búsqueda Avanzada (Document Suite Search AI)',
    description:
      'Traduce objetivos de búsqueda en lenguaje natural a operadores avanzados de Google (site:, inurl:, filetype:, exclusiones, fechas y variantes).',
    category: 'Buscador AI',
    origin: 'Módulo Buscador AI · lib/prompts/search-prompts.ts',
    versionLabel: '1.0',
    defaultFileKey: 'inline:search-query-architect',
    content: SEARCH_QUERY_ARCHITECT_TEMPLATE,
  },
  {
    id: 'prompt-reingenieria-master',
    slug: 'reingenieria-master',
    name: 'Reingeniería persuasiva — Prompt Maestro Adaptable',
    description:
      'Disecciona cabecera, lead, cuerpo, mecanismos, avatar, historias, mapa psicológico (dolores/problemas/sueños/deseos), oferta, matriz de objeciones y swipe accionable adaptado al tipo de pieza.',
    category: 'Reingeniería persuasiva',
    origin: 'Módulo Reingeniería persuasiva · lib/prompts/reingenieria-prompts.ts',
    versionLabel: '1.0',
    defaultFileKey: 'inline:reingenieria-master',
    content: REINGENIERIA_MASTER_PROMPT_TEMPLATE,
  },
];

function stripUploadHeader(raw: string): string {
  return raw.replace(/^Markdown · [^\n]+\r?\n(?:\r?\n)?/, '').trim();
}

export async function GET() {
  try {
    const baseDir = path.join(process.cwd(), 'public', 'assets', 'aistudio');
    const filePrompts: FactoryPromptDefinition[] = await Promise.all(
      FILE_BACKED_PROMPTS.map(async (meta) => {
        const filePath = path.join(baseDir, meta.defaultFileKey);
        const raw = await readFile(filePath, 'utf8');
        return {
          ...meta,
          content: stripUploadHeader(raw),
        };
      })
    );

    return NextResponse.json({
      prompts: [...filePrompts, ...INLINE_PROMPTS],
    });
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'No se pudieron leer los prompts base desde el disco.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
