/**
 * Page agent — injected into unsubscribe pages during Path B execution.
 *
 * This script is NOT a WXT entrypoint. It is programmatically injected
 * via chrome.scripting.executeScript() during batch processing.
 * This avoids requesting <all_urls> host permission in the manifest.
 */

// ---------------------------------------------------------------------------
// Unsubscribe keywords and patterns
// ---------------------------------------------------------------------------

const UNSUB_KEYWORDS = [
  'unsubscribe',
  'opt out',
  'opt-out',
  'remove me',
  'stop receiving',
  'stop emails',
  'stop sending',
  'cancel subscription',
  'manage preferences',
  'email preferences',
  'update preferences',
  'notification settings',
  'remove from list',
] as const;

const SUCCESS_KEYWORDS = [
  'successfully unsubscribed',
  'you have been unsubscribed',
  'you have been removed',
  'unsubscribe successful',
  'you are now unsubscribed',
  'successfully opted out',
  'successfully removed',
  'no longer receive',
  'removed from our mailing',
  'subscription cancelled',
  'subscription canceled',
  'preferences updated',
  'preferences saved',
] as const;

const LIKELY_SUCCESS_KEYWORDS = [
  'confirm',
  'thank you',
  'thanks for',
  'updated',
  'saved',
  'processed',
  'received your request',
] as const;

// ---------------------------------------------------------------------------
// Pause trigger selectors
// ---------------------------------------------------------------------------

const PAUSE_SELECTORS = {
  captcha: [
    'iframe[src*="recaptcha"]',
    'iframe[src*="hcaptcha"]',
    '.g-recaptcha',
    '.h-captcha',
    '#captcha',
    '[data-captcha]',
  ],
  login_wall: [
    'input[type="password"]',
    'form[action*="login"]',
    'form[action*="signin"]',
    'form[action*="sign-in"]',
  ],
  payment_page: [
    'input[name*="credit"]',
    'input[name*="card"]',
    '[data-stripe]',
    '.payment-form',
  ],
} as const;

const ACCOUNT_CLOSURE_PATTERNS = [
  'delete account',
  'close account',
  'deactivate account',
  'permanently remove',
  'cancel account',
];

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ElementType = 'button' | 'link' | 'form' | 'input' | 'none';

export interface ScanResult {
  found: boolean;
  element: ElementType;
  text: string;
  confidence: number;
  pauseTrigger: string | null;
  pauseReason: string | null;
}

export interface ClickResult {
  clicked: boolean;
  outcome: 'verified_success' | 'likely_success' | 'needs_user_confirmation' | 'failed';
  summary: string;
  confirmationText: string | null;
}

// ---------------------------------------------------------------------------
// Page scanning
// ---------------------------------------------------------------------------

/**
 * Scan the current page for unsubscribe-related elements.
 */
export function scanPageForUnsubscribe(): ScanResult {
  const pauseCheck = detectPauseTriggers();
  if (pauseCheck) {
    return {
      found: false,
      element: 'none',
      text: '',
      confidence: 0,
      pauseTrigger: pauseCheck.trigger,
      pauseReason: pauseCheck.reason,
    };
  }

  const candidates = findUnsubscribeCandidates();

  if (candidates.length === 0) {
    return {
      found: false,
      element: 'none',
      text: '',
      confidence: 0,
      pauseTrigger: null,
      pauseReason: null,
    };
  }

  const best = candidates[0]!;
  return {
    found: true,
    element: best.type,
    text: best.text,
    confidence: best.confidence,
    pauseTrigger: null,
    pauseReason: null,
  };
}

interface Candidate {
  element: HTMLElement;
  type: ElementType;
  text: string;
  confidence: number;
}

function findUnsubscribeCandidates(): Candidate[] {
  const candidates: Candidate[] = [];

  // Search buttons
  const buttons = document.querySelectorAll('button, input[type="submit"], input[type="button"]');
  for (const btn of buttons) {
    const text = getElementText(btn);
    const score = scoreText(text);
    if (score > 0) {
      candidates.push({
        element: btn as HTMLElement,
        type: btn.tagName === 'BUTTON' ? 'button' : 'input',
        text,
        confidence: score + 20,
      });
    }
  }

  // Search links
  const links = document.querySelectorAll('a[href]');
  for (const link of links) {
    const text = getElementText(link);
    const score = scoreText(text);
    if (score > 0) {
      candidates.push({
        element: link as HTMLElement,
        type: 'link',
        text,
        confidence: score + 10,
      });
    }
  }

  // Search forms containing unsub text
  const forms = document.querySelectorAll('form');
  for (const form of forms) {
    const formText = form.textContent?.toLowerCase() || '';
    if (UNSUB_KEYWORDS.some((kw) => formText.includes(kw))) {
      const submit = form.querySelector(
        'button[type="submit"], input[type="submit"], button:not([type])',
      );
      if (submit) {
        const text = getElementText(submit);
        candidates.push({
          element: submit as HTMLElement,
          type: 'form',
          text: text || 'Submit (in unsubscribe form)',
          confidence: scoreText(formText) + 30,
        });
      }
    }
  }

  candidates.sort((a, b) => b.confidence - a.confidence);
  return candidates;
}

