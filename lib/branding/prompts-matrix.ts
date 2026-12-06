import type { BrandingDestination } from '@/lib/branding/types';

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
