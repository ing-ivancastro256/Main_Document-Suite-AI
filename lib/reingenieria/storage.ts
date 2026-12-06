import type { ReengineeringRecord } from '@/lib/reingenieria/types';

const DB_NAME = 'docsuite_reingenieria';
const DB_VERSION = 1;
const STORE_NAME = 'analyses';

function openReengineeringDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB no está disponible en este navegador.'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('pieceType', 'pieceType', { unique: false });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(req.error ?? new Error('No se pudo abrir el historial de Reingeniería.'));
  });
}

function wrapStorageError(err: unknown): Error {
  const name = err instanceof DOMException ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  if (
    name === 'QuotaExceededError' ||
    msg.toLowerCase().includes('quota') ||
    msg.toLowerCase().includes('storage')
  ) {
    return new Error(
      'El almacenamiento local del navegador está lleno. Elimina análisis antiguos del histórico para liberar espacio.'
    );
  }
  return err instanceof Error ? err : new Error(msg);
}

export async function listReengineeringRecords(): Promise<ReengineeringRecord[]> {
  const db = await openReengineeringDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const rows = (req.result as ReengineeringRecord[]) ?? [];
      rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      resolve(rows);
    };
    req.onerror = () => reject(wrapStorageError(req.error));
  });
}

export async function getReengineeringRecord(
  id: string
): Promise<ReengineeringRecord | null> {
  const db = await openReengineeringDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(id);
    req.onsuccess = () =>
      resolve((req.result as ReengineeringRecord | undefined) ?? null);
    req.onerror = () => reject(wrapStorageError(req.error));
  });
}

export async function saveReengineeringRecord(
  record: ReengineeringRecord
): Promise<void> {
  const db = await openReengineeringDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(wrapStorageError(tx.error));
    tx.onabort = () => reject(wrapStorageError(tx.error));
  });
}

export async function deleteReengineeringRecord(id: string): Promise<void> {
  const db = await openReengineeringDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(wrapStorageError(tx.error));
  });
}
