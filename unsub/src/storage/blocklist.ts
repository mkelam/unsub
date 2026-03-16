/**
 * Blocklist module — "never touch this sender" list.
 * Thin wrapper over indexed-db.ts with domain normalization.
 */

import type { BlocklistEntry } from '../types/storage';
import {
  addToBlocklist as dbAdd,
  removeFromBlocklist as dbRemove,
  getBlocklist as dbGetAll,
  isBlocked as dbIsBlocked,
} from './indexed-db';

/**
 * Normalize a sender domain for consistent blocklist matching.
 * Strips subdomains to root domain (e.g., mail.example.com → example.com).
 */
function normalizeDomain(domain: string): string {
  const parts = domain.toLowerCase().trim().split('.');
  // Keep last two parts (e.g., example.com) or full domain if short
  if (parts.length > 2) {
    return parts.slice(-2).join('.');
  }
  return parts.join('.');
}

export async function blockSender(senderDomain: string, reason = 'User blocked'): Promise<void> {
  const normalized = normalizeDomain(senderDomain);
  await dbAdd({
    senderDomain: normalized,
    addedAt: Date.now(),
    reason,
  });
}

export async function unblockSender(senderDomain: string): Promise<void> {
  const normalized = normalizeDomain(senderDomain);
  await dbRemove(normalized);
}

export async function isSenderBlocked(senderDomain: string): Promise<boolean> {
  const normalized = normalizeDomain(senderDomain);
  return dbIsBlocked(normalized);
}

export async function getAllBlocked(): Promise<BlocklistEntry[]> {
  return dbGetAll();
}
