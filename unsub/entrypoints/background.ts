/**
 * Service worker — extension background script (Manifest V3).
 * Hosts the agent controller state machine and handles all message routing.
 * Orchestrates scan → review → batch → results flow.
 */

import { onMessage, sendMessage } from '../src/utils/messaging';
import { log } from '../src/utils/logger';
import { AgentController } from '../src/agent/controller';
import { executeOneClick } from '../src/agent/rfc8058';
import { navigateAndExecute } from '../src/agent/navigator';
import { blockSender, isSenderBlocked } from '../src/storage/blocklist';
import { logAttempt, enforceRetention, getStats } from '../src/storage/audit-log';
import { prepareScanExport, downloadExport } from '../src/utils/export';
import type { SenderRecord, AttemptResult, PersistedState, SenderGroup } from '../src/types/state';

// ---------------------------------------------------------------------------
// Globals
// ---------------------------------------------------------------------------

const controller = new AgentController();
const KEEP_ALIVE_ALARM = 'unsub-keepalive';
const STATE_STORAGE_KEY = 'unsub-agent-state';

/** Sender records from the latest scan, indexed by sender ID */
const senderMap = new Map<string, SenderRecord>();

/** Full scan groups from the latest scan (for export) */
let latestScanGroups: SenderGroup[] = [];

/** Flag to signal batch cancellation */
let batchCancelled = false;

// ---------------------------------------------------------------------------
// Service Worker Lifecycle
// ---------------------------------------------------------------------------

