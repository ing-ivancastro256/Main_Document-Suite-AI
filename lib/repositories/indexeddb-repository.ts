import type { DataRepository } from '@/lib/repositories/data-repository';
import { loadUIPreferences, saveUIPreferences } from '@/lib/repositories/preferences';
import type {
  AIModelRate,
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

const DB_NAME = 'document_suite_ai_db';
const DB_VERSION = 3;
const GEMINI_LITE_MIGRATION_KEY = 'docsuite_gemini_lite_default_v1';

const STORES = {
  projects: 'projects',
  glossaries: 'glossaries',
  glossaryTerms: 'glossaryTerms',
  documents: 'documents',
  sections: 'sections',
  analyses: 'analyses',
  translationJobs: 'translationJobs',
  translationBlocks: 'translationBlocks',
  translationVersions: 'translationVersions',
  aiProviders: 'aiProviders',
  activityLogs: 'activityLogs',
  utilityResults: 'utilityResults',
  errorLogs: 'errorLogs',
} as const;

type StoreName = (typeof STORES)[keyof typeof STORES];

export const DEFAULT_AI_PROVIDERS: AIProviderConfig[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    kind: 'text',
    enabled: false,
    apiKey: '',
    defaultModelId: 'gemini-3.1-flash-lite',
    models: [
      {
        id: 'gemini-3.1-flash-lite',
        label: 'Gemini 3.1 Flash Lite (Por defecto / Más económico)',
        inputPerMillionUsd: 0.075,
        outputPerMillionUsd: 0.3,
        notes: 'Modelo por defecto: rápido, estable y de menor costo.',
      },
      {
        id: 'gemini-3.5-flash-lite',
        label: 'Gemini 3.5 Flash Lite',
        inputPerMillionUsd: 0.1,
        outputPerMillionUsd: 0.4,
        notes: 'Versión 3.5 Flash Lite rápida y ligera para análisis y traducción.',
      },
      {
        id: 'gemini-4-hydrogen',
        label: 'Gemini 4 Hydrogen (Rápido / Balanceado)',
        inputPerMillionUsd: 0.15,
        outputPerMillionUsd: 0.6,
        notes: 'Modelo equilibrado para análisis y traducción general.',
      },
      {
        id: 'gemini-4-neon',
        label: 'Gemini 4 Neon (Alta complejidad)',
        inputPerMillionUsd: 1.25,
        outputPerMillionUsd: 5.0,
        notes: 'Para textos técnicos complejos o literarios exigentes.',
      },
    ],
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    kind: 'text',
    enabled: false,
    apiKey: '',
    defaultModelId: 'claude-sonnet-4-5',
    models: [
      {
        id: 'claude-sonnet-4-5',
        label: 'Claude Sonnet 4.5',
        inputPerMillionUsd: 3.0,
        outputPerMillionUsd: 15.0,
      },
      {
        id: 'claude-haiku-4-5',
        label: 'Claude Haiku 4.5',
        inputPerMillionUsd: 0.8,
        outputPerMillionUsd: 4.0,
      },
    ],
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    kind: 'text',
    enabled: false,
    apiKey: '',
    defaultModelId: 'deepseek-chat',
    models: [
      {
        id: 'deepseek-chat',
        label: 'DeepSeek Chat',
        inputPerMillionUsd: 0.27,
        outputPerMillionUsd: 1.1,
      },
      {
        id: 'deepseek-reasoner',
        label: 'DeepSeek Reasoner',
        inputPerMillionUsd: 0.55,
        outputPerMillionUsd: 2.19,
      },
    ],
  },
  {
    id: 'openai',
    name: 'OpenAI',
    kind: 'text',
    enabled: false,
    apiKey: '',
    defaultModelId: 'gpt-4o-mini',
    models: [
      {
        id: 'gpt-4o-mini',
        label: 'GPT-4o Mini',
        inputPerMillionUsd: 0.15,
        outputPerMillionUsd: 0.6,
      },
      {
        id: 'gpt-4o',
        label: 'GPT-4o',
        inputPerMillionUsd: 2.5,
        outputPerMillionUsd: 10.0,
      },
    ],
  },
  {
    id: 'imagen',
    name: 'Google Imagen',
    kind: 'image',
    enabled: false,
    apiKey: '',
    defaultModelId: 'imagen-3.0-generate-002',
    models: [
      {
        id: 'imagen-3.0-generate-002',
        label: 'Imagen 3.0 (Configuración reservada)',
        inputPerMillionUsd: 0,
        outputPerMillionUsd: 0,
        notes: 'Solo configuración de llave; la generación de imágenes está fuera del MVP.',
      },
    ],
  },
];

