'use client';

import * as React from 'react';
import { ChevronDown, ChevronUp, Info, RotateCcw } from 'lucide-react';
import type {
  AcademicTargetOption,
  CommunityPainOption,
  CommunityPlatformOption,
  CopywritingGoalOption,
  DocFormatOption,
  DocIntentOption,
  ImageAspectOption,
  ImageColorOption,
  ImageFormatOption,
  ImageRightsOption,
  ImageSizeOption,
  ImageTypeOption,
  SaasIndustryOption,
  SaasIntentOption,
  SearchCountryOption,
  SearchLanguageOption,
  SearchQueryConfig,
  SearchTimeRange,
  VideoDurationOption,
  VideoPlatformOption,
} from '@/lib/search/types';
import { cn } from '@/lib/utils';

interface SearchVerticalFiltersProps {
  config: SearchQueryConfig;
  onChange: (updater: (prev: SearchQueryConfig) => SearchQueryConfig) => void;
  operatorsOpen: boolean;
  onToggleOperators: () => void;
  onResetFilters: () => void;
}

const WHITE_INPUT_CLS =
  'w-full h-10 px-3 rounded-[6px] bg-white border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-colors';

const WHITE_SELECT_CLS =
  'w-full h-10 px-3 rounded-[6px] bg-white border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-colors cursor-pointer';

const WHITE_LABEL_CLS = 'block text-xs font-medium text-slate-700 mb-1';

const TIME_OPTIONS: Array<{ value: SearchTimeRange; label: string }> = [
  { value: 'any', label: 'Cualquier fecha' },
  { value: 'h', label: 'Última hora' },
  { value: 'd', label: 'Últimas 24 horas' },
  { value: 'w', label: 'Última semana' },
  { value: 'm', label: 'Último mes (1m)' },
  { value: 'm3', label: 'Últimos 3 meses' },
  { value: 'm6', label: 'Últimos 6 meses' },
  { value: 'y', label: 'Último año (1a)' },
  { value: 'y2', label: 'Últimos 2 años' },
  { value: 'custom', label: 'Rango exacto (Desde – Hasta)' },
];

const DIMENSION_PRESETS: Array<{ label: string; w: string; h: string }> = [
  { label: 'Full HD (1920×1080)', w: '1920', h: '1080' },
  { label: 'Portada Blog / OG (1200×630)', w: '1200', h: '630' },
  { label: 'Cuadrado Social (1080×1080)', w: '1080', h: '1080' },
  { label: 'Vertical Reel / Portada (1080×1920)', w: '1080', h: '1920' },
];