export default defineBackground(() => {
  log.info('Service worker started', 'background');

  // Restore state on startup (covers MV3 service worker restarts)
  restoreState().catch((err) => {
    log.error('Failed to restore state', 'background', err);
  });

  // Handle extension install/update
  browser.runtime.onInstalled.addListener((details) => {
    if (details.reason === 'install') {
      log.info('Extension installed', 'background');
      // Enforce retention on install (cleans up any stale data)
      enforceRetention().catch(() => {});
    } else if (details.reason === 'update') {
      log.info(`Extension updated to ${browser.runtime.getManifest().version}`, 'background');
    }
  });

  // Keep-alive alarm handler
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === KEEP_ALIVE_ALARM) {
      log.debug('Keep-alive tick', 'background');
    }
  });

  // -------------------------------------------------------------------------
  // Message Handlers
  // -------------------------------------------------------------------------

  /**
   * SCAN_START — Triggered by popup. Sends a message to the Gmail content
   * script tab to begin inbox scanning.
   */
  onMessage('SCAN_START', async (_payload, _sender) => {
    log.info('Received SCAN_START', 'background');

    try {
      controller.transition('SCANNING');
      await persistState();
      broadcastProgress();

      // Find the Gmail tab and trigger the content script scan
      const gmailTab = await findGmailTab();
      if (!gmailTab?.id) {
        controller.transition('SCAN_ERROR');
        await persistState();
        return { error: 'No Gmail tab found. Please open Gmail first.' };
      }

      // Send SCAN_START to the content script.
      // If the tab was already open before the extension loaded, the content
      // script won't be there yet — inject it programmatically and retry.
      try {
        await browser.tabs.sendMessage(gmailTab.id, {
          type: 'SCAN_START',
          payload: undefined,
        });
      } catch {
        log.warn(
          'Content script not responding — injecting programmatically',
          'background',
        );
        await browser.scripting.executeScript({
          target: { tabId: gmailTab.id },
          files: ['/content-scripts/gmail-parser.js'],
        });
        // Give the script a moment to register its listener
        await new Promise((resolve) => setTimeout(resolve, 300));
        await browser.tabs.sendMessage(gmailTab.id, {
          type: 'SCAN_START',
          payload: undefined,
        });
      }

      return { status: 'scanning' };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log.error(`Scan start failed: ${message}`, 'background');

      try {
        controller.transition('SCAN_ERROR');
        await persistState();
      } catch {
        // May already be in error state
      }

      return { error: message };
    }
  });

  /**
   * SCAN_RESULTS — Received from Gmail content script after inbox parsing.
   * Stores sender data and transitions to AWAITING_REVIEW.
   */
  onMessage('SCAN_RESULTS', async (payload, _sender) => {
    log.info(`Received SCAN_RESULTS: ${payload.groups.length} groups`, 'background');

    // Store scan groups for export
    latestScanGroups = payload.groups;

    // Build sender map for quick lookup during batch processing
    senderMap.clear();
    for (const group of payload.groups) {
      for (const sender of group.senders) {
        senderMap.set(sender.id, sender);
      }
    }

    controller.transition('AWAITING_REVIEW');
    await persistState();
    broadcastProgress();

    return { status: 'awaiting_review', groupCount: payload.groups.length };
  });

  /**
   * SCAN_ERROR — Received from content script if parsing fails.
   */
  onMessage('SCAN_ERROR', async (payload, _sender) => {
    log.error(`Scan error: ${payload.error}`, 'background');
    try {
      controller.transition('SCAN_ERROR');
      await persistState();
    } catch {
      // May already be in error state
    }
    broadcastProgress();
    return { status: 'error' };
  });

  /**
   * EXPORT_SCAN — Export the latest scan results as JSON for path ratio analysis.
   */
  onMessage('EXPORT_SCAN', async (_payload, _sender) => {
    log.info('Received EXPORT_SCAN request', 'background');

    if (latestScanGroups.length === 0) {
      return { error: 'No scan results available to export. Run a scan first.' };
    }

    try {
      const exportData = prepareScanExport(latestScanGroups);
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const filename = `unsub-scan-${timestamp}.json`;

      await downloadExport(exportData, filename);

      log.info(`Exported ${exportData.metadata.totalSenders} senders to ${filename}`, 'background');

      return {
        status: 'exported',
        filename,
        senderCount: exportData.metadata.totalSenders,
        pathDistribution: exportData.pathDistribution,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log.error(`Export failed: ${message}`, 'background');
      return { error: `Export failed: ${message}` };
    }
  });

  /**
   * BATCH_START — Triggered by popup after user selects senders to unsubscribe.
   * Begins sequential batch processing.
   */
  onMessage('BATCH_START', async (payload, _sender) => {
    const { senderIds } = payload;
    log.info(`Received BATCH_START for ${senderIds.length} senders`, 'background');

    batchCancelled = false;

    try {
      controller.startBatch(senderIds);
      await persistState();
      startKeepAlive();
      broadcastProgress();

      // Run batch processing asynchronously (don't block the message response)
      processBatch(senderIds).catch((err) => {
        log.error('Batch processing error', 'background', err);
      });

      return { status: 'processing' };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log.error(`Batch start failed: ${message}`, 'background');
      return { error: message };
    }
  });

  /**
   * BATCH_PAUSE — Pause batch processing (handled via batchCancelled flag
   * since pause is effectively "cancel but keep results").
   */
  onMessage('BATCH_PAUSE', async (_payload, _sender) => {
    log.info('Received BATCH_PAUSE', 'background');
    batchCancelled = true;
    return { status: 'pausing' };
  });

  /**
   * BATCH_CANCEL — Cancel the batch, keeping partial results.
   */
  onMessage('BATCH_CANCEL', async (_payload, _sender) => {
    log.info('Received BATCH_CANCEL', 'background');
    batchCancelled = true;

    try {
      controller.cancel();
      await persistState();
      stopKeepAlive();
      broadcastProgress();
    } catch {
      // May not be in a cancellable state
    }

    return { status: 'cancelled' };
  });

  /**
   * BATCH_RESUME — Resume after a PAUSED_FOR_USER state.
   */
  onMessage('BATCH_RESUME', async (_payload, _sender) => {
    log.info('Received BATCH_RESUME', 'background');

    try {
      controller.resume();
      await persistState();
      batchCancelled = false;
      broadcastProgress();

      // Continue batch from where we left off
      const progress = controller.batchProgress;
      if (progress) {
        const remainingIds = getSenderIdsFromIndex(progress.currentIndex);
        processBatch(remainingIds).catch((err) => {
          log.error('Resumed batch processing error', 'background', err);
        });
      }

      return { status: 'resumed' };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { error: message };
    }
  });

  /**
   * USER_CONFIRM — User responds to a pause prompt (confirm/skip).
   */
  onMessage('USER_CONFIRM', async (payload, _sender) => {
    log.info(`User confirm for ${payload.senderId}: ${payload.confirmed}`, 'background');

    const progress = controller.batchProgress;
    if (!progress) return { error: 'No batch in progress' };

    if (!payload.confirmed) {
      // User chose to skip — record as skipped
      const result: AttemptResult = {
        senderId: payload.senderId,
        path: 'C',
        outcome: 'skipped',
        method: 'User skipped',
        summary: 'Skipped by user during review',
        domSnapshot: null,
        screenshotDataUrl: null,
        pauseReason: null,
        timestamp: Date.now(),
        durationMs: 0,
      };
      controller.recordResult(result);
      await persistState();
    }

    // Resume processing
    controller.resume();
    await persistState();
    batchCancelled = false;
    broadcastProgress();

    const remainingIds = getSenderIdsFromIndex(progress.currentIndex);
    processBatch(remainingIds).catch((err) => {
      log.error('Post-confirm batch processing error', 'background', err);
    });

    return { status: 'resumed' };
  });

  /**
   * USER_ACTION — User action on a paused sender (unsubscribe/reduce/block).
   */
  onMessage('USER_ACTION', async (payload, _sender) => {
    log.info(`User action: ${payload.action} for ${payload.senderId}`, 'background');

    if (payload.action === 'block') {
      const sender = senderMap.get(payload.senderId);
      if (sender) {
        await blockSender(sender.senderDomain, 'User blocked during batch');
      }
      // Record as skipped and resume
      const result: AttemptResult = {
        senderId: payload.senderId,
        path: 'C',
        outcome: 'skipped',
        method: 'User blocked sender',
        summary: 'Sender added to blocklist',
        domSnapshot: null,
        screenshotDataUrl: null,
        pauseReason: null,
        timestamp: Date.now(),
        durationMs: 0,
      };
      controller.recordResult(result);
    }

    return { status: 'acknowledged' };
  });

  /**
   * USER_BLOCK_SENDER — Block a sender from outside of batch processing.
   */
  onMessage('USER_BLOCK_SENDER', async (payload, _sender) => {
    log.info(`Blocking sender: ${payload.senderDomain}`, 'background');
    await blockSender(payload.senderDomain);
    return { status: 'blocked' };
  });

  /**
   * EXTRACT_IK — Content script requests ik extraction via MAIN world injection.
   * Uses chrome.scripting.executeScript with world: 'MAIN' to bypass Gmail's CSP
   * and access page-level JS globals (GLOBALS array) that content scripts can't reach.
   */
  onMessage('EXTRACT_IK', async (_payload, sender) => {
    const tabId = sender.tab?.id;
    if (!tabId) {
      log.warn('EXTRACT_IK: no tab ID in sender', 'background');
      return { ik: null };
    }

    try {
      const results = await (browser.scripting.executeScript as (details: unknown) => Promise<Array<{ result: unknown }>>)({
        target: { tabId },
        world: 'MAIN',
        func: () => {
          try {
            // Gmail stores the ik parameter in the GLOBALS array
            // As of March 2026: index 9 contains ik, index 10 contains email address
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const g = (window as any).GLOBALS;
            if (g && Array.isArray(g)) {
              // Check index 9 first (current Gmail location as of March 2026)
              if (g[9] && typeof g[9] === 'string' && /^[a-f0-9]{8,16}$/.test(g[9])) {
                return g[9];
              }

              // Check index 10 with validation (older Gmail versions)
              if (g[10] && typeof g[10] === 'string' && /^[a-f0-9]{8,16}$/.test(g[10])) {
                return g[10];
              }

              // Fallback: scan all indices for hex string that looks like ik
              for (let i = 0; i < g.length; i++) {
                if (typeof g[i] === 'string' && /^[a-f0-9]{8,16}$/.test(g[i])) {
                  return g[i];
                }
              }
            }
          } catch { /* not available */ }

          try {
            // Alternate global used in some Gmail builds
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const gj = (window as any).GM_JSPB_GLOBALS;
            if (gj && Array.isArray(gj)) {
              for (let i = 0; i < gj.length; i++) {
                if (typeof gj[i] === 'string' && /^[a-f0-9]{8,16}$/.test(gj[i])) {
                  return gj[i];
                }
              }
            }
          } catch { /* not available */ }

          return null;
        },
      });

      const ik = results?.[0]?.result as string | null;
      log.debug(`EXTRACT_IK result: ${ik ? `found (${ik})` : 'not found'}`, 'background');
      return { ik };
    } catch (err) {
      log.warn('EXTRACT_IK failed', 'background', err);
      return { ik: null };
    }
  });
});

