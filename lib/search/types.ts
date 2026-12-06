export type SearchVertical =
  | 'web'
  | 'images'
  | 'videos'
  | 'docs'
  | 'saas'
  | 'copywriting'
  | 'communities'
  | 'academic';

export type SearchTimeRange =
  | 'any'
  | 'h'
  | 'd'
  | 'w'
  | 'm'
  | 'm3'
  | 'm6'
  | 'y'
  | 'y2'
  | 'custom';

export type SearchLanguageOption = 'any' | 'es' | 'en' | 'pt';
export type SearchCountryOption = 'any' | 'ES' | 'MX' | 'CO' | 'AR' | 'US';

export type ImageSizeOption = 'any' | 'l' | 'm' | 'i' | 'exact';
export type ImageFormatOption = 'any' | 'png' | 'jpg' | 'svg' | 'webp' | 'gif';
export type ImageTypeOption = 'any' | 'photo' | 'clipart' | 'lineart' | 'animated';
export type ImageRightsOption = 'any' | 'cl' | 'ol';
export type ImageAspectOption = 'any' | 'w' | 's' | 't' | 'xw';
export type ImageColorOption = 'any' | 'trans' | 'gray' | 'color';

export interface SearchImageOptions {
  size: ImageSizeOption;
  customWidth: string;
  customHeight: string;
  format: ImageFormatOption;
  imageType: ImageTypeOption;
  rights: ImageRightsOption;
  aspect: ImageAspectOption;
  color: ImageColorOption;
}

export type VideoPlatformOption = 'any' | 'youtube' | 'vimeo' | 'tiktok' | 'loom';
export type VideoDurationOption = 'any' | 's' | 'm' | 'l';

export interface SearchVideoOptions {
  platform: VideoPlatformOption;
  duration: VideoDurationOption;
  hdOnly: boolean;
}

export type DocFormatOption =
  | 'any'
  | 'pdf'
  | 'docx'
  | 'xlsx'
  | 'pptx'
  | 'csv'
  | 'epub'
  | 'txt';

export type DocIntentOption =
  | 'any'
  | 'ebook'
  | 'lead_magnet'
  | 'report'
  | 'template'
  | 'checklist'
  | 'whitepaper'
  | 'case_study';

export interface SearchDocsOptions {
  format: DocFormatOption;
  intent: DocIntentOption;
}

export type SaasIndustryOption =
  | 'any'
  | 'marketing'
  | 'copywriting'
  | 'ai'
  | 'ecommerce'
  | 'productivity'
  | 'finance'
  | 'education'
  | 'design'
  | 'nocode';

export type SaasIntentOption =
  | 'any'
  | 'alternatives'
  | 'comparison'
  | 'pricing'
  | 'directories'
  | 'extensions';

export interface SearchSaasOptions {
  industry: SaasIndustryOption;
  intent: SaasIntentOption;
}

export type CopywritingGoalOption =
  | 'any'
  | 'landing'
  | 'vsl'
  | 'emails'
  | 'sales_letter'
  | 'hooks'
  | 'case_study'
  | 'ads'
  | 'lead_magnet';

export interface SearchCopywritingOptions {
  goal: CopywritingGoalOption;
  includeSwipeKeyword: boolean;
}

export type CommunityPlatformOption =
  | 'any'
  | 'reddit'
  | 'quora'
  | 'youtube'
  | 'indiehackers'
  | 'linkedin'
  | 'twitter';

export type CommunityPainOption =
  | 'any'
  | 'pain_en'
  | 'pain_es'
  | 'recommendations'
  | 'alternatives'
  | 'reviews';

export interface SearchCommunityOptions {
  platform: CommunityPlatformOption;
  painTrigger: CommunityPainOption;
}

export type AcademicTargetOption = 'web_edu' | 'books' | 'scholar';

export interface SearchAcademicOptions {
  target: AcademicTargetOption;
  yearFrom: string;
  yearTo: string;
  onlyStatsOrStudies: boolean;
  preferPdf: boolean;
}

