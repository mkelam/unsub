/**
 * Audit log module — per-attempt records with proof.
 * Wraps indexed-db.ts with entry creation helpers and retention enforcement.
 */

import type { AuditEntry, StorageStats } from '../types/storage';
import type { AttemptResult, SenderRecord } from '../types/state';
import {
  addAuditEntry as dbAdd,
  getAuditEntries as dbGetEntries,
  purgeOlderThan as dbPurge,
  getStorageStats as dbStats,
} from './indexed-db';
import { log } from '../utils/logger';

const FREE_TIER_RETENTION_DAYS = 30;

/** Maximum screenshot width in pixels (height scales proportionally) */
const MAX_SCREENSHOT_WIDTH = 1280;
/** JPEG compression quality (0-1) */
const SCREENSHOT_QUALITY = 0.7;
/** Maximum screenshot blob size in bytes (500 KB) */
const MAX_SCREENSHOT_BYTES = 500 * 1024;

/**
 * Log an unsubscribe attempt to the audit trail.
 */
export async function logAttempt(
  sender: SenderRecord,
  result: AttemptResult,
  subject = '',
): Promise<void> {
  let screenshotBlob: Blob | null = null;
  if (result.screenshotDataUrl) {
    try {
      screenshotBlob = await compressScreenshot(result.screenshotDataUrl);
    } catch (err) {
      log.warn('Failed to compress screenshot, storing without it', 'audit-log', err);
    }
  }

  const entry: AuditEntry = {
    id: `${sender.id}-${result.timestamp}`,
    senderName: sender.senderName,
    senderEmail: sender.senderEmail,
    senderDomain: sender.senderDomain,
    subject,
    method: result.method,
    path: result.path,
    outcome: result.outcome,
    summary: result.summary,
    domSnapshot: result.domSnapshot,
    screenshotBlob,
    timestamp: result.timestamp,
    durationMs: result.durationMs,
  };

  await dbAdd(entry);
}

/**
 * Get audit log entries, optionally filtered by time range.
 */
export async function getLog(since?: Date): Promise<AuditEntry[]> {
  return dbGetEntries(since ? since.getTime() : undefined);
}

/**
 * Purge entries older than the free tier retention window.
 */
export async function enforceRetention(): Promise<number> {
  return dbPurge(FREE_TIER_RETENTION_DAYS);
}

/**
 * Get storage usage statistics.
 */
export async function getStats(): Promise<StorageStats> {
  return dbStats();
}

/**
 * Compress and resize a screenshot data URL to JPEG within size limits.
 * Runs in an OffscreenCanvas to avoid requiring a visible DOM.
 */
async function compressScreenshot(dataUrl: string): Promise<Blob> {
  // Decode the data URL into an ImageBitmap (works in service workers)
  const response = await fetch(dataUrl);
  const originalBlob = await response.blob();
  const bitmap = await createImageBitmap(originalBlob);

  // Calculate target dimensions (cap width, preserve aspect ratio)
  let width = bitmap.width;
  let height = bitmap.height;
  if (width > MAX_SCREENSHOT_WIDTH) {
    height = Math.round(height * (MAX_SCREENSHOT_WIDTH / width));
    width = MAX_SCREENSHOT_WIDTH;
  }

  // Draw to OffscreenCanvas and convert to JPEG
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Failed to get OffscreenCanvas 2d context');
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const compressed = await canvas.convertToBlob({
    type: 'image/jpeg',
    quality: SCREENSHOT_QUALITY,
  });

  // If still too large, drop it entirely rather than storing oversized blobs
  if (compressed.size > MAX_SCREENSHOT_BYTES) {
    log.warn(
      `Screenshot still ${Math.round(compressed.size / 1024)}KB after compression (max ${MAX_SCREENSHOT_BYTES / 1024}KB), discarding`,
      'audit-log',
    );
    return new Blob([], { type: 'image/jpeg' });
  }

  return compressed;
}