// ---------------------------------------------------------------------------
// Batch Processing
// ---------------------------------------------------------------------------

/**
 * Process senders sequentially. Each sender goes through Path A/B/C
 * based on their detected path from the scan.
 */
async function processBatch(senderIds: string[]): Promise<void> {
  for (const senderId of senderIds) {
    if (batchCancelled) {
      log.info('Batch cancelled, stopping', 'background');
      try {
        controller.cancel();
      } catch {
        // May already be in RESULTS
      }
      await persistState();
      stopKeepAlive();
      broadcastProgress();
      return;
    }

    const sender = senderMap.get(senderId);
    if (!sender) {
      log.warn(`Sender ${senderId} not found in map, skipping`, 'background');
      controller.recordResult({
        senderId,
        path: 'C',
        outcome: 'failed',
        method: 'Unknown sender',
        summary: 'Sender data not found',
        domSnapshot: null,
        screenshotDataUrl: null,
        pauseReason: null,
        timestamp: Date.now(),
        durationMs: 0,
      });
      await persistState();
      broadcastProgress();
      continue;
    }

    // Check blocklist
    if (await isSenderBlocked(sender.senderDomain)) {
      log.info(`Sender ${sender.senderEmail} is blocked, skipping`, 'background');
      controller.recordResult({
        senderId,
        path: 'C',
        outcome: 'skipped',
        method: 'Blocklist',
        summary: 'Sender is on the blocklist',
        domSnapshot: null,
        screenshotDataUrl: null,
        pauseReason: null,
        timestamp: Date.now(),
        durationMs: 0,
      });
      await persistState();
      broadcastProgress();
      continue;
    }

    // Notify UI that we're starting this sender
    broadcastAttempt(senderId, sender.detectedPath);

    let result: AttemptResult;

    try {
      result = await executeSender(sender);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log.error(`Error processing ${sender.senderEmail}: ${message}`, 'background');
      result = {
        senderId,
        path: sender.detectedPath,
        outcome: 'failed',
        method: `Path ${sender.detectedPath} — error`,
        summary: message,
        domSnapshot: null,
        screenshotDataUrl: null,
        pauseReason: null,
        timestamp: Date.now(),
        durationMs: 0,
      };
    }

    // Check if this result requires pausing for user
    if (result.outcome === 'needs_user_confirmation' && result.pauseReason) {
      log.info(`Pausing for user: ${result.pauseReason}`, 'background');
      controller.pauseForUser(
        senderId,
        result.pauseReason,
        result.screenshotDataUrl,
        sender.listUnsubscribeUrl || sender.bodyUnsubLink,
      );
      await persistState();
      broadcastProgress();

      // Send the result to UI for user review
      try {
        await sendMessage('UNSUB_RESULT', { senderId, result });
      } catch {
        // Popup may not be open
      }

      // Stop processing — will resume when USER_CONFIRM or BATCH_RESUME is received
      return;
    }

    // Record result and continue
    controller.recordResult(result);
    await persistState();
    broadcastProgress();

    // Log to audit trail
    try {
      await logAttempt(sender, result);
    } catch (err) {
      log.warn('Failed to write audit log', 'background', err);
      // Don't block batch on storage errors
    }

    // Broadcast individual result
    try {
      await sendMessage('UNSUB_RESULT', { senderId, result });
    } catch {
      // Popup may not be open
    }
  }

  // Batch complete — check if controller already moved to RESULTS (from recordResult)
  if (controller.state === 'RESULTS') {
    log.info('Batch complete', 'background');
    stopKeepAlive();
    await persistState();
    broadcastProgress();

    // Check storage health
    try {
      const stats = await getStats();
      if (stats.usagePercent >= 80) {
        try {
          await sendMessage('STORAGE_WARNING', {
            usagePercent: stats.usagePercent,
            message: `Storage is ${stats.usagePercent}% full. Old entries may be purged.`,
          });
        } catch {
          // Popup may not be open
        }
        await enforceRetention();
      }
    } catch {
      // Non-critical
    }
  }
}

