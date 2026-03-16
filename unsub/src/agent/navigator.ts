/**
 * Tab navigator — orchestrates Path B browser-based unsubscribe.
 *
 * Flow: open tab → wait for load → inject page-agent → scan → click → screenshot → close.
 * Runs in the service worker. Uses chrome.tabs + chrome.scripting (no chrome.debugger).
 */

import { log } from '../utils/logger';
import type { AttemptResult, PauseReason } from '../types/state';

/** Maximum time to wait for page load (ms) */
const PAGE_LOAD_TIMEOUT = 15000;
/** Wait after page load before injecting (ms) */
const INJECT_DELAY = 500;

/**
 * Navigate to an unsubscribe URL, inject the page agent, and execute.
 *
 * @param url - The unsubscribe page URL
 * @param senderId - The sender being unsubscribed
 * @returns AttemptResult with outcome, proof, and optional pause reason
 */
export async function navigateAndExecute(
  url: string,
  senderId: string,
): Promise<AttemptResult> {
  const startTime = Date.now();
  let tabId: number | null = null;

  try {
    // Step 1: Open tab (in background)
    log.info(`Opening tab for ${url}`, 'navigator');
    const tab = await browser.tabs.create({ url, active: false });
    tabId = tab.id ?? null;

    if (tabId == null) {
      return makeResult(senderId, startTime, 'failed', 'Failed to create tab');
    }

    // Step 2: Wait for page to load
    await waitForPageLoad(tabId);
    await sleep(INJECT_DELAY);

    // Step 3: Inject page agent and scan
    log.info('Injecting page agent', 'navigator');
    const scanResults = await browser.scripting.executeScript({
      target: { tabId },
      func: injectedScan,
    });

    const scanResult = scanResults[0]?.result as InjectedScanResult | undefined;
    if (!scanResult) {
      return makeResult(senderId, startTime, 'failed', 'Page agent injection failed');
    }

    // Step 4: Check for pause triggers
    if (scanResult.pauseTrigger) {
      const screenshot = await captureScreenshot(tabId);
      return {
        senderId,
        path: 'B',
        outcome: 'needs_user_confirmation',
        method: `Browser nav → paused (${scanResult.pauseTrigger})`,
        summary: scanResult.pauseReason || 'Pause trigger detected',
        domSnapshot: scanResult.domSnapshot,
        screenshotDataUrl: screenshot,
        pauseReason: scanResult.pauseTrigger as PauseReason,
        timestamp: Date.now(),
        durationMs: Date.now() - startTime,
      };
    }

    // Step 5: No unsubscribe element found
    if (!scanResult.found) {
      const screenshot = await captureScreenshot(tabId);
      return {
        senderId,
        path: 'B',
        outcome: 'needs_user_confirmation',
        method: 'Browser nav → no element found',
        summary: 'Could not find an unsubscribe button or link',
        domSnapshot: scanResult.domSnapshot,
        screenshotDataUrl: screenshot,
        pauseReason: 'ambiguous',
        timestamp: Date.now(),
        durationMs: Date.now() - startTime,
      };
    }

    // Step 6: Click the unsubscribe element
    log.info(`Found "${scanResult.elementText}" — clicking`, 'navigator');
    const clickResults = await browser.scripting.executeScript({
      target: { tabId },
      func: injectedClick,
    });

    const clickResult = clickResults[0]?.result as InjectedClickResult | undefined;
    if (!clickResult || !clickResult.clicked) {
      return makeResult(senderId, startTime, 'failed', clickResult?.summary || 'Click failed');
    }

    // Step 7: Capture proof
    const screenshot = await captureScreenshot(tabId);
    const snapshotResults = await browser.scripting.executeScript({
      target: { tabId },
      func: injectedSnapshot,
    });
    const domSnapshot = (snapshotResults[0]?.result as string) || null;

    return {
      senderId,
      path: 'B',
      outcome: clickResult.outcome,
      method: `Browser nav → clicked "${scanResult.elementText}"`,
      summary: clickResult.summary,
      domSnapshot,
      screenshotDataUrl: screenshot,
      pauseReason: null,
      timestamp: Date.now(),
      durationMs: Date.now() - startTime,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.error(`Navigation failed: ${message}`, 'navigator');
    return makeResult(senderId, startTime, 'failed', `Navigation error: ${message}`);
  } finally {
    // Clean up: close the tab
    if (tabId != null) {
      try {
        await browser.tabs.remove(tabId);
      } catch {
        // Tab may already be closed
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Injected functions (run in page context via chrome.scripting.executeScript)
// ---------------------------------------------------------------------------

interface InjectedScanResult {
  found: boolean;
  elementType: string;
  elementText: string;
  confidence: number;
  pauseTrigger: string | null;
  pauseReason: string | null;
  domSnapshot: string | null;
}

interface InjectedClickResult {
  clicked: boolean;
  outcome: 'verified_success' | 'likely_success' | 'needs_user_confirmation' | 'failed';
  summary: string;
}

/**
 * Injected into the page to scan for unsubscribe elements.
 * Self-contained — cannot import modules.
 */
function injectedScan(): InjectedScanResult {
  const KEYWORDS = [
    'unsubscribe', 'opt out', 'opt-out', 'remove me', 'stop receiving',
    'stop emails', 'cancel subscription', 'manage preferences',
  ];

  const CAPTCHA_SELECTORS = [
    'iframe[src*="recaptcha"]', 'iframe[src*="hcaptcha"]',
    '.g-recaptcha', '.h-captcha', '#captcha',
  ];

  const LOGIN_SELECTORS = [
    'input[type="password"]', 'form[action*="login"]',
    'form[action*="signin"]',
  ];

  const CLOSURE_PATTERNS = [
    'delete account', 'close account', 'deactivate account',
  ];

  // Pause triggers
  for (const sel of CAPTCHA_SELECTORS) {
    if (document.querySelector(sel))
      return { found: false, elementType: 'none', elementText: '', confidence: 0, pauseTrigger: 'captcha', pauseReason: 'CAPTCHA detected', domSnapshot: null };
  }
  for (const sel of LOGIN_SELECTORS) {
    if (document.querySelector(sel))
      return { found: false, elementType: 'none', elementText: '', confidence: 0, pauseTrigger: 'login_wall', pauseReason: 'Login form detected', domSnapshot: null };
  }
  const bodyText = document.body?.textContent?.toLowerCase() || '';
  for (const p of CLOSURE_PATTERNS) {
    if (bodyText.includes(p))
      return { found: false, elementType: 'none', elementText: '', confidence: 0, pauseTrigger: 'account_closure', pauseReason: `"${p}" detected`, domSnapshot: null };
  }
  const checkboxes = document.querySelectorAll('input[type="checkbox"]:not([hidden])');
  if (checkboxes.length >= 7)
    return { found: false, elementType: 'none', elementText: '', confidence: 0, pauseTrigger: 'complex_preference_center', pauseReason: `${checkboxes.length} checkboxes`, domSnapshot: null };

  const lang = document.documentElement.getAttribute('lang');
  if (lang && !lang.startsWith('en'))
    return { found: false, elementType: 'none', elementText: '', confidence: 0, pauseTrigger: 'non_english', pauseReason: `lang="${lang}"`, domSnapshot: null };

  // Find candidates
  type Cand = { el: HTMLElement; type: string; text: string; score: number };
  const candidates: Cand[] = [];

  function getText(el: Element): string {
    return (el.getAttribute('value') || el.getAttribute('aria-label') || el.textContent?.trim() || '').substring(0, 200);
  }

  function score(text: string): number {
    const l = text.toLowerCase();
    let s = 0;
    for (const kw of KEYWORDS) {
      if (l.includes(kw)) s += kw === 'unsubscribe' ? 50 : 25;
    }
    if (text.length > 100) s -= 20;
    return Math.max(s, 0);
  }

  document.querySelectorAll('button, input[type="submit"], input[type="button"]').forEach((el) => {
    const t = getText(el); const s = score(t);
    if (s > 0) candidates.push({ el: el as HTMLElement, type: 'button', text: t, score: s + 20 });
  });

  document.querySelectorAll('a[href]').forEach((el) => {
    const t = getText(el); const s = score(t);
    if (s > 0) candidates.push({ el: el as HTMLElement, type: 'link', text: t, score: s + 10 });
  });

  document.querySelectorAll('form').forEach((form) => {
    const ft = form.textContent?.toLowerCase() || '';
    if (KEYWORDS.some((kw) => ft.includes(kw))) {
      const sub = form.querySelector('button[type="submit"], input[type="submit"], button:not([type])');
      if (sub) candidates.push({ el: sub as HTMLElement, type: 'form', text: getText(sub) || 'Submit', score: score(ft) + 30 });
    }
  });

  candidates.sort((a, b) => b.score - a.score);

  // Snapshot
  const body = document.body?.innerHTML || '';
  const snap = body.length > 50000 ? body.substring(0, 50000) : body;

  if (candidates.length === 0) {
    return { found: false, elementType: 'none', elementText: '', confidence: 0, pauseTrigger: null, pauseReason: null, domSnapshot: snap };
  }

  const best = candidates[0]!;
  return { found: true, elementType: best.type, elementText: best.text, confidence: best.score, pauseTrigger: null, pauseReason: null, domSnapshot: snap };
}

/**
 * Injected into the page to click the best unsubscribe element.
 */
function injectedClick(): InjectedClickResult {
  const KEYWORDS = ['unsubscribe', 'opt out', 'opt-out', 'remove me', 'stop receiving', 'stop emails', 'cancel subscription'];
  const SUCCESS = ['successfully unsubscribed', 'you have been unsubscribed', 'you have been removed', 'unsubscribe successful', 'you are now unsubscribed', 'no longer receive', 'subscription cancelled'];
  const LIKELY = ['confirm', 'thank you', 'updated', 'saved', 'processed'];

  function getText(el: Element): string {
    return (el.getAttribute('value') || el.getAttribute('aria-label') || el.textContent?.trim() || '').substring(0, 200);
  }
  function score(text: string): number {
    const l = text.toLowerCase(); let s = 0;
    for (const kw of KEYWORDS) { if (l.includes(kw)) s += kw === 'unsubscribe' ? 50 : 25; }
    if (text.length > 100) s -= 20;
    return Math.max(s, 0);
  }

  type C = { el: HTMLElement; score: number };
  const cands: C[] = [];
  document.querySelectorAll('button, input[type="submit"], input[type="button"]').forEach((el) => {
    const s = score(getText(el)); if (s > 0) cands.push({ el: el as HTMLElement, score: s + 20 });
  });
  document.querySelectorAll('a[href]').forEach((el) => {
    const s = score(getText(el)); if (s > 0) cands.push({ el: el as HTMLElement, score: s + 10 });
  });
  document.querySelectorAll('form').forEach((form) => {
    const ft = form.textContent?.toLowerCase() || '';
    if (KEYWORDS.some((kw) => ft.includes(kw))) {
      const sub = form.querySelector('button[type="submit"], input[type="submit"], button:not([type])');
      if (sub) cands.push({ el: sub as HTMLElement, score: score(ft) + 30 });
    }
  });
  cands.sort((a, b) => b.score - a.score);

  if (cands.length === 0)
    return { clicked: false, outcome: 'failed', summary: 'No element found' };

  try { cands[0]!.el.click(); } catch {
    return { clicked: false, outcome: 'failed', summary: 'Click failed' };
  }

  // Check page immediately (caller will re-check after delay)
  const bodyText = document.body?.textContent?.toLowerCase() || '';
  for (const kw of SUCCESS) {
    if (bodyText.includes(kw))
      return { clicked: true, outcome: 'verified_success', summary: `Confirmed: "${kw}"` };
  }
  for (const kw of LIKELY) {
    if (bodyText.includes(kw))
      return { clicked: true, outcome: 'likely_success', summary: `Likely: "${kw}"` };
  }

  return { clicked: true, outcome: 'needs_user_confirmation', summary: 'Clicked, no confirmation detected' };
}

/**
 * Injected into the page to capture a DOM snapshot.
 */
function injectedSnapshot(): string {
  const meta = `<!-- URL: ${window.location.href} -->\n<!-- Title: ${document.title} -->\n<!-- Time: ${new Date().toISOString()} -->`;
  const body = document.body?.innerHTML || '';
  const max = 48 * 1024;
  return meta + '\n' + (body.length > max ? body.substring(0, max) + '\n<!-- truncated -->' : body);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Wait for a tab to finish loading */
function waitForPageLoad(tabId: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      browser.tabs.onUpdated.removeListener(listener);
      reject(new Error('Page load timed out'));
    }, PAGE_LOAD_TIMEOUT);

    function listener(
      updatedTabId: number,
      changeInfo: { status?: string },
    ) {
      if (updatedTabId === tabId && changeInfo.status === 'complete') {
        clearTimeout(timeout);
        browser.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    }

    browser.tabs.onUpdated.addListener(listener);
  });
}

/** Capture a screenshot of the active tab in the tab's window */
async function captureScreenshot(tabId: number): Promise<string | null> {
  try {
    // Need to briefly activate the tab to capture it
    const tab = await browser.tabs.get(tabId);
    if (tab.windowId == null) return null;

    await browser.tabs.update(tabId, { active: true });
    await sleep(300); // brief pause for render

    const dataUrl = await browser.tabs.captureVisibleTab(tab.windowId, {
      format: 'jpeg',
      quality: 70,
    });
    return dataUrl;
  } catch (err) {
    log.warn('Screenshot capture failed', 'navigator', err);
    return null;
  }
}

function makeResult(
  senderId: string,
  startTime: number,
  outcome: 'failed',
  summary: string,
): AttemptResult {
  return {
    senderId,
    path: 'B',
    outcome,
    method: 'Browser navigation',
    summary,
    domSnapshot: null,
    screenshotDataUrl: null,
    pauseReason: null,
    timestamp: Date.now(),
    durationMs: Date.now() - startTime,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
