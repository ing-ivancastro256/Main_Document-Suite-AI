import type { ProviderId } from '@/lib/types/domain';

export type BrandingSourceType = 'html' | 'imagen' | 'portada' | 'url';

export type BrandingDestination =
  | 'App móvil'
  | 'SaaS'
  | 'Landing'
  | 'Carta de ventas'
  | 'Portada de libro o reporte'
  | 'Redes';

export type ConfidenceLevel = 'alta' | 'media' | 'baja';
export type ExtractionOrigin = 'extraido' | 'aproximado';

export type ColorRole =
  | 'fondo'
  | 'superficie'
  | 'texto'
  | 'texto_secundario'
  | 'borde'
  | 'primario'
  | 'secundario'
  | 'acento'
  | 'exito'
  | 'error'
  | 'aviso'
  | 'info'
  | 'otro';

export interface ExtractedColor {
  nombre: string;
  hex: string;
  original: string | null;
  rol: ColorRole;
  uso: string;
  origen: ExtractionOrigin;
  confianza: ConfidenceLevel;
  hex_oscuro: string | null;
}

export interface ExtractedTypography {
  uso: string;
  fuente: string | null;
  peso: string | null;
  tamano_px: number | null;
  interlineado: string | null;
  letter_spacing: string | null;
  origen: ExtractionOrigin;
  confianza: ConfidenceLevel;
  alternativas: string[];
}

export interface ExtractedSpacing {
  unidad_base_px: number | null;
  escala_px: number[];
  contenedor_max_px: number | null;
  rejilla: string | null;
  breakpoints_px: number[];
  densidad: 'aireada' | 'equilibrada' | 'compacta' | null;
}

export interface ExtractedRadius {
  nombre: string;
  valor_px: number;
  uso: string;
}

export interface ExtractedBorder {
  nombre: string;
  valor_px: number;
  color_hex: string | null;
  uso: string;
}

export interface ExtractedShadow {
  nombre: string;
  valor: string;
  uso: string;
}

export interface ExtractedButton {
  variante: string;
  fondo: string | null;
  texto: string | null;
  borde: string | null;
  radio_px: number | null;
  relleno: string | null;
  hover: string | null;
}

export interface BrandingExtractionJSON {
  fuente: {
    tipo: BrandingSourceType;
    analizado: string;
    confianza_general: ConfidenceLevel;
    limitaciones: string[];
  };
  colores: ExtractedColor[];
  proporcion_uso: string | null;
  tipografias: ExtractedTypography[];
  espaciados: ExtractedSpacing;
  radios_px: ExtractedRadius[];
  bordes_px: ExtractedBorder[];
  sombras: ExtractedShadow[];
  componentes: {
    botones: ExtractedButton[];
    campos: string | null;
    tarjetas: string | null;
    navegacion: string | null;
    tablas_listas: string | null;
    badges: string | null;
    iconos: string | null;
    imagenes: string | null;
  };
  tono: {
    adjetivos: string[];
    emocion: string | null;
    publico: string | null;
    microcopy: string | null;
  };
  composicion: string | null;
  especifico_del_formato: string[];
}

export interface HtmlCountEntry {
  valor: string;
  conteo: number;
}

export interface HtmlColorEntry {
  hex: string;
  conteo: number;
  originales: string[];
  notas?: string[];
}

export interface HtmlCssVarEntry {
  nombre: string;
  claro: string;
  oscuro: string | null;
}

export interface HtmlTechnicalDigest {
  archivo: string;
  analizado: string;
  titulo: string;
  variables_css: HtmlCssVarEntry[];
  colores_hex_por_uso: HtmlColorEntry[];
  font_family: HtmlCountEntry[];
  border_radius: HtmlCountEntry[];
  box_shadow: HtmlCountEntry[];
  font_size: HtmlCountEntry[];
  font_weight: HtmlCountEntry[];
  letter_spacing: HtmlCountEntry[];
  max_width: HtmlCountEntry[];
  breakpoints: HtmlCountEntry[];
  clases_utilitarias: HtmlCountEntry[];
  textos_de_interfaz: string[];
}

export interface DominantColor {
  hex: string;
  percent: number;
}

export interface WcagContrastPair {
  label: string;
  fgHex: string;
  bgHex: string;
  ratio: number;
  passNormalAA: boolean;
  passLargeAA: boolean;
  mode: 'claro' | 'oscuro';
}

export interface SavedBrandingExtraction {
  id: string;
  createdAt: string;
  updatedAt: string;
  projectName: string;
  sourceType: BrandingSourceType;
  sourceName: string;
  sourceNotes: string;
  digest?: HtmlTechnicalDigest | null;
  extraction: BrandingExtractionJSON | null;
  contrasts: WcagContrastPair[];
  markdowns: Record<string, string>;
  status: 'ok' | 'error' | 'parcial';
  error?: string;
  requestedProviderId?: ProviderId;
  usedProviderId?: ProviderId;
  requestedModelId?: string;
  usedModelId?: string;
  fallbackTriggered?: boolean;
  fallbackReason?: string;
  originalFile?: {
    name: string;
    mimeType: string;
    sizeBytes: number;
    dataBase64: string;
  } | null;
}

export interface BrandingPreferences {
  lastDestinations: BrandingDestination[];
  lastViewMode: 'texto' | 'renderizado';
  saveOriginalFile: boolean;
}
