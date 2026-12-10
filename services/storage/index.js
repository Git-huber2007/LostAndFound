import { isFirebaseConfigured } from '../../server/config.js';
import { createMemoryStorage } from './memoryStorage.js';
import { createFirestoreStorage } from './firestoreStorage.js';

let activeStorage = null;

/**
 * Initializes and returns the singleton storage adapter.
 * Uses Firestore when Firebase config is present; otherwise falls back to in-memory storage.
 * @param {{ forceMemory?: boolean, seed?: boolean }} [options]
 */
export async function initStorage(options = {}) {
  if (!options.forceMemory && isFirebaseConfigured()) {
    try {
      activeStorage = await createFirestoreStorage();
      await activeStorage.init();
      return activeStorage;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[storage] Firestore init failed, falling back to memory:', msg);
    }
  }

  activeStorage = createMemoryStorage();
  await activeStorage.init({ seed: options.seed !== false });
  return activeStorage;
}

/**
 * Returns the currently initialized storage adapter.
 */
export function getStorage() {
  if (!activeStorage) {
    throw new Error('Storage not initialized. Call initStorage() first.');
  }
  return activeStorage;
}

/**
 * Allows tests to inject an isolated storage instance.
 * @param {object} customStorage
 */
export function setStorage(customStorage) {
  activeStorage = customStorage;
}

export { createMemoryStorage };