export function SearchVerticalFilters({
  config,
  onChange,
  operatorsOpen,
  onToggleOperators,
  onResetFilters,
}: SearchVerticalFiltersProps) {
  const updateField = <K extends keyof SearchQueryConfig>(
    key: K,
    value: SearchQueryConfig[K]
  ) => {
    onChange((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <div className="space-y-5">
      {/* Contextual Vertical Controls */}
      <div className="rounded-[8px] border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4">
        {config.vertical === 'web' && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Opciones de búsqueda web
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Ajusta temporalidad, idioma, país o activa el modo de enlaces limpios sin resúmenes automáticos.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={config.cleanWebOnly}
                onChange={(e) => updateField('cleanWebOnly', e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              Solo enlaces web clásicos (sin resumen IA)
            </label>
          </div>
        )}

        {config.vertical === 'images' && (
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Filtros de Google Imágenes
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Configura tamaño, dimensiones exactas, formato de archivo, tipo visual, derechos de autor y transparencia.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <div>
                <label htmlFor="img-size" className={WHITE_LABEL_CLS}>
                  Tamaño / Resolución
                </label>
                <select
                  id="img-size"
                  value={config.images.size}
                  onChange={(e) =>
                    updateField('images', {
                      ...config.images,
                      size: e.target.value as ImageSizeOption,
                    })
                  }
                  className={WHITE_SELECT_CLS}
                >
                  <option value="any">Cualquier tamaño</option>
                  <option value="l">Grande (alta resolución)</option>
                  <option value="m">Mediano</option>
                  <option value="i">Icono / Pequeño</option>
                  <option value="exact">Dimensiones exactas (px)</option>
                </select>
              </div>

              <div>
                <label htmlFor="img-format" className={WHITE_LABEL_CLS}>
                  Formato de archivo
                </label>
                <select
                  id="img-format"
                  value={config.images.format}
                  onChange={(e) =>
                    updateField('images', {
                      ...config.images,
                      format: e.target.value as ImageFormatOption,
                    })
                  }
                  className={WHITE_SELECT_CLS}
                >
                  <option value="any">Cualquier formato</option>
                  <option value="png">PNG (ideal transparencias)</option>
                  <option value="jpg">JPG / JPEG</option>
                  <option value="svg">SVG (vectorial)</option>
                  <option value="webp">WEBP</option>
                  <option value="gif">GIF</option>
                </select>
              </div>

              <div>
                <label htmlFor="img-rights" className={WHITE_LABEL_CLS}>
                  Derechos de autor / Licencia
                </label>
                <select
                  id="img-rights"
                  value={config.images.rights}
                  onChange={(e) =>
                    updateField('images', {
                      ...config.images,
                      rights: e.target.value as ImageRightsOption,
                    })
                  }
                  className={WHITE_SELECT_CLS}
                >
                  <option value="any">Cualquier licencia</option>
                  <option value="cl">Libre de derechos (Creative Commons)</option>
                  <option value="ol">Licencias comerciales y otras</option>
                </select>
              </div>

              <div>
                <label htmlFor="img-type" className={WHITE_LABEL_CLS}>
                  Tipo de imagen
                </label>
                <select
                  id="img-type"
                  value={config.images.imageType}
                  onChange={(e) =>
                    updateField('images', {
                      ...config.images,
                      imageType: e.target.value as ImageTypeOption,
                    })
                  }
                  className={WHITE_SELECT_CLS}
                >
                  <option value="any">Cualquier tipo</option>
                  <option value="photo">Fotografía real</option>
                  <option value="clipart">Ilustración / Clip art</option>
                  <option value="lineart">Dibujo lineal / Boceto</option>
                  <option value="animated">Animado / GIF</option>
                </select>
              </div>

              <div>
                <label htmlFor="img-aspect" className={WHITE_LABEL_CLS}>
                  Proporción / Orientación
                </label>
                <select
                  id="img-aspect"
                  value={config.images.aspect}
                  onChange={(e) =>
                    updateField('images', {
                      ...config.images,
                      aspect: e.target.value as ImageAspectOption,
                    })
                  }
                  className={WHITE_SELECT_CLS}
                >
                  <option value="any">Cualquier proporción</option>
                  <option value="w">Panorámica (16:9 / horizontal)</option>
                  <option value="s">Cuadrada (1:1)</option>
                  <option value="t">Vertical / Retrato</option>
                  <option value="xw">Ultra ancha (banners)</option>
                </select>
              </div>

              <div>
                <label htmlFor="img-color" className={WHITE_LABEL_CLS}>
                  Color o transparencia
                </label>
                <select
                  id="img-color"
                  value={config.images.color}
                  onChange={(e) =>
                    updateField('images', {
                      ...config.images,
                      color: e.target.value as ImageColorOption,
                    })
                  }
                  className={WHITE_SELECT_CLS}
                >
                  <option value="any">Cualquier color</option>
                  <option value="trans">Fondo transparente</option>
                  <option value="gray">Blanco y negro</option>
                  <option value="color">A todo color</option>
                </select>
              </div>
            </div>

            {config.images.size === 'exact' && (
              <div className="pt-2 border-t border-slate-200 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-md">
                  <div>
                    <label htmlFor="img-w" className={WHITE_LABEL_CLS}>
                      Ancho exacto (px)
                    </label>
                    <input
                      id="img-w"
                      type="number"
                      min={16}
                      placeholder="1920"
                      value={config.images.customWidth}
                      onChange={(e) =>
                        updateField('images', {
                          ...config.images,
                          customWidth: e.target.value,
                        })
                      }
                      className={cn(WHITE_INPUT_CLS, 'tabular-nums')}
                    />
                  </div>
                  <div>
                    <label htmlFor="img-h" className={WHITE_LABEL_CLS}>
                      Alto exacto (px)
                    </label>
                    <input
                      id="img-h"
                      type="number"
                      min={16}
                      placeholder="1080"
                      value={config.images.customHeight}
                      onChange={(e) =>
                        updateField('images', {
                          ...config.images,
                          customHeight: e.target.value,
                        })
                      }
                      className={cn(WHITE_INPUT_CLS, 'tabular-nums')}
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {DIMENSION_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() =>
                        updateField('images', {
                          ...config.images,
                          customWidth: preset.w,
                          customHeight: preset.h,
                        })
                      }
                      className="h-8 px-2.5 rounded-[6px] border border-slate-300 bg-white text-xs text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {config.vertical === 'videos' && (
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Filtros de Videos
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Enfoca la búsqueda por plataforma de video, duración y calidad.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 items-end">
              <div>
                <label htmlFor="vid-platform" className={WHITE_LABEL_CLS}>
                  Plataforma
                </label>
                <select
                  id="vid-platform"
                  value={config.videos.platform}
                  onChange={(e) =>
                    updateField('videos', {
                      ...config.videos,
                      platform: e.target.value as VideoPlatformOption,
                    })
                  }
                  className={WHITE_SELECT_CLS}
                >
                  <option value="any">Todas las plataformas</option>
                  <option value="youtube">YouTube</option>
                  <option value="vimeo">Vimeo</option>
                  <option value="tiktok">TikTok</option>
                  <option value="loom">Loom</option>
                </select>
              </div>
              <div>
                <label htmlFor="vid-duration" className={WHITE_LABEL_CLS}>
                  Duración
                </label>
                <select
                  id="vid-duration"
                  value={config.videos.duration}
                  onChange={(e) =>
                    updateField('videos', {
                      ...config.videos,
                      duration: e.target.value as VideoDurationOption,
                    })
                  }
                  className={WHITE_SELECT_CLS}
                >
                  <option value="any">Cualquier duración</option>
                  <option value="s">Corto (menos de 4 min)</option>
                  <option value="m">Medio (4 a 20 min)</option>
                  <option value="l">Largo (más de 20 min)</option>
                </select>
              </div>
              <label className="inline-flex items-center gap-2 h-10 text-xs font-medium text-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={config.videos.hdOnly}
                  onChange={(e) =>
                    updateField('videos', {
                      ...config.videos,
                      hdOnly: e.target.checked,
                    })
                  }
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                Solo alta definición (HD)
              </label>
            </div>
          </div>
        )}

        {config.vertical === 'docs' && (
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Buscador de Documentos (PDF, Word, Excel, PowerPoint)
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Aplica automáticamente <code className="font-mono text-slate-800">filetype:</code> para localizar lead magnets, reportes, plantillas o manuales descargables.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className={WHITE_LABEL_CLS}>Formato de archivo</label>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { value: 'pdf', label: 'PDF' },
                      { value: 'docx', label: 'Word (.docx)' },
                      { value: 'xlsx', label: 'Excel (.xlsx)' },
                      { value: 'pptx', label: 'PowerPoint (.pptx)' },
                      { value: 'csv', label: 'CSV' },
                      { value: 'epub', label: 'EPUB' },
                      { value: 'any', label: 'Todos' },
                    ] as Array<{ value: DocFormatOption; label: string }>
                  ).map((item) => {
                    const active = config.docs.format === item.value;
                    return (
                      <button
                        key={item.value}
                        type="button"
                        onClick={() =>
                          updateField('docs', {
                            ...config.docs,
                            format: item.value,
                          })
                        }
                        className={cn(
                          'h-9 px-3 rounded-[6px] border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                          active
                            ? 'bg-blue-600 border-blue-600 text-white'
                            : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                        )}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label htmlFor="doc-intent" className={WHITE_LABEL_CLS}>
                  Tipo de material buscado
                </label>
                <select
                  id="doc-intent"
                  value={config.docs.intent}
                  onChange={(e) =>
                    updateField('docs', {
                      ...config.docs,
                      intent: e.target.value as DocIntentOption,
                    })
                  }
                  className={WHITE_SELECT_CLS}
                >
                  <option value="any">Cualquier documento</option>
                  <option value="lead_magnet">Lead Magnets / Recursos gratuitos</option>
                  <option value="ebook">Ebooks y Manuales</option>
                  <option value="report">Reportes, Informes y Benchmarks</option>
                  <option value="template">Plantillas / Templates</option>
                  <option value="checklist">Checklists / Hojas de ruta</option>
                  <option value="whitepaper">Whitepapers</option>
                  <option value="case_study">Casos de estudio</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {config.vertical === 'saas' && (
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Buscador de Aplicaciones, SaaS y Herramientas por Industria
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Descubre software por nicho, páginas de precios, comparativas reales o alternativas en directorios especializados.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="saas-industry" className={WHITE_LABEL_CLS}>
                  Industria o categoría
                </label>
                <select
                  id="saas-industry"
                  value={config.saas.industry}
                  onChange={(e) =>
                    updateField('saas', {
                      ...config.saas,
                      industry: e.target.value as SaasIndustryOption,
                    })
                  }
                  className={WHITE_SELECT_CLS}
                >
                  <option value="any">Cualquier industria</option>
                  <option value="marketing">Marketing, CRM y Email</option>
                  <option value="copywriting">Copywriting y Contenido</option>
                  <option value="ai">Inteligencia Artificial</option>
                  <option value="ecommerce">E-commerce y Tiendas Online</option>
                  <option value="productivity">Productividad y Gestión</option>
                  <option value="finance">Finanzas, Facturación y Cobros</option>
                  <option value="education">Educación, Cursos y LMS</option>
                  <option value="design">Diseño, Mockups y Video</option>
                  <option value="nocode">No-Code y Automatización</option>
                </select>
              </div>
              <div>
                <label htmlFor="saas-intent" className={WHITE_LABEL_CLS}>
                  Objetivo de búsqueda SaaS
                </label>
                <select
                  id="saas-intent"
                  value={config.saas.intent}
                  onChange={(e) =>
                    updateField('saas', {
                      ...config.saas,
                      intent: e.target.value as SaasIntentOption,
                    })
                  }
                  className={WHITE_SELECT_CLS}
                >
                  <option value="any">Búsqueda general de apps</option>
                  <option value="directories">Directorios (G2, Capterra, Product Hunt, AlternativeTo)</option>
                  <option value="alternatives">Alternativas y competidores directos</option>
                  <option value="comparison">Comparativas frente a frente (vs)</option>
                  <option value="pricing">Páginas de precios y planes (/pricing)</option>
                  <option value="extensions">Extensiones Chrome y plugins</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {config.vertical === 'copywriting' && (
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Colección Copywriting, Swipe Files & Funnels
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Rastrea páginas de captura, cartas de venta, VSLs, secuencias de correo, hooks y biblioteca de anuncios de tu nicho.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-end">
              <div>
                <label htmlFor="copy-goal" className={WHITE_LABEL_CLS}>
                  Pieza o activo de marketing
                </label>
                <select
                  id="copy-goal"
                  value={config.copywriting.goal}
                  onChange={(e) =>
                    updateField('copywriting', {
                      ...config.copywriting,
                      goal: e.target.value as CopywritingGoalOption,
                    })
                  }
                  className={WHITE_SELECT_CLS}
                >
                  <option value="any">Cualquier pieza de copy/funnel</option>
                  <option value="landing">Landing pages / Páginas de captura</option>
                  <option value="sales_letter">Cartas de venta / Sales Pages</option>
                  <option value="vsl">VSL (Video Sales Letter) / Webinars</option>
                  <option value="emails">Secuencias de email y Newsletters</option>
                  <option value="hooks">Hooks, titulares y ángulos</option>
                  <option value="ads">Anuncios en Meta Ad Library</option>
                  <option value="case_study">Case studies y teardowns de funnels</option>
                  <option value="lead_magnet">Lead magnets y checklists</option>
                </select>
              </div>
              <label className="inline-flex items-center gap-2 h-10 text-xs font-medium text-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={config.copywriting.includeSwipeKeyword}
                  onChange={(e) =>
                    updateField('copywriting', {
                      ...config.copywriting,
                      includeSwipeKeyword: e.target.checked,
                    })
                  }
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                Priorizar &ldquo;swipe file&rdquo;, ejemplos y plantillas
              </label>
            </div>
          </div>
        )}

        {config.vertical === 'communities' && (
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Comunidades y Foros de Dolor (Investigación de Audiencia)
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Descubre qué pregunta, qué frustra y qué herramientas recomienda realmente tu público objetivo.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="comm-plat" className={WHITE_LABEL_CLS}>
                  Comunidad o red
                </label>
                <select
                  id="comm-plat"
                  value={config.communities.platform}
                  onChange={(e) =>
                    updateField('communities', {
                      ...config.communities,
                      platform: e.target.value as CommunityPlatformOption,
                    })
                  }
                  className={WHITE_SELECT_CLS}
                >
                  <option value="reddit">Reddit</option>
                  <option value="quora">Quora</option>
                  <option value="youtube">YouTube</option>
                  <option value="indiehackers">IndieHackers</option>
                  <option value="linkedin">LinkedIn (Publicaciones)</option>
                  <option value="twitter">X / Twitter</option>
                  <option value="any">Multi-comunidad (Reddit + Quora + IH)</option>
                </select>
              </div>
              <div>
                <label htmlFor="comm-pain" className={WHITE_LABEL_CLS}>
                  Disparador de dolor o intención
                </label>
                <select
                  id="comm-pain"
                  value={config.communities.painTrigger}
                  onChange={(e) =>
                    updateField('communities', {
                      ...config.communities,
                      painTrigger: e.target.value as CommunityPainOption,
                    })
                  }
                  className={WHITE_SELECT_CLS}
                >
                  <option value="any">Sin filtro de intención</option>
                  <option value="pain_es">Dolor en español (&ldquo;cómo puedo&rdquo;, &ldquo;problema con&rdquo;)</option>
                  <option value="pain_en">Dolor en inglés (&ldquo;how do I&rdquo;, &ldquo;frustrated with&rdquo;)</option>
                  <option value="recommendations">Peticiones de recomendación (&ldquo;mejor herramienta&rdquo;)</option>
                  <option value="alternatives">Cambio de proveedor (&ldquo;alternative to&rdquo;, &ldquo;dejé de usar&rdquo;)</option>
                  <option value="reviews">Reseñas honestas (&ldquo;worth it&rdquo;, &ldquo;vale la pena&rdquo;)</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {config.vertical === 'academic' && (
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Estudios, Estadísticas, Libros y Datos Académicos
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Ideal para respaldar ebooks, reportes o cartas de venta con cifras oficiales, libros y papers verificados.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label htmlFor="acad-target" className={WHITE_LABEL_CLS}>
                  Fuente o motor destino
                </label>
                <select
                  id="acad-target"
                  value={config.academic.target}
                  onChange={(e) =>
                    updateField('academic', {
                      ...config.academic,
                      target: e.target.value as AcademicTargetOption,
                    })
                  }
                  className={WHITE_SELECT_CLS}
                >
                  <option value="web_edu">Web institucional (.edu, .gov, .org)</option>
                  <option value="books">Google Books (libros)</option>
                  <option value="scholar">Google Scholar (papers científicos)</option>
                </select>
              </div>
              <div>
                <label htmlFor="acad-yfrom" className={WHITE_LABEL_CLS}>
                  Año desde (ej. 2023)
                </label>
                <input
                  id="acad-yfrom"
                  type="number"
                  min={1900}
                  max={2100}
                  placeholder="2023"
                  value={config.academic.yearFrom}
                  onChange={(e) =>
                    updateField('academic', {
                      ...config.academic,
                      yearFrom: e.target.value,
                    })
                  }
                  className={cn(WHITE_INPUT_CLS, 'tabular-nums')}
                />
              </div>
              <div>
                <label htmlFor="acad-yto" className={WHITE_LABEL_CLS}>
                  Año hasta (ej. 2026)
                </label>
                <input
                  id="acad-yto"
                  type="number"
                  min={1900}
                  max={2100}
                  placeholder="2026"
                  value={config.academic.yearTo}
                  onChange={(e) =>
                    updateField('academic', {
                      ...config.academic,
                      yearTo: e.target.value,
                    })
                  }
                  className={cn(WHITE_INPUT_CLS, 'tabular-nums')}
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-5 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={config.academic.onlyStatsOrStudies}
                  onChange={(e) =>
                    updateField('academic', {
                      ...config.academic,
                      onlyStatsOrStudies: e.target.checked,
                    })
                  }
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                Priorizar estudios, encuestas y estadísticas
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={config.academic.preferPdf}
                  onChange={(e) =>
                    updateField('academic', {
                      ...config.academic,
                      preferPdf: e.target.checked,
                    })
                  }
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                Solo archivos PDF descargables
              </label>
            </div>
          </div>
        )}

        {/* Shared Timeframe, Language & Country Row */}
        <div className="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div>
            <label htmlFor="search-time" className={WHITE_LABEL_CLS}>
              Antigüedad / Fecha
            </label>
            <select
              id="search-time"
              value={config.timeRange}
              onChange={(e) =>
                updateField('timeRange', e.target.value as SearchTimeRange)
              }
              className={WHITE_SELECT_CLS}
            >
              {TIME_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="search-lang" className={WHITE_LABEL_CLS}>
              Idioma de resultados
            </label>
            <select
              id="search-lang"
              value={config.language}
              onChange={(e) =>
                updateField('language', e.target.value as SearchLanguageOption)
              }
              className={WHITE_SELECT_CLS}
            >
              <option value="any">Cualquier idioma</option>
              <option value="es">Español</option>
              <option value="en">Inglés</option>
              <option value="pt">Portugués</option>
            </select>
          </div>

          <div>
            <label htmlFor="search-country" className={WHITE_LABEL_CLS}>
              País / Región prioritaria
            </label>
            <select
              id="search-country"
              value={config.country}
              onChange={(e) =>
                updateField('country', e.target.value as SearchCountryOption)
              }
              className={WHITE_SELECT_CLS}
            >
              <option value="any">Global (todos los países)</option>
              <option value="ES">España</option>
              <option value="MX">México</option>
              <option value="CO">Colombia</option>
              <option value="AR">Argentina</option>
              <option value="US">Estados Unidos</option>
            </select>
          </div>
        </div>

        {config.timeRange === 'custom' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 max-w-md pt-1">
            <div>
              <label htmlFor="date-from" className={WHITE_LABEL_CLS}>
                Fecha desde
              </label>
              <input
                id="date-from"
                type="date"
                value={config.dateFrom}
                onChange={(e) => updateField('dateFrom', e.target.value)}
                className={cn(WHITE_INPUT_CLS, 'tabular-nums')}
              />
            </div>
            <div>
              <label htmlFor="date-to" className={WHITE_LABEL_CLS}>
                Fecha hasta
              </label>
              <input
                id="date-to"
                type="date"
                value={config.dateTo}
                onChange={(e) => updateField('dateTo', e.target.value)}
                className={cn(WHITE_INPUT_CLS, 'tabular-nums')}
              />
            </div>
          </div>
        )}
      </div>

      {/* Collapsible Google Advanced Operators Panel */}
      <div className="rounded-[8px] border border-slate-200 bg-white">
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onToggleOperators}
            className="flex items-center gap-2 text-sm font-medium text-slate-800 hover:text-blue-700 cursor-pointer text-left"
          >
            {operatorsOpen ? (
              <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
            )}
            <span>
              Comandos y operadores avanzados de Google (site:, inurl:, filetype:, exacto, exclusiones)
            </span>
          </button>

          <button
            type="button"
            onClick={onResetFilters}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Limpiar filtros
          </button>
        </div>

        {operatorsOpen && (
          <div className="px-4 pb-5 pt-3 border-t border-slate-200 space-y-4">
            <div className="flex items-start gap-2 text-xs text-slate-600 bg-slate-50 rounded-[6px] p-3 border border-slate-200">
              <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <span>
                No necesitas memorizar ningún comando: llena solo los campos que quieras combinar y el buscador armará la sintaxis exacta de Google abajo.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label htmlFor="op-exact" className={WHITE_LABEL_CLS}>
                  Frase exacta (<code className="font-mono text-blue-700">&ldquo;...&rdquo;</code>)
                </label>
                <input
                  id="op-exact"
                  type="text"
                  placeholder="Ej. carta de ventas B2B"
                  value={config.exactPhrase}
                  onChange={(e) => updateField('exactPhrase', e.target.value)}
                  className={WHITE_INPUT_CLS}
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Exige estas palabras juntas y en el mismo orden.
                </p>
              </div>

              <div>
                <label htmlFor="op-or" className={WHITE_LABEL_CLS}>
                  Cualquiera de estas palabras (<code className="font-mono text-blue-700">OR</code>)
                </label>
                <input
                  id="op-or"
                  type="text"
                  placeholder="Ej. ebook plantilla guia"
                  value={config.anyWords}
                  onChange={(e) => updateField('anyWords', e.target.value)}
                  className={WHITE_INPUT_CLS}
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Basta con que aparezca una de estas palabras.
                </p>
              </div>

              <div>
                <label htmlFor="op-exclude" className={WHITE_LABEL_CLS}>
                  Excluir palabras (<code className="font-mono text-blue-700">-palabra</code>)
                </label>
                <input
                  id="op-exclude"
                  type="text"
                  placeholder="Ej. pinterest istock gratis"
                  value={config.excludeWords}
                  onChange={(e) => updateField('excludeWords', e.target.value)}
                  className={WHITE_INPUT_CLS}
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Quita resultados que mencionen estos términos o sitios.
                </p>
              </div>

              <div>
                <label htmlFor="op-site" className={WHITE_LABEL_CLS}>
                  Sitio web o dominio (<code className="font-mono text-blue-700">site:</code>)
                </label>
                <input
                  id="op-site"
                  type="text"
                  placeholder="Ej. hubspot.com, .edu"
                  value={config.siteFilter}
                  onChange={(e) => updateField('siteFilter', e.target.value)}
                  className={WHITE_INPUT_CLS}
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Busca dentro de una web específica o varios dominios separados por coma.
                </p>
              </div>

              <div>
                <label htmlFor="op-inurl" className={WHITE_LABEL_CLS}>
                  Palabra en la URL (<code className="font-mono text-blue-700">inurl:</code>)
                </label>
                <input
                  id="op-inurl"
                  type="text"
                  placeholder="Ej. pricing o recursos"
                  value={config.inurlFilter}
                  onChange={(e) => updateField('inurlFilter', e.target.value)}
                  className={WHITE_INPUT_CLS}
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Encuentra páginas cuya dirección web contenga este texto.
                </p>
              </div>

              <div>
                <label htmlFor="op-intitle" className={WHITE_LABEL_CLS}>
                  Palabra en el título (<code className="font-mono text-blue-700">intitle:</code>)
                </label>
                <input
                  id="op-intitle"
                  type="text"
                  placeholder="Ej. guia definitiva"
                  value={config.intitleFilter}
                  onChange={(e) => updateField('intitleFilter', e.target.value)}
                  className={WHITE_INPUT_CLS}
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Exige este término en el titular principal de la página.
                </p>
              </div>

              <div>
                <label htmlFor="op-intext" className={WHITE_LABEL_CLS}>
                  Palabra en el texto (<code className="font-mono text-blue-700">intext:</code>)
                </label>
                <input
                  id="op-intext"
                  type="text"
                  placeholder="Ej. caso de exito"
                  value={config.intextFilter}
                  onChange={(e) => updateField('intextFilter', e.target.value)}
                  className={WHITE_INPUT_CLS}
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Obliga a que aparezca dentro del cuerpo del contenido.
                </p>
              </div>

              <div>
                <label htmlFor="op-filetype" className={WHITE_LABEL_CLS}>
                  Extensión de archivo (<code className="font-mono text-blue-700">filetype:</code>)
                </label>
                <input
                  id="op-filetype"
                  type="text"
                  placeholder="Ej. pdf, xlsx, docx"
                  value={config.filetypeFilter}
                  onChange={(e) => updateField('filetypeFilter', e.target.value)}
                  className={WHITE_INPUT_CLS}
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Fuerza un tipo de archivo directo aunque estés en otra pestaña.
                </p>
              </div>

              <div>
                <label htmlFor="op-range" className={WHITE_LABEL_CLS}>
                  Rango numérico (<code className="font-mono text-blue-700">2024..2026</code>)
                </label>
                <input
                  id="op-range"
                  type="text"
                  placeholder="Ej. 2024..2026 o $20..$99"
                  value={config.numericRange}
                  onChange={(e) => updateField('numericRange', e.target.value)}
                  className={cn(WHITE_INPUT_CLS, 'tabular-nums')}
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Filtra páginas que mencionen cifras o años dentro del rango.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
