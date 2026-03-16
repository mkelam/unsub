/**
 * Popup script — controls scan/batch UI and communicates with service worker.
 */

import { sendMessage, validateMessage } from '../../src/utils/messaging';
import type { SenderGroup, SenderRecord, AgentState, BatchProgress, AttemptResult } from '../../src/types/state';

// ---------------------------------------------------------------------------
// DOM Elements
// ---------------------------------------------------------------------------

const $ = (id: string) => document.getElementById(id)!;

const stateBadge = $('state-badge');
const errorSection = $('error-section');
const idleSection = $('idle-section');
const scanningSection = $('scanning-section');
const reviewSection = $('review-section');
const processingSection = $('processing-section');
const pausedSection = $('paused-section');
const resultsSection = $('results-section');

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

let allSenders: SenderRecord[] = [];
let selectedIds = new Set<string>();

// ---------------------------------------------------------------------------
// Section Visibility
// ---------------------------------------------------------------------------

const sections = [idleSection, scanningSection, reviewSection, processingSection, pausedSection, resultsSection];

function showSection(section: HTMLElement): void {
  for (const s of sections) s.classList.add('hidden');
  section.classList.remove('hidden');
}

function updateStateBadge(state: AgentState): void {
  const labels: Record<AgentState, [string, string]> = {
    IDLE: ['Idle', 'state-idle'],
    SCANNING: ['Scanning', 'state-scanning'],
    SCAN_ERROR: ['Error', 'state-error'],
    AWAITING_REVIEW: ['Review', 'state-review'],
    PROCESSING: ['Processing', 'state-processing'],
    PAUSED_FOR_USER: ['Paused', 'state-paused'],
    RESULTS: ['Results', 'state-results'],
  };
  const [label, cls] = labels[state] || ['Unknown', 'state-idle'];
  stateBadge.textContent = label;
  stateBadge.className = `state-badge ${cls}`;
}

function showError(message: string): void {
  errorSection.textContent = message;
  errorSection.classList.remove('hidden');
}

function clearError(): void {
  errorSection.classList.add('hidden');
}

// ---------------------------------------------------------------------------
// Scan Flow
// ---------------------------------------------------------------------------

$('btn-scan').addEventListener('click', async () => {
  clearError();
  showSection(scanningSection);
  updateStateBadge('SCANNING');

  try {
    const response = await sendMessage('SCAN_START', undefined) as { error?: string };
    if (response?.error) {
      showError(response.error);
      showSection(idleSection);
      updateStateBadge('IDLE');
    }
  } catch (err) {
    showError(err instanceof Error ? err.message : 'Scan failed');
    showSection(idleSection);
    updateStateBadge('IDLE');
  }
});

// ---------------------------------------------------------------------------
// Review Flow
// ---------------------------------------------------------------------------

function renderSenderList(groups: SenderGroup[]): void {
  allSenders = groups.flatMap((g) => g.senders);
  selectedIds = new Set(allSenders.map((s) => s.id));

  $('sender-count').textContent = String(allSenders.length);

  // Path breakdown
  const pathA = allSenders.filter((s) => s.detectedPath === 'A').length;
  const pathB = allSenders.filter((s) => s.detectedPath === 'B').length;
  const pathC = allSenders.filter((s) => s.detectedPath === 'C').length;
  $('path-breakdown').innerHTML = [
    `<strong>${pathA}</strong> one-click (Path A)`,
    `<strong>${pathB}</strong> browser nav (Path B)`,
    `<strong>${pathC}</strong> manual review (Path C)`,
  ].join(' · ');

  // Render sender list
  const list = $('sender-list');
  list.innerHTML = '';

  for (const sender of allSenders) {
    const item = document.createElement('div');
    item.className = 'sender-item';

    const pathClass = sender.detectedPath === 'A' ? 'path-a' : sender.detectedPath === 'B' ? 'path-b' : 'path-c';

    item.innerHTML = `
      <input type="checkbox" data-sender-id="${sender.id}" checked />
      <div class="sender-info">
        <div class="sender-name">${escapeHtml(sender.senderName || sender.senderEmail)}</div>
        <div class="sender-meta">${escapeHtml(sender.senderEmail)} · ${sender.messageCount} msgs · ${sender.confidenceScore}%</div>
      </div>
      <span class="path-badge ${pathClass}">Path ${sender.detectedPath}</span>
    `;

    const checkbox = item.querySelector('input')!;
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) selectedIds.add(sender.id);
      else selectedIds.delete(sender.id);
      updateSelectedCount();
    });

    list.appendChild(item);
  }

  updateSelectedCount();
}

function updateSelectedCount(): void {
  $('selected-count').textContent = String(selectedIds.size);
  ($('btn-batch') as HTMLButtonElement).disabled = selectedIds.size === 0;
}

$('btn-select-all').addEventListener('click', () => {
  selectedIds = new Set(allSenders.map((s) => s.id));
  $('sender-list').querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((cb) => (cb.checked = true));
  updateSelectedCount();
});

