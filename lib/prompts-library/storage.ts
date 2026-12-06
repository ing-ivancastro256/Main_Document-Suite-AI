import type {
  BuiltInPromptSlug,
  CreatePromptInput,
  PromptLibraryRecord,
  UpdatePromptInput,
} from '@/lib/prompts-library/types';
import { generateId, parseJsonResponseSafely } from '@/lib/utils';

const DB_NAME = 'docsuite_prompt_library';
const DB_VERSION = 1;
const STORE_NAME = 'prompts';
const SEED_FLAG_KEY = 'docsuite_prompt_library_seeded_v20';
const LEGACY_BRANDING_BUILTIN_IDS = new Set([
  'prompt-branding-step1-extraction',
  'prompt-branding-step2-generation',
  'prompt-branding-usage-template',
  'prompt-doc-section-summary',
]);

interface FactoryPromptResponse {
  prompts?: Array<{
    id: string;
    slug: BuiltInPromptSlug;
    name: string;
    description: string;
    category: string;
    origin: string;
    versionLabel: string;
    defaultFileKey: string;
    content: string;
  }>;
  error?: string;
}

let dbPromise: Promise<IDBDatabase> | null = null;
let seedPromise: Promise<void> | null = null;

function openPromptDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB no disponible en este entorno.'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('slug', 'slug', { unique: false });
        store.createIndex('category', 'category', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('No se pudo abrir la biblioteca de prompts.'));
    };
  });

  return dbPromise;
}

async function getAllRawPrompts(): Promise<PromptLibraryRecord[]> {
  const db = await openPromptDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as PromptLibraryRecord[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error('No se pudieron leer los prompts.'));
  });
}

async function putPromptRaw(record: PromptLibraryRecord): Promise<void> {
  const db = await openPromptDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('No se pudo guardar el prompt en IndexedDB.'));
  });
}

async function fetchFactoryDefaults() {
  const res = await fetch('/api/prompts-library/defaults', { cache: 'no-store' });
  const payload = await parseJsonResponseSafely<FactoryPromptResponse>(res);
  if (!res.ok || !payload.prompts) {
    throw new Error(payload.error || 'No se pudieron cargar los prompts originales.');
  }
  return payload.prompts;
}

function slugifyPromptName(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || `prompt-${Date.now()}`
  );
}

export async function ensurePromptLibrarySeeded(forceRestoreMissing = false): Promise<void> {
  if (typeof window === 'undefined') return;
  if (seedPromise && !forceRestoreMissing) return seedPromise;

  const task = (async () => {
    const existing = await getAllRawPrompts();
    const alreadySeededV3 = window.localStorage.getItem(SEED_FLAG_KEY) === '1';

    if (!forceRestoreMissing && alreadySeededV3 && existing.length > 0) {
      return;
    }

    if (!alreadySeededV3) {
      for (const oldId of LEGACY_BRANDING_BUILTIN_IDS) {
        if (existing.some((p) => p.id === oldId)) {
          await deletePrompt(oldId);
        }
      }
    }

    const refreshedExisting = !alreadySeededV3 ? await getAllRawPrompts() : existing;

    if (!alreadySeededV3) {
      for (const rec of refreshedExisting) {
        if (rec.category === 'Reingeniería') {
          await putPromptRaw({
            ...rec,
            category: 'Reingeniería persuasiva',
            name:
              rec.slug === 'reingenieria-master' &&
              rec.name === 'Reingeniería — Prompt Maestro Adaptable'
                ? 'Reingeniería persuasiva — Prompt Maestro Adaptable'
                : rec.name,
            origin:
              rec.slug === 'reingenieria-master' &&
              rec.origin === 'Módulo Reingeniería · lib/prompts/reingenieria-prompts.ts'
                ? 'Módulo Reingeniería persuasiva · lib/prompts/reingenieria-prompts.ts'
                : rec.origin,
            updatedAt: new Date().toISOString(),
          });
        }
      }
    }

    const postMigrationExisting = !alreadySeededV3
      ? await getAllRawPrompts()
      : refreshedExisting;
    const factoryPrompts = await fetchFactoryDefaults();
    const existingById = new Map(postMigrationExisting.map((p) => [p.id, p]));
    const existingBySlug = new Map(postMigrationExisting.map((p) => [p.slug, p]));
    const now = new Date().toISOString();

    for (const def of factoryPrompts) {
      const existingMatch = existingById.get(def.id) ?? existingBySlug.get(def.slug);
      if (existingMatch) {
        // Refresh unedited factory v1 doc prompts when factory templates are upgraded
        if (
          existingMatch.isBuiltIn &&
          existingMatch.versionNumber === 1 &&
          (def.slug === 'doc-translation-prompt' ||
            def.slug === 'doc-analysis-prompt' ||
            def.slug === 'multifuente-cover-prompt') &&
          existingMatch.content !== def.content
        ) {
          await putPromptRaw({
            ...existingMatch,
            name: def.name,
            description: def.description,
            content: def.content,
            versionLabel: def.versionLabel,
            versions: [
              {
                versionNumber: 1,
                versionLabel: def.versionLabel,
                content: def.content,
                note: 'Actualizado desde la plantilla oficial del módulo',
                savedAt: now,
              },
            ],
            updatedAt: now,
          });
        }
        continue;
      }
      const record: PromptLibraryRecord = {
        id: def.id,
        slug: def.slug,
        name: def.name,
        description: def.description,
        category: def.category,
        origin: def.origin,
        content: def.content,
        versionNumber: 1,
        versionLabel: def.versionLabel,
        versions: [
          {
            versionNumber: 1,
            versionLabel: def.versionLabel,
            content: def.content,
            note: 'Versión inicial cargada desde el módulo correspondiente',
            savedAt: now,
          },
        ],
        isBuiltIn: true,
        defaultFileKey: def.defaultFileKey,
        createdAt: now,
        updatedAt: now,
      };
      await putPromptRaw(record);
    }

    window.localStorage.setItem(SEED_FLAG_KEY, '1');
  })();

  if (!forceRestoreMissing) {
    seedPromise = task.finally(() => {
      seedPromise = null;
    });
    return seedPromise;
  }

  return task;
}

