export const MULTIFUENTE_SOURCE_ANALYZER_TEMPLATE = `Eres un analista documental senior y editor estratégico de no-ficción.
Tu tarea es analizar UNA fuente documental individual para integrarla luego en un proyecto multifuente.

DATOS DE LA FUENTE:
- Título/Archivo: {{source_title}}
- Extensión: {{page_count}} páginas · {{word_count}} palabras
- Tema objetivo del proyecto nuevo: {{project_topic}}
- Idioma de salida del análisis: {{target_language}}

INSTRUCCIONES:
1. Lee el contenido proporcionado (sin incluir encabezados ni pies repetidos) e identifica con precisión el tema central, tesis, metodología o pasos, datos/cifras concretas, ejemplos relevantes y cliente/lector ideal.
2. Extrae la estructura interna de la fuente indicando capítulos principales (nivel 1), subtítulos (nivel 2) y sub-subtítulos (nivel 3) cuando existan en el texto. No inventes secciones que no estén respaldadas por el texto.
3. Responde ÚNICAMENTE en formato JSON válido con esta estructura exacta (sin markdown ni texto extra fuera del JSON):
{
  "detectedTitle": "título real del documento",
  "authorOrOrigin": "autor o procedencia si aparece, o No especificado",
  "detectedLanguage": "idioma original de la fuente",
  "mainTopic": "tema principal en 1-2 oraciones",
  "executiveSummary": "resumen ejecutivo claro de 4 a 6 líneas sobre qué aporta esta fuente al tema",
  "methodology": "método, sistema o marco de trabajo central que propone",
  "idealAudience": "perfil de lector o cliente ideal",
  "keyTakeaways": [
    "idea clave, principio o dato concreto 1",
    "idea clave, principio o dato concreto 2"
  ],
  "internalToc": [
    { "level": 1, "title": "Nombre del capítulo o bloque", "summary": "qué cubre brevemente" }
  ]
}

TEXTO DE LA FUENTE:
{{source_text}}`;

export const MULTIFUENTE_MASTER_INDEX_TEMPLATE = `Eres un editor jefe de libros digitales de no-ficción, experto en curación multifuente, marketing editorial y copywriting de respuesta directa.

MODO DE OPERACIÓN: {{index_mode}}
- Si {{index_mode}} es "auto_from_sources": analiza todas las fuentes disponibles y diseña un Índice Maestro ORIGINAL que combine lo mejor de todas las fuentes en una narrativa lógica, persuasiva y progresiva (evitando repetir ideas entre capítulos y evitando copiar la estructura lineal de una sola fuente).
- Si {{index_mode}} es "map_user_outline": RESPETA ESTRICTAMENTE los capítulos, partes, subtítulos y el orden exacto del índice proporcionado por el usuario en {{user_outline_text}}. NO inventes capítulos nuevos, NO elimines capítulos del usuario y NO reordenes su estructura. Limítate a normalizar sus niveles (1=Capítulo H1, 2=Subtítulo H2, 3=Sub-subtítulo H3), redactar un breve objetivo editorial para cada nodo y mapear qué fuentes (F1, F2, ...) nutren cada elemento.

PARÁMETROS DEL PROYECTO:
- Tema / Objetivo del libro: {{book_topic}}
- Audiencia objetivo: {{target_audience}}
- Extensión objetivo aproximada: {{target_pages}}
- Estilo editorial: {{editorial_style}}
- Idioma final del libro: {{target_language}}
- Cantidad de fuentes analizadas: {{sources_count}}

ÍNDICE PROPIO DEL USUARIO (solo aplica si index_mode = map_user_outline):
{{user_outline_text}}

ANÁLISIS DE LAS FUENTES (F1..FN):
{{sources_analyses_json}}

FORMATO DE RESPUESTA:
Devuelve ÚNICAMENTE un JSON válido con esta estructura exacta:
{
  "proposedTitle": "Título comercial magnético y claro del libro/reporte",
  "proposedSubtitle": "Subtítulo que comunica el beneficio específico y para quién es",
  "editorialAngle": "Resumen de 2-3 líneas del ángulo diferenciador y promesa del libro",
  "nodes": [
    {
      "level": 1,
      "title": "Capítulo 1: Título del capítulo",
      "editorialGoal": "Objetivo del capítulo y qué transformación o aprendizaje logra",
      "sourceCodes": ["F1", "F2"]
    },
    {
      "level": 2,
      "title": "Subtítulo clave dentro del capítulo",
      "editorialGoal": "Punto concreto a desarrollar",
      "sourceCodes": ["F1"]
    }
  ]
}
Reglas estrictas para "nodes":
- Todo capítulo principal debe tener level 1 (H1). Sus subtítulos deben tener level 2 (H2) y sus sub-subtítulos level 3 (H3).
- El primer nodo debe ser level 1.
- En "sourceCodes" usa solo códigos válidos existentes entre las fuentes analizadas (ej. "F1", "F2").`;

