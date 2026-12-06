import type { YtExtractionHistoryRecord } from '@/lib/yt-extractor/types';

const DB_NAME = 'docsuite_yt_extractor';
const DB_VERSION = 1;
const STORE_NAME = 'history';
const MAX_HISTORY_RECORDS = 30;

let dbPromise: Promise<IDBDatabase> | null = null;

function openExtractorDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB no disponible en este navegador.'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(
        req.error ??
          new Error('No se pudo abrir la base local de Extractor YT Contenido.')
      );
    };
  });

  return dbPromise;
}

export async function listYtExtractionHistory(): Promise<YtExtractionHistoryRecord[]> {
  const db = await openExtractorDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const rows = (req.result as YtExtractionHistoryRecord[]) ?? [];
      rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      resolve(rows);
    };
    req.onerror = () =>
      reject(req.error ?? new Error('No se pudo leer el historial local.'));
  });
}

export async function saveYtExtractionHistory(
  record: YtExtractionHistoryRecord
): Promise<YtExtractionHistoryRecord> {
  const db = await openExtractorDb();
  const existing = await listYtExtractionHistory();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(record);

    // Keep storage tidy at most MAX_HISTORY_RECORDS items
    const afterPut = existing.filter((r) => r.id !== record.id);
    afterPut.unshift(record);
    for (const stale of afterPut.slice(MAX_HISTORY_RECORDS)) {
      store.delete(stale.id);
    }

    tx.oncomplete = () => resolve(record);
    tx.onerror = () => {
      if (tx.error?.name === 'QuotaExceededError') {
        reject(
          new Error(
            'El almacenamiento local del navegador está lleno. Elimina elementos antiguos del historial.'
          )
        );
        return;
      }
      reject(tx.error ?? new Error('No se pudo guardar en el historial local.'));
    };
  });
}

export async function deleteYtExtractionHistory(id: string): Promise<void> {
  const db = await openExtractorDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error ?? new Error('No se pudo eliminar el registro del historial.'));
  });
}

export async function clearYtExtractionHistory(): Promise<void> {
  const db = await openExtractorDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error ?? new Error('No se pudo limpiar el historial local.'));
  });
}