export interface SearchQueryConfig {
  vertical: SearchVertical;
  query: string;
  exactPhrase: string;
  anyWords: string;
  excludeWords: string;
  numericRange: string;
  siteFilter: string;
  inurlFilter: string;
  intitleFilter: string;
  intextFilter: string;
  filetypeFilter: string;
  timeRange: SearchTimeRange;
  dateFrom: string;
  dateTo: string;
  language: SearchLanguageOption;
  country: SearchCountryOption;
  cleanWebOnly: boolean;
  images: SearchImageOptions;
  videos: SearchVideoOptions;
  docs: SearchDocsOptions;
  saas: SearchSaasOptions;
  copywriting: SearchCopywritingOptions;
  communities: SearchCommunityOptions;
  academic: SearchAcademicOptions;
}

export interface BuiltGoogleSearchOutput {
  builtQuery: string;
  targetUrl: string;
  tbsParam: string;
  modeLabel: string;
  summaryLabel: string;
  activeFiltersCount: number;
  hasSearchContent: boolean;
}

export interface SearchPresetRecord {
  id: string;
  name: string;
  description: string;
  vertical: SearchVertical;
  config: SearchQueryConfig;
  isStarter: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SearchHistoryRecord {
  id: string;
  summaryLabel: string;
  builtQuery: string;
  targetUrl: string;
  vertical: SearchVertical;
  config: SearchQueryConfig;
  executedAt: string;
}

export interface SearchAiSuggestion {
  suggestedVertical: SearchVertical;
  query: string;
  exactPhrase: string;
  anyWords: string;
  excludeWords: string;
  siteFilter: string;
  inurlFilter: string;
  intitleFilter: string;
  filetypeFilter: string;
  timeRange: SearchTimeRange;
  imageRights: ImageRightsOption;
  imageFormat: ImageFormatOption;
  englishAlternative: string;
  explanationEs: string;
}

export function createDefaultSearchConfig(
  overrides?: Partial<SearchQueryConfig>
): SearchQueryConfig {
  const base: SearchQueryConfig = {
    vertical: 'web',
    query: '',
    exactPhrase: '',
    anyWords: '',
    excludeWords: '',
    numericRange: '',
    siteFilter: '',
    inurlFilter: '',
    intitleFilter: '',
    intextFilter: '',
    filetypeFilter: '',
    timeRange: 'any',
    dateFrom: '',
    dateTo: '',
    language: 'any',
    country: 'any',
    cleanWebOnly: false,
    images: {
      size: 'any',
      customWidth: '',
      customHeight: '',
      format: 'any',
      imageType: 'any',
      rights: 'any',
      aspect: 'any',
      color: 'any',
    },
    videos: {
      platform: 'any',
      duration: 'any',
      hdOnly: false,
    },
    docs: {
      format: 'pdf',
      intent: 'any',
    },
    saas: {
      industry: 'any',
      intent: 'any',
    },
    copywriting: {
      goal: 'any',
      includeSwipeKeyword: false,
    },
    communities: {
      platform: 'reddit',
      painTrigger: 'any',
    },
    academic: {
      target: 'web_edu',
      yearFrom: '',
      yearTo: '',
      onlyStatsOrStudies: true,
      preferPdf: false,
    },
  };

  if (!overrides) return base;
  return {
    ...base,
    ...overrides,
    images: { ...base.images, ...(overrides.images ?? {}) },
    videos: { ...base.videos, ...(overrides.videos ?? {}) },
    docs: { ...base.docs, ...(overrides.docs ?? {}) },
    saas: { ...base.saas, ...(overrides.saas ?? {}) },
    copywriting: { ...base.copywriting, ...(overrides.copywriting ?? {}) },
    communities: { ...base.communities, ...(overrides.communities ?? {}) },
    academic: { ...base.academic, ...(overrides.academic ?? {}) },
  };
}
