import type { ProviderId } from '@/lib/types/domain';

export type ReengineeringPieceType =
  | 'sales-letter'
  | 'landing'
  | 'email'
  | 'ad'
  | 'vsl';

export type ReengineeringSourceMode = 'url' | 'file' | 'text';

export type ReengineeringStatus = 'ok' | 'parcial' | 'error';

export interface ReengineeringPieceOption {
  id: ReengineeringPieceType;
  label: string;
  shortHint: string;
  focusNotes: string;
}

export const REENGINEERING_PIECE_OPTIONS: ReengineeringPieceOption[] = [
  {
    id: 'sales-letter',
    label: 'Carta de ventas',
    shortHint: 'Long-form sales page, advertorial largo o carta escrita',
    focusNotes:
      'Enfócate en la progresión completa: big idea, lead, historia de origen/descubrimiento, mecanismo del problema, mecanismo único, stack de oferta, bonos, reversión de riesgo y cierres.',
  },
  {
    id: 'landing',
    label: 'Landing page',
    shortHint: 'Página de aterrizaje orientada a captura de lead o compra directa',
    focusNotes:
      'Enfócate en above-the-fold (titular, subtitular, CTA primario), jerarquía de escaneo por bloques, micro-pruebas sociales, fricción del formulario/acción y claridad de promesa.',
  },
  {
    id: 'email',
    label: 'Email',
    shortHint: 'Correo promocional, historia diaria o email de lanzamiento',
    focusNotes:
      'Enfócate en asunto/preheader implícito, gancho de las primeras 2 líneas, puente historia-lección-oferta, manejo de objeción única, CTA y posdata (P.D.).',
  },
  {
    id: 'ad',
    label: 'Anuncio',
    shortHint: 'Copy de Meta Ads, guion breve o anuncio de respuesta directa',
    focusNotes:
      'Enfócate en el detenedor de scroll (hook primeros 3 segundos / primera línea), cualificación rápida del avatar, agitación concreta, mecanismo en una frase y llamada a la acción.',
  },
  {
    id: 'vsl',
    label: 'VSL',
    shortHint: 'Guion hablado de Video Sales Letter o webinar de venta',
    focusNotes:
      'Enfócate en retención de apertura (pattern interrupt), loops abiertos, ritmo hablado, transición de historia a mecanismo único, revelación de precio/anclaje y secuencia de cierres.',
  },
];

export const REENGINEERING_PIECE_LABELS: Record<ReengineeringPieceType, string> = {
  'sales-letter': 'Carta de ventas',
  landing: 'Landing page',
  email: 'Email',
  ad: 'Anuncio',
  vsl: 'VSL',
};

export interface ReengineeringMatrixRow {
  promesa: string;
  prueba: string;
  objecion: string;
  respuesta: string;
}

export interface ReengineeringSwipeBlock {
  titulo: string;
  categoria: string;
  ejemploDetectado?: string;
  formulaReutilizable: string;
  swipeAdaptable: string;
}

export interface ReengineeringStructuredBreakdown {
  resumenEjecutivo: string;
  cabecera: {
    titularPrincipal: string;
    subtitular: string;
    promesaCentral: string;
    analisis: string;
  };
  lead: {
    tipoDeLead: string;
    ganchoInicial: string;
    ideaDominante: string;
    analisis: string;
  };
  cuerpo: {
    estructuraNarrativa: string;
    bloquesArgumentales: string[];
    transicionesClave: string;
  };
  mecanismos: {
    mecanismoProblema: string;
    mecanismoSolucion: string;
    nombreMecanismoUnico: string;
    porQueFunciona: string;
  };
  oferta: {
    propuestaValor: string;
    componentesStack: string[];
    precioYAnclaje: string;
    bonos: string[];
    garantia: string;
    urgenciaEscasez: string;
  };
  clienteIdeal: {
    perfilAvatar: string;
    nivelConsciencia: string;
    sofisticacionMercado: string;
    creenciasPrevias: string;
  };
  historias: {
    historiaPrincipal: string;
    microHistorias: string[];
    funcionPersuasiva: string;
  };
  psicologia: {
    dolores: string[];
    problemas: string[];
    suenos: string[];
    deseos: string[];
  };
  matriz: ReengineeringMatrixRow[];
  swipeAccionable: ReengineeringSwipeBlock[];
  hallazgosCriticos: string[];
}

export interface ReengineeringRecord {
  id: string;
  name: string;
  pieceType: ReengineeringPieceType;
  sourceMode: ReengineeringSourceMode;
  sourceLabel: string;
  sourceWordCount: number;
  sourceCharCount: number;
  extractedText: string;
  providerId: ProviderId;
  requestedModelId: string;
  usedModelId: string;
  fallbackTriggered?: boolean;
  fallbackReason?: string;
  promptId: string;
  promptName: string;
  promptVersionLabel: string;
  promptVersionNumber: number;
  promptScope: 'piece' | 'master';
  status: ReengineeringStatus;
  errorMessage?: string;
  markdown: string;
  structured: ReengineeringStructuredBreakdown | null;
  createdAt: string;
  updatedAt: string;
}

export function getDisplayReengineeringName(record: Pick<ReengineeringRecord, 'name' | 'pieceType'>): string {
  const trimmed = record.name.trim();
  if (trimmed) return trimmed;
  return `Sin nombre (${REENGINEERING_PIECE_LABELS[record.pieceType]})`;
}
