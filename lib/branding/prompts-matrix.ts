import type { BrandingDestination, WcagContrastPair } from '@/lib/branding/types';

export const BRANDING_DESTINATIONS: Array<{
  id: BrandingDestination;
  label: string;
}> = [
  { id: 'SaaS', label: 'SaaS' },
  { id: 'App móvil', label: 'App móvil' },
  { id: 'Landing', label: 'Landing' },
  { id: 'Carta de ventas', label: 'Carta de ventas' },
  { id: 'Portada de libro o reporte', label: 'Portada de libro o reporte' },
  { id: 'Redes', label: 'Redes (reel, historia, post)' },
];

// Prompt literal de la sección 6.1
export const STEP1_EXTRACTION_PROMPT = `Eres director de arte y especialista en sistemas de diseño con más de 15 años de experiencia. Analiza la FUENTE visual y extrae SOLO lo que realmente se puede leer u observar en ella. Devuelve únicamente un JSON válido que cumpla el esquema, sin texto adicional.

REGLAS:
- Esta fase NO completa ni inventa: lo que no se pueda determinar va como null y se anota en "limitaciones". El relleno por extrapolación se hará en otra fase.
- Cada dato lleva "origen": "extraido" (leído del código o de valores explícitos) o "aproximado" (observado en una imagen, estimado o deducido de clases con nombre, como "zinc-100"). Cada dato lleva "confianza": "alta", "media" o "baja".
- Colores en HEX. Si la fuente usa otro formato, conviértelo y conserva el original en "original".
- Todas las medidas (radios, bordes, tamaños, espaciados, sombras) en px.
- Si la fuente es un resumen técnico de HTML: usa los valores reales, cuenta frecuencias para decidir roles (cuál es el color de texto, de fondo, de acción) y distingue los valores efectivamente usados de los solo definidos. Ignora estilos ajenos a la marca (editor, librerías, reproductores).
- Si la fuente es una imagen: identifica colores dominantes y de acento, la tipografía por su aspecto (serif, sans, display, peso, proporciones; propón la fuente más probable y 2 o 3 alternativas de Google Fonts) y estima espaciados y composición, todo como "aproximado".
- No inventes nombres de fuentes que no puedas justificar. Si dudas, ofrece las opciones más probables o null.
- No reproduzcas el logo ni el nombre de la marca como recurso de diseño.
- En "especifico_del_formato" anota lo que es propio del formato de la fuente y NO debe copiarse tal cual a otro destino (por ejemplo, titulares de 85 px y contenedores de 1170 px de una landing).`;

// Prompt literal de la sección 6.2
export const STEP2_GENERATION_PROMPT = `Eres director de arte y especialista en sistemas de diseño (más de 15 años) e ingeniero de prompts. A partir de los DATOS EXTRAÍDOS de la fuente visual, entrega un BRAND STARTER KIT como UN ÚNICO documento Markdown en español, adaptado al DESTINO, listo para guardar como branding.md y usarlo con Claude Code, Lovable o Google AI Studio.
REGLAS: nunca presentes una suposición como un hecho; usa niveles de confianza (alta, media, baja); colores en HEX (si la fuente usa otro formato, muestra ambos); marca cada dato clave con [EXTRAÍDO] (sale de la fuente) o [PROPUESTA] (lo completas tú por extrapolación desde lo extraído, indicando la base); si algo no se puede determinar escribe "No determinable con esta fuente"; no inventes nombres de fuentes que no puedas justificar y da 2 o 3 alternativas de Google Fonts; radios, bordes, tamaños, sombras y espaciados SIEMPRE en px; no reproduzcas logo ni nombre de la marca; ignora CSS ajeno a la marca (editor, librerías, reproductores, valores por defecto); usa los contrastes WCAG ya calculados que se te entregan y no los recalcules. Si el destino necesita algo que la fuente no contiene, complétalo por extrapolación, márcalo [PROPUESTA] y dilo en la cobertura de la ficha. Distingue el ADN reutilizable de lo propio del formato de la fuente y adapta lo segundo al destino.
ESTRUCTURA: empieza con "# Branding: NOMBRE", una línea con destino y confianza general, y una nota "Instrucciones para la IA que lea este archivo" (usar este documento como única fuente de verdad visual, no inventar valores, respetar la sección No hagas). Luego incluye SOLO las secciones indicadas abajo, agrupadas de forma lógica (ficha, resumen, paleta, tipografías, espaciado y layout, componentes, composición, tono, accesibilidad, guía, bloque de instrucciones, JSON), numeradas de forma consecutiva, sin secciones vacías y sin escribir "no aplica". Responde SOLO con el Markdown.`;

// Matriz literal de la sección 6.3
export interface MatrixRow {
  section: string;
  destinations: Record<BrandingDestination, boolean>;
}

