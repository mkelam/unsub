/**
 * RFC 8058 one-click unsubscribe executor (Path A).
 *
 * Sends a POST request to the List-Unsubscribe URL with the one-click body.
 * This is the fastest, most reliable unsubscribe method.
 */

import { log } from '../utils/logger';
import type { AttemptResult, OutcomeStatus } from '../types/state';

/** Timeout for the one-click POST request (ms) */
const REQUEST_TIMEOUT = 10000;

/** Maximum retries for transient failures */
const MAX_RETRIES = 1;

/** Delay between retries (ms) */
const RETRY_DELAY = 2000;

/**
 * Execute an RFC 8058 one-click unsubscribe POST request.
 *
 * @param unsubUrl - The List-Unsubscribe HTTPS URL
 * @param senderId - The sender being unsubscribed
 * @returns AttemptResult with outcome classification
 */
export async function executeOneClick(
  unsubUrl: string,
  senderId: string,
): Promise<AttemptResult> {
  const startTime = Date.now();
  let lastError: string | null = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (attempt > 0) {
      log.info(`Retrying RFC 8058 POST (attempt ${attempt + 1})`, 'rfc8058');
      await sleep(RETRY_DELAY);
    }

    try {
      const result = await sendOneClickPost(unsubUrl);

      return {
        senderId,
        path: 'A',
        outcome: result.outcome,
        method: `RFC 8058 POST → ${result.status}`,
        summary: result.summary,
        domSnapshot: null,
        screenshotDataUrl: null,
        pauseReason: null,
        timestamp: Date.now(),
        durationMs: Date.now() - startTime,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      log.warn(`RFC 8058 POST failed: ${lastError}`, 'rfc8058');
    }
  }

  // All retries exhausted
  return {
    senderId,
    path: 'A',
    outcome: 'failed',
    method: 'RFC 8058 POST',
    summary: `Failed after ${MAX_RETRIES + 1} attempts: ${lastError}`,
    domSnapshot: null,
    screenshotDataUrl: null,
    pauseReason: null,
    timestamp: Date.now(),
    durationMs: Date.now() - startTime,
  };
}

interface PostResult {
  status: number;
  outcome: OutcomeStatus;
  summary: string;
}

/**
 * Send the actual one-click POST request.
 */
async function sendOneClickPost(url: string): Promise<PostResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'List-Unsubscribe=One-Click',
      signal: controller.signal,
      // Don't follow redirects automatically — we want to see the response
      redirect: 'follow',
    });

    const status = response.status;
    log.info(`RFC 8058 POST to ${url} → ${status}`, 'rfc8058');

    if (status >= 200 && status < 300) {
      return {
        status,
        outcome: 'verified_success',
        summary: `Unsubscribed via RFC 8058 (HTTP ${status})`,
      };
    }

    if (status === 302 || status === 301) {
      // Redirect — usually means success (server redirects to confirmation)
      return {
        status,
        outcome: 'likely_success',
        summary: `RFC 8058 POST redirected (HTTP ${status})`,
      };
    }

    // 4xx/5xx errors
    return {
      status,
      outcome: 'failed',
      summary: `RFC 8058 POST returned HTTP ${status}`,
    };
  } finally {
    clearTimeout(timeout);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