$('btn-deselect-all').addEventListener('click', () => {
  selectedIds.clear();
  $('sender-list').querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((cb) => (cb.checked = false));
  updateSelectedCount();
});

$('btn-rescan').addEventListener('click', () => {
  $('btn-scan').click();
});

$('btn-export').addEventListener('click', async () => {
  try {
    clearError();
    const response = await sendMessage('EXPORT_SCAN', undefined) as {
      error?: string;
      status?: string;
      filename?: string;
      senderCount?: number;
      pathDistribution?: {
        pathA: number;
        pathB: number;
        pathC: number;
        pathAPercent: number;
        pathBPercent: number;
        pathCPercent: number;
      };
    };

    if (response?.error) {
      showError(response.error);
    } else if (response?.status === 'exported') {
      // Show success message briefly
      const exportBtn = $('btn-export') as HTMLButtonElement;
      const originalText = exportBtn.textContent;
      exportBtn.textContent = `✓ Exported ${response.senderCount} senders`;
      exportBtn.disabled = true;
      setTimeout(() => {
        exportBtn.textContent = originalText;
        exportBtn.disabled = false;
      }, 3000);

      console.log('[Unsub Export] Saved to:', response.filename);
      console.log('[Unsub Export] Path distribution:', response.pathDistribution);
    }
  } catch (err) {
    showError(err instanceof Error ? err.message : 'Export failed');
  }
});

// ---------------------------------------------------------------------------
// Batch Flow
// ---------------------------------------------------------------------------

$('btn-batch').addEventListener('click', async () => {
  if (selectedIds.size === 0) return;

  clearError();
  showSection(processingSection);
  updateStateBadge('PROCESSING');
  updateBatchProgress(null);

  try {
    const response = await sendMessage('BATCH_START', { senderIds: [...selectedIds] }) as { error?: string };
    if (response?.error) {
      showError(response.error);
      showSection(reviewSection);
      updateStateBadge('AWAITING_REVIEW');
    }
  } catch (err) {
    showError(err instanceof Error ? err.message : 'Batch start failed');
    showSection(reviewSection);
    updateStateBadge('AWAITING_REVIEW');
  }
});

$('btn-cancel').addEventListener('click', async () => {
  try {
    await sendMessage('BATCH_CANCEL', undefined);
  } catch {
    // Best effort
  }
});

function updateBatchProgress(progress: BatchProgress | null): void {
  if (!progress) {
    $('batch-progress-bar').style.width = '0%';
    $('batch-progress-text').textContent = 'Starting...';
    $('current-sender-text').textContent = 'Preparing...';
    return;
  }

  const pct = progress.total > 0 ? Math.round((progress.currentIndex / progress.total) * 100) : 0;
  $('batch-progress-bar').style.width = `${pct}%`;
  $('batch-progress-text').textContent = `${progress.currentIndex} / ${progress.total}`;

  if (progress.currentSenderId) {
    const sender = allSenders.find((s) => s.id === progress.currentSenderId);
    $('current-sender-text').textContent = sender
      ? `Processing: ${sender.senderName || sender.senderEmail}`
      : `Processing: ${progress.currentSenderId}`;
  }
}

// ---------------------------------------------------------------------------
// Paused Flow
// ---------------------------------------------------------------------------

let pausedSenderId: string | null = null;

function showPauseScreen(senderId: string, reason: string, screenshot: string | null): void {
  pausedSenderId = senderId;
  $('pause-reason-text').textContent = reason;

  const img = $('pause-screenshot') as HTMLImageElement;
  if (screenshot) {
    img.src = screenshot;
    img.style.display = 'block';
  } else {
    img.style.display = 'none';
  }
}

$('btn-confirm-unsub').addEventListener('click', async () => {
  if (!pausedSenderId) return;
  try {
    await sendMessage('USER_CONFIRM', { senderId: pausedSenderId, confirmed: true });
    showSection(processingSection);
    updateStateBadge('PROCESSING');
  } catch {
    showError('Failed to confirm');
  }
});

$('btn-skip').addEventListener('click', async () => {
  if (!pausedSenderId) return;
  try {
    await sendMessage('USER_CONFIRM', { senderId: pausedSenderId, confirmed: false });
    showSection(processingSection);
    updateStateBadge('PROCESSING');
  } catch {
    showError('Failed to skip');
  }
});

$('btn-block').addEventListener('click', async () => {
  if (!pausedSenderId) return;
  const sender = allSenders.find((s) => s.id === pausedSenderId);
  if (sender) {
    try {
      await sendMessage('USER_BLOCK_SENDER', { senderDomain: sender.senderDomain });
    } catch {
      // Best effort
    }
  }
  try {
    await sendMessage('USER_CONFIRM', { senderId: pausedSenderId, confirmed: false });
    showSection(processingSection);
    updateStateBadge('PROCESSING');
  } catch {
    showError('Failed to block and skip');
  }
});

// ---------------------------------------------------------------------------
// Results Flow
// ---------------------------------------------------------------------------

