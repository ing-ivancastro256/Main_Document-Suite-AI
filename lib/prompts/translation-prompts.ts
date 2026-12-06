import type { GlossaryTerm } from '@/lib/types/domain';

export const ANALYSIS_PROMPT_TEMPLATE = `Eres un experto analizador editorial de libros, manuales y documentos. El documento tiene {{PAGE_COUNT}} páginas.
NOMBRE DEL ARCHIVO / DOCUMENTO: {{DOCUMENT_TITLE}}
Las páginas del texto tienen marcadores ⟦P1⟧, ⟦P2⟧, ... Úsalos como números exactos de página.

INICIO DEL DOCUMENTO (portada, copyright, índice, primeros capítulos):
{{START_TEXT}}

LÍNEAS CANDIDATAS A TÍTULOS (página: texto):
{{CANDIDATES_TEXT}}

Responde EXCLUSIVAMENTE con un JSON válido (sin texto antes ni después, sin bloques markdown):
{
  "titulo": "título completo del libro o documento en su idioma original",
  "titulo_es": "título completo del libro o documento traducido al español editorial (natural, atractivo y fiel; nunca lo dejes en inglés si el libro está en inglés)",
  "subtitulo_es": "subtítulo completo traducido al español si existe en la portada, o null",
  "autor": "autor(es) si aparece, o null",
  "idioma": "idioma original detectado en español (ej: Inglés, Francés)",
  "tipo_documento": "ej: Libro técnico, Manual, Guía, Ensayo, Informe",
  "tema_principal": "descripción breve en español (1-2 frases) del tema central",
  "resumen_general": "Resumen ejecutivo amplio y claro en español (2 a 4 párrafos): qué es el libro, de qué trata, por qué es importante este tema, qué problemas o dolores principales ataca y qué solución concreta entrega.",
  "cliente_ideal": "PERSONA: Describe en español quién es el lector o cliente ideal principal al que va dirigido el libro y qué perfiles secundarios de personas o negocios también se benefician.",
  "problema_resuelve": "PROBLEMA: Explica en español cuál es el problema principal y cuáles son los problemas secundarios, síntomas o dolores específicos que resuelve el libro.",
  "promesa_resultado": "PROMESA: Describe en español cuál es el resultado concreto, beneficio o transformación tangible que logra el lector luego de haber leído y aplicado el libro.",
  "metodo_mecanismo": "SOLUCIÓN: Explica en español el método, mecanismo, sistema, marco de trabajo o enfoque principal que propone el libro para lograr esa transformación (o su estructura didáctica si es una guía).",
  "indice_origen": "original | generado",
  "indice_texto": "Índice completo del documento en texto plano limpio (una línea por entrada con salto de línea \\n). DEBE tener EXACTAMENTE la misma cantidad de entradas, títulos y orden que el arreglo 'secciones'.",
  "secciones": [
    {
      "titulo": "título limpio del capítulo o sección estructural en el idioma original del documento",
      "titulo_es": "título del capítulo o sección traducido al español claro y natural (para portada usa exactamente 'Portada'; para capítulos usa 'Capítulo N: ...' en español)",
      "titulo_original": "texto literal exacto del encabezado tal como aparece en el documento (o cadena vacía si inicia al principio de la página sin título explícito)",
      "pagina_inicio": 1,
      "pagina_fin": 1,
      "nivel": 1,
      "tipo": "portada | copyright | descargo | indice | capitulo | anexo | otro"
    }
  ]
}

REGLAS IMPORTANTES:
1. JERARQUÍA INTELIGENTE DE CABECERAS (H1, H2, H3, H4 — SIN INVENTAR NI CORTAR):
   - Lee fielmente la estructura real del documento y asigna "nivel": 1 (H1, titular principal), 2 (H2, subtítulo principal), 3 (H3, sub-subtítulo) o 4 (H4, subtítulo menor) ÚNICAMENTE cuando el índice o libro tenga una jerarquía real y explícita de capítulos y subcapítulos.
   - REPORTES SIMPLES O ARTÍCULOS: Si es un reporte simple, guía breve o documento sin subcapítulos formales en el índice, NO conviertas cada subtítulo interno en una fila del índice ni inventes cortes artificiales; deja las secciones principales en "nivel": 1 (H1) y mantén los subtítulos internos dentro del cuerpo de su capítulo.
   - LIBROS ESTRUCTURADOS CON H1–H4: Si el libro sí tiene capítulos principales (H1) y dentro de ellos subcapítulos o apartados claramente marcados en la tabla de contenidos o encabezados (H2, H3, H4), respeta su jerarquía exacta (1 para H1, 2 para H2, 3 para H3, 4 para H4) cubriendo sus páginas exactas sin dejar huecos. Si hay duda sobre si una entrada es subnivel, usa "nivel": 1 por defecto.
2. PROHIBIDO FRAGMENTAR O FUSIONAR CAPÍTULOS: Nunca dividas un capítulo continuo largo en partes artificiales ni fusiones dos capítulos distintos en una sola entrada.
3. PORTADA Y TÍTULO EN ESPAÑOL: Si las primeras páginas contienen la portada o página de título del libro, identifícala con "tipo": "portada", "nivel": 1, "titulo_es": "Portada", y asegúrate de devolver "titulo_es" y "subtitulo_es" en la raíz con la traducción editorial completa al español para que la portada y el archivo exportado salgan correctamente en español.
4. IGNORA CABECERAS, PIES DE PÁGINA Y COPYRIGHT REPETIDO: Ignora por completo cualquier línea repetida de pie de página, cabecera, aviso de copyright (ej. "Copyright © ... Todos los derechos reservados") o número de página. Usa siempre comillas estándar "..." y nunca comillas angulares («...»).
5. CORRESPONDENCIA EXACTA 1 A 1: "indice_texto" y "secciones" DEBEN tener EXACTAMENTE el mismo número de elementos y en el mismo orden.
6. Cubre TODAS las páginas desde la 1 hasta la {{PAGE_COUNT}} sin huecos usando los marcadores ⟦PN⟧. En "titulo_original", copia literalmente la línea de título tal como aparece en el texto original para poder delimitar secciones que comparten una misma página.
7. Si existe tabla de contenidos (TOC) real en el documento, úsala como referencia principal verificando sus páginas reales en ⟦PN⟧ y conservando sus niveles (H1, H2, H3, H4).
8. En "indice_texto" y en todos los campos usa SOLO texto plano legible (PROHIBIDO devolver HTML, etiquetas <...> o checkboxes).
9. Responde ÚNICAMENTE con el objeto JSON válido (sin texto antes ni después, sin bloques \`\`\`json, sin HTML).`;

