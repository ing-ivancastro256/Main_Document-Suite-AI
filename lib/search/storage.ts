import { buildStarterSearchPresets } from '@/lib/search/presets';
import type {
  SearchHistoryRecord,
  SearchPresetRecord,
  SearchQueryConfig,
} from '@/lib/search/types';
import { generateId } from '@/lib/utils';

const DB_NAME = 'docsuite_search_ai';
const DB_VERSION = 1;
const PRESETS_STORE = 'presets';
const HISTORY_STORE = 'history';
const SEED_FLAG_KEY = 'docsuite_search_ai_seeded_v1';

let dbPromise: Promise<IDBDatabase> | null = null;

function openSearchDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB no disponible en este navegador.'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PRESETS_STORE)) {
        db.createObjectStore(PRESETS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(HISTORY_STORE)) {
        db.createObjectStore(HISTORY_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('No se pudo abrir la base local de Buscador AI.'));
    };
  });

  return dbPromise;
}

async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  const db = await openSearchDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error('No se pudo leer el almacenamiento local.'));
  });
}

async function putRecord<T>(storeName: string, item: T): Promise<void> {
  const db = await openSearchDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('No se pudo guardar el registro.'));
  });
}

async function deleteRecord(storeName: string, id: string): Promise<void> {
  const db = await openSearchDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('No se pudo eliminar el registro.'));
  });
}

export async function ensureStarterPresetsSeeded(): Promise<void> {
  if (typeof window === 'undefined') return;
  const existing = await getAllFromStore<SearchPresetRecord>(PRESETS_STORE);
  const flagged = window.localStorage.getItem(SEED_FLAG_KEY) === '1';
  if (flagged && existing.length > 0) return;

  if (existing.length === 0) {
    const starters = buildStarterSearchPresets();
    for (const preset of starters) {
      await putRecord(PRESETS_STORE, preset);
    }
  }
  window.localStorage.setItem(SEED_FLAG_KEY, '1');
}

export async function listSearchPresets(): Promise<SearchPresetRecord[]> {
  await ensureStarterPresetsSeeded();
  const rows = await getAllFromStore<SearchPresetRecord>(PRESETS_STORE);
  return rows.sort((a, b) => {
    if (a.isStarter !== b.isStarter) return a.isStarter ? 1 : -1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

export async function saveSearchPreset(input: {
  name: string;
  description: string;
  config: SearchQueryConfig;
}): Promise<SearchPresetRecord> {
  const now = new Date().toISOString();
  const record: SearchPresetRecord = {
    id: generateId(),
    name: input.name.trim(),
    description: input.description.trim(),
    vertical: input.config.vertical,
    config: structuredClone(input.config),
    isStarter: false,
    createdAt: now,
    updatedAt: now,
  };
  await putRecord(PRESETS_STORE, record);
  return record;
}

export async function deleteSearchPreset(id: string): Promise<void> {
  await deleteRecord(PRESETS_STORE, id);
}

export async function restoreStarterPresets(): Promise<SearchPresetRecord[]> {
  const starters = buildStarterSearchPresets();
  for (const preset of starters) {
    await putRecord(PRESETS_STORE, preset);
  }
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(SEED_FLAG_KEY, '1');
  }
  return listSearchPresets();
}

export async function listSearchHistory(): Promise<SearchHistoryRecord[]> {
  const rows = await getAllFromStore<SearchHistoryRecord>(HISTORY_STORE);
  return rows.sort((a, b) => b.executedAt.localeCompare(a.executedAt));
}

export async function recordSearchHistory(input: {
  summaryLabel: string;
  builtQuery: string;
  targetUrl: string;
  config: SearchQueryConfig;
}): Promise<SearchHistoryRecord> {
  const existing = await listSearchHistory();
  const duplicate = existing.find((h) => h.targetUrl === input.targetUrl);
  if (duplicate) {
    const updated: SearchHistoryRecord = {
      ...duplicate,
      executedAt: new Date().toISOString(),
    };
    await putRecord(HISTORY_STORE, updated);
    return updated;
  }

  const record: SearchHistoryRecord = {
    id: generateId(),
    summaryLabel: input.summaryLabel,
    builtQuery: input.builtQuery,
    targetUrl: input.targetUrl,
    vertical: input.config.vertical,
    config: structuredClone(input.config),
    executedAt: new Date().toISOString(),
  };
  await putRecord(HISTORY_STORE, record);

  if (existing.length >= 60) {
    const overflow = existing.slice(59);
    for (const old of overflow) {
      await deleteRecord(HISTORY_STORE, old.id);
    }
  }

  return record;
}

export async function deleteSearchHistoryItem(id: string): Promise<void> {
  await deleteRecord(HISTORY_STORE, id);
}

export async function clearSearchHistory(): Promise<void> {
  const db = await openSearchDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(HISTORY_STORE, 'readwrite');
    tx.objectStore(HISTORY_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('No se pudo limpiar el historial.'));
  });
}
