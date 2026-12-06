import {
  getPromptBySlug,
  listPrompts,
} from '@/lib/prompts-library/storage';
import type {
  AIFunctionId,
  AIFunctionPromptBinding,
  BuiltInPromptSlug,
  PromptLibraryRecord,
} from '@/lib/prompts-library/types';

export interface AIFunctionDefinition {
  id: AIFunctionId;
  name: string;
  moduleName: string;
  moduleHref: string;
  description: string;
  defaultPromptSlug: BuiltInPromptSlug;
  recommendedCategory: string;
}

export const AI_FUNCTION_DEFINITIONS: AIFunctionDefinition[] = [
  {
    id: 'branding-extractor',
    name: 'Extracción y generación de branding.md',
    moduleName: 'Extractor de branding',
    moduleHref: '/branding',
    description:
      'Analiza HTML guardado, imagen, portada PDF o URL y genera directamente el Brand Starter Kit en Markdown.',
    defaultPromptSlug: 'branding-extractor',
    recommendedCategory: 'Extractor de branding',
  },
  {
    id: 'guion-yt-formatter',
    name: 'Formateo inicial de transcripción (Prompt 2)',
    moduleName: 'Guión YT a PDF',
    moduleHref: '/guion-yt',
    description:
      'Limpia muletillas, corrige transcripción y estructura el texto en su idioma original.',
    defaultPromptSlug: 'script-formatter-2',
    recommendedCategory: 'Guión YT a PDF',
  },
  {
    id: 'guion-yt-refiner',
    name: 'Refinado editorial y traducción (Prompt 2.1)',
    moduleName: 'Guión YT a PDF',
    moduleHref: '/guion-yt',
    description:
      'Traduce al idioma destino si hace falta, mejora transiciones y entrega lectura limpia sin timestamps.',
    defaultPromptSlug: 'script-refiner-2-1',
    recommendedCategory: 'Guión YT a PDF',
  },
  {
    id: 'guion-yt-persuader',
    name: 'Pulido persuasivo del documento (Prompt 2.2)',
    moduleName: 'Guión YT a PDF',
    moduleHref: '/guion-yt',
    description:
      'Reescribe con ritmo directo y persuasivo tipo carta de ventas preservando hechos y cifras.',
    defaultPromptSlug: 'script-persuader-2-2',
    recommendedCategory: 'Guión YT a PDF',
  },
  {
    id: 'doc-analysis',
    name: 'Análisis inicial de documento e índice',
    moduleName: 'Análisis y Traducción',
    moduleHref: '/traducir',
    description:
      'Detecta idioma, tema, resumen ejecutivo, persona (cliente ideal), problema, promesa, solución/método y secciones por página.',
    defaultPromptSlug: 'doc-analysis-prompt',
    recommendedCategory: 'Análisis y Traducción',
  },
  {
    id: 'doc-translation',
    name: 'Traducción editorial por bloques y párrafos',
    moduleName: 'Análisis y Traducción',
    moduleHref: '/traducir',
    description:
      'Traduce bloques de texto y párrafos individuales respetando glosario, continuidad y formato.',
    defaultPromptSlug: 'doc-translation-prompt',
    recommendedCategory: 'Análisis y Traducción',
  },
  {
    id: 'doc-section-summary',
    name: 'Resumen editorial por sección',
    moduleName: 'Análisis y Traducción',
    moduleHref: '/traducir',
    description:
      'Produce resúmenes breves de 2 a 3 líneas por capítulo o sección del documento.',
    defaultPromptSlug: 'doc-section-summary-prompt',
    recommendedCategory: 'Análisis y Traducción',
  },
  {
    id: 'multifuente-source-analyzer',
    name: 'Prompt 1 · Analizador individual por fuente',
    moduleName: 'PDF multifuente',
    moduleHref: '/pdf-multifuente',
    description:
      'Extrae resumen ejecutivo, método, audiencia, ideas clave e índice interno de cada documento fuente.',
    defaultPromptSlug: 'multifuente-source-analyzer',
    recommendedCategory: 'PDF multifuente',
  },
  {
    id: 'multifuente-master-index',
    name: 'Prompt 2 · Arquitecto de Índice Único (H1/H2/H3)',
    moduleName: 'PDF multifuente',
    moduleHref: '/pdf-multifuente',
    description:
      'Fusiona fuentes en un índice único jerárquico o mapea fuentes respetando tu índice propio.',
    defaultPromptSlug: 'multifuente-master-index',
    recommendedCategory: 'PDF multifuente',
  },
  {
    id: 'multifuente-chapter-writer',
    name: 'Prompt 3 · Redactor de capítulo + Banco de imágenes',
    moduleName: 'PDF multifuente',
    moduleHref: '/pdf-multifuente',
    description:
      'Redacta cada capítulo sintetizando fuentes con [Imagen N] limpios y genera aparte los prompts visuales.',
    defaultPromptSlug: 'multifuente-chapter-writer',
    recommendedCategory: 'PDF multifuente',
  },
  {
    id: 'multifuente-editorial-polisher',
    name: 'Prompt 4 · Pulidor editorial y de continuidad',
    moduleName: 'PDF multifuente',
    moduleHref: '/pdf-multifuente',
    description:
      'Mejora flujo, transiciones y ritmo persuasivo conservando encabezados H1/H2/H3 y marcadores [Imagen N].',
    defaultPromptSlug: 'multifuente-editorial-polisher',
    recommendedCategory: 'PDF multifuente',
  },
  {
    id: 'multifuente-cover-prompt',
    name: 'Prompt 5 · Director de Portada',
    moduleName: 'PDF multifuente',
    moduleHref: '/pdf-multifuente',
    description:
      'Genera prompts detallados de portada y paleta editorial a partir del título y estructura final.',
    defaultPromptSlug: 'multifuente-cover-prompt',
    recommendedCategory: 'PDF multifuente',
  },
  {
    id: 'search-query-architect',
    name: 'Asistente de operadores Google (Search AI)',
    moduleName: 'Buscador AI',
    moduleHref: '/buscador',
    description:
      'Convierte una intención de búsqueda en lenguaje natural en operadores avanzados de Google (site:, filetype:, inurl:, exclusiones y fechas).',
    defaultPromptSlug: 'search-query-architect',
    recommendedCategory: 'Buscador AI',
  },
  {
    id: 'reingenieria-master',
    name: 'Prompt Maestro adaptable (Todas las piezas)',
    moduleName: 'Reingeniería persuasiva',
    moduleHref: '/reingenieria',
    description:
      'Prompt base adaptable para diseccionar cualquier pieza de copy cuando la pieza no tenga un prompt específico asignado.',
    defaultPromptSlug: 'reingenieria-master',
    recommendedCategory: 'Reingeniería persuasiva',
  },
  {
    id: 'reingenieria-sales-letter',
    name: 'Reingeniería persuasiva · Carta de ventas',
    moduleName: 'Reingeniería persuasiva',
    moduleHref: '/reingenieria',
    description:
      'Prompt dedicado para analizar Cartas de venta (ej. tus versiones V1 o V2). Si no asignas otro, hereda el Prompt Maestro.',
    defaultPromptSlug: 'reingenieria-master',
    recommendedCategory: 'Reingeniería persuasiva',
  },
  {
    id: 'reingenieria-landing',
    name: 'Reingeniería persuasiva · Landing page',
    moduleName: 'Reingeniería persuasiva',
    moduleHref: '/reingenieria',
    description:
      'Prompt dedicado para Landing pages. Si no asignas otro, hereda el Prompt Maestro.',
    defaultPromptSlug: 'reingenieria-master',
    recommendedCategory: 'Reingeniería persuasiva',
  },
  {
    id: 'reingenieria-email',
    name: 'Reingeniería persuasiva · Email',
    moduleName: 'Reingeniería persuasiva',
    moduleHref: '/reingenieria',
    description:
      'Prompt dedicado para Emails promocionales o secuencias. Si no asignas otro, hereda el Prompt Maestro.',
    defaultPromptSlug: 'reingenieria-master',
    recommendedCategory: 'Reingeniería persuasiva',
  },
  {
    id: 'reingenieria-ad',
    name: 'Reingeniería persuasiva · Anuncio',
    moduleName: 'Reingeniería persuasiva',
    moduleHref: '/reingenieria',
    description:
      'Prompt dedicado para Anuncios (Meta, YouTube, TikTok o búsqueda). Si no asignas otro, hereda el Prompt Maestro.',
    defaultPromptSlug: 'reingenieria-master',
    recommendedCategory: 'Reingeniería persuasiva',
  },
  {
    id: 'reingenieria-vsl',
    name: 'Reingeniería persuasiva · VSL',
    moduleName: 'Reingeniería persuasiva',
    moduleHref: '/reingenieria',
    description:
      'Prompt dedicado para guiones de Video Sales Letter (VSL). Si no asignas otro, hereda el Prompt Maestro.',
    defaultPromptSlug: 'reingenieria-master',
    recommendedCategory: 'Reingeniería persuasiva',
  },
];

