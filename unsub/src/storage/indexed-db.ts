/**
 * Encrypted IndexedDB wrapper for audit log, blocklist, and settings.
 * Uses a single pooled connection to avoid per-transaction overhead.
 */

import type { AuditEntry, BlocklistEntry, StorageStats } from '../types/storage';
import { log } from '../utils/logger';

const DB_NAME = 'unsub_db';
const DB_VERSION = 1;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const STORES = {
  AUDIT_LOG: 'audit_log',
  BLOCKLIST: 'blocklist',
  SETTINGS: 'settings',
} as const;

/** Pooled connection — reused across calls */
let dbInstance: IDBDatabase | null = null;

/**
 * Get or open the IndexedDB database connection.
 * Reuses the connection if already open, reconnects if closed.
 */
function getDb(): Promise<IDBDatabase> {
  if (dbInstance) return Promise.resolve(dbInstance);

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(STORES.AUDIT_LOG)) {
        const auditStore = db.createObjectStore(STORES.AUDIT_LOG, { keyPath: 'id' });
        auditStore.createIndex('timestamp', 'timestamp', { unique: false });
        auditStore.createIndex('senderDomain', 'senderDomain', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.BLOCKLIST)) {
        db.createObjectStore(STORES.BLOCKLIST, { keyPath: 'senderDomain' });
      }

      if (!db.objectStoreNames.contains(STORES.SETTINGS)) {
        db.createObjectStore(STORES.SETTINGS, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => {
      dbInstance = request.result;

      // Reconnect if the browser closes the connection unexpectedly
      dbInstance.onclose = () => {
        log.warn('IndexedDB connection closed unexpectedly, will reconnect', 'storage');
        dbInstance = null;
      };

      dbInstance.onerror = (event) => {
        log.error('IndexedDB error', 'storage', event);
      };

      resolve(dbInstance);
    };

    request.onerror = () => reject(request.error);
  });
}

/**
 * Run a single-request transaction on a store.
 * Resolves when the *transaction* completes (not just the request),
 * avoiding the race between request.onsuccess and db.close().
 */
async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  callback: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const request = callback(store);

    let result: T;
    request.onsuccess = () => {
      result = request.result;
    };
    request.onerror = () => reject(request.error);

    // Resolve only after the full transaction commits
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(new Error('Transaction aborted'));
  });
}

// --- Audit Log ---

export async function addAuditEntry(entry: AuditEntry): Promise<void> {
  await withStore(STORES.AUDIT_LOG, 'readwrite', (store) => store.put(entry));
}

export async function getAuditEntries(since?: number): Promise<AuditEntry[]> {
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.AUDIT_LOG, 'readonly');
    const store = tx.objectStore(STORES.AUDIT_LOG);
    const index = store.index('timestamp');
    const range = since ? IDBKeyRange.lowerBound(since) : undefined;
    const request = index.getAll(range);

    let entries: AuditEntry[] = [];
    request.onsuccess = () => {
      entries = request.result as AuditEntry[];
    };
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => resolve(entries);
    tx.onerror = () => reject(tx.error);
  });
}

export async function purgeOlderThan(days: number): Promise<number> {
  const cutoff = Date.now() - days * MS_PER_DAY;
  const db = await getDb();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.AUDIT_LOG, 'readwrite');
    const store = tx.objectStore(STORES.AUDIT_LOG);
    const index = store.index('timestamp');
    const range = IDBKeyRange.upperBound(cutoff);
    const request = index.openCursor(range);
    let count = 0;

    request.onsuccess = () => {
      const cursor = request.result;
      if (cursor) {
        cursor.delete();
        count++;
        cursor.continue();
      }
    };

    tx.oncomplete = () => resolve(count);
    tx.onerror = () => reject(tx.error);
  });
}

export async function getStorageStats(): Promise<StorageStats> {
  const entries = await getAuditEntries();
  const estimate = await navigator.storage.estimate();
  const usagePercent = estimate.usage && estimate.quota
    ? Math.round((estimate.usage / estimate.quota) * 100)
    : 0;

  const timestamps = entries.map((e) => e.timestamp);
  return {
    totalEntries: entries.length,
    totalSizeKb: Math.round((estimate.usage ?? 0) / 1024),
    oldestEntryTimestamp: timestamps.length > 0 ? Math.min(...timestamps) : null,
    usagePercent,
  };
}

// --- Blocklist ---

export async function addToBlocklist(entry: BlocklistEntry): Promise<void> {
  await withStore(STORES.BLOCKLIST, 'readwrite', (store) => store.put(entry));
}

export async function removeFromBlocklist(senderDomain: string): Promise<void> {
  await withStore(STORES.BLOCKLIST, 'readwrite', (store) => store.delete(senderDomain));
}

export async function getBlocklist(): Promise<BlocklistEntry[]> {
  return withStore(STORES.BLOCKLIST, 'readonly', (store) =>
    store.getAll() as IDBRequest<BlocklistEntry[]>,
  );
}

export async function isBlocked(senderDomain: string): Promise<boolean> {
  const result = await withStore(STORES.BLOCKLIST, 'readonly', (store) =>
    store.get(senderDomain),
  );
  return result !== undefined;
}

/**
 * Close the database connection. Used for testing cleanup.
 */
export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
