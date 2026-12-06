import type { DocumentPage, ProviderId } from '@/lib/types/domain';

export type MultifuenteTabId = 'fuentes' | 'indice' | 'redaccion' | 'exportar';

export type MultifuenteEditorialStyle =
  | 'Respuesta directa y persuasivo'
  | 'Didáctico y paso a paso'
  | 'Ejecutivo y estratégico'
  | 'Narrativo y práctico';

export interface MultifuenteSourceTocItem {
  level: 1 | 2 | 3;
  title: string;
  summary?: string;
}

export interface MultifuenteSourceAnalysis {
  detectedTitle: string;
  authorOrOrigin: string;
  detectedLanguage: string;
  mainTopic: string;
  executiveSummary: string;
  methodology: string;
  idealAudience: string;
  keyTakeaways: string[];
  internalToc: MultifuenteSourceTocItem[];
  analyzedAt: string;
  modelId: string;
  tokensUsed: number;
}

export interface MultifuenteSource {
  id: string;
  code: string; // F1, F2, F3...
  order: number;
  title: string;
  fileName: string;
  fileType: string;
  originKind: 'upload' | 'guion-yt' | 'biblioteca';
  originId?: string;
  pageCount: number;
  wordCount: number;
  charCount: number;
  cleanedPages: DocumentPage[];
  fullText: string;
  analysis?: MultifuenteSourceAnalysis;
  analyzing?: boolean;
  analysisError?: string;
}

export interface MultifuenteIndexNode {
  id: string;
  order: number;
  level: 1 | 2 | 3;
  title: string;
  editorialGoal: string;
  sourceCodes: string[]; // ['F1', 'F2']
}

export interface MultifuenteImagePrompt {
  id: string;
  markerNumber: number; // 1, 2, 3...
  anchorHeading: string;
  visualConcept: string;
  imagePrompt: string;
}

export type MultifuenteChapterStatus =
  | 'pending'
  | 'drafting'
  | 'drafted'
  | 'polished'
  | 'needs_update'
  | 'error';

export interface MultifuenteChapterDraft {
  chapterNodeId: string;
  order: number;
  title: string;
  editorialGoal: string;
  sourceCodes: string[];
  syncSignature: string;
  status: MultifuenteChapterStatus;
  allowAiEnrichment: boolean;
  markdownBody: string;
  polishedMarkdownBody: string;
  polishNotes: string;
  imagePrompts: MultifuenteImagePrompt[];
  wordCount: number;
  charCount: number;
  tokensUsed: number;
  errorMessage?: string;
  updatedAt?: string;
}

export interface MultifuenteCoverPromptResult {
  primaryPrompt: string;
  alternativePrompt: string;
  paletteSuggestion: string;
  typographyLayoutNote: string;
  generatedAt: string;
  modelId: string;
}

export interface MultifuenteProject {
  id: string;
  title: string;
  subtitle: string;
  topic: string;
  targetAudience: string;
  targetPages: string;
  editorialStyle: MultifuenteEditorialStyle;
  targetLanguage: string;
  editorialAngle: string;
  providerId?: ProviderId;
  modelId?: string;
  indexBuildMode: 'auto_from_sources' | 'user_outline';
  userOutlineDraft: string;
  userOutlineFileName?: string;
  indexApproved: boolean;
  indexApprovedAt?: string;
  globalAllowAiEnrichment: boolean;
  sources: MultifuenteSource[];
  indexNodes: MultifuenteIndexNode[];
  chapters: MultifuenteChapterDraft[];
  coverPrompt?: MultifuenteCoverPromptResult;
  createdAt: string;
  updatedAt: string;
}
