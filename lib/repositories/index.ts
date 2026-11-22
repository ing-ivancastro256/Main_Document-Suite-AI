import type { DataRepository } from '@/lib/repositories/data-repository';
import {
  IndexedDBRepository,
  getCachedSnapshot,
} from '@/lib/repositories/indexeddb-repository';

let repoInstance: IndexedDBRepository | null = null;

export function getRepository(): DataRepository {
  if (!repoInstance) {
    repoInstance = new IndexedDBRepository();
  }
  return repoInstance;
}

export function warmRepositoryCache(): Promise<void> {
  if (!repoInstance) {
    repoInstance = new IndexedDBRepository();
  }
  return repoInstance.warmCache().catch(() => {});
}

export { getCachedSnapshot };
export type { DataRepository };