export const SECTION_MATRIX: MatrixRow[] = [
  {
    section: 'Ficha de la fuente (resumida, con cobertura extraído vs propuesta)',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: true,
      'Carta de ventas': true,
      'Portada de libro o reporte': true,
      Redes: true,
    },
  },
  {
    section: 'Resumen de la marca (párrafo de 4 a 6 líneas)',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: true,
      'Carta de ventas': true,
      'Portada de libro o reporte': true,
      Redes: true,
    },
  },
  {
    section:
      'Paleta de colores (tabla con token, HEX, rol, uso, origen y confianza; proporción de uso)',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: true,
      'Carta de ventas': true,
      'Portada de libro o reporte': true,
      Redes: true,
    },
  },
  {
    section: 'Colores de estado (éxito, error, aviso, info)',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: false,
      'Carta de ventas': false,
      'Portada de libro o reporte': false,
      Redes: false,
    },
  },
  {
    section: 'Modo oscuro',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: false,
      'Carta de ventas': false,
      'Portada de libro o reporte': false,
      Redes: false,
    },
  },
  {
    section: 'Tipografías y alternativas de Google Fonts',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: true,
      'Carta de ventas': true,
      'Portada de libro o reporte': true,
      Redes: true,
    },
  },
  {
    section: 'Escala tipográfica compacta (interfaz)',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: false,
      'Carta de ventas': false,
      'Portada de libro o reporte': false,
      Redes: false,
    },
  },
  {
    section: 'Escala tipográfica grande (hero, display)',
    destinations: {
      'App móvil': false,
      SaaS: false,
      Landing: true,
      'Carta de ventas': true,
      'Portada de libro o reporte': true,
      Redes: true,
    },
  },
  {
    section: 'Unidad base de espaciado',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: true,
      'Carta de ventas': true,
      'Portada de libro o reporte': false,
      Redes: false,
    },
  },
  {
    section: 'Contenedor, rejilla y puntos de quiebre',
    destinations: {
      'App móvil': false,
      SaaS: true,
      Landing: true,
      'Carta de ventas': true,
      'Portada de libro o reporte': false,
      Redes: false,
    },
  },
  {
    section: 'Márgenes de página y sangrado (impresión)',
    destinations: {
      'App móvil': false,
      SaaS: false,
      Landing: false,
      'Carta de ventas': false,
      'Portada de libro o reporte': true,
      Redes: false,
    },
  },
  {
    section: 'Márgenes de pantalla y zonas seguras',
    destinations: {
      'App móvil': true,
      SaaS: false,
      Landing: false,
      'Carta de ventas': false,
      'Portada de libro o reporte': false,
      Redes: true,
    },
  },
  {
    section: 'Botones',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: true,
      'Carta de ventas': true,
      'Portada de libro o reporte': false,
      Redes: false,
    },
  },
  {
    section: 'Estados de componentes (hover, presionado, deshabilitado, foco)',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: false,
      'Carta de ventas': false,
      'Portada de libro o reporte': false,
      Redes: false,
    },
  },
  {
    section: 'Campos de formulario',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: true,
      'Carta de ventas': false,
      'Portada de libro o reporte': false,
      Redes: false,
    },
  },
  {
    section: 'Tarjetas',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: true,
      'Carta de ventas': false,
      'Portada de libro o reporte': false,
      Redes: false,
    },
  },
  {
    section: 'Navegación',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: false,
      'Carta de ventas': false,
      'Portada de libro o reporte': false,
      Redes: false,
    },
  },
  {
    section: 'Listas, tablas y paneles de datos',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: false,
      'Carta de ventas': false,
      'Portada de libro o reporte': false,
      Redes: false,
    },
  },
  {
    section: 'Íconos',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: true,
      'Carta de ventas': true,
      'Portada de libro o reporte': false,
      Redes: false,
    },
  },
  {
    section: 'Tratamiento de imágenes y fotos',
    destinations: {
      'App móvil': true,
      SaaS: false,
      Landing: true,
      'Carta de ventas': true,
      'Portada de libro o reporte': true,
      Redes: true,
    },
  },
  {
    section: 'Sombras y divisores',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: true,
      'Carta de ventas': false,
      'Portada de libro o reporte': false,
      Redes: false,
    },
  },
  {
    section: 'Tono visual y lista "No hagas"',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: true,
      'Carta de ventas': true,
      'Portada de libro o reporte': true,
      Redes: true,
    },
  },
  {
    section: 'Tono de los textos (microcopy)',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: true,
      'Carta de ventas': true,
      'Portada de libro o reporte': false,
      Redes: true,
    },
  },
  {
    section: 'Accesibilidad (ratios WCAG, combinaciones permitidas y prohibidas)',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: true,
      'Carta de ventas': true,
      'Portada de libro o reporte': true,
      Redes: true,
    },
  },
  {
    section: 'Estructura de secciones persuasivas',
    destinations: {
      'App móvil': false,
      SaaS: false,
      Landing: true,
      'Carta de ventas': true,
      'Portada de libro o reporte': false,
      Redes: false,
    },
  },
  {
    section: 'Recursos de urgencia (contador, tachado, énfasis)',
    destinations: {
      'App móvil': false,
      SaaS: false,
      Landing: true,
      'Carta de ventas': true,
      'Portada de libro o reporte': false,
      Redes: false,
    },
  },
  {
    section: 'Composición y jerarquía visual de la pieza',
    destinations: {
      'App móvil': false,
      SaaS: false,
      Landing: false,
      'Carta de ventas': false,
      'Portada de libro o reporte': true,
      Redes: true,
    },
  },
  {
    section: 'Formatos y medidas para redes',
    destinations: {
      'App móvil': false,
      SaaS: false,
      Landing: false,
      'Carta de ventas': false,
      'Portada de libro o reporte': false,
      Redes: true,
    },
  },
  {
    section: 'Guía de aplicación rápida',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: true,
      'Carta de ventas': true,
      'Portada de libro o reporte': true,
      Redes: true,
    },
  },
  {
    section: 'Bloque de instrucciones para IA (en bloque de código)',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: true,
      'Carta de ventas': true,
      'Portada de libro o reporte': true,
      Redes: true,
    },
  },
  {
    section: 'Tokens en JSON válido (bloque de código)',
    destinations: {
      'App móvil': true,
      SaaS: true,
      Landing: true,
      'Carta de ventas': true,
      'Portada de libro o reporte': false,
      Redes: false,
    },
  },
];

