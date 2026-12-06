import type { MultifuenteProject } from '@/lib/multifuente/types';

const DB_NAME = 'docsuite_multifuente';
const DB_VERSION = 1;
const STORE_NAME = 'projects';

let dbPromise: Promise<IDBDatabase> | null = null;

function openMultifuenteDb(): Promise<IDBDatabase> {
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
      reject(req.error ?? new Error('No se pudo abrir la base local de PDF multifuente.'));
    };
  });

  return dbPromise;
}

export async function listMultifuenteProjects(): Promise<MultifuenteProject[]> {
  const db = await openMultifuenteDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const list = (req.result as MultifuenteProject[]) ?? [];
      list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      resolve(list);
    };
    req.onerror = () =>
      reject(req.error ?? new Error('No se pudieron cargar los proyectos multifuente.'));
  });
}

export async function saveMultifuenteProject(
  project: MultifuenteProject
): Promise<MultifuenteProject> {
  const db = await openMultifuenteDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(project);
    tx.oncomplete = () => resolve(project);
    tx.onerror = () => {
      const err = tx.error;
      if (err?.name === 'QuotaExceededError') {
        reject(
          new Error(
            'El almacenamiento local del navegador está lleno. Elimina proyectos antiguos para liberar espacio.'
          )
        );
        return;
      }
      reject(err ?? new Error('No se pudo guardar el proyecto multifuente en IndexedDB.'));
    };
  });
}

export async function deleteMultifuenteProject(id: string): Promise<void> {
  const db = await openMultifuenteDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error ?? new Error('No se pudo eliminar el proyecto multifuente.'));
  });
}
