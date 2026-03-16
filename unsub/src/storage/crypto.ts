/**
 * WebCrypto AES-256-GCM wrapper for encrypting data at rest in IndexedDB.
 *
 * Threat model:
 * - Protects against direct IndexedDB file access
 * - Does NOT protect against attacker with full Chrome profile access
 * - Key stored in chrome.storage.local (extension-scoped)
 */

import type { EncryptedBlob } from '../types/storage';
import { log } from '../utils/logger';

const ALGORITHM = 'AES-GCM';
const KEY_LENGTH = 256;
const IV_LENGTH = 12; // 96-bit IV for AES-GCM
const STORAGE_KEY = 'unsub_encryption_key';

/** Cache the key in memory to avoid re-importing on every call */
let cachedKey: CryptoKey | null = null;

/**
 * Get or generate the encryption key.
 * Generates raw bytes directly to avoid ever creating an extractable CryptoKey.
 */
async function getOrCreateKey(): Promise<CryptoKey> {
  if (cachedKey) return cachedKey;

  const stored = await browser.storage.local.get(STORAGE_KEY);
  const rawKey = stored[STORAGE_KEY] as number[] | undefined;

  if (rawKey) {
    const keyData = new Uint8Array(rawKey);
    cachedKey = await crypto.subtle.importKey('raw', keyData, ALGORITHM, false, ['encrypt', 'decrypt']);
    return cachedKey;
  }

  // Generate raw random bytes directly — never create an extractable CryptoKey
  const keyBytes = crypto.getRandomValues(new Uint8Array(KEY_LENGTH / 8));

  await browser.storage.local.set({
    [STORAGE_KEY]: Array.from(keyBytes),
  });

  // Import as non-extractable — the only CryptoKey we ever create
  cachedKey = await crypto.subtle.importKey('raw', keyBytes, ALGORITHM, false, ['encrypt', 'decrypt']);
  log.info('Encryption key generated and stored', 'crypto');
  return cachedKey;
}

/**
 * Encrypt a plaintext string to an EncryptedBlob.
 */
export async function encrypt(plaintext: string): Promise<EncryptedBlob> {
  const key = await getOrCreateKey();
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
  const encoded = new TextEncoder().encode(plaintext);

  const ciphertext = await crypto.subtle.encrypt(
    { name: ALGORITHM, iv },
    key,
    encoded,
  );

  return { iv, ciphertext };
}

/**
 * Decrypt an EncryptedBlob back to a plaintext string.
 * Throws on tampered or malformed data (AES-GCM authentication failure).
 */
export async function decrypt(blob: EncryptedBlob): Promise<string> {
  const key = await getOrCreateKey();

  const decrypted = await crypto.subtle.decrypt(
    { name: ALGORITHM, iv: blob.iv },
    key,
    blob.ciphertext,
  );

  return new TextDecoder().decode(decrypted);
}

/**
 * Clear the cached key (for testing or key rotation).
 */
export function clearKeyCache(): void {
  cachedKey = null;
}
