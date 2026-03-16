import { describe, it, expect } from 'vitest';
import { scoreSender, isSubscriptionCandidate, buildSenderRecord } from './detection';
import type { RawEmailData } from './detection';

function makeEmail(overrides: Partial<RawEmailData> = {}): RawEmailData {
  return {
    messageId: 'msg-1',
    senderName: 'Test Sender',
    senderEmail: 'john@example.com', // non-newsletter pattern to keep base score = 0
    subject: 'Weekly Newsletter',
    listUnsubscribeHeader: null,
    listUnsubscribePostHeader: null,
    bodyUnsubLink: null,
    isPromotionsTab: false,
    messageCount: 1,
    ...overrides,
  };
}

describe('scoreSender', () => {
  it('scores List-Unsubscribe header at 40 points', () => {
    const result = scoreSender(makeEmail({
      listUnsubscribeHeader: '<https://example.com/unsub>',
    }));
    expect(result.score).toBeGreaterThanOrEqual(40);
    expect(result.path).toBe('B');
    expect(result.signals).toContain('List-Unsubscribe header');
  });

  it('scores RFC 8058 and sets Path A', () => {
    const result = scoreSender(makeEmail({
      listUnsubscribeHeader: '<https://example.com/unsub>',
      listUnsubscribePostHeader: 'List-Unsubscribe=One-Click',
    }));
    expect(result.path).toBe('A');
    expect(result.signals).toContain('RFC 8058 one-click');
  });

  it('scores body unsub link at 30 points', () => {
    const result = scoreSender(makeEmail({
      bodyUnsubLink: 'https://example.com/unsubscribe',
    }));
    expect(result.score).toBeGreaterThanOrEqual(30);
    expect(result.signals).toContain('Body unsubscribe link');
  });

  it('scores known newsletter domain', () => {
    const result = scoreSender(makeEmail({
      senderEmail: 'news@mail.mailchimp.com',
      listUnsubscribeHeader: '<https://example.com/unsub>',
    }));
    expect(result.signals.some((s) => s.includes('Known platform'))).toBe(true);
  });

  it('scores high frequency senders', () => {
    const result = scoreSender(makeEmail({
      messageCount: 10,
      listUnsubscribeHeader: '<https://example.com/unsub>',
    }));
    expect(result.signals.some((s) => s.includes('High frequency'))).toBe(true);
  });

  it('scores promotions tab', () => {
    const result = scoreSender(makeEmail({
      isPromotionsTab: true,
      listUnsubscribeHeader: '<https://example.com/unsub>',
    }));
    expect(result.signals).toContain('Gmail Promotions tab');
  });

  it('returns Path C when no signals detected', () => {
    const result = scoreSender(makeEmail());
    expect(result.path).toBe('C');
    expect(result.score).toBe(0);
  });

  it('scores Gmail unsubscribe indicator at 35 points', () => {
    const result = scoreSender(makeEmail({
      hasGmailUnsubIndicator: true,
    }));
    expect(result.score).toBeGreaterThanOrEqual(35);
    expect(result.signals).toContain('Gmail unsubscribe indicator');
    expect(result.path).toBe('B'); // indicator means at least browser nav
  });

  it('scores newsletter sender pattern (noreply@)', () => {
    const result = scoreSender(makeEmail({
      senderEmail: 'noreply@example.com',
    }));
    expect(result.score).toBeGreaterThanOrEqual(12);
    expect(result.signals.some((s) => s.includes('Newsletter sender pattern'))).toBe(true);
  });

  it('scores newsletter sender pattern (newsletter@)', () => {
    const result = scoreSender(makeEmail({
      senderEmail: 'newsletter@company.com',
    }));
    expect(result.signals.some((s) => s.includes('Newsletter sender pattern'))).toBe(true);
  });

  it('combines Gmail indicator + sender pattern above threshold', () => {
    const result = scoreSender(makeEmail({
      hasGmailUnsubIndicator: true,
      senderEmail: 'noreply@company.com',
    }));
    // 35 (indicator) + 12 (pattern) = 47 — well above threshold of 30
    expect(result.score).toBeGreaterThanOrEqual(47);
  });
});