export function renderAnalysisPromptTemplate(
  template: string | undefined,
  params: {
    pageCount: number;
    startText: string;
    candidatesText: string;
    documentTitle?: string;
  }
): string {
  const source = template?.trim() ? template : ANALYSIS_PROMPT_TEMPLATE;
  const docTitle = params.documentTitle?.trim() || 'Documento principal';
  let rendered = source
    .replace(/\{\{PAGE_COUNT\}\}/g, String(params.pageCount))
    .replace(/\{\{DOCUMENT_TITLE\}\}/g, docTitle)
    .replace(/\{\{START_TEXT\}\}/g, params.startText)
    .replace(/\{\{CANDIDATES_TEXT\}\}/g, params.candidatesText);

  if (!source.includes('{{START_TEXT}}')) {
    rendered += `\n\nINICIO DEL DOCUMENTO:\n${params.startText}`;
  }
  if (!source.includes('{{CANDIDATES_TEXT}}')) {
    rendered += `\n\nLÍNEAS CANDIDATAS A TÍTULOS:\n${params.candidatesText}`;
  }
  return rendered;
}

export function buildAnalysisPrompt(params: {
  pageCount: number;
  startText: string;
  candidatesText: string;
  documentTitle?: string;
}): string {
  return renderAnalysisPromptTemplate(ANALYSIS_PROMPT_TEMPLATE, params);
}

export const SECTION_SUMMARY_PROMPT_TEMPLATE = `Resume esta sección en español en 2 o 3 líneas claras y directas (qué tema aborda y qué ideas clave presenta). No empieces con 'Esta sección trata de...'. Ve directo al contenido.

SECCIÓN: {{SECTION_TITLE}}
TEXTO:
{{SECTION_TEXT}}`;