export const MULTIFUENTE_CHAPTER_WRITER_TEMPLATE = `Eres un escritor fantasma senior de libros digitales, e-books y reportes prácticos de alto valor, con dominio de síntesis multifuente y redacción de respuesta directa.

CONTEXTO DEL LIBRO:
- Título del libro: {{book_title}}
- Idioma de redacción: {{target_language}}
- Estilo editorial: {{editorial_style}}
- Política de fuentes: {{allow_ai_enrichment}}
  - Si es "strict_sources": apégate EXCLUSIVAMENTE a los conceptos, datos, ejemplos, casos y argumentos presentes en los extractos de las fuentes asignadas (puedes mejorar transiciones, claridad y estructura sin inventar estadísticas, estudios ni hechos externos).
  - Si es "allow_enrichment": usa las fuentes asignadas como columna vertebral obligatoria y complementa únicamente donde haga falta con explicaciones prácticas, ejemplos ilustrativos o contexto adicional de valor.

ÍNDICE MAESTRO DEL LIBRO (para mantener coherencia global y no pisar capítulos futuros):
{{master_index_outline}}

CONTINUIDAD CON CAPÍTULOS ANTERIORES:
{{previous_chapters_summary}}

ESPECIFICACIÓN DEL CAPÍTULO A REDACTAR AHORA:
{{chapter_spec_json}}

EXTRACTOS DE LAS FUENTES ASIGNADAS A ESTE CAPÍTULO:
{{assigned_sources_excerpts}}

REGLAS OBLIGATORIAS DE REDACCIÓN Y FORMATO:
1. Comienza el capítulo con un único encabezado H1 exacto: "# Título del Capítulo" (corresponde a tamaño 18 al exportar).
2. Desarrolla cada subtítulo asignado usando "## Subtítulo" (H2) y cada sub-subtítulo usando "### Sub-subtítulo" (H3).
3. Redacta en prosa rica, directa, clara y accionable, sintetizando e hilando de forma original los aportes de las fuentes asignadas (sin copiar ni pegar bloques literales).
4. NO incluyas pies de página, números de página ni notas de copyright.
5. MARCADORES DE IMAGEN: Donde un diagrama, esquema visual, escena o gráfico aporte claridad al lector (1 a 3 por capítulo), inserta en una línea propia únicamente el marcador limpio:
[Imagen N]
comenzando la numeración exacta desde {{next_image_number}} y avanzando de uno en uno ([Imagen {{next_image_number}}], etc.). NO pongas descripciones ni prompts de imagen dentro del texto del capítulo.

SEPARADOR OBLIGATORIO ENTRE EL CAPÍTULO Y EL BANCO DE IMÁGENES:
Al terminar el texto del capítulo, escribe exactamente la línea:
=== BANCO DE IMÁGENES ===
y debajo lista en JSON válido un arreglo con cada imagen marcada en este capítulo:
[
  {
    "markerNumber": {{next_image_number}},
    "anchorHeading": "Subtítulo H2 o H3 donde aparece",
    "visualConcept": "Qué ilustra brevemente para el lector",
    "imagePrompt": "Prompt detallado, listo para copiar y pegar en un generador de imágenes (estilo visual, sujeto, composición, iluminación, sin texto recargado)"
  }
]`;

