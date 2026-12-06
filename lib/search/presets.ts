import {
  createDefaultSearchConfig,
  type SearchPresetRecord,
} from '@/lib/search/types';

export function buildStarterSearchPresets(): SearchPresetRecord[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'starter-lead-magnets-pdf',
      name: 'Lead Magnets y Guías PDF recientes',
      description:
        'Encuentra reportes, ebooks y checklists gratuitos en PDF publicados en los últimos 6 meses.',
      vertical: 'docs',
      isStarter: true,
      createdAt: now,
      updatedAt: now,
      config: createDefaultSearchConfig({
        vertical: 'docs',
        query: 'marketing digital embudos',
        filetypeFilter: 'pdf',
        timeRange: 'm6',
        docs: {
          format: 'pdf',
          intent: 'lead_magnet',
        },
      }),
    },
    {
      id: 'starter-images-cc-hd',
      name: 'Imágenes HD libres de derechos',
      description:
        'Fotos grandes con licencia Creative Commons y formato panorámico listas para portadas o artículos.',
      vertical: 'images',
      isStarter: true,
      createdAt: now,
      updatedAt: now,
      config: createDefaultSearchConfig({
        vertical: 'images',
        query: 'minimalist workspace desk',
        excludeWords: 'watermark vector logo',
        images: {
          size: 'l',
          customWidth: '',
          customHeight: '',
          format: 'any',
          imageType: 'photo',
          rights: 'cl',
          aspect: 'w',
          color: 'any',
        },
      }),
    },
    {
      id: 'starter-copywriting-swipe',
      name: 'Swipe Files, Cartas de Venta y Funnels',
      description:
        'Rastrea landing pages, VSLs y ejemplos reales de copywriting persuasivo por nicho.',
      vertical: 'copywriting',
      isStarter: true,
      createdAt: now,
      updatedAt: now,
      config: createDefaultSearchConfig({
        vertical: 'copywriting',
        query: 'fitness coaching program',
        copywriting: {
          goal: 'sales_letter',
          includeSwipeKeyword: true,
        },
      }),
    },
    {
      id: 'starter-communities-pain',
      name: 'Dolores reales en Reddit (Voice of Customer)',
      description:
        'Detecta frustraciones, objeciones y preguntas sin resolver de clientes reales en Reddit.',
      vertical: 'communities',
      isStarter: true,
      createdAt: now,
      updatedAt: now,
      config: createDefaultSearchConfig({
        vertical: 'communities',
        query: 'email marketing',
        timeRange: 'y',
        communities: {
          platform: 'reddit',
          painTrigger: 'pain_en',
        },
      }),
    },
    {
      id: 'starter-saas-alternatives',
      name: 'Alternativas SaaS en directorios y comparativas',
      description:
        'Descubre herramientas SaaS competidoras en G2, Capterra, Product Hunt y AlternativeTo.',
      vertical: 'saas',
      isStarter: true,
      createdAt: now,
      updatedAt: now,
      config: createDefaultSearchConfig({
        vertical: 'saas',
        query: 'newsletter automation',
        saas: {
          industry: 'marketing',
          intent: 'directories',
        },
      }),
    },
    {
      id: 'starter-academic-stats',
      name: 'Estadísticas y Estudios verificados (2024–2026)',
      description:
        'Busca reportes oficiales e investigaciones en sitios .edu, .gov y .org en PDF.',
      vertical: 'academic',
      isStarter: true,
      createdAt: now,
      updatedAt: now,
      config: createDefaultSearchConfig({
        vertical: 'academic',
        query: 'remote work productivity',
        academic: {
          target: 'web_edu',
          yearFrom: '2024',
          yearTo: '2026',
          onlyStatsOrStudies: true,
          preferPdf: true,
        },
      }),
    },
  ];
}
