import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { executeOneClick } from './rfc8058';

describe('RFC 8058 Executor', () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  function mockFetch(status: number, _body = ''): void {
    globalThis.fetch = vi.fn().mockResolvedValue({
      status,
      ok: status >= 200 && status < 300,
    });
  }

  function mockFetchError(message: string): void {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error(message));
  }

  it('returns verified_success on HTTP 200', async () => {
    mockFetch(200);

    const result = await executeOneClick('https://example.com/unsub', 'sender-1');

    expect(result.senderId).toBe('sender-1');
    expect(result.path).toBe('A');
    expect(result.outcome).toBe('verified_success');
    expect(result.method).toContain('RFC 8058 POST');
    expect(result.method).toContain('200');
  });

  it('returns verified_success on HTTP 202', async () => {
    mockFetch(202);

    const result = await executeOneClick('https://example.com/unsub', 'sender-2');

    expect(result.outcome).toBe('verified_success');
  });

  it('returns failed on HTTP 404', async () => {
    mockFetch(404);

    const result = await executeOneClick('https://example.com/unsub', 'sender-3');

    expect(result.outcome).toBe('failed');
    expect(result.method).toContain('404');
  });

  it('returns failed on HTTP 500', async () => {
    mockFetch(500);

    const result = await executeOneClick('https://example.com/unsub', 'sender-4');

    expect(result.outcome).toBe('failed');
  });

  it('sends correct POST body and headers', async () => {
    const mockFn = vi.fn().mockResolvedValue({ status: 200, ok: true });
    globalThis.fetch = mockFn;

    await executeOneClick('https://example.com/unsub', 'sender-5');

    expect(mockFn).toHaveBeenCalledWith(
      'https://example.com/unsub',
      expect.objectContaining({
        method: 'POST',
        body: 'List-Unsubscribe=One-Click',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      }),
    );
  });

  it('retries on network error and fails after max retries', async () => {
    mockFetchError('Network error');

    const result = await executeOneClick('https://example.com/unsub', 'sender-6');

    expect(result.outcome).toBe('failed');
    expect(result.summary).toContain('Failed after');
    expect(result.summary).toContain('Network error');
    // Should have been called twice (initial + 1 retry)
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  });

  it('includes timing info in result', async () => {
    mockFetch(200);

    const before = Date.now();
    const result = await executeOneClick('https://example.com/unsub', 'sender-7');
    const after = Date.now();

    expect(result.timestamp).toBeGreaterThanOrEqual(before);
    expect(result.timestamp).toBeLessThanOrEqual(after);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('always returns path A', async () => {
    mockFetch(200);
    const result = await executeOneClick('https://example.com/unsub', 'sender-8');
    expect(result.path).toBe('A');
  });

  it('returns null for domSnapshot and screenshotDataUrl', async () => {
    mockFetch(200);
    const result = await executeOneClick('https://example.com/unsub', 'sender-9');
    expect(result.domSnapshot).toBeNull();
    expect(result.screenshotDataUrl).toBeNull();
    expect(result.pauseReason).toBeNull();
  });
});