/**
 * Execute the unsubscribe for a single sender based on detected path.
 */
async function executeSender(sender: SenderRecord): Promise<AttemptResult> {
  const { detectedPath, id: senderId } = sender;

  switch (detectedPath) {
    case 'A': {
      // Path A: RFC 8058 one-click POST
      const url = sender.listUnsubscribeUrl;
      if (!url) {
        // No List-Unsubscribe URL — check if we have a body link to fall back to Path B
        const fallbackUrl = sender.bodyUnsubLink;
        if (fallbackUrl) {
          log.info(`Path A failed (no URL), falling back to Path B with body link for ${sender.senderEmail}`, 'background');
          return navigateAndExecute(fallbackUrl, senderId);
        }
        return {
          senderId,
          path: 'A',
          outcome: 'failed',
          method: 'RFC 8058 — no URL',
          summary: 'No List-Unsubscribe URL available and no body link fallback',
          domSnapshot: null,
          screenshotDataUrl: null,
          pauseReason: null,
          timestamp: Date.now(),
          durationMs: 0,
        };
      }
      log.info(`Path A: RFC 8058 POST for ${sender.senderEmail}`, 'background');
      return executeOneClick(url, senderId);
    }

    case 'B': {
      // Path B: Browser navigation + page agent
      const url = sender.bodyUnsubLink || sender.listUnsubscribeUrl;
      if (!url) {
        return {
          senderId,
          path: 'B',
          outcome: 'failed',
          method: 'Browser nav — no URL',
          summary: 'No unsubscribe URL available for browser navigation',
          domSnapshot: null,
          screenshotDataUrl: null,
          pauseReason: null,
          timestamp: Date.now(),
          durationMs: 0,
        };
      }
      log.info(`Path B: Browser nav for ${sender.senderEmail} → ${url}`, 'background');
      return navigateAndExecute(url, senderId);
    }

    case 'C': {
      // Path C: Requires manual user interaction
      log.info(`Path C: Manual review needed for ${sender.senderEmail}`, 'background');
      return {
        senderId,
        path: 'C',
        outcome: 'needs_user_confirmation',
        method: 'Manual review required',
        summary: 'Complex unsubscribe flow — requires manual steps',
        domSnapshot: null,
        screenshotDataUrl: null,
        pauseReason: 'ambiguous',
        timestamp: Date.now(),
        durationMs: 0,
      };
    }

    default:
      return {
        senderId,
        path: 'C',
        outcome: 'failed',
        method: 'Unknown path',
        summary: `Unknown detection path: ${detectedPath}`,
        domSnapshot: null,
        screenshotDataUrl: null,
        pauseReason: null,
        timestamp: Date.now(),
        durationMs: 0,
      };
  }
}