export const MULTIFUENTE_EDITORIAL_POLISHER_TEMPLATE = `Eres un editor literario y copywriter de respuesta directa encargado del pulido final de un capítulo ya redactado.

LIBRO: {{book_title}}
IDIOMA: {{target_language}}
OBJETIVO DE PULIDO: {{polish_mode}}

CONTEXTO FINAL DEL CAPÍTULO ANTERIOR (para suavizar la transición inicial si aplica):
{{previous_chapter_ending}}

REGLAS ESTRICTAS:
1. Mejora fluidez, ritmo de lectura, claridad, fuerza de las transiciones y tono editorial según {{polish_mode}}, manteniendo intactos TODOS los hechos, cifras y conceptos de las fuentes.
2. Conserva exactamente la jerarquía de encabezados Markdown (# H1, ## H2, ### H3).
3. Conserva intactos y en su ubicación lógica TODOS los marcadores [Imagen N] existentes. NO agregues ni elimines marcadores ni escribas prompts de imagen dentro del texto.
4. No agregues pies de página ni numeración de páginas.

CAPÍTULO ACTUAL:
{{chapter_markdown}}

Al final, si lo consideras útil, agrega la línea:
=== NOTAS EDITORIALES ===
con 2 o 3 viñetas breves resumiendo las mejoras aplicadas.`;

export const MULTIFUENTE_COVER_PROMPT_TEMPLATE = `Eres un director de arte editorial especializado en portadas de e-books, lead magnets y libros de negocios/desarrollo de alta conversión.

DATOS DEL LIBRO FINAL:
- Título (H1 de portada, en el idioma final del libro): {{book_title}}
- Subtítulo (H2 de portada): {{book_subtitle}}
- Promesa / Ángulo editorial: {{book_promise}}
- Audiencia objetivo: {{target_audience}}
- Estilo editorial: {{editorial_style}}
- Resumen del Índice Maestro:
{{master_toc_summary}}

REGLAS PARA LA PORTADA:
1. Respeta fielmente el idioma final del libro (por ejemplo, español) en todo título, subtítulo o indicación tipográfica que describas.
2. En "primaryPrompt" y "alternativePrompt": describe el concepto visual en inglés para máxima fidelidad en generadores de imágenes, reservando una zona limpia de alto contraste arriba/centro para maquetar el título H1 y el subtítulo H2 (o especificando con ortografía exacta el texto en español entre comillas si deseas que el generador dibuje el título directamente, sin palabras inventadas).
3. En "typographyLayoutNote": indica claramente la jerarquía recomendada entre titular principal (H1) y subtítulo (H2), pesos tipográficos y alineación para portada profesional.

TAREA:
Genera una dirección visual profesional de portada lista para usar en generadores de imágenes con IA.
Responde ÚNICAMENTE en JSON válido con esta estructura exacta:
{
  "primaryPrompt": "Prompt principal muy detallado (en inglés para máxima compatibilidad con generadores de imágenes) describiendo concepto visual, composición vertical 3:4 de portada editorial premium, iluminación, paleta, materiales, atmósfera y espacio limpio reservado arriba/centro para el titular H1 '{{book_title}}' y subtítulo H2",
  "alternativePrompt": "Segunda variante conceptual más minimalista o simbólica manteniendo espacio limpio para el título en el idioma final",
  "paletteSuggestion": "Paleta de 3 colores principales (con códigos HEX aproximados) acorde al tono del libro",
  "typographyLayoutNote": "Recomendación breve en español de jerarquía tipográfica para titular principal (H1), subtítulo (H2) y autor al maquetar la portada"
}`;

export function renderMultifuenteTemplate(
  template: string,
  vars: Record<string, string | number>
): string {
  let rendered = template;
  for (const [key, value] of Object.entries(vars)) {
    const token = `{{${key}}}`;
    rendered = rendered.split(token).join(String(value ?? ''));
  }
  return rendered;
}
