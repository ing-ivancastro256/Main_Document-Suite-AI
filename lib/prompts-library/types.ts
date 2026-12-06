export type GuionYtPromptSlug =
  | 'script-formatter-2'
  | 'script-refiner-2-1'
  | 'script-persuader-2-2';

export type MultifuentePromptSlug =
  | 'multifuente-source-analyzer'
  | 'multifuente-master-index'
  | 'multifuente-chapter-writer'
  | 'multifuente-editorial-polisher'
  | 'multifuente-cover-prompt';

export type SearchPromptSlug = 'search-query-architect';

export type ReingenieriaPromptSlug = 'reingenieria-master';

export type BuiltInPromptSlug =
  | GuionYtPromptSlug
  | MultifuentePromptSlug
  | SearchPromptSlug
  | ReingenieriaPromptSlug
  | 'branding-extractor'
  | 'doc-analysis-prompt'
  | 'doc-section-summary-prompt'
  | 'doc-translation-prompt';

export const ALL_BUILT_IN_PROMPT_SLUGS: BuiltInPromptSlug[] = [
  'script-formatter-2',
  'script-refiner-2-1',
  'script-persuader-2-2',
  'branding-extractor',
  'doc-analysis-prompt',
  'doc-section-summary-prompt',
  'doc-translation-prompt',
  'multifuente-source-analyzer',
  'multifuente-master-index',
  'multifuente-chapter-writer',
  'multifuente-editorial-polisher',
  'multifuente-cover-prompt',
  'search-query-architect',
  'reingenieria-master',
];

export type AIFunctionId =
  | 'branding-extractor'
  | 'guion-yt-formatter'
  | 'guion-yt-refiner'
  | 'guion-yt-persuader'
  | 'doc-analysis'
  | 'doc-translation'
  | 'doc-section-summary'
  | 'multifuente-source-analyzer'
  | 'multifuente-master-index'
  | 'multifuente-chapter-writer'
  | 'multifuente-editorial-polisher'
  | 'multifuente-cover-prompt'
  | 'search-query-architect'
  | 'reingenieria-master'
  | 'reingenieria-sales-letter'
  | 'reingenieria-landing'
  | 'reingenieria-email'
  | 'reingenieria-ad'
  | 'reingenieria-vsl';

export interface AIFunctionPromptBinding {
  promptId: string;
  versionSelection: 'latest' | number;
  updatedAt: string;
}

export interface PromptVersionSnapshot {
  versionNumber: number;
  versionLabel: string;
  content: string;
  note?: string;
  savedAt: string;
}

export interface PromptLibraryRecord {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  origin: string;
  content: string;
  versionNumber: number;
  versionLabel: string;
  versions: PromptVersionSnapshot[];
  isBuiltIn: boolean;
  defaultFileKey?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePromptInput {
  name: string;
  description: string;
  category: string;
  origin: string;
  content: string;
  versionLabel?: string;
}

export interface UpdatePromptInput {
  name?: string;
  description?: string;
  category?: string;
  origin?: string;
  content?: string;
  versionLabel?: string;
  versionNote?: string;
}