let cachedDbPromise: Promise<IDBDatabase> | null = null;

function ensureAllObjectStores(db: IDBDatabase): void {
  (Object.values(STORES) as StoreName[]).forEach((storeName) => {
    if (!db.objectStoreNames.contains(storeName)) {
      db.createObjectStore(storeName, { keyPath: 'id' });
    }
  });
}

function openWithVersion(version?: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB no está disponible en este entorno.'));
      return;
    }

    const request =
      typeof version === 'number'
        ? window.indexedDB.open(DB_NAME, version)
        : window.indexedDB.open(DB_NAME);

    request.onupgradeneeded = () => {
      ensureAllObjectStores(request.result);
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        cachedDbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () =>
      reject(request.error ?? new Error('No se pudo abrir la base de datos local.'));
  });
}

function openDatabase(): Promise<IDBDatabase> {
  if (cachedDbPromise) {
    return cachedDbPromise;
  }

  cachedDbPromise = (async () => {
    let db = await openWithVersion(DB_VERSION).catch(async () => {
      // If browser already has a higher version than DB_VERSION, open current version without specifying
      return openWithVersion();
    });

    const missingStores = (Object.values(STORES) as StoreName[]).filter(
      (storeName) => !db.objectStoreNames.contains(storeName)
    );

    if (missingStores.length > 0) {
      const nextVersion = db.version + 1;
      db.close();
      db = await openWithVersion(nextVersion);
    }

    return db;
  })().catch((err) => {
    cachedDbPromise = null;
    throw err;
  });

  return cachedDbPromise;
}

const storeCache = new Map<StoreName, unknown[]>();

export function getCachedStore<T>(storeName: StoreName): T[] | null {
  const hit = storeCache.get(storeName);
  return hit ? ([...hit] as T[]) : null;
}

export function clearAllStoreCaches(): void {
  storeCache.clear();
}

async function getAllFromStore<T>(storeName: StoreName): Promise<T[]> {
  const cached = storeCache.get(storeName);
  if (cached) {
    return [...(cached as T[])];
  }
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => {
      const items = (req.result as T[]) ?? [];
      storeCache.set(storeName, items);
      resolve([...items]);
    };
    req.onerror = () => reject(req.error ?? new Error(`Error leyendo ${storeName}`));
  });
}

async function getByIdFromStore<T>(storeName: StoreName, id: string): Promise<T | null> {
  const cached = storeCache.get(storeName) as Array<{ id?: string }> | undefined;
  if (cached) {
    const hit = cached.find((item) => item?.id === id);
    if (hit) return hit as T;
  }
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.get(id);
    req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
    req.onerror = () => reject(req.error ?? new Error(`Error leyendo ${storeName}/${id}`));
  });
}

async function putInStore<T>(storeName: StoreName, item: T): Promise<void> {
  storeCache.delete(storeName);
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error(`Error guardando en ${storeName}`));
  });
}

async function putManyInStore<T>(storeName: StoreName, items: T[]): Promise<void> {
  if (items.length === 0) return;
  storeCache.delete(storeName);
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const item of items) {
      store.put(item);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error(`Error guardando lote en ${storeName}`));
  });
}

async function deleteFromStore(storeName: StoreName, id: string): Promise<void> {
  storeCache.delete(storeName);
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error(`Error eliminando de ${storeName}`));
  });
}

async function clearStore(storeName: StoreName): Promise<void> {
  storeCache.delete(storeName);
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error(`Error limpiando ${storeName}`));
  });
}

