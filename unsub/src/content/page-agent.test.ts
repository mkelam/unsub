/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { scanPageForUnsubscribe, clickUnsubscribe, extractConfirmation, captureDomSnapshot } from './page-agent';

/**
 * Helper to set up a minimal DOM for testing page-agent functions.
 * page-agent runs in a real page context, so we mock the DOM via jsdom (vitest default).
 */
function setBody(html: string): void {
  document.body.innerHTML = html;
}

function setHtmlLang(lang: string | null): void {
  if (lang) {
    document.documentElement.setAttribute('lang', lang);
  } else {
    document.documentElement.removeAttribute('lang');
  }
}

describe('Page Agent — scanPageForUnsubscribe', () => {
  beforeEach(() => {
    setBody('');
    setHtmlLang('en');
  });

  it('finds an unsubscribe button', () => {
    setBody('<button>Unsubscribe</button>');
    const result = scanPageForUnsubscribe();
    expect(result.found).toBe(true);
    expect(result.element).toBe('button');
    expect(result.text).toContain('Unsubscribe');
    expect(result.confidence).toBeGreaterThan(0);
  });

  it('finds an unsubscribe link', () => {
    setBody('<a href="/unsub">Click here to unsubscribe</a>');
    const result = scanPageForUnsubscribe();
    expect(result.found).toBe(true);
    expect(result.element).toBe('link');
    expect(result.text).toContain('unsubscribe');
  });

  it('finds an opt-out button', () => {
    setBody('<button>Opt Out</button>');
    const result = scanPageForUnsubscribe();
    expect(result.found).toBe(true);
    expect(result.text).toContain('Opt Out');
  });

  it('finds a submit button in a form with unsubscribe text', () => {
    setBody(`
      <form action="/unsub">
        <p>Click below to unsubscribe from our mailing list</p>
        <button type="submit">Confirm</button>
      </form>
    `);
    const result = scanPageForUnsubscribe();
    expect(result.found).toBe(true);
    expect(result.element).toBe('form');
  });

  it('prefers buttons over links (higher confidence)', () => {
    setBody(`
      <a href="/unsub">Unsubscribe</a>
      <button>Unsubscribe</button>
    `);
    const result = scanPageForUnsubscribe();
    expect(result.found).toBe(true);
    // Button gets +20 bonus vs link +10, so button should win
    expect(result.element).toBe('button');
  });

  it('returns found=false when no unsub elements exist', () => {
    setBody('<p>Hello, this is a normal page.</p>');
    const result = scanPageForUnsubscribe();
    expect(result.found).toBe(false);
    expect(result.element).toBe('none');
    expect(result.confidence).toBe(0);
  });

  it('scores "unsubscribe" higher than other keywords', () => {
    setBody(`
      <button>Manage preferences</button>
      <a href="/unsub">Unsubscribe</a>
    `);
    const result = scanPageForUnsubscribe();
    expect(result.found).toBe(true);
    // "unsubscribe" = 50pts, "manage preferences" = 25pts
    // link bonus = 10, button bonus = 20
    // unsub link = 60, manage button = 45
    expect(result.text).toContain('Unsubscribe');
  });

  // Pause trigger tests
  it('detects CAPTCHA and pauses', () => {
    setBody('<iframe src="https://www.google.com/recaptcha/api"></iframe>');
    const result = scanPageForUnsubscribe();
    expect(result.found).toBe(false);
    expect(result.pauseTrigger).toBe('captcha');
    expect(result.pauseReason).toContain('CAPTCHA');
  });

  it('detects login wall and pauses', () => {
    setBody('<form><input type="password" /></form>');
    const result = scanPageForUnsubscribe();
    expect(result.found).toBe(false);
    expect(result.pauseTrigger).toBe('login_wall');
  });

  it('detects payment form and pauses', () => {
    setBody('<input name="credit_card_number" />');
    const result = scanPageForUnsubscribe();
    expect(result.found).toBe(false);
    expect(result.pauseTrigger).toBe('payment_page');
  });

  it('detects account closure language and pauses', () => {
    setBody('<p>Are you sure you want to delete account? This cannot be undone.</p>');
    const result = scanPageForUnsubscribe();
    expect(result.found).toBe(false);
    expect(result.pauseTrigger).toBe('account_closure');
  });

  it('detects complex preference center (7+ checkboxes) and pauses', () => {
    const checkboxes = Array.from({ length: 8 }, (_, i) =>
      `<input type="checkbox" name="pref${i}" />`
    ).join('');
    setBody(`<form>${checkboxes}</form>`);
    const result = scanPageForUnsubscribe();
    expect(result.found).toBe(false);
    expect(result.pauseTrigger).toBe('complex_preference_center');
    expect(result.pauseReason).toContain('8');
  });

  it('detects non-English page and pauses', () => {
    setHtmlLang('de');
    setBody('<button>Abmelden</button>');
    const result = scanPageForUnsubscribe();
    expect(result.found).toBe(false);
    expect(result.pauseTrigger).toBe('non_english');
    expect(result.pauseReason).toContain('de');
  });

  it('does NOT pause for English pages', () => {
    setHtmlLang('en-US');
    setBody('<button>Unsubscribe</button>');
    const result = scanPageForUnsubscribe();
    expect(result.found).toBe(true);
    expect(result.pauseTrigger).toBeNull();
  });

  it('does not count hidden checkboxes toward preference center detection', () => {
    const hidden = Array.from({ length: 10 }, (_, i) =>
      `<input type="checkbox" name="pref${i}" hidden />`
    ).join('');
    setBody(`<form>${hidden}<button>Unsubscribe</button></form>`);
    const result = scanPageForUnsubscribe();
    // Hidden checkboxes are excluded from the count
    expect(result.pauseTrigger).not.toBe('complex_preference_center');
  });
});