function getElementText(el: Element): string {
  return (
    el.getAttribute('value') ||
    el.getAttribute('aria-label') ||
    el.textContent?.trim() ||
    ''
  ).substring(0, 200);
}

function scoreText(text: string): number {
  const lower = text.toLowerCase();
  let score = 0;

  for (const keyword of UNSUB_KEYWORDS) {
    if (lower.includes(keyword)) {
      if (keyword === 'unsubscribe') score += 50;
      else if (keyword === 'opt out' || keyword === 'opt-out') score += 40;
      else score += 25;
    }
  }

  if (text.length > 100) score -= 20;
  return Math.max(score, 0);
}

// ---------------------------------------------------------------------------
// Pause trigger detection
// ---------------------------------------------------------------------------

function detectPauseTriggers(): { trigger: string; reason: string } | null {
  for (const selector of PAUSE_SELECTORS.captcha) {
    if (document.querySelector(selector))
      return { trigger: 'captcha', reason: 'CAPTCHA detected' };
  }

  for (const selector of PAUSE_SELECTORS.login_wall) {
    if (document.querySelector(selector))
      return { trigger: 'login_wall', reason: 'Login form detected' };
  }

  for (const selector of PAUSE_SELECTORS.payment_page) {
    if (document.querySelector(selector))
      return { trigger: 'payment_page', reason: 'Payment form detected' };
  }

  const bodyText = document.body.textContent?.toLowerCase() || '';
  for (const pattern of ACCOUNT_CLOSURE_PATTERNS) {
    if (bodyText.includes(pattern))
      return { trigger: 'account_closure', reason: `Account closure language: "${pattern}"` };
  }

  const checkboxes = document.querySelectorAll('input[type="checkbox"]:not([hidden])');
  if (checkboxes.length >= 7)
    return {
      trigger: 'complex_preference_center',
      reason: `${checkboxes.length} checkboxes detected`,
    };

  const htmlLang = document.documentElement.getAttribute('lang');
  if (htmlLang && !htmlLang.startsWith('en'))
    return { trigger: 'non_english', reason: `Non-English page (lang="${htmlLang}")` };

  return null;
}

// ---------------------------------------------------------------------------
// Click execution
// ---------------------------------------------------------------------------

/**
 * Click the best unsubscribe candidate and check for confirmation.
 */
export async function clickUnsubscribe(): Promise<ClickResult> {
  const candidates = findUnsubscribeCandidates();
  if (candidates.length === 0) {
    return {
      clicked: false,
      outcome: 'failed',
      summary: 'No unsubscribe element found',
      confirmationText: null,
    };
  }

  const best = candidates[0]!;

  try {
    best.element.click();
  } catch {
    return {
      clicked: false,
      outcome: 'failed',
      summary: 'Click failed — element not interactable',
      confirmationText: null,
    };
  }

  // Wait for page to update
  await new Promise((resolve) => setTimeout(resolve, 2000));

  return extractConfirmation();
}

/**
 * Check the current page for unsubscribe confirmation signals.
 */
export function extractConfirmation(): ClickResult {
  const bodyText = document.body.textContent?.toLowerCase() || '';

  for (const keyword of SUCCESS_KEYWORDS) {
    if (bodyText.includes(keyword)) {
      return {
        clicked: true,
        outcome: 'verified_success',
        summary: `Confirmed: "${keyword}"`,
        confirmationText: keyword,
      };
    }
  }

  for (const keyword of LIKELY_SUCCESS_KEYWORDS) {
    if (bodyText.includes(keyword)) {
      return {
        clicked: true,
        outcome: 'likely_success',
        summary: `Likely success: "${keyword}"`,
        confirmationText: keyword,
      };
    }
  }

  return {
    clicked: true,
    outcome: 'needs_user_confirmation',
    summary: 'Clicked but no confirmation text detected',
    confirmationText: null,
  };
}

// ---------------------------------------------------------------------------
// DOM snapshot
// ---------------------------------------------------------------------------

/**
 * Capture a DOM snapshot with metadata. Truncated to 50KB.
 */
export function captureDomSnapshot(): string {
  const metadata = [
    `<!-- URL: ${window.location.href} -->`,
    `<!-- Title: ${document.title} -->`,
    `<!-- Timestamp: ${new Date().toISOString()} -->`,
  ].join('\n');

  const body = document.body.innerHTML;
  const MAX_BODY = 48 * 1024;
  const truncated =
    body.length > MAX_BODY ? body.substring(0, MAX_BODY) + '\n<!-- truncated -->' : body;

  return `${metadata}\n${truncated}`;
}
