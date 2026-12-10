import type { HarArchive } from '@har2flow/har-core';

export interface SavedSessionRecord {
  id: string;
  name: string;
  savedAt: string;
  rawCount: number;
  primaryOrigin: string;
  archive: HarArchive;
}

const DB_NAME = 'har2flow-local-sessions';
const DB_VERSION = 1;
const STORE_NAME = 'sessions';

function openSessionsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function listSavedSessions(): Promise<SavedSessionRecord[]> {
  try {
    const db = await openSessionsDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = (req.result as SavedSessionRecord[]) ?? [];
        list.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveLocalSession(record: SavedSessionRecord): Promise<void> {
  try {
    const db = await openSessionsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage quota or private-mode errors gracefully
  }
}

export async function deleteLocalSession(id: string): Promise<void> {
  try {
    const db = await openSessionsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore errors
  }
}