const BINDINGS_STORAGE_KEY = 'docsuite_ai_function_prompt_bindings_v1';

export type AIFunctionBindingsMap = Partial<Record<AIFunctionId, AIFunctionPromptBinding>>;

export function loadFunctionBindings(): AIFunctionBindingsMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(BINDINGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as AIFunctionBindingsMap;
  } catch {
    return {};
  }
}

function persistFunctionBindings(map: AIFunctionBindingsMap): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(BINDINGS_STORAGE_KEY, JSON.stringify(map));
}

export function saveFunctionBinding(
  functionId: AIFunctionId,
  promptId: string,
  versionSelection: 'latest' | number
): AIFunctionBindingsMap {
  const current = loadFunctionBindings();
  const next: AIFunctionBindingsMap = {
    ...current,
    [functionId]: {
      promptId,
      versionSelection,
      updatedAt: new Date().toISOString(),
    },
  };
  persistFunctionBindings(next);
  return next;
}

export function resetFunctionBinding(functionId: AIFunctionId): AIFunctionBindingsMap {
  const current = loadFunctionBindings();
  const next: AIFunctionBindingsMap = { ...current };
  delete next[functionId];
  persistFunctionBindings(next);
  return next;
}

export function resetAllFunctionBindings(): AIFunctionBindingsMap {
  persistFunctionBindings({});
  return {};
}

