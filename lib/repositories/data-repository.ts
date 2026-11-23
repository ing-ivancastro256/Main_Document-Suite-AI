import type {
  AIProviderConfig,
  ActivityLog,
  BackupFile,
  DocumentAnalysis,
  DocumentRecord,
  DocumentSection,
  ErrorLogEntry,
  Glossary,
  GlossaryTerm,
  Project,
  TranslationBlock,
  TranslationJob,
  TranslationVersion,
  UtilityResult,
} from '@/lib/types/domain';

export interface DataRepository {
  // Projects
  listProjects(): Promise<Project[]>;
  saveProject(project: Project): Promise<void>;
  deleteProject(id: string): Promise<void>;

  // Glossaries & Terms
  listGlossaries(): Promise<Glossary[]>;
  saveGlossary(glossary: Glossary): Promise<void>;
  deleteGlossary(id: string): Promise<void>;
  listGlossaryTerms(glossaryId?: string): Promise<GlossaryTerm[]>;
  saveGlossaryTerm(term: GlossaryTerm): Promise<void>;
  deleteGlossaryTerm(id: string): Promise<void>;

  // Documents
  listDocuments(): Promise<DocumentRecord[]>;
  getDocument(id: string): Promise<DocumentRecord | null>;
  saveDocument(doc: DocumentRecord): Promise<void>;
  deleteDocument(id: string): Promise<void>;

  // Sections
  listSections(documentId: string): Promise<DocumentSection[]>;
  saveSections(sections: DocumentSection[]): Promise<void>;
  updateSection(section: DocumentSection): Promise<void>;
  deleteSectionsByDocument(documentId: string): Promise<void>;

  // Analysis
  getAnalysisByDocument(documentId: string): Promise<DocumentAnalysis | null>;
  listAnalyses(): Promise<DocumentAnalysis[]>;
  saveAnalysis(analysis: DocumentAnalysis): Promise<void>;

  // Translation Jobs & Blocks
  listTranslationJobs(documentId?: string): Promise<TranslationJob[]>;
  getTranslationJob(jobId: string): Promise<TranslationJob | null>;
  saveTranslationJob(job: TranslationJob): Promise<void>;
  listTranslationBlocks(jobId: string): Promise<TranslationBlock[]>;
  listTranslationBlocksByDocument(documentId: string): Promise<TranslationBlock[]>;
  saveTranslationBlocks(blocks: TranslationBlock[]): Promise<void>;
  saveTranslationBlock(block: TranslationBlock): Promise<void>;
  deleteTranslationDataByDocument(documentId: string): Promise<void>;

  // Versions
  listVersions(documentId?: string): Promise<TranslationVersion[]>;
  saveVersion(version: TranslationVersion): Promise<void>;
  deleteVersion(id: string): Promise<void>;

  // AI Providers
  listProviders(): Promise<AIProviderConfig[]>;
  saveProvider(provider: AIProviderConfig): Promise<void>;
  saveAllProviders(providers: AIProviderConfig[]): Promise<void>;

  // Activity
  listActivity(limit?: number): Promise<ActivityLog[]>;
  addActivity(entry: ActivityLog): Promise<void>;
  clearActivity(): Promise<void>;

  // Utilities
  listUtilityResults(): Promise<UtilityResult[]>;
  saveUtilityResult(result: UtilityResult): Promise<void>;

  // Error Logs
  listErrorLogs(limit?: number): Promise<ErrorLogEntry[]>;
  addErrorLog(entry: ErrorLogEntry): Promise<void>;
  clearErrorLogs(): Promise<void>;

  // Backup & Maintenance
  exportFullBackup(): Promise<BackupFile>;
  importFullBackup(backup: BackupFile, mode: 'replace' | 'merge'): Promise<void>;
  clearAllData(): Promise<void>;
}