describe('Page Agent — extractConfirmation', () => {
  beforeEach(() => {
    setBody('');
    setHtmlLang('en');
  });

  it('detects verified success text', () => {
    setBody('<p>You have been successfully unsubscribed from our mailing list.</p>');
    const result = extractConfirmation();
    expect(result.outcome).toBe('verified_success');
    expect(result.confirmationText).toBeTruthy();
  });

  it('detects likely success text', () => {
    setBody('<h1>Thank you!</h1><p>Your request has been processed.</p>');
    const result = extractConfirmation();
    expect(result.outcome).toBe('likely_success');
  });

  it('returns needs_user_confirmation when no signals found', () => {
    setBody('<p>Welcome to our website!</p>');
    const result = extractConfirmation();
    expect(result.outcome).toBe('needs_user_confirmation');
    expect(result.confirmationText).toBeNull();
  });

  it('detects "no longer receive" as verified success', () => {
    setBody('<p>You will no longer receive emails from this sender.</p>');
    const result = extractConfirmation();
    expect(result.outcome).toBe('verified_success');
  });
});

describe('Page Agent — captureDomSnapshot', () => {
  beforeEach(() => {
    setBody('');
  });

  it('captures body HTML with metadata', () => {
    setBody('<div>Hello World</div>');
    const snapshot = captureDomSnapshot();
    expect(snapshot).toContain('Hello World');
    expect(snapshot).toContain('<!-- URL:');
    expect(snapshot).toContain('<!-- Title:');
    expect(snapshot).toContain('<!-- Timestamp:');
  });

  it('truncates very large bodies', () => {
    const longBody = 'x'.repeat(60 * 1024);
    setBody(longBody);
    const snapshot = captureDomSnapshot();
    expect(snapshot.length).toBeLessThan(55 * 1024); // ~50KB + metadata
    expect(snapshot).toContain('<!-- truncated -->');
  });
});

describe('Page Agent — clickUnsubscribe', () => {
  beforeEach(() => {
    setBody('');
    setHtmlLang('en');
  });

  it('returns failed when no element found', async () => {
    setBody('<p>Nothing here</p>');
    const result = await clickUnsubscribe();
    expect(result.clicked).toBe(false);
    expect(result.outcome).toBe('failed');
  });

  it('clicks the best candidate', async () => {
    let clicked = false;
    setBody('<button id="unsub-btn">Unsubscribe</button>');
    const btn = document.getElementById('unsub-btn')!;
    btn.addEventListener('click', () => { clicked = true; });

    const result = await clickUnsubscribe();
    expect(clicked).toBe(true);
    expect(result.clicked).toBe(true);
  });
});
