import type { GuionYtDocumentRecord } from '@/lib/guion-yt/types';

const DB_NAME = 'docsuite_guion_yt';
const DB_VERSION = 1;
const STORE_NAME = 'documents';

let dbPromise: Promise<IDBDatabase> | null = null;

function openGuionYtDb(): Promise<IDBDatabase> {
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
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('No se pudo abrir la base local de Guión YT.'));
    };
  });

  return dbPromise;
}

export async function listGuionYtDocuments(): Promise<GuionYtDocumentRecord[]> {
  const db = await openGuionYtDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const list = (req.result as GuionYtDocumentRecord[]) ?? [];
      list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      resolve(list);
    };
    req.onerror = () =>
      reject(req.error ?? new Error('No se pudo cargar el historial de documentos.'));
  });
}

export async function saveGuionYtDocument(
  record: GuionYtDocumentRecord
): Promise<GuionYtDocumentRecord> {
  const db = await openGuionYtDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(record);
    tx.oncomplete = () => resolve(record);
    tx.onerror = () => {
      const err = tx.error;
      if (err?.name === 'QuotaExceededError') {
        reject(
          new Error(
            'El almacenamiento local del navegador está lleno. Elimina documentos antiguos en la pestaña Documentos para liberar espacio.'
          )
        );
        return;
      }
      reject(err ?? new Error('No se pudo guardar el documento en el historial local.'));
    };
  });
}

export async function deleteGuionYtDocument(id: string): Promise<void> {
  const db = await openGuionYtDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error ?? new Error('No se pudo eliminar el documento del historial.'));
  });
}