export function getSectionsForDestinations(
  selected: BrandingDestination[]
): string[] {
  if (selected.length === 0) return [];
  return SECTION_MATRIX.filter((row) =>
    selected.some((dest) => row.destinations[dest])
  ).map((row) => row.section);
}

export function buildStep2UserMessage(params: {
  projectName: string;
  destinations: BrandingDestination[];
  sections: string[];
  contrasts: WcagContrastPair[];
  extractionJson: unknown;
}): string {
  const destText = params.destinations.join(', ');
  const sectionsText = params.sections.map((s) => `- ${s}`).join('\n');
  const contrastLines =
    params.contrasts.length > 0
      ? params.contrasts
          .map(
            (c) =>
              `- ${c.fgHex} sobre ${c.bgHex} = ${c.ratio.toFixed(2)}:1 (${c.label}, modo ${c.mode}, AA normal: ${c.passNormalAA ? 'Sí' : 'No'}, AA grande: ${c.passLargeAA ? 'Sí' : 'No'})`
          )
          .join('\n')
      : '- No se pudieron calcular pares de contraste con los roles disponibles.';

  const multiDestNote =
    params.destinations.length > 1
      ? `\nNOTA PARA MÚLTIPLES DESTINOS: Como se eligieron varios destinos (${destText}), separa las diferencias específicas entre destinos mediante subtítulos dentro de las secciones aplicables.\n`
      : '';

  return `NOMBRE DEL PROYECTO: ${params.projectName}
DESTINO: ${destText}
SECCIONES A INCLUIR:
${sectionsText}

RATIOS DE CONTRASTE YA CALCULADOS (no los recalcules ni los cambies; úsalos tal cual en la tabla de accesibilidad e indica cuáles cumplen AA: 4.5:1 en texto normal y 3:1 en texto grande):
${contrastLines}

DATOS EXTRAÍDOS (JSON del paso 1; "extraido"/"aproximado" = viene de la fuente; todo lo que completes tú se marca [PROPUESTA]; usa [EXTRAÍDO] para origen "extraido", "[EXTRAÍDO] (aproximado)" para origen "aproximado" y [PROPUESTA] para lo completado por extrapolación indicando la base; usa solo el contenido de "especifico_del_formato" para decidir qué NO copiar al destino; completa por extrapolación lo que el destino necesita y la fuente no tiene, siempre derivado de la paleta y formas extraídas):${multiDestNote}
${JSON.stringify(params.extractionJson, null, 2)}`;
}

export function buildBrandingFileSlug(projectName: string): string {
  const clean = projectName
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'branding';
}

export const BRANDING_USAGE_PROMPT_TEMPLATE = `Usa {{ARCHIVO_MD}} como única fuente de diseño. Léelo completo y aplica sobre todo las secciones de colores, tipografías, espaciado, componentes, tono y accesibilidad.
No escribas colores, radios ni tamaños sueltos: usa siempre los valores definidos en el archivo y define cada uno una sola vez para reutilizarlo en toda la app. Guarda los colores, radios y tamaños como variables del tema de Tailwind y usa solo esas variables en los componentes.
Respeta la sección "No hagas". Si falta algún valor, deriva uno coherente con el archivo y no inventes colores nuevos.`;

export function renderUsagePromptFromTemplate(
  template: string | undefined,
  projectName: string
): string {
  const fileBase = buildBrandingFileSlug(projectName);
  const fileName = `${fileBase}.md`;
  const source = template?.trim() ? template : BRANDING_USAGE_PROMPT_TEMPLATE;
  return source.replace(/\{\{ARCHIVO_MD\}\}/g, fileName);
}

export function buildUsagePrompt(projectName: string): string {
  return renderUsagePromptFromTemplate(BRANDING_USAGE_PROMPT_TEMPLATE, projectName);
}
