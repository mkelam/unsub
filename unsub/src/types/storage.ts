/**
 * IndexedDB schema types for encrypted local storage.
 */

import type { OutcomeStatus, UnsubPath } from './state';

/** Encrypted data blob stored in IndexedDB */
export interface EncryptedBlob {
  iv: Uint8Array;
  ciphertext: ArrayBuffer;
}

/** A single audit log entry */
export interface AuditEntry {
  id: string;
  senderName: string;
  senderEmail: string;
  senderDomain: string;
  subject: string;
  method: string;
  path: UnsubPath;
  outcome: OutcomeStatus;
  summary: string;
  domSnapshot: string | null;
  screenshotBlob: Blob | null;
  timestamp: number;
  durationMs: number;
}

/** A blocklist entry for "never touch this sender" */
export interface BlocklistEntry {
  senderDomain: string;
  addedAt: number;
  reason: string;
}

/** Storage usage statistics */
export interface StorageStats {
  totalEntries: number;
  totalSizeKb: number;
  oldestEntryTimestamp: number | null;
  usagePercent: number;
}

/** IndexedDB database schema version info */
export interface DbSchema {
  version: number;
  stores: {
    audit_log: AuditEntry;
    blocklist: BlocklistEntry;
    settings: Record<string, unknown>;
  };
}
