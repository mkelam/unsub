import { describe, it, expect, vi, beforeEach } from 'vitest';
import { navigateAndExecute } from './navigator';

/**
 * Navigator tests — mock browser APIs on the WXT-provided fakeBrowser.
 */
describe('Navigator — navigateAndExecute', () => {
  beforeEach(() => {
    vi.restoreAllMocks();

    // Mock tabs API on the existing WXT fakeBrowser
    browser.tabs.create = vi.fn().mockResolvedValue({ id: 42, windowId: 1 });
    browser.tabs.get = vi.fn().mockResolvedValue({ id: 42, windowId: 1 });
    browser.tabs.update = vi.fn().mockResolvedValue({});
    browser.tabs.remove = vi.fn().mockResolvedValue(undefined);
    browser.tabs.captureVisibleTab = vi.fn().mockResolvedValue('data:image/jpeg;base64,fake');

    // Simulate immediate page load completion
    browser.tabs.onUpdated.addListener = vi.fn((listener) => {
      setTimeout(() => listener(42, { status: 'complete' }), 5);
    }) as unknown as typeof browser.tabs.onUpdated.addListener;
    browser.tabs.onUpdated.removeListener = vi.fn();

    // Default: injection returns null (no element found)
    browser.scripting.executeScript = vi.fn().mockResolvedValue([{ result: null }]);
  });

  it('returns failed when tab creation fails (no tab id)', async () => {
    browser.tabs.create = vi.fn().mockResolvedValue({ id: undefined });

    const result = await navigateAndExecute('https://example.com/unsub', 'sender-1');

    expect(result.outcome).toBe('failed');
    expect(result.summary).toContain('Failed to create tab');
    expect(result.path).toBe('B');
  });

  it('returns failed when page agent injection returns null', async () => {
    // scripting.executeScript already returns null by default in beforeEach
    const result = await navigateAndExecute('https://example.com/unsub', 'sender-2');

    expect(result.outcome).toBe('failed');
    expect(result.summary).toContain('injection failed');
  });

  it('handles pause trigger from scan', async () => {
    browser.scripting.executeScript = vi.fn().mockResolvedValueOnce([{
      result: {
        found: false,
        elementType: 'none',
        elementText: '',
        confidence: 0,
        pauseTrigger: 'captcha',
        pauseReason: 'CAPTCHA detected',
        domSnapshot: '<div>captcha page</div>',
      },
    }]);

    const result = await navigateAndExecute('https://example.com/unsub', 'sender-3');

    expect(result.outcome).toBe('needs_user_confirmation');
    expect(result.pauseReason).toBe('captcha');
    expect(result.domSnapshot).toContain('captcha page');
  });

  it('handles "no element found" scan result', async () => {
    browser.scripting.executeScript = vi.fn().mockResolvedValueOnce([{
      result: {
        found: false,
        elementType: 'none',
        elementText: '',
        confidence: 0,
        pauseTrigger: null,
        pauseReason: null,
        domSnapshot: '<div>empty page</div>',
      },
    }]);

    const result = await navigateAndExecute('https://example.com/unsub', 'sender-4');

    expect(result.outcome).toBe('needs_user_confirmation');
    expect(result.pauseReason).toBe('ambiguous');
    expect(result.summary).toContain('Could not find');
  });

  it('clicks when element is found and returns success', async () => {
    browser.scripting.executeScript = vi.fn()
      .mockResolvedValueOnce([{
        result: {
          found: true,
          elementType: 'button',
          elementText: 'Unsubscribe',
          confidence: 70,
          pauseTrigger: null,
          pauseReason: null,
          domSnapshot: null,
        },
      }])
      .mockResolvedValueOnce([{
        result: {
          clicked: true,
          outcome: 'verified_success',
          summary: 'Confirmed: "successfully unsubscribed"',
        },
      }])
      .mockResolvedValueOnce([{
        result: '<!-- URL: ... -->\n<body>success</body>',
      }]);

    const result = await navigateAndExecute('https://example.com/unsub', 'sender-5');

    expect(result.outcome).toBe('verified_success');
    expect(result.method).toContain('clicked "Unsubscribe"');
    expect(result.path).toBe('B');
  });

  it('returns failed when click fails', async () => {
    browser.scripting.executeScript = vi.fn()
      .mockResolvedValueOnce([{
        result: {
          found: true,
          elementType: 'button',
          elementText: 'Unsubscribe',
          confidence: 70,
          pauseTrigger: null,
          pauseReason: null,
          domSnapshot: null,
        },
      }])
      .mockResolvedValueOnce([{
        result: {
          clicked: false,
          outcome: 'failed',
          summary: 'Click failed',
        },
      }]);

    const result = await navigateAndExecute('https://example.com/unsub', 'sender-6');

    expect(result.outcome).toBe('failed');
    expect(result.summary).toContain('Click failed');
  });

  it('always closes the tab in finally block', async () => {
    browser.scripting.executeScript = vi.fn().mockRejectedValue(new Error('Script error'));

    await navigateAndExecute('https://example.com/unsub', 'sender-7');

    expect(browser.tabs.remove).toHaveBeenCalledWith(42);
  });

  it('handles tab creation exception gracefully', async () => {
    browser.tabs.create = vi.fn().mockRejectedValue(new Error('Tab creation error'));

    const result = await navigateAndExecute('https://example.com/unsub', 'sender-8');

    expect(result.outcome).toBe('failed');
    expect(result.summary).toContain('Navigation error');
  });

  it('includes timing information', async () => {
    browser.scripting.executeScript = vi.fn().mockResolvedValueOnce([{
      result: {
        found: false,
        elementType: 'none',
        elementText: '',
        confidence: 0,
        pauseTrigger: null,
        pauseReason: null,
        domSnapshot: null,
      },
    }]);

    const before = Date.now();
    const result = await navigateAndExecute('https://example.com/unsub', 'sender-9');
    const after = Date.now();

    expect(result.timestamp).toBeGreaterThanOrEqual(before);
    expect(result.timestamp).toBeLessThanOrEqual(after);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });
});
