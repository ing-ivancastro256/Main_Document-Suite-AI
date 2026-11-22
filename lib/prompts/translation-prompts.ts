import type { GlossaryTerm } from '@/lib/types/domain';

export function buildAnalysisPrompt(params: {
  pageCount: number;
  startText: string;
  candidatesText: string;
}): string {
  return `Eres un experto analizador de libros y documentos. El documento tiene ${params.pageCount} páginas.
Las páginas del texto tienen marcadores ⟦P1⟧, ⟦P2⟧, ... Úsalos como números exactos de página.

INICIO DEL DOCUMENTO (portada, copyright, índice, primeros capítulos):
${params.startText}

LÍNEAS CANDIDATAS A TÍTULOS (página: texto):
${params.candidatesText}

Responde EXCLUSIVAMENTE con un JSON válido (sin texto antes ni después, sin markdown):
{
  "titulo": "título completo del libro",
  "autor": "autor(es) si aparece, o null",
  "idioma": "idioma original detectado en español (ej: Inglés, Francés)",
  "tipo_documento": "ej: Libro técnico, Manual, Ensayo, Informe",
  "tema_principal": "descripción breve en español (máx 2 frases) de qué trata",
  "secciones": [
    {
      "titulo": "título limpio de la sección",
      "pagina_inicio": 1,
      "pagina_fin": 1,
      "nivel": 1,
      "tipo": "portada | copyright | descargo | indice | capitulo | anexo | otro"
    }
  ]
}

REGLAS PARA LAS SECCIONES:
1. Cubre TODAS las páginas desde la 1 hasta la ${params.pageCount} sin huecos.
2. Usa los números de página exactos de los marcadores ⟦PN⟧.
3. Si hay tabla de contenidos (TOC), úsala como guía principal verificando el número de página real del marcador ⟦PN⟧.
4. No dividas un capítulo en demasiadas subsecciones menores: máximo 25–30 secciones en total.
5. Los títulos deben estar limpios (en el idioma original o claros) y sin caracteres extraños.`;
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
