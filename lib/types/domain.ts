export type FileFormat = 'pdf' | 'txt' | 'md' | 'docx' | 'epub';

export type DocumentStatus =
  | 'uploaded'
  | 'analyzed'
  | 'translating'
  | 'completed'
  | 'error';

export type SectionType =
  | 'portada'
  | 'copyright'
  | 'descargo'
  | 'indice'
  | 'capitulo'
  | 'anexo'
  | 'otro';

export type ProviderId =
  | 'gemini'
  | 'anthropic'
  | 'deepseek'
  | 'openai'
  | 'imagen';

export type ProviderKind = 'text' | 'image';

export interface AIModelRate {
  id: string;
  label: string;
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
  notes?: string;
  enabled?: boolean;
}

export interface AIProviderConfig {
  id: ProviderId;
  name: string;
  kind: ProviderKind;
  enabled: boolean;
  apiKey: string;
  defaultModelId: string;
  models: AIModelRate[];
  lastTestedAt?: string;
  lastTestOk?: boolean;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  category?: string;
  tags?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Glossary {
  id: string;
  name: string;
  description: string;
  sourceLanguage: string;
  targetLanguage: string;
  projectId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface GlossaryTerm {
  id: string;
  glossaryId: string;
  sourceTerm: string;
  targetTerm: string;
  notes?: string;
  createdAt: string;
}

export interface PageTextSpan {
  text: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
}

export interface DocumentPage {
  pageNumber: number;
  text: string;
  styles?: PageTextSpan[];
  imageCount?: number;
}

export interface DocumentRecord {
  id: string;
  projectId?: string;
  title: string;
  fileName: string;
  fileType: FileFormat;
  sizeBytes: number;
  pageCount: number;
  pages: DocumentPage[];
  coverDataUrl?: string;
  sourceLanguage?: string;
  targetLanguage?: string;
  status: DocumentStatus;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentSection {
  id: string;
  documentId: string;
  order: number;
  title: string;
  translatedTitle?: string;
  sourceHeading?: string;
  startPage: number;
  endPage: number;
  level: 1 | 2 | 3 | 4;
  type: SectionType;
  summary?: string;
  selectedForTranslation: boolean;
  isTranslated: boolean;
  skipTranslation?: boolean;
  exportOrder?: number;
  wordCount: number;
  splitGroupId?: string;
  splitOriginalStartPage?: number;
  splitOriginalEndPage?: number;
  paragraphStart?: number;
  paragraphEnd?: number;
}

export interface DocumentAnalysis {
  id: string;
  documentId: string;
  title: string;
  titleEs?: string;
  subtitleEs?: string;
  author?: string;
  detectedLanguage: string;
  documentType: string;
  mainTopic: string;
  bookSummary?: string;
  idealClient?: string;
  problemSolved?: string;
  readerPromise?: string;
  methodology?: string;
  tableOfContentsText?: string;
  tocSource?: 'original' | 'generado';
  draftSections?: DocumentSection[];
  analyzedAt: string;
  providerId: ProviderId;
  modelId: string;
  requestedModelId?: string;
  fallbackTriggered?: boolean;
  fallbackReason?: string;
  tokensUsed: number;
  costUsd: number;
}

export type TranslationJobStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'completed'
  | 'error'
  | 'budget_stopped';

export interface TranslationJob {
  id: string;
  documentId: string;
  targetLanguage: string;
  providerId: ProviderId;
  modelId: string;
  requestedModelId?: string;
  fallbackTriggered?: boolean;
  fallbackReason?: string;
  glossaryId?: string;
  maxCostUsd?: number;
  status: TranslationJobStatus;
  totalBlocks: number;
  completedBlocks: number;
  totalTokensIn: number;
  totalTokensOut: number;
  actualCostUsd: number;
  estimatedCostUsd: number;
  startedAt: string;
  updatedAt: string;
  completedAt?: string;
  lastError?: string;
}

export interface InconsistentGlossaryTerm {
  source: string;
  expected: string;
}

export interface TranslationBlock {
  id: string;
  jobId: string;
  documentId: string;
  sectionId: string;
  blockIndex: number;
  sourceParagraphs: string[];
  translatedParagraphs: string[];
  status: 'pending' | 'completed' | 'error';
  warning?: boolean;
  inconsistentTerms?: InconsistentGlossaryTerm[];
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  updatedAt: string;
}

export interface TranslationVersionParagraph {
  source: string;
  translated: string;
}

export interface TranslationVersion {
  id: string;
  documentId: string;
  sectionId: string;
  sectionTitle: string;
  versionNumber: number;
  targetLanguage: string;
  providerId: ProviderId;
  modelId: string;
  requestedModelId?: string;
  fallbackTriggered?: boolean;
  fallbackReason?: string;
  glossaryId?: string;
  paragraphs: TranslationVersionParagraph[];
  costUsd: number;
  createdAt: string;
  note?: string;
}

export type ActivityAction =
  | 'upload'
  | 'analyze'
  | 'translate'
  | 'export'
  | 'glossary'
  | 'project'
  | 'utility'
  | 'backup'
  | 'config'
  | 'prompt';

export interface ActivityLog {
  id: string;
  action: ActivityAction;
  entityType: string;
  entityId?: string;
  title: string;
  detail?: string;
  costUsd?: number;
  createdAt: string;
}

export type UtilityOperation = 'convert' | 'merge' | 'split' | 'copy' | 'compact';

export interface UtilityResult {
  id: string;
  operation: UtilityOperation;
  sourceFileNames: string[];
  outputFileName: string;
  outputMimeType: string;
  detail: string;
  createdAt: string;
}

export interface UIPreferences {
  theme: 'light' | 'dark';
  sidebarCollapsed: boolean;
  defaultTargetLanguage: string;
  defaultMaxCostUsd: number;
  lastBackupAt?: string;
}

export interface ErrorLogEntry {
  id: string;
  code: string;
  module: string;
  action: string;
  summary: string;
  detail: string;
  requestedModelId?: string;
  usedModelId?: string;
  httpStatus?: number;
  createdAt: string;
}

export interface BackupFile {
  schemaVersion: number;
  exportedAt: string;
  preferences: UIPreferences;
  data: {
    projects: Project[];
    glossaries: Glossary[];
    glossaryTerms: GlossaryTerm[];
    documents: DocumentRecord[];
    sections: DocumentSection[];
    analyses: DocumentAnalysis[];
    translationJobs: TranslationJob[];
    translationBlocks: TranslationBlock[];
    translationVersions: TranslationVersion[];
    aiProviders: AIProviderConfig[];
    activityLogs: ActivityLog[];
    utilityResults: UtilityResult[];
    errorLogs?: ErrorLogEntry[];
  };
}
