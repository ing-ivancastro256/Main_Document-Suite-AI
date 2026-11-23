import type { GlossaryTerm } from '@/lib/types/domain';

export function buildAnalysisPrompt(params: {
  pageCount: number;
  startText: string;
  candidatesText: string;
}): string {
  return `Eres un experto analizador editorial de libros, manuales y documentos. El documento tiene ${params.pageCount} páginas.
Las páginas del texto tienen marcadores ⟦P1⟧, ⟦P2⟧, ... Úsalos como números exactos de página.

INICIO DEL DOCUMENTO (portada, copyright, índice, primeros capítulos):
${params.startText}

LÍNEAS CANDIDATAS A TÍTULOS (página: texto):
${params.candidatesText}

Responde EXCLUSIVAMENTE con un JSON válido (sin texto antes ni después, sin bloques markdown):
{
  "titulo": "título completo del libro o documento",
  "autor": "autor(es) si aparece, o null",
  "idioma": "idioma original detectado en español (ej: Inglés, Francés)",
  "tipo_documento": "ej: Libro técnico, Manual, Guía, Ensayo, Informe",
  "tema_principal": "descripción breve en español (1-2 frases) del tema central",
  "resumen_general": "Resumen ejecutivo amplio y claro en español (2 a 4 párrafos): qué es el libro, de qué trata, por qué es importante este tema, qué problemas o dolores principales ataca y qué solución concreta entrega.",
  "metodo_mecanismo": "Explica en español el método, mecanismo, sistema o enfoque principal que enseña o propone el libro para lograr resultados (o su estructura didáctica si es una guía).",
  "cliente_ideal": "Describe en español quién es el lector o cliente ideal principal al que va dirigido el libro y otros perfiles secundarios de clientes/lectores que también pueden aprovecharlo.",
  "indice_origen": "original | generado",
  "indice_texto": "Índice completo del documento en texto plano limpio (una línea por entrada con salto de línea \\n, máximo 45 líneas). Si el libro ya incluye una tabla de contenidos o índice en sus primeras páginas, transcríbelo tal cual de forma limpia y marca indice_origen = 'original'. Si NO trae índice explícito, construye tú un índice completo y ordenado usando las secciones preliminares y capítulos reales del libro (ej. Portada, Descargo de responsabilidades, Prefacio, Introducción, Capítulos principales, Anexos, Conclusión / Despedida) y marca indice_origen = 'generado'.",
  "secciones": [
    {
      "titulo": "título limpio del capítulo o sección estructural",
      "pagina_inicio": 1,
      "pagina_fin": 1,
      "nivel": 1,
      "tipo": "portada | copyright | descargo | indice | capitulo | anexo | otro"
    }
  ]
}

REGLAS IMPORTANTES:
1. "secciones" debe corresponder exactamente a los capítulos y partes reales del índice del documento, cubriendo TODAS las páginas desde la 1 hasta la ${params.pageCount} sin huecos.
2. NUNCA dividas el libro arbitrariamente en bloques por páginas (prohibido crear secciones tipo "Páginas 1-2", "Páginas 3-4"). Cada entrada de "secciones" debe ser un capítulo real o sección preliminar/final del libro.
3. Usa los números de página exactos de los marcadores ⟦PN⟧.
4. Si hay tabla de contenidos (TOC) en el documento, úsala como fuente principal verificando las páginas reales de los marcadores ⟦PN⟧.
5. No fragmentes un capítulo en decenas de subsecciones pequeñas: agrupa por capítulos principales (máximo 25–30 entradas).
6. En "indice_texto" y en todos los campos usa SOLO texto plano legible (PROHIBIDO devolver HTML, etiquetas <...> o checkboxes).
7. Responde ÚNICAMENTE con el objeto JSON válido (sin texto antes ni después, sin bloques \`\`\`json, sin HTML).`;
}

export function buildSectionSummaryPrompt(params: {
  sectionTitle: string;
  sectionText: string;
}): string {
  return `Resume esta sección en español en 2 o 3 líneas claras y directas (qué tema aborda y qué ideas clave presenta). No empieces con 'Esta sección trata de...'. Ve directo al contenido.

SECCIÓN: ${params.sectionTitle}
TEXTO:
${params.sectionText}`;
}

export function buildBlockTranslationPrompt(params: {
  targetLanguage: string;
  paragraphs: string[];
  glossaryTerms?: GlossaryTerm[];
  previousBlockTail?: string;
}): string {
  const nParagraphs = params.paragraphs.length;
  const joinedParagraphs = params.paragraphs.join('\n\n');

  const rules: string[] = [
    '1. Mantén el tono, el estilo y el registro del original.',
    '2. No resumas ni omitas nada. Traduce todo.',
    '3. Si aparecen nombres propios de personas o marcas conocidas, déjalos tal cual salvo que tengan equivalente consagrado.',
    '4. Si hay encabezados o títulos breves, tradúcelos con naturalidad.',
    '5. Formato de salida: usa markdown limpio: **negrita** para énfasis y ## para títulos si aplica. No devuelvas etiquetas XML ni HTML.',
    `6. MUY IMPORTANTE: El texto tiene EXACTAMENTE ${nParagraphs} párrafos separados por una línea en blanco. Tu traducción DEBE tener EXACTAMENTE ${nParagraphs} párrafos separados por una línea en blanco, en el mismo orden.`,
  ];

  if (params.glossaryTerms && params.glossaryTerms.length > 0) {
    const glossaryPairs = params.glossaryTerms
      .map((t) => `${t.sourceTerm} → ${t.targetTerm}`)
      .join('; ');
    rules.push(`7. Usa obligatoriamente estas traducciones del glosario: ${glossaryPairs}`);
  }

  const contextSection = params.previousBlockTail?.trim()
    ? `\nContexto del bloque anterior (solo para coherencia; NO lo traduzcas ni lo incluyas en la respuesta): ${params.previousBlockTail.trim()}\n`
    : '';

  return `Eres un traductor editorial profesional. Traduce el siguiente bloque de texto al ${params.targetLanguage} con fidelidad, naturalidad y fluidez.

REGLAS:
${rules.join('\n')}
${contextSection}
TEXTO:
${joinedParagraphs}`;
}