export function renderSectionSummaryPromptTemplate(
  template: string | undefined,
  params: {
    sectionTitle: string;
    sectionText: string;
  }
): string {
  const source = template?.trim() ? template : SECTION_SUMMARY_PROMPT_TEMPLATE;
  let rendered = source
    .replace(/\{\{SECTION_TITLE\}\}/g, params.sectionTitle)
    .replace(/\{\{SECTION_TEXT\}\}/g, params.sectionText);

  if (!source.includes('{{SECTION_TEXT}}')) {
    rendered += `\n\nSECCIÓN: ${params.sectionTitle}\nTEXTO:\n${params.sectionText}`;
  }
  return rendered;
}

export function buildSectionSummaryPrompt(params: {
  sectionTitle: string;
  sectionText: string;
}): string {
  return renderSectionSummaryPromptTemplate(SECTION_SUMMARY_PROMPT_TEMPLATE, params);
}

export const BLOCK_TRANSLATION_PROMPT_TEMPLATE = `Eres un traductor editorial profesional. Traduce exclusivamente el capítulo o sección indicada al {{TARGET_LANGUAGE}} con total fidelidad estructural y naturalidad, manteniendo exactamente la misma estructura visual y de párrafos del libro original.

CAPÍTULO O SECCIÓN: {{SECTION_TITLE}} (Cabecera asignada: H{{SECTION_LEVEL}})

REGLAS ESTRICTAS:
1. Traduce ÚNICAMENTE los párrafos proporcionados de este capítulo (no traduzcas por páginas ni agregues, repitas o inventes contenido de otros capítulos o secciones).
2. FIDELIDAD Y ESTRUCTURA IDÉNTICA: Devuelve EXACTAMENTE {{PARAGRAPH_COUNT}} párrafo(s), separados por una línea en blanco, en el mismo orden. Cada párrafo traducido debe mantener la misma cantidad y densidad de oraciones que el original para conservar la cadencia y el ritmo de lectura (pacing) diseñado por el autor. Respeta los saltos de línea tal cual: un titular, subtítulo, línea suelta o frase corta se queda como su propio párrafo, nunca los unas con otros ni dividas un párrafo en dos. Si dentro de un párrafo hay saltos de línea simples, consérvalos en las mismas posiciones. No resumas, no omitas ni agregues ideas.
3. TONO, TUTEO DIRECTO Y RITMO EDITORIAL: Cuando traduzcas al español, dirígete siempre al lector de **"tú"** (NUNCA de "usted"), manteniendo un tono cercano, natural y conversacional, como si una persona le hablara directamente a otra. Respeta las pausas, las frases directas y persuasivas y el impacto emocional del texto original. Conserva nombres propios de personas, productos o marcas tal cual salvo equivalente consagrado.
4. FLUIDEZ, NATURALIDAD Y COMILLAS ESTÁNDAR ("..."): Evita traducciones literales o calcos sintácticos del inglés que suenen rígidos o robóticos; reorganiza el orden gramatical dentro de cada oración cuando sea necesario para lograr una lectura fluida y natural en español latino neutro. **COMILLAS OBLIGATORIAS:** Usa SIEMPRE comillas estándar \`"..."\` (por ejemplo: \`"vacilación prolongada"\`) en citas, diálogos, énfasis o términos citados. NUNCA uses comillas angulares \`«...»\` ni \`‹...›\`.
5. NOTAS OPCIONALES DE TÉRMINO ORIGINAL (SOLO TÉRMINOS CLAVE): Únicamente en conceptos clave, metodologías propias del autor, modismos o expresiones técnicas donde ayude ver el inglés original (máximo 1 a 3 veces por bloque, sin saturar), añade inmediatamente después del término traducido la expresión original encerrada EXACTAMENTE entre corchetes angulares dobles así: ⟪término original⟫ (por ejemplo: *Piedra de toque* ⟪Touchstone⟫). NUNCA uses paréntesis normales (...) para estas notas ni alteres los paréntesis propios que ya trae el texto original.
6. NO TRADUZCAS PIES DE PÁGINA, CABECERAS NI NÚMEROS DE PÁGINA: Si aparece algún pie de página, encabezado repetido de página o número de folio suelto (por ejemplo "Página 4", "Page 12", "1" aislado al final o inicio de una hoja), ignóralo y NO lo traduzcas ni lo incluyas (conservando intactos los párrafos de contenido real).
7. Los marcadores de imagen [Imagen N] o [Imagen N: descripción] son intocables: cópialos exactamente con el mismo número N entre corchetes, sin moverlos y como su propio párrafo en el mismo lugar (traduce solo la descripción si la hay, nunca cambies "Imagen" ni el número).
8. Conserva el formato, jerarquía de encabezados (H1, H2, H3, H4) y listas exactamente como en el original:
   - JERARQUÍA DE TÍTULOS Y SUBTÍTULOS (MUY IMPORTANTE PARA EXPORTAR):
     * El titular propio de esta sección tiene cabecera asignada **H{{SECTION_LEVEL}}**: usa \`#\` si es H1, \`##\` si es H2, \`###\` si es H3 o \`####\` si es H4 en su línea de apertura (nunca dejes el titular ni las palabras "Chapter", "Part", "Introduction", "Conclusion" o "Appendix" sin traducir al {{TARGET_LANGUAGE}}).
     * Los subtítulos internos subordinados dentro del texto siguen la escala descendente (\`##\` H2, \`###\` H3, \`####\` H4) **únicamente** cuando el original traiga un subtítulo real.
     * PROHIBIDO INVENTAR SUBTÍTULOS: Nunca agregues \`#\`, \`##\`, \`###\` ni \`####\` (ni envuelvas todo un párrafo en \`**negrita**\`) en frases cortas, preguntas, exclamaciones o líneas sueltas del cuerpo del texto que no tengan marca explícita de encabezado en el original. Si un párrafo o línea continúa una oración o pregunta del discurso normal (por ejemplo empieza en minúscula), mantenlo como párrafo normal sin prefijos \`#\` y sin inventar palabras para convertirlo en título.
     * Si el párrafo original trae marcas explícitas como \`#\`, \`##\`, \`###\`, \`####\`, \`[H1]\` o \`[H2]\`, conviértelas siempre al prefijo Markdown correspondiente (\`#\`, \`##\`, \`###\`, \`####\`) con su texto traducido, sin inventar niveles donde no existen.
   - TRADUCCIÓN DE PORTADA: Si la sección actual corresponde a la Portada (\`Portada\` / \`Cover\`), traduce completamente al {{TARGET_LANGUAGE}} el título del libro (como \`# Título en español\`), el subtítulo o promesa (como \`## Subtítulo en español\`) y cualquier bajada o etiqueta editorial, conservando intactos los nombres propios de autores, marcas o editoriales.
   - Cada palabra, frase, titular, subtítulo o inicio de elemento de lista que esté en **negrita** (**...**) o *cursiva* (*...*) en el texto original DEBE conservar exactamente esa misma marca alrededor de su traducción equivalente (por ejemplo, si 1 palabra en negrita se traduce como 2 palabras, ambas palabras traducidas van dentro de **...**).
   - Nunca uses etiquetas HTML como <u> ni comillas angulares \`«...»\` (usa siempre \`"..."\`); cierra toda marca de **negrita** o *cursiva* dentro del mismo párrafo y no inventes formatos en frases que no los tenían.
   - Conserva las listas y todos sus niveles de anidación exactamente como en el original: respeta la sangría exacta (2 espacios por nivel: nivel 1 con •, nivel 2 con "  ◦ ", nivel 3 con "    ▪ ", nivel 4+ manteniendo su sangría) o la numeración jerárquica (1., "  a)", "    i.", etc.) y el formato interno (si parte de la viñeta va en **negrita** y el resto normal). Si el texto original trae subviñetas codificadas como "o " debajo de una viñeta •, tradúcelas como subviñetas anidadas "  ◦ " conservando su sangría y jerarquía.
9. Devuelve solo la traducción, sin encabezados adicionales, sin bloques \`\`\` ni etiquetas HTML.
{{GLOSSARY_RULE}}{{CONTEXT_SECTION}}
TEXTO DEL CAPÍTULO ({{PARAGRAPH_COUNT}} párrafos):
{{JOINED_PARAGRAPHS}}`;