// ---------------------------------------------------------------------------
// State Persistence
// ---------------------------------------------------------------------------

/**
 * Persist controller state to chrome.storage.session for service worker recovery.
 */
async function persistState(): Promise<void> {
  try {
    const serialized = controller.serialize();
    await browser.storage.session.set({ [STATE_STORAGE_KEY]: serialized });
  } catch (err) {
    log.error('Failed to persist state', 'background', err);
  }
}

/**
 * Restore controller state from chrome.storage.session on service worker startup.
 */
async function restoreState(): Promise<void> {
  try {
    const data = await browser.storage.session.get(STATE_STORAGE_KEY);
    const persisted = data[STATE_STORAGE_KEY] as PersistedState | undefined;

    if (!persisted || persisted.state === 'IDLE') {
      log.debug('No state to restore (idle or empty)', 'background');
      return;
    }

    // Non-resumable states — just reset to IDLE
    if (persisted.state === 'SCAN_ERROR' || persisted.state === 'SCANNING' || persisted.state === 'AWAITING_REVIEW') {
      log.debug(`Discarding stale state "${persisted.state}", resetting to IDLE`, 'background');
      controller.reset();
      await persistState();
      return;
    }

    log.info(`Restoring state: ${persisted.state}`, 'background');
    controller.restore(persisted);

    // If we were in the middle of processing, notify UI and set up keep-alive
    if (persisted.state === 'PROCESSING') {
      log.info('Resuming interrupted batch', 'background');
      startKeepAlive();
      broadcastProgress();

      // Resume from the next unprocessed sender
      const progress = controller.batchProgress;
      if (progress && progress.currentIndex < progress.total) {
        const remainingIds = getSenderIdsFromIndex(progress.currentIndex);
        // Note: senderMap won't be populated after restart — batch will skip
        // senders not in map. User will see "batch interrupted" in results.
        processBatch(remainingIds).catch((err) => {
          log.error('Failed to resume batch after restart', 'background', err);
        });
      }
    } else if (persisted.state === 'PAUSED_FOR_USER') {
      log.info('Restored paused state — awaiting user action', 'background');
      startKeepAlive();
      broadcastProgress();
    } else {
      broadcastProgress();
    }
  } catch (err) {
    log.error('Failed to restore state', 'background', err);
  }
}