export async function listPrompts(): Promise<PromptLibraryRecord[]> {
  await ensurePromptLibrarySeeded();
  const rows = await getAllRawPrompts();
  return [...rows].sort((a, b) => {
    if (a.isBuiltIn !== b.isBuiltIn) return a.isBuiltIn ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

export async function getPromptById(id: string): Promise<PromptLibraryRecord | undefined> {
  await ensurePromptLibrarySeeded();
  const rows = await getAllRawPrompts();
  return rows.find((r) => r.id === id);
}

export async function getPromptBySlug(slug: BuiltInPromptSlug | string): Promise<PromptLibraryRecord | undefined> {
  await ensurePromptLibrarySeeded();
  const rows = await getAllRawPrompts();
  const exact = rows.find((r) => r.slug === slug);
  if (exact) return exact;

  // Resilient fallback if a built-in prompt was deleted and the module needs it
  try {
    const defaults = await fetchFactoryDefaults();
    const match = defaults.find((d) => d.slug === slug);
    if (!match) return undefined;
    const now = new Date().toISOString();
    const restored: PromptLibraryRecord = {
      id: match.id,
      slug: match.slug,
      name: match.name,
      description: match.description,
      category: match.category,
      origin: match.origin,
      content: match.content,
      versionNumber: 1,
      versionLabel: match.versionLabel,
      versions: [
        {
          versionNumber: 1,
          versionLabel: match.versionLabel,
          content: match.content,
          note: 'Recargado automáticamente desde archivo base',
          savedAt: now,
        },
      ],
      isBuiltIn: true,
      defaultFileKey: match.defaultFileKey,
      createdAt: now,
      updatedAt: now,
    };
    await putPromptRaw(restored);
    return restored;
  } catch {
    return undefined;
  }
}

export async function createPrompt(input: CreatePromptInput): Promise<PromptLibraryRecord> {
  const now = new Date().toISOString();
  const versionLabel = input.versionLabel?.trim() || '1.0';
  const record: PromptLibraryRecord = {
    id: generateId(),
    slug: `${slugifyPromptName(input.name)}-${Math.random().toString(36).slice(2, 6)}`,
    name: input.name.trim(),
    description: input.description.trim(),
    category: input.category.trim() || 'Personalizado',
    origin: input.origin.trim() || 'Creado manualmente en Biblioteca',
    content: input.content.trim(),
    versionNumber: 1,
    versionLabel,
    versions: [
      {
        versionNumber: 1,
        versionLabel,
        content: input.content.trim(),
        note: 'Creación inicial',
        savedAt: now,
      },
    ],
    isBuiltIn: false,
    createdAt: now,
    updatedAt: now,
  };
  await putPromptRaw(record);
  return record;
}

export async function updatePrompt(
  id: string,
  patch: UpdatePromptInput
): Promise<PromptLibraryRecord> {
  const existing = await getPromptById(id);
  if (!existing) {
    throw new Error('No se encontró el prompt solicitado.');
  }

  const now = new Date().toISOString();
  const nextContent =
    patch.content !== undefined ? patch.content.trim() : existing.content;
  const contentChanged = nextContent !== existing.content;

  let nextVersionNumber = existing.versionNumber;
  let nextVersionLabel = patch.versionLabel?.trim() || existing.versionLabel;
  let nextVersions = [...existing.versions];

  if (contentChanged) {
    nextVersionNumber = existing.versionNumber + 1;
    if (!patch.versionLabel?.trim()) {
      nextVersionLabel = `v${nextVersionNumber}`;
    }
    nextVersions = [
      {
        versionNumber: nextVersionNumber,
        versionLabel: nextVersionLabel,
        content: nextContent,
        note: patch.versionNote?.trim() || 'Edición manual',
        savedAt: now,
      },
      ...nextVersions,
    ].slice(0, 40);
  }

  const updated: PromptLibraryRecord = {
    ...existing,
    name: patch.name !== undefined ? patch.name.trim() : existing.name,
    description:
      patch.description !== undefined ? patch.description.trim() : existing.description,
    category: patch.category !== undefined ? patch.category.trim() : existing.category,
    origin: patch.origin !== undefined ? patch.origin.trim() : existing.origin,
    content: nextContent,
    versionNumber: nextVersionNumber,
    versionLabel: nextVersionLabel,
    versions: nextVersions,
    updatedAt: now,
  };

  await putPromptRaw(updated);
  return updated;
}

export async function duplicatePrompt(id: string): Promise<PromptLibraryRecord> {
  const source = await getPromptById(id);
  if (!source) {
    throw new Error('No se encontró el prompt a duplicar.');
  }
  const now = new Date().toISOString();
  const copyName = `${source.name} (Copia)`;
  const record: PromptLibraryRecord = {
    id: generateId(),
    slug: `${slugifyPromptName(source.slug)}-copia-${Math.random().toString(36).slice(2, 6)}`,
    name: copyName,
    description: source.description,
    category: source.category,
    origin: `Duplicado de: ${source.name}`,
    content: source.content,
    versionNumber: 1,
    versionLabel: '1.0',
    versions: [
      {
        versionNumber: 1,
        versionLabel: '1.0',
        content: source.content,
        note: `Duplicado desde ${source.name} (${source.versionLabel})`,
        savedAt: now,
      },
    ],
    isBuiltIn: false,
    createdAt: now,
    updatedAt: now,
  };
  await putPromptRaw(record);
  return record;
}

export async function restorePromptVersion(
  id: string,
  versionNumber: number
): Promise<PromptLibraryRecord> {
  const existing = await getPromptById(id);
  if (!existing) {
    throw new Error('No se encontró el prompt solicitado.');
  }
  const target = existing.versions.find((v) => v.versionNumber === versionNumber);
  if (!target) {
    throw new Error('No se encontró la versión seleccionada.');
  }
  return updatePrompt(id, {
    content: target.content,
    versionNote: `Restaurado desde versión ${target.versionLabel} (#${target.versionNumber})`,
  });
}

export async function restoreBuiltInPromptFromFactory(
  id: string
): Promise<PromptLibraryRecord> {
  const existing = await getPromptById(id);
  if (!existing) {
    throw new Error('No se encontró el prompt solicitado.');
  }
  const defaults = await fetchFactoryDefaults();
  const match = defaults.find(
    (d) => d.id === existing.id || d.slug === existing.slug
  );
  if (!match) {
    throw new Error('Este prompt no tiene una versión original de fábrica.');
  }
  return updatePrompt(id, {
    content: match.content,
    versionLabel: match.versionLabel,
    versionNote: 'Restaurado al texto original del archivo base',
  });
}

export async function deletePrompt(id: string): Promise<void> {
  const db = await openPromptDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('No se pudo eliminar el prompt.'));
  });
}