describe('isSubscriptionCandidate', () => {
  it('returns true for high-scoring senders', () => {
    expect(isSubscriptionCandidate(makeEmail({
      listUnsubscribeHeader: '<https://example.com/unsub>',
    }))).toBe(true); // 40 points, threshold is 30
  });

  it('returns true for Gmail indicator alone', () => {
    expect(isSubscriptionCandidate(makeEmail({
      hasGmailUnsubIndicator: true,
    }))).toBe(true); // 35 points, threshold is 30
  });

  it('returns false for low-scoring senders', () => {
    expect(isSubscriptionCandidate(makeEmail())).toBe(false);
  });

  it('returns false for sender pattern alone (below threshold)', () => {
    expect(isSubscriptionCandidate(makeEmail({
      senderEmail: 'noreply@example.com',
    }))).toBe(false); // 12 points, threshold is 30
  });
});

describe('buildSenderRecord', () => {
  it('returns null for senders below threshold', () => {
    expect(buildSenderRecord(makeEmail())).toBeNull();
  });

  it('builds a complete SenderRecord for candidates', () => {
    const record = buildSenderRecord(makeEmail({
      listUnsubscribeHeader: '<https://example.com/unsub>',
      listUnsubscribePostHeader: 'List-Unsubscribe=One-Click',
      isPromotionsTab: true,
    }));

    expect(record).not.toBeNull();
    expect(record?.detectedPath).toBe('A');
    expect(record?.hasRfc8058).toBe(true);
    expect(record?.listUnsubscribeUrl).toBe('https://example.com/unsub');
    expect(record?.senderEmail).toBe('john@example.com');
  });
});

describe('URL validation in extractHttpUrl', () => {
  it('extracts valid HTTPS URLs from List-Unsubscribe header', () => {
    const record = buildSenderRecord(makeEmail({
      listUnsubscribeHeader: '<https://example.com/unsub?id=123>',
      listUnsubscribePostHeader: 'List-Unsubscribe=One-Click',
      isPromotionsTab: true,
    }));
    expect(record?.listUnsubscribeUrl).toBe('https://example.com/unsub?id=123');
  });

  it('rejects malformed URLs', () => {
    const record = buildSenderRecord(makeEmail({
      listUnsubscribeHeader: '<https://not a valid url>',
      bodyUnsubLink: 'https://example.com/unsub',
      isPromotionsTab: true,
      messageCount: 5,
    }));
    expect(record?.listUnsubscribeUrl).toBeNull();
  });

  it('rejects localhost URLs', () => {
    const record = buildSenderRecord(makeEmail({
      listUnsubscribeHeader: '<https://localhost:3000/unsub>',
      bodyUnsubLink: 'https://example.com/unsub',
      isPromotionsTab: true,
      messageCount: 5,
    }));
    expect(record?.listUnsubscribeUrl).toBeNull();
  });

  it('rejects .local domain URLs', () => {
    const record = buildSenderRecord(makeEmail({
      listUnsubscribeHeader: '<https://internal.local/unsub>',
      bodyUnsubLink: 'https://example.com/unsub',
      isPromotionsTab: true,
      messageCount: 5,
    }));
    expect(record?.listUnsubscribeUrl).toBeNull();
  });

  it('handles header with both mailto and https', () => {
    const record = buildSenderRecord(makeEmail({
      listUnsubscribeHeader: '<mailto:unsub@example.com>, <https://example.com/unsub>',
      listUnsubscribePostHeader: 'List-Unsubscribe=One-Click',
      isPromotionsTab: true,
    }));
    expect(record?.listUnsubscribeUrl).toBe('https://example.com/unsub');
  });

  it('returns null when header has only mailto', () => {
    const record = buildSenderRecord(makeEmail({
      listUnsubscribeHeader: '<mailto:unsub@example.com>',
      bodyUnsubLink: 'https://example.com/unsub',
      isPromotionsTab: true,
      messageCount: 5,
    }));
    expect(record?.listUnsubscribeUrl).toBeNull();
  });
});