function normalizeProvidersList(list: AIProviderConfig[]): AIProviderConfig[] {
  const defaultsById = new Map(DEFAULT_AI_PROVIDERS.map((d) => [d.id, d]));
  const deprecatedGeminiPattern = /^gemini-(1\.5|2\.0|pro)/i;

  const byId = new Map<string, AIProviderConfig>();
  for (const raw of list) {
    const def = defaultsById.get(raw.id);
    const rawWithLegacy = raw as unknown as {
      defaultModel?: string;
      models?: Array<{
        id?: string;
        modelId?: string;
        label?: string;
        name?: string;
        inputPerMillionUsd?: number;
        outputPerMillionUsd?: number;
        inputPricePer1M?: number;
        outputPricePer1M?: number;
        notes?: string;
        enabled?: boolean;
      }>;
    };

    let models: AIModelRate[] = (
      Array.isArray(rawWithLegacy.models) ? rawWithLegacy.models : []
    )
      .map((m): AIModelRate => {
        const id = (m.id || m.modelId || '').trim();
        return {
          id,
          label: (m.label || m.name || id).trim(),
          inputPerMillionUsd:
            typeof m.inputPerMillionUsd === 'number'
              ? m.inputPerMillionUsd
              : Number(m.inputPricePer1M ?? 0),
          outputPerMillionUsd:
            typeof m.outputPerMillionUsd === 'number'
              ? m.outputPerMillionUsd
              : Number(m.outputPricePer1M ?? 0),
          notes: m.notes,
          enabled: typeof m.enabled === 'boolean' ? m.enabled : true,
        };
      })
      .filter((m) => m.id.length > 0);

    if (raw.id === 'gemini') {
      models = models.filter((m) => !deprecatedGeminiPattern.test(m.id));
      const lite31Default = def?.models.find((m) => m.id === 'gemini-3.1-flash-lite');
      const existingLite31 = models.find((m) => m.id === 'gemini-3.1-flash-lite');
      const lite35Default = def?.models.find((m) => m.id === 'gemini-3.5-flash-lite');
      const existingLite35 = models.find((m) => m.id === 'gemini-3.5-flash-lite');
      const others = models.filter(
        (m) => m.id !== 'gemini-3.1-flash-lite' && m.id !== 'gemini-3.5-flash-lite'
      );
      const nextModels: AIModelRate[] = [];
      if (existingLite31) nextModels.push(existingLite31);
      else if (lite31Default) nextModels.push(lite31Default);
      if (existingLite35) nextModels.push(existingLite35);
      else if (lite35Default) nextModels.push(lite35Default);
      models = [...nextModels, ...others];
    }

    if (models.length === 0 && def) {
      models = def.models;
    }

    const candidateDefault = (
      raw.defaultModelId ||
      rawWithLegacy.defaultModel ||
      ''
    ).trim();

    const resolvedDefaultModelId =
      models.find((m) => m.id === candidateDefault)?.id ??
      models[0]?.id ??
      def?.defaultModelId ??
      '';

    byId.set(raw.id, {
      ...raw,
      name: raw.name || def?.name || raw.id,
      kind: raw.kind || def?.kind || 'text',
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : Boolean(def?.enabled),
      apiKey: typeof raw.apiKey === 'string' ? raw.apiKey : '',
      defaultModelId: resolvedDefaultModelId,
      models,
    });
  }

  for (const def of DEFAULT_AI_PROVIDERS) {
    if (!byId.has(def.id)) {
      byId.set(def.id, def);
    }
  }

  const order = ['gemini', 'anthropic', 'deepseek', 'openai', 'imagen'];
  return Array.from(byId.values()).sort(
    (a, b) => order.indexOf(a.id) - order.indexOf(b.id)
  );
}

export class IndexedDBRepository implements DataRepository {
  private providersSeeded = false;

  private async ensureDefaultProviders(): Promise<void> {
    if (this.providersSeeded) return;
    const existing = await getAllFromStore<AIProviderConfig>(STORES.aiProviders);
    if (existing.length === 0) {
      await putManyInStore(STORES.aiProviders, DEFAULT_AI_PROVIDERS);
    } else if (typeof window !== 'undefined') {
      try {
        const migrated = window.localStorage.getItem(GEMINI_LITE_MIGRATION_KEY);
        if (!migrated) {
          const gemini = existing.find((p) => p.id === 'gemini');
          if (gemini) {
            const normalizedGemini = normalizeProvidersList([gemini]).find(
              (p) => p.id === 'gemini'
            );
            if (normalizedGemini) {
              await putInStore(STORES.aiProviders, {
                ...normalizedGemini,
                defaultModelId: 'gemini-3.1-flash-lite',
              });
            }
          }
          window.localStorage.setItem(GEMINI_LITE_MIGRATION_KEY, '1');
        }
      } catch {
        // ignore localStorage restrictions
      }
    }
    this.providersSeeded = true;
  }