// ---------------------------------------------------------------------------
// Keep-Alive Alarm
// ---------------------------------------------------------------------------

function startKeepAlive(): void {
  browser.alarms.create(KEEP_ALIVE_ALARM, { periodInMinutes: 0.4 }); // ~25 seconds
  log.debug('Keep-alive alarm started', 'background');
}

function stopKeepAlive(): void {
  browser.alarms.clear(KEEP_ALIVE_ALARM);
  log.debug('Keep-alive alarm stopped', 'background');
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Find the open Gmail tab, if any.
 */
async function findGmailTab(): Promise<browser.Tabs.Tab | undefined> {
  const tabs = await browser.tabs.query({ url: 'https://mail.google.com/*' });
  return tabs[0];
}

/**
 * Get remaining sender IDs from the batch starting at a given index.
 */
function getSenderIdsFromIndex(startIndex: number): string[] {
  const progress = controller.batchProgress;
  if (!progress) return [];

  // The pending sender IDs are stored in the controller's serialized state.
  // Since we can't access _pendingSenderIds directly, use the batch progress.
  const serialized = controller.serialize();
  return serialized.pendingSenderIds.slice(startIndex);
}

/**
 * Broadcast current progress to popup/UI.
 * Non-critical — swallows errors if popup isn't open.
 */
function broadcastProgress(): void {
  const progress = controller.batchProgress;
  sendMessage('PROGRESS_UPDATE', {
    progress: progress ?? {
      currentIndex: 0,
      total: 0,
      currentSenderId: null,
      results: [],
      startedAt: Date.now(),
    },
    state: controller.state,
  }).catch(() => {
    // Popup may not be open — that's fine
  });
}

/**
 * Broadcast that we're starting an unsubscribe attempt.
 */
function broadcastAttempt(senderId: string, path: 'A' | 'B' | 'C'): void {
  sendMessage('UNSUB_ATTEMPT', { senderId, path }).catch(() => {
    // Popup may not be open
  });
}