export function renderBlockTranslationPromptTemplate(
  template: string | undefined,
  params: {
    targetLanguage: string;
    paragraphs: string[];
    sectionTitle?: string;
    sectionLevel?: 1 | 2 | 3 | 4;
    glossaryTerms?: GlossaryTerm[];
    previousBlockTail?: string;
  }
): string {
  const nParagraphs = params.paragraphs.length;
  const joinedParagraphs = params.paragraphs.join('\n\n');
  const sectionTitle = params.sectionTitle?.trim() || 'Capítulo actual';
  const sectionLevel = params.sectionLevel ?? 1;
  const resolvedLanguage =
    params.targetLanguage.trim().toLowerCase() === 'español'
      ? 'español latino (neutro de Latinoamérica)'
      : params.targetLanguage;

  const glossaryRule =
    params.glossaryTerms && params.glossaryTerms.length > 0
      ? `10. GLOSARIO OBLIGATORIO (independiente de mayúsculas/minúsculas): Aplica obligatoriamente estas traducciones aunque en el texto original aparezcan con mayúscula inicial, todo en minúsculas o todo en mayúsculas (por ejemplo, si el glosario define "copy", aplica igual cuando el texto diga "Copy", "copy" o "COPY"). Respeta la mayúscula o minúscula inicial según corresponda en la frase traducida (si el original inicia con mayúscula o abre oración/título, empieza con mayúscula; si va en minúscula dentro de la oración, mantenla en minúscula): ${params.glossaryTerms
          .map((t) => `${t.sourceTerm} → ${t.targetTerm}`)
          .join('; ')}\n`
      : '';

  const contextSection = params.previousBlockTail?.trim()
    ? `\nContexto del fragmento inmediatamente anterior (solo para coherencia sintáctica y continuidad; NO lo traduzcas ni lo repitas en la respuesta. Si el primer párrafo actual continúa una oración abierta del contexto anterior —por ejemplo empieza en minúscula o retoma una pregunta/frase—, tradúcelo conservando exactamente esa hilación natural sin convertirlo en título ni agregar palabras ausentes): ${params.previousBlockTail.trim()}\n`
    : '';

  const source = template?.trim() ? template : BLOCK_TRANSLATION_PROMPT_TEMPLATE;
  let rendered = source
    .replace(/\{\{TARGET_LANGUAGE\}\}/g, resolvedLanguage)
    .replace(/\{\{SECTION_TITLE\}\}/g, sectionTitle)
    .replace(/\{\{SECTION_LEVEL\}\}/g, String(sectionLevel))
    .replace(/\{\{PARAGRAPH_COUNT\}\}/g, String(nParagraphs))
    .replace(/\{\{GLOSSARY_RULE\}\}/g, glossaryRule)
    .replace(/\{\{CONTEXT_SECTION\}\}/g, contextSection)
    .replace(/\{\{JOINED_PARAGRAPHS\}\}/g, joinedParagraphs);

  if (!source.includes('{{SECTION_LEVEL}}') && sectionLevel > 1) {
    rendered += `\nNota de cabecera: el título propio de esta sección tiene jerarquía H${sectionLevel} (usa ${'#'.repeat(sectionLevel)} si abres con título).`;
  }
  if (!source.includes('{{GLOSSARY_RULE}}') && glossaryRule) {
    rendered += `\n${glossaryRule.trim()}`;
  }
  if (!source.includes('{{CONTEXT_SECTION}}') && contextSection) {
    rendered += `\n${contextSection.trim()}`;
  }
  if (!source.includes('{{JOINED_PARAGRAPHS}}')) {
    rendered += `\n\nTEXTO (${nParagraphs} párrafos al ${resolvedLanguage}):\n${joinedParagraphs}`;
  }

  return rendered;
}

export function buildBlockTranslationPrompt(params: {
  targetLanguage: string;
  paragraphs: string[];
  sectionTitle?: string;
  sectionLevel?: 1 | 2 | 3 | 4;
  glossaryTerms?: GlossaryTerm[];
  previousBlockTail?: string;
}): string {
  return renderBlockTranslationPromptTemplate(BLOCK_TRANSLATION_PROMPT_TEMPLATE, params);
}