export interface ResolvedFunctionPrompt {
  functionId: AIFunctionId;
  prompt: PromptLibraryRecord;
  content: string;
  versionNumber: number;
  versionLabel: string;
  isPinnedVersion: boolean;
  isDefaultPrompt: boolean;
}

export function resolvePromptRecordWithBinding(
  def: AIFunctionDefinition,
  prompts: PromptLibraryRecord[],
  binding?: AIFunctionPromptBinding
): ResolvedFunctionPrompt | undefined {
  const boundPrompt = binding?.promptId
    ? prompts.find((p) => p.id === binding.promptId)
    : undefined;
  const defaultPrompt = prompts.find((p) => p.slug === def.defaultPromptSlug);
  const prompt = boundPrompt ?? defaultPrompt;
  if (!prompt) return undefined;

  const isDefaultPrompt = prompt.slug === def.defaultPromptSlug;
  const requestedVer = binding?.versionSelection;

  if (typeof requestedVer === 'number') {
    const snapshot = prompt.versions.find((v) => v.versionNumber === requestedVer);
    if (snapshot) {
      return {
        functionId: def.id,
        prompt,
        content: snapshot.content,
        versionNumber: snapshot.versionNumber,
        versionLabel: snapshot.versionLabel,
        isPinnedVersion: snapshot.versionNumber !== prompt.versionNumber,
        isDefaultPrompt,
      };
    }
  }

  return {
    functionId: def.id,
    prompt,
    content: prompt.content,
    versionNumber: prompt.versionNumber,
    versionLabel: prompt.versionLabel,
    isPinnedVersion: false,
    isDefaultPrompt,
  };
}

export async function resolvePromptForFunction(
  functionId: AIFunctionId
): Promise<ResolvedFunctionPrompt | undefined> {
  const def = AI_FUNCTION_DEFINITIONS.find((d) => d.id === functionId);
  if (!def) return undefined;

  const prompts = await listPrompts();
  const bindings = loadFunctionBindings();
  const resolved = resolvePromptRecordWithBinding(def, prompts, bindings[functionId]);
  if (resolved) return resolved;

  const fallback = await getPromptBySlug(def.defaultPromptSlug);
  if (!fallback) return undefined;

  return {
    functionId,
    prompt: fallback,
    content: fallback.content,
    versionNumber: fallback.versionNumber,
    versionLabel: fallback.versionLabel,
    isPinnedVersion: false,
    isDefaultPrompt: true,
  };
}

export async function resolveReengineeringPromptForPiece(
  pieceType: 'sales-letter' | 'landing' | 'email' | 'ad' | 'vsl'
): Promise<
  | (ResolvedFunctionPrompt & {
      sourceScope: 'piece' | 'master';
    })
  | undefined
> {
  const pieceFnId: AIFunctionId = `reingenieria-${pieceType}`;
  const prompts = await listPrompts();
  const bindings = loadFunctionBindings();

  const pieceBinding = bindings[pieceFnId];
  const pieceDef = AI_FUNCTION_DEFINITIONS.find((d) => d.id === pieceFnId);
  if (pieceBinding && pieceDef) {
    const resolvedPiece = resolvePromptRecordWithBinding(pieceDef, prompts, pieceBinding);
    if (resolvedPiece) {
      return {
        ...resolvedPiece,
        sourceScope: 'piece',
      };
    }
  }

  const masterDef = AI_FUNCTION_DEFINITIONS.find((d) => d.id === 'reingenieria-master');
  if (masterDef) {
    const resolvedMaster = resolvePromptRecordWithBinding(
      masterDef,
      prompts,
      bindings['reingenieria-master']
    );
    if (resolvedMaster) {
      return {
        ...resolvedMaster,
        sourceScope: 'master',
      };
    }
  }

  const fallback = await getPromptBySlug('reingenieria-master');
  if (!fallback) return undefined;

  return {
    functionId: 'reingenieria-master',
    prompt: fallback,
    content: fallback.content,
    versionNumber: fallback.versionNumber,
    versionLabel: fallback.versionLabel,
    isPinnedVersion: false,
    isDefaultPrompt: true,
    sourceScope: 'master',
  };
}
