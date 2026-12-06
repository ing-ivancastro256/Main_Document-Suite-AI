import type {
  BuiltGoogleSearchOutput,
  CopywritingGoalOption,
  DocIntentOption,
  SaasIndustryOption,
  SaasIntentOption,
  SearchQueryConfig,
  SearchTimeRange,
  SearchVertical,
} from '@/lib/search/types';

export const VERTICAL_LABELS: Record<SearchVertical, string> = {
  web: 'Todo (Web)',
  images: 'Imágenes',
  videos: 'Videos',
  docs: 'Documentos',
  saas: 'SaaS y Apps',
  copywriting: 'Copy & Funnels',
  communities: 'Comunidades',
  academic: 'Estudios y Libros',
};

function formatUsDate(date: Date): string {
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${mm}/${dd}/${yyyy}`;
}

function isoToUsDate(iso: string): string {
  const match = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '';
  return `${match[2]}/${match[3]}/${match[1]}`;
}

function buildTimeTbsPart(
  timeRange: SearchTimeRange,
  dateFrom: string,
  dateTo: string
): string {
  if (timeRange === 'any') return '';
  if (
    timeRange === 'h' ||
    timeRange === 'd' ||
    timeRange === 'w' ||
    timeRange === 'm' ||
    timeRange === 'y'
  ) {
    return `qdr:${timeRange}`;
  }

  const now = new Date();
  if (timeRange === 'm3' || timeRange === 'm6' || timeRange === 'y2') {
    const start = new Date(now);
    if (timeRange === 'm3') start.setMonth(start.getMonth() - 3);
    if (timeRange === 'm6') start.setMonth(start.getMonth() - 6);
    if (timeRange === 'y2') start.setFullYear(start.getFullYear() - 2);
    return `cdr:1,cd_min:${formatUsDate(start)},cd_max:${formatUsDate(now)}`;
  }

  if (timeRange === 'custom') {
    const min = isoToUsDate(dateFrom);
    const max = isoToUsDate(dateTo);
    if (min && max) return `cdr:1,cd_min:${min},cd_max:${max}`;
    if (min) return `cdr:1,cd_min:${min},cd_max:${formatUsDate(now)}`;
    if (max) return `cdr:1,cd_min:01/01/2000,cd_max:${max}`;
  }

  return '';
}

function normalizeSiteList(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map((item) => item.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, ''))
    .filter(Boolean);
}

function formatSiteClause(sites: string[]): string {
  if (sites.length === 0) return '';
  const unique = Array.from(new Set(sites));
  if (unique.length === 1) return `site:${unique[0]}`;
  return `(${unique.map((s) => `site:${s}`).join(' OR ')})`;
}

function formatOrWords(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return '';
  if (/\bOR\b/i.test(cleaned)) {
    const parts = cleaned
      .split(/\s+OR\s+/i)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length <= 1) return parts[0] ?? '';
    return `(${parts.join(' OR ')})`;
  }
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? '';
  return `(${parts.join(' OR ')})`;
}

function formatExcludeWords(raw: string): string[] {
  return raw
    .split(/[\s,]+/)
    .map((w) => w.trim().replace(/^-+/, ''))
    .filter(Boolean)
    .map((w) => `-${w}`);
}

function formatOperatorTerms(prefix: string, raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.includes(' ')) {
    const cleanInner = trimmed.replace(/^["']|["']$/g, '');
    return [`${prefix}:"${cleanInner}"`];
  }
  return [`${prefix}:${trimmed}`];
}

const DOC_INTENT_QUERIES: Record<DocIntentOption, string> = {
  any: '',
  ebook: '(ebook OR "guía completa" OR manual)',
  lead_magnet: '("lead magnet" OR "guía gratuita" OR "recurso gratuito")',
  report: '(reporte OR informe OR report OR benchmark)',
  template: '(plantilla OR template OR formato)',
  checklist: '(checklist OR "lista de verificación" OR cheatsheet)',
  whitepaper: '(whitepaper OR "white paper")',
  case_study: '("caso de estudio" OR "case study")',
};

const SAAS_INDUSTRY_TERMS: Record<SaasIndustryOption, string> = {
  any: '',
  marketing: '(marketing OR "growth" OR "email marketing" OR CRM)',
  copywriting: '(copywriting OR "content writing" OR AI writer)',
  ai: '("AI tool" OR "artificial intelligence" OR SaaS AI)',
  ecommerce: '(ecommerce OR Shopify OR WooCommerce OR "online store")',
  productivity: '(productivity OR workflow OR project management OR notion)',
  finance: '(fintech OR invoicing OR accounting OR SaaS billing)',
  education: '(LMS OR "online courses" OR cohort OR edtech)',
  design: '(design tool OR UI UX OR mockup OR video editor)',
  nocode: '("no-code" OR automation OR workflow OR API)',
};

const SAAS_INTENT_CLAUSES: Record<SaasIntentOption, { terms: string[]; sites: string[]; inurls: string[] }> = {
  any: { terms: [], sites: [], inurls: [] },
  alternatives: { terms: ['("alternative to" OR "alternativas a" OR competitors)'], sites: [], inurls: [] },
  comparison: { terms: ['(vs OR comparison OR comparativa)'], sites: [], inurls: [] },
  pricing: { terms: ['(pricing OR planes OR precios)'], sites: [], inurls: ['pricing'] },
  directories: {
    terms: [],
    sites: ['g2.com', 'capterra.com', 'producthunt.com', 'alternativeto.net'],
    inurls: [],
  },
  extensions: {
    terms: ['("chrome extension" OR plugin OR "app")'],
    sites: ['chromewebstore.google.com'],
    inurls: [],
  },
};

const COPYWRITING_GOAL_CLAUSES: Record<
  CopywritingGoalOption,
  { terms: string[]; sites: string[]; inurls: string[] }
> = {
  any: { terms: [], sites: [], inurls: [] },
  landing: { terms: ['("landing page" OR "página de captura" OR opt-in)'], sites: [], inurls: [] },
  vsl: { terms: ['("VSL" OR "video sales letter" OR webinar)'], sites: [], inurls: [] },
  emails: { terms: ['("email sequence" OR "welcome email" OR newsletter)'], sites: [], inurls: [] },
  sales_letter: { terms: ['("sales letter" OR "carta de ventas" OR "sales page")'], sites: [], inurls: [] },
  hooks: { terms: ['(hooks OR headlines OR titulares OR "angles")'], sites: [], inurls: [] },
  case_study: { terms: ['("case study" OR "teardown" OR breakdown)'], sites: [], inurls: [] },
  ads: {
    terms: ['("ad copy" OR creatives OR anuncios)'],
    sites: ['facebook.com/ads/library'],
    inurls: [],
  },
  lead_magnet: { terms: ['("lead magnet" OR "free guide" OR checklist)'], sites: [], inurls: [] },
};

const COMMUNITY_SITE_MAP: Record<string, string[]> = {
  any: ['reddit.com', 'quora.com', 'indiehackers.com'],
  reddit: ['reddit.com'],
  quora: ['quora.com'],
  youtube: ['youtube.com'],
  indiehackers: ['indiehackers.com'],
  linkedin: ['linkedin.com/posts'],
  twitter: ['x.com'],
};

const COMMUNITY_PAIN_TERMS: Record<string, string> = {
  any: '',
  pain_en: '("how do I" OR "frustrated with" OR "struggling with" OR "any advice")',
  pain_es: '("cómo puedo" OR "problema con" OR "no logro" OR "qué recomiendan")',
  recommendations: '("best tool for" OR "what do you use" OR "mejor herramienta")',
  alternatives: '("alternative to" OR "switched from" OR "dejé de usar")',
  reviews: '("honest review" OR "worth it" OR "vale la pena")',
};

const VIDEO_PLATFORM_SITES: Record<string, string[]> = {
  any: [],
  youtube: ['youtube.com'],
  vimeo: ['vimeo.com'],
  tiktok: ['tiktok.com'],
  loom: ['loom.com'],
};

export function buildGoogleSearchOutput(config: SearchQueryConfig): BuiltGoogleSearchOutput {
  const queryParts: string[] = [];
  const siteTargets: string[] = normalizeSiteList(config.siteFilter);
  const inurlTerms: string[] = [];
  let activeFiltersCount = 0;

  if (config.query.trim()) {
    queryParts.push(config.query.trim());
  }

  if (config.exactPhrase.trim()) {
    const clean = config.exactPhrase.trim().replace(/^["']|["']$/g, '');
    queryParts.push(`"${clean}"`);
    activeFiltersCount += 1;
  }

  if (config.anyWords.trim()) {
    const clause = formatOrWords(config.anyWords);
    if (clause) {
      queryParts.push(clause);
      activeFiltersCount += 1;
    }
  }

  if (config.excludeWords.trim()) {
    const excludes = formatExcludeWords(config.excludeWords);
    if (excludes.length > 0) {
      queryParts.push(...excludes);
      activeFiltersCount += 1;
    }
  }

  if (config.numericRange.trim()) {
    queryParts.push(config.numericRange.trim());
    activeFiltersCount += 1;
  }

  if (config.inurlFilter.trim()) {
    inurlTerms.push(...formatOperatorTerms('inurl', config.inurlFilter));
    activeFiltersCount += 1;
  }

  if (config.intitleFilter.trim()) {
    queryParts.push(...formatOperatorTerms('intitle', config.intitleFilter));
    activeFiltersCount += 1;
  }

  if (config.intextFilter.trim()) {
    queryParts.push(...formatOperatorTerms('intext', config.intextFilter));
    activeFiltersCount += 1;
  }

  let effectiveFiletype = config.filetypeFilter.trim().replace(/^\./, '').toLowerCase();

  // Vertical-specific query clauses
  if (config.vertical === 'videos') {
    const platSites = VIDEO_PLATFORM_SITES[config.videos.platform] ?? [];
    siteTargets.push(...platSites);
    if (config.videos.platform !== 'any') activeFiltersCount += 1;
    if (config.videos.duration !== 'any') activeFiltersCount += 1;
    if (config.videos.hdOnly) activeFiltersCount += 1;
  }

  if (config.vertical === 'docs') {
    if (!effectiveFiletype && config.docs.format !== 'any') {
      effectiveFiletype = config.docs.format;
    }
    if (config.docs.format !== 'any') activeFiltersCount += 1;
    const intentQ = DOC_INTENT_QUERIES[config.docs.intent];
    if (intentQ) {
      queryParts.push(intentQ);
      activeFiltersCount += 1;
    }
  }

  if (config.vertical === 'saas') {
    const industryQ = SAAS_INDUSTRY_TERMS[config.saas.industry];
    if (industryQ) {
      queryParts.push(industryQ);
      activeFiltersCount += 1;
    }
    const intentInfo = SAAS_INTENT_CLAUSES[config.saas.intent];
    if (config.saas.intent !== 'any') {
      queryParts.push(...intentInfo.terms);
      siteTargets.push(...intentInfo.sites);
      for (const u of intentInfo.inurls) {
        inurlTerms.push(`inurl:${u}`);
      }
      activeFiltersCount += 1;
    }
  }

  if (config.vertical === 'copywriting') {
    const goalInfo = COPYWRITING_GOAL_CLAUSES[config.copywriting.goal];
    if (config.copywriting.goal !== 'any') {
      queryParts.push(...goalInfo.terms);
      siteTargets.push(...goalInfo.sites);
      for (const u of goalInfo.inurls) {
        inurlTerms.push(`inurl:${u}`);
      }
      activeFiltersCount += 1;
    }
    if (config.copywriting.includeSwipeKeyword) {
      queryParts.push('("swipe file" OR ejemplos OR templates)');
      activeFiltersCount += 1;
    }
  }

  if (config.vertical === 'communities') {
    const commSites = COMMUNITY_SITE_MAP[config.communities.platform] ?? [];
    siteTargets.push(...commSites);
    if (config.communities.platform !== 'any') activeFiltersCount += 1;
    const painQ = COMMUNITY_PAIN_TERMS[config.communities.painTrigger];
    if (painQ) {
      queryParts.push(painQ);
      activeFiltersCount += 1;
    }
  }

  if (config.vertical === 'academic') {
    if (config.academic.target === 'web_edu') {
      siteTargets.push('.edu', '.gov', '.org');
    }
    if (config.academic.onlyStatsOrStudies) {
      queryParts.push('(study OR statistics OR survey OR estudio OR estadísticas)');
      activeFiltersCount += 1;
    }
    if (config.academic.preferPdf && !effectiveFiletype) {
      effectiveFiletype = 'pdf';
      activeFiltersCount += 1;
    }
    if (config.academic.target === 'web_edu') {
      const yf = config.academic.yearFrom.trim();
      const yt = config.academic.yearTo.trim();
      if (yf && yt) {
        queryParts.push(`${yf}..${yt}`);
        activeFiltersCount += 1;
      } else if (yf) {
        queryParts.push(`${yf}..${new Date().getFullYear()}`);
        activeFiltersCount += 1;
      }
    }
  }

  if (effectiveFiletype) {
    queryParts.push(`filetype:${effectiveFiletype}`);
    activeFiltersCount += 1;
  }

  if (inurlTerms.length > 0) {
    queryParts.push(...inurlTerms);
  }

  const siteClause = formatSiteClause(siteTargets);
  if (siteClause) {
    queryParts.push(siteClause);
    if (config.siteFilter.trim()) activeFiltersCount += 1;
  }

  const builtQuery = queryParts.join(' ').replace(/\s+/g, ' ').trim();

  // Build Google URL parameters
  const urlParams = new URLSearchParams();
  if (builtQuery) {
    urlParams.set('q', builtQuery);
  }

  const tbsParts: string[] = [];
  const timeTbs = buildTimeTbsPart(config.timeRange, config.dateFrom, config.dateTo);
  if (timeTbs) {
    tbsParts.push(timeTbs);
    activeFiltersCount += 1;
  }

  let baseUrl = 'https://www.google.com/search';

  if (config.vertical === 'images') {
    urlParams.set('tbm', 'isch');
    if (config.images.size === 'l' || config.images.size === 'm' || config.images.size === 'i') {
      tbsParts.push(`isz:${config.images.size}`);
      activeFiltersCount += 1;
    } else if (config.images.size === 'exact') {
      const w = Number(config.images.customWidth);
      const h = Number(config.images.customHeight);
      if (w > 0 && h > 0) {
        tbsParts.push(`isz:ex,iszw:${Math.round(w)},iszh:${Math.round(h)}`);
        activeFiltersCount += 1;
      }
    }
    if (config.images.format !== 'any') {
      tbsParts.push(`ift:${config.images.format}`);
      activeFiltersCount += 1;
    }
    if (config.images.imageType !== 'any') {
      const typeCode =
        config.images.imageType === 'lineart' ? 'lineart' : config.images.imageType;
      tbsParts.push(`itp:${typeCode}`);
      activeFiltersCount += 1;
    }
    if (config.images.rights !== 'any') {
      tbsParts.push(`sur:${config.images.rights}`);
      activeFiltersCount += 1;
    }
    if (config.images.aspect !== 'any') {
      tbsParts.push(`iar:${config.images.aspect}`);
      activeFiltersCount += 1;
    }
    if (config.images.color !== 'any') {
      tbsParts.push(`ic:${config.images.color}`);
      activeFiltersCount += 1;
    }
  } else if (config.vertical === 'videos') {
    urlParams.set('tbm', 'vid');
    if (config.videos.duration !== 'any') {
      tbsParts.push(`dur:${config.videos.duration}`);
    }
    if (config.videos.hdOnly) {
      tbsParts.push('hq:h');
    }
  } else if (config.vertical === 'academic' && config.academic.target === 'books') {
    urlParams.set('tbm', 'bks');
  } else if (config.vertical === 'academic' && config.academic.target === 'scholar') {
    baseUrl = 'https://scholar.google.com/scholar';
    if (config.academic.yearFrom.trim()) {
      urlParams.set('as_ylo', config.academic.yearFrom.trim());
    }
    if (config.academic.yearTo.trim()) {
      urlParams.set('as_yhi', config.academic.yearTo.trim());
    }
    if (config.language !== 'any') {
      urlParams.set('hl', config.language);
    }
  } else if (config.cleanWebOnly) {
    urlParams.set('udm', '14');
    activeFiltersCount += 1;
  }

  if (baseUrl.startsWith('https://www.google.com')) {
    if (tbsParts.length > 0) {
      urlParams.set('tbs', tbsParts.join(','));
    }
    if (config.language !== 'any') {
      urlParams.set('lr', `lang_${config.language}`);
      urlParams.set('hl', config.language);
      activeFiltersCount += 1;
    }
    if (config.country !== 'any') {
      urlParams.set('gl', config.country);
      activeFiltersCount += 1;
    }
  }

  const queryString = urlParams.toString();
  const targetUrl = queryString ? `${baseUrl}?${queryString}` : baseUrl;

  const modeLabel = VERTICAL_LABELS[config.vertical];
  const summaryLabel =
    config.query.trim() ||
    config.exactPhrase.trim() ||
    builtQuery ||
    `${modeLabel} sin texto`;

  return {
    builtQuery,
    targetUrl,
    tbsParam: tbsParts.join(','),
    modeLabel,
    summaryLabel: summaryLabel.slice(0, 120),
    activeFiltersCount,
    hasSearchContent: builtQuery.length > 0,
  };
}