function renderResults(results: AttemptResult[]): void {
  const verified = results.filter((r) => r.outcome === 'verified_success').length;
  const likely = results.filter((r) => r.outcome === 'likely_success').length;
  const needsConfirm = results.filter((r) => r.outcome === 'needs_user_confirmation').length;
  const failed = results.filter((r) => r.outcome === 'failed').length;
  const skipped = results.filter((r) => r.outcome === 'skipped').length;

  $('results-summary').innerHTML = [
    `<strong>${verified}</strong> verified`,
    `<strong>${likely}</strong> likely`,
    `<strong>${needsConfirm}</strong> needs review`,
    `<strong>${failed}</strong> failed`,
    skipped > 0 ? `<strong>${skipped}</strong> skipped` : '',
  ].filter(Boolean).join(' · ');

  const list = $('results-list');
  list.innerHTML = '';

  for (const result of results) {
    const row = document.createElement('div');
    row.className = 'result-row';

    const icon =
      result.outcome === 'verified_success' ? '&#x2705;' :
      result.outcome === 'likely_success' ? '&#x2714;' :
      result.outcome === 'needs_user_confirmation' ? '&#x26A0;' :
      result.outcome === 'skipped' ? '&#x23ED;' :
      '&#x274C;';

    const sender = allSenders.find((s) => s.id === result.senderId);
    const name = sender ? (sender.senderName || sender.senderEmail) : result.senderId;

    row.innerHTML = `
      <span class="result-icon">${icon}</span>
      <span class="result-text">${escapeHtml(name)}: ${escapeHtml(result.summary)}</span>
    `;
    list.appendChild(row);
  }
}

$('btn-done').addEventListener('click', () => {
  showSection(idleSection);
  updateStateBadge('IDLE');
  $('stats-count').textContent = String(allSenders.length);
});

// ---------------------------------------------------------------------------
// Message Listener — receive progress updates from service worker
// ---------------------------------------------------------------------------

browser.runtime.onMessage.addListener((raw: unknown) => {
  const msg = validateMessage(raw);
  if (!msg) return;

  switch (msg.type) {
    case 'SCAN_RESULTS': {
      const payload = msg.payload as { groups: SenderGroup[] };
      showSection(reviewSection);
      updateStateBadge('AWAITING_REVIEW');
      renderSenderList(payload.groups);
      break;
    }

    case 'SCAN_ERROR': {
      const payload = msg.payload as { error: string };
      showError(payload.error);
      showSection(idleSection);
      updateStateBadge('SCAN_ERROR');
      break;
    }

    case 'PROGRESS_UPDATE': {
      const payload = msg.payload as { progress: BatchProgress; state: AgentState };
      updateStateBadge(payload.state);

      switch (payload.state) {
        case 'SCANNING':
          showSection(scanningSection);
          break;
        case 'AWAITING_REVIEW':
          showSection(reviewSection);
          break;
        case 'PROCESSING':
          showSection(processingSection);
          updateBatchProgress(payload.progress);
          break;
        case 'PAUSED_FOR_USER':
          showSection(pausedSection);
          break;
        case 'RESULTS':
          showSection(resultsSection);
          renderResults(payload.progress.results);
          break;
        default:
          showSection(idleSection);
      }
      break;
    }

    case 'UNSUB_RESULT': {
      const payload = msg.payload as { senderId: string; result: AttemptResult };
      // If the result has a pause reason and we're paused, show the pause screen
      if (payload.result.pauseReason) {
        showPauseScreen(
          payload.senderId,
          payload.result.summary,
          payload.result.screenshotDataUrl,
        );
      }
      break;
    }

    case 'STORAGE_WARNING': {
      const payload = msg.payload as { message: string };
      showError(payload.message);
      break;
    }
  }
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ---------------------------------------------------------------------------
// Init — request current state from service worker on popup open
// ---------------------------------------------------------------------------

async function init(): Promise<void> {
  // The PROGRESS_UPDATE message from broadcastProgress() will tell us the current state.
  // We can also check if there are existing scan results by requesting state.
  try {
    // Send a SCAN_START-like ping to get current state broadcast
    // Actually, we just listen — the service worker broadcasts on state changes.
    // For now, request fresh state by querying storage.
    const data = await browser.storage.session.get('unsub-agent-state');
    const state = data['unsub-agent-state'] as { state?: AgentState; batchProgress?: BatchProgress } | undefined;

    if (state?.state) {
      updateStateBadge(state.state);
      switch (state.state) {
        case 'SCANNING':
          showSection(scanningSection);
          break;
        case 'AWAITING_REVIEW':
          showSection(reviewSection);
          break;
        case 'PROCESSING':
          showSection(processingSection);
          if (state.batchProgress) updateBatchProgress(state.batchProgress);
          break;
        case 'PAUSED_FOR_USER':
          showSection(pausedSection);
          break;
        case 'RESULTS':
          showSection(resultsSection);
          if (state.batchProgress) renderResults(state.batchProgress.results);
          break;
        default:
          showSection(idleSection);
      }
    }
  } catch {
    // Fresh state — show idle
  }
}

init().catch(console.error);
