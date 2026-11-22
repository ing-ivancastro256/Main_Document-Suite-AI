import type {
  BrandingDestination,
  BrandingPreferences,
  SavedBrandingExtraction,
} from '@/lib/branding/types';

const DB_NAME = 'docsuite_branding';
const DB_VERSION = 1;
const STORE_NAME = 'extractions';
const PREFS_KEY = 'docsuite_branding_prefs_v1';

export const DEFAULT_BRANDING_PREFERENCES: BrandingPreferences = {
  lastDestinations: ['SaaS'],
  lastViewMode: 'renderizado',
  saveOriginalFile: false,
};

const VALID_DESTINATIONS: BrandingDestination[] = [
  'App móvil',
  'SaaS',
  'Landing',
  'Carta de ventas',
  'Portada de libro o reporte',
  'Redes',
];

export function loadBrandingPreferences(): BrandingPreferences {
  if (typeof window === 'undefined') return DEFAULT_BRANDING_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_BRANDING_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<BrandingPreferences>;
    const lastDestinations = Array.isArray(parsed.lastDestinations)
      ? parsed.lastDestinations.filter((d): d is BrandingDestination =>
          VALID_DESTINATIONS.includes(d)
        )
      : DEFAULT_BRANDING_PREFERENCES.lastDestinations;

    return {
      lastDestinations:
        lastDestinations.length > 0
          ? lastDestinations
          : DEFAULT_BRANDING_PREFERENCES.lastDestinations,
      lastViewMode: parsed.lastViewMode === 'texto' ? 'texto' : 'renderizado',
      saveOriginalFile: Boolean(parsed.saveOriginalFile),
    };
  } catch {
    return DEFAULT_BRANDING_PREFERENCES;
  }
}

export function saveBrandingPreferences(prefs: BrandingPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore localStorage quota issues for small preferences
  }
}

function openBrandingDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB no está disponible en este navegador.'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(req.error ?? new Error('No se pudo abrir la base local de branding.'));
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
      'El almacenamiento local del navegador está lleno. Borra extracciones antiguas desde la lista de guardadas (o desactiva "Guardar también el archivo original") y vuelve a intentarlo.'
    );
  }
  return err instanceof Error ? err : new Error(msg);
}

export async function listBrandingExtractions(): Promise<SavedBrandingExtraction[]> {
  const db = await openBrandingDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const rows = (req.result as SavedBrandingExtraction[]) ?? [];
      rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      resolve(rows);
    };
    req.onerror = () => reject(wrapStorageError(req.error));
  });
}

export async function getBrandingExtraction(
  id: string
): Promise<SavedBrandingExtraction | null> {
  const db = await openBrandingDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(id);
    req.onsuccess = () =>
      resolve((req.result as SavedBrandingExtraction | undefined) ?? null);
    req.onerror = () => reject(wrapStorageError(req.error));
  });
}

export async function saveBrandingExtraction(
  item: SavedBrandingExtraction
): Promise<void> {
  const db = await openBrandingDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(wrapStorageError(tx.error));
    tx.onabort = () => reject(wrapStorageError(tx.error));
  });
}

export async function deleteBrandingExtraction(id: string): Promise<void> {
  const db = await openBrandingDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(wrapStorageError(tx.error));
  });
}

export async function clearOldBrandingExtractions(keepNewestCount = 5): Promise<number> {
  const all = await listBrandingExtractions();
  if (all.length <= keepNewestCount) return 0;
  const toDelete = all.slice(keepNewestCount);
  const db = await openBrandingDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const item of toDelete) {
      store.delete(item.id);
    }
    tx.oncomplete = () => resolve(toDelete.length);
    tx.onerror = () => reject(wrapStorageError(tx.error));
  });
}

export async function importBrandingExtractionsJson(
  jsonText: string
): Promise<number> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('El archivo seleccionado no es un JSON válido.');
  }

  const list = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' &&
        parsed !== null &&
        Array.isArray((parsed as { extractions?: unknown }).extractions)
      ? (parsed as { extractions: unknown[] }).extractions
      : null;

  if (!list) {
    throw new Error(
      'El archivo JSON no tiene el formato esperado de extracciones de branding.'
    );
  }

  const validItems = list.filter(
    (entry): entry is SavedBrandingExtraction =>
      typeof entry === 'object' &&
      entry !== null &&
      typeof (entry as SavedBrandingExtraction).id === 'string' &&
      typeof (entry as SavedBrandingExtraction).projectName === 'string' &&
      typeof (entry as SavedBrandingExtraction).sourceType === 'string'
  );

  if (validItems.length === 0) {
    throw new Error('No se encontraron extracciones válidas dentro del JSON.');
  }

  const db = await openBrandingDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const item of validItems) {
      store.put(item);
    }
    tx.oncomplete = () => resolve(validItems.length);
    tx.onerror = () => reject(wrapStorageError(tx.error));
  });
}