  async listProjects(): Promise<Project[]> {
    const items = await getAllFromStore<Project>(STORES.projects);
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async saveProject(project: Project): Promise<void> {
    await putInStore(STORES.projects, project);
  }

  async deleteProject(id: string): Promise<void> {
    await deleteFromStore(STORES.projects, id);
    const docs = await this.listDocuments();
    for (const doc of docs) {
      if (doc.projectId === id) {
        await this.saveDocument({ ...doc, projectId: undefined, updatedAt: new Date().toISOString() });
      }
    }
    const glossaries = await this.listGlossaries();
    for (const g of glossaries) {
      if (g.projectId === id) {
        await this.saveGlossary({ ...g, projectId: undefined, updatedAt: new Date().toISOString() });
      }
    }
  }

  async listGlossaries(): Promise<Glossary[]> {
    const items = await getAllFromStore<Glossary>(STORES.glossaries);
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async saveGlossary(glossary: Glossary): Promise<void> {
    await putInStore(STORES.glossaries, glossary);
  }

  async deleteGlossary(id: string): Promise<void> {
    await deleteFromStore(STORES.glossaries, id);
    const terms = await this.listGlossaryTerms(id);
    for (const term of terms) {
      await deleteFromStore(STORES.glossaryTerms, term.id);
    }
  }

  async listGlossaryTerms(glossaryId?: string): Promise<GlossaryTerm[]> {
    const all = await getAllFromStore<GlossaryTerm>(STORES.glossaryTerms);
    const filtered = glossaryId ? all.filter((t) => t.glossaryId === glossaryId) : all;
    return filtered.sort((a, b) => a.sourceTerm.localeCompare(b.sourceTerm, 'es'));
  }

  async saveGlossaryTerm(term: GlossaryTerm): Promise<void> {
    await putInStore(STORES.glossaryTerms, term);
  }

  async deleteGlossaryTerm(id: string): Promise<void> {
    await deleteFromStore(STORES.glossaryTerms, id);
  }

  async listDocuments(): Promise<DocumentRecord[]> {
    const items = await getAllFromStore<DocumentRecord>(STORES.documents);
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getDocument(id: string): Promise<DocumentRecord | null> {
    return getByIdFromStore<DocumentRecord>(STORES.documents, id);
  }

  async saveDocument(doc: DocumentRecord): Promise<void> {
    await putInStore(STORES.documents, doc);
  }

  async deleteDocument(id: string): Promise<void> {
    await deleteFromStore(STORES.documents, id);
    await this.deleteSectionsByDocument(id);
    const analysis = await this.getAnalysisByDocument(id);
    if (analysis) {
      await deleteFromStore(STORES.analyses, analysis.id);
    }
    await this.deleteTranslationDataByDocument(id);
    const versions = await this.listVersions(id);
    for (const v of versions) {
      await deleteFromStore(STORES.translationVersions, v.id);
    }
  }

  async listSections(documentId: string): Promise<DocumentSection[]> {
    const all = await getAllFromStore<DocumentSection>(STORES.sections);
    return all
      .filter((s) => s.documentId === documentId)
      .sort((a, b) => a.order - b.order);
  }

  async saveSections(sections: DocumentSection[]): Promise<void> {
    await putManyInStore(STORES.sections, sections);
  }

  async updateSection(section: DocumentSection): Promise<void> {
    await putInStore(STORES.sections, section);
  }

  async deleteSectionsByDocument(documentId: string): Promise<void> {
    const sections = await this.listSections(documentId);
    for (const s of sections) {
      await deleteFromStore(STORES.sections, s.id);
    }
  }

  async getAnalysisByDocument(documentId: string): Promise<DocumentAnalysis | null> {
    const all = await getAllFromStore<DocumentAnalysis>(STORES.analyses);
    return all.find((a) => a.documentId === documentId) ?? null;
  }

  async listAnalyses(): Promise<DocumentAnalysis[]> {
    return getAllFromStore<DocumentAnalysis>(STORES.analyses);
  }

  async saveAnalysis(analysis: DocumentAnalysis): Promise<void> {
    await putInStore(STORES.analyses, analysis);
  }

  async listTranslationJobs(documentId?: string): Promise<TranslationJob[]> {
    const all = await getAllFromStore<TranslationJob>(STORES.translationJobs);
    const filtered = documentId ? all.filter((j) => j.documentId === documentId) : all;
    return filtered.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getTranslationJob(jobId: string): Promise<TranslationJob | null> {
    return getByIdFromStore<TranslationJob>(STORES.translationJobs, jobId);
  }

  async saveTranslationJob(job: TranslationJob): Promise<void> {
    await putInStore(STORES.translationJobs, job);
  }

  async listTranslationBlocks(jobId: string): Promise<TranslationBlock[]> {
    const all = await getAllFromStore<TranslationBlock>(STORES.translationBlocks);
    return all
      .filter((b) => b.jobId === jobId)
      .sort((a, b) => a.blockIndex - b.blockIndex);
  }

  async listTranslationBlocksByDocument(documentId: string): Promise<TranslationBlock[]> {
    const all = await getAllFromStore<TranslationBlock>(STORES.translationBlocks);
    return all
      .filter((b) => b.documentId === documentId)
      .sort((a, b) => a.blockIndex - b.blockIndex);
  }

  async saveTranslationBlocks(blocks: TranslationBlock[]): Promise<void> {
    await putManyInStore(STORES.translationBlocks, blocks);
  }

  async saveTranslationBlock(block: TranslationBlock): Promise<void> {
    await putInStore(STORES.translationBlocks, block);
  }

  async deleteTranslationDataByDocument(documentId: string): Promise<void> {
    const jobs = await this.listTranslationJobs(documentId);
    for (const j of jobs) {
      await deleteFromStore(STORES.translationJobs, j.id);
    }
    const blocks = await this.listTranslationBlocksByDocument(documentId);
    for (const b of blocks) {
      await deleteFromStore(STORES.translationBlocks, b.id);
    }
  }

  async listVersions(documentId?: string): Promise<TranslationVersion[]> {
    const all = await getAllFromStore<TranslationVersion>(STORES.translationVersions);
    const filtered = documentId ? all.filter((v) => v.documentId === documentId) : all;
    return filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async saveVersion(version: TranslationVersion): Promise<void> {
    await putInStore(STORES.translationVersions, version);
  }

  async deleteVersion(id: string): Promise<void> {
    await deleteFromStore(STORES.translationVersions, id);
  }

  async listProviders(): Promise<AIProviderConfig[]> {
    await this.ensureDefaultProviders();
    const list = await getAllFromStore<AIProviderConfig>(STORES.aiProviders);
    return normalizeProvidersList(list);
  }

  async saveProvider(provider: AIProviderConfig): Promise<void> {
    await putInStore(STORES.aiProviders, provider);
  }

  async saveAllProviders(providers: AIProviderConfig[]): Promise<void> {
    await putManyInStore(STORES.aiProviders, providers);
  }

  async listActivity(limit?: number): Promise<ActivityLog[]> {
    const all = await getAllFromStore<ActivityLog>(STORES.activityLogs);
    const sorted = all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return typeof limit === 'number' ? sorted.slice(0, limit) : sorted;
  }

  async addActivity(entry: ActivityLog): Promise<void> {
    await putInStore(STORES.activityLogs, entry);
  }

  async clearActivity(): Promise<void> {
    await clearStore(STORES.activityLogs);
  }

  async listUtilityResults(): Promise<UtilityResult[]> {
    const all = await getAllFromStore<UtilityResult>(STORES.utilityResults);
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async saveUtilityResult(result: UtilityResult): Promise<void> {
    await putInStore(STORES.utilityResults, result);
  }

  async listErrorLogs(limit?: number): Promise<ErrorLogEntry[]> {
    const all = await getAllFromStore<ErrorLogEntry>(STORES.errorLogs);
    const sorted = all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return typeof limit === 'number' ? sorted.slice(0, limit) : sorted;
  }

  async addErrorLog(entry: ErrorLogEntry): Promise<void> {
    await putInStore(STORES.errorLogs, entry);
  }

  async clearErrorLogs(): Promise<void> {
    await clearStore(STORES.errorLogs);
  }

  async exportFullBackup(): Promise<BackupFile> {
    await this.ensureDefaultProviders();
    const [
      projects,
      glossaries,
      glossaryTerms,
      documents,
      sections,
      analyses,
      translationJobs,
      translationBlocks,
      translationVersions,
      aiProviders,
      activityLogs,
      utilityResults,
      errorLogs,
    ] = await Promise.all([
      getAllFromStore<Project>(STORES.projects),
      getAllFromStore<Glossary>(STORES.glossaries),
      getAllFromStore<GlossaryTerm>(STORES.glossaryTerms),
      getAllFromStore<DocumentRecord>(STORES.documents),
      getAllFromStore<DocumentSection>(STORES.sections),
      getAllFromStore<DocumentAnalysis>(STORES.analyses),
      getAllFromStore<TranslationJob>(STORES.translationJobs),
      getAllFromStore<TranslationBlock>(STORES.translationBlocks),
      getAllFromStore<TranslationVersion>(STORES.translationVersions),
      getAllFromStore<AIProviderConfig>(STORES.aiProviders),
      getAllFromStore<ActivityLog>(STORES.activityLogs),
      getAllFromStore<UtilityResult>(STORES.utilityResults),
      getAllFromStore<ErrorLogEntry>(STORES.errorLogs),
    ]);

    const now = new Date().toISOString();
    const prefs = loadUIPreferences();
    const updatedPrefs = { ...prefs, lastBackupAt: now };
    saveUIPreferences(updatedPrefs);

    return {
      schemaVersion: 1,
      exportedAt: now,
      preferences: updatedPrefs,
      data: {
        projects,
        glossaries,
        glossaryTerms,
        documents,
        sections,
        analyses,
        translationJobs,
        translationBlocks,
        translationVersions,
        aiProviders,
        activityLogs,
        utilityResults,
        errorLogs,
      },
    };
  }

  async importFullBackup(backup: BackupFile, mode: 'replace' | 'merge'): Promise<void> {
    if (!backup || typeof backup !== 'object' || !backup.data) {
      throw new Error('El archivo de respaldo no tiene el formato esperado.');
    }

    if (mode === 'replace') {
      await Promise.all(
        (Object.values(STORES) as StoreName[]).map((storeName) => clearStore(storeName))
      );
    }

    const d = backup.data;
    await Promise.all([
      putManyInStore(STORES.projects, d.projects ?? []),
      putManyInStore(STORES.glossaries, d.glossaries ?? []),
      putManyInStore(STORES.glossaryTerms, d.glossaryTerms ?? []),
      putManyInStore(STORES.documents, d.documents ?? []),
      putManyInStore(STORES.sections, d.sections ?? []),
      putManyInStore(STORES.analyses, d.analyses ?? []),
      putManyInStore(STORES.translationJobs, d.translationJobs ?? []),
      putManyInStore(STORES.translationBlocks, d.translationBlocks ?? []),
      putManyInStore(STORES.translationVersions, d.translationVersions ?? []),
      putManyInStore(
        STORES.aiProviders,
        d.aiProviders && d.aiProviders.length > 0 ? d.aiProviders : DEFAULT_AI_PROVIDERS
      ),
      putManyInStore(STORES.activityLogs, d.activityLogs ?? []),
      putManyInStore(STORES.utilityResults, d.utilityResults ?? []),
      putManyInStore(STORES.errorLogs, d.errorLogs ?? []),
    ]);

    if (backup.preferences) {
      saveUIPreferences(backup.preferences);
    }
    this.providersSeeded = true;
  }

  async clearAllData(): Promise<void> {
    clearAllStoreCaches();
    await Promise.all(
      (Object.values(STORES) as StoreName[]).map((storeName) => clearStore(storeName))
    );
    await putManyInStore(STORES.aiProviders, DEFAULT_AI_PROVIDERS);
    this.providersSeeded = true;
  }

  async warmCache(): Promise<void> {
    await Promise.all([
      this.listProjects(),
      this.listDocuments(),
      this.listGlossaries(),
      this.listGlossaryTerms(),
      this.listProviders(),
      this.listTranslationJobs(),
      this.listVersions(),
      this.listActivity(),
      this.listUtilityResults(),
      this.listErrorLogs(),
    ]);
  }
}

export function getCachedSnapshot() {
  const sortByUpdated = <T extends { updatedAt: string }>(arr: T[] | null) =>
    arr ? [...arr].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : null;
  const sortByCreated = <T extends { createdAt: string }>(arr: T[] | null) =>
    arr ? [...arr].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : null;

  return {
    projects: sortByUpdated(getCachedStore<Project>(STORES.projects)),
    documents: sortByUpdated(getCachedStore<DocumentRecord>(STORES.documents)),
    glossaries: sortByUpdated(getCachedStore<Glossary>(STORES.glossaries)),
    glossaryTerms: getCachedStore<GlossaryTerm>(STORES.glossaryTerms),
    jobs: sortByUpdated(getCachedStore<TranslationJob>(STORES.translationJobs)),
    versions: sortByCreated(getCachedStore<TranslationVersion>(STORES.translationVersions)),
    activities: sortByCreated(getCachedStore<ActivityLog>(STORES.activityLogs)),
    utilityResults: sortByCreated(getCachedStore<UtilityResult>(STORES.utilityResults)),
    errorLogs: sortByCreated(getCachedStore<ErrorLogEntry>(STORES.errorLogs)),
    providers: (() => {
      const raw = getCachedStore<AIProviderConfig>(STORES.aiProviders);
      return raw ? normalizeProvidersList(raw) : null;
    })(),
  };
}
