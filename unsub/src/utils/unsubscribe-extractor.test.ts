/**
 * Tests for advanced unsubscribe link extraction.
 */

import { describe, it, expect } from 'vitest';
import {
  extractUnsubscribeLinks,
  extractUnsubFromHeader,
  isLikelyUnsubscribeUrl,
  rankUnsubscribeLinks,
} from './unsubscribe-extractor';

describe('extractUnsubscribeLinks', () => {
  it('should extract links with "unsubscribe" in URL', () => {
    const html = '<a href="https://example.com/unsubscribe/abc123">Click here</a>';
    const links = extractUnsubscribeLinks(html);

    expect(links.length).toBeGreaterThan(0);
    expect(links[0].url).toBe('https://example.com/unsubscribe/abc123');
    expect(links[0].method).toBe('url-pattern');
    expect(links[0].confidence).toBe('high');
    expect(links[0].matchedPattern).toBe('unsubscribe');
  });

  it('should extract links with unsubscribe text (English)', () => {
    const html = '<a href="https://example.com/remove">Unsubscribe from this list</a>';
    const links = extractUnsubscribeLinks(html);

    expect(links.length).toBeGreaterThan(0);
    expect(links[0].url).toBe('https://example.com/remove');
    // URL contains "remove" pattern, so url-pattern method takes precedence
    expect(links[0].method).toBe('url-pattern');
    expect(links[0].confidence).toBe('high');
  });

  it('should extract links with "opt-out" variants', () => {
    const testCases = [
      'https://example.com/optout',
      'https://example.com/opt-out',
      'https://example.com/opt_out',
    ];

    for (const url of testCases) {
      const html = `<a href="${url}">Stop emails</a>`;
      const links = extractUnsubscribeLinks(html);

      expect(links.length).toBeGreaterThan(0);
      expect(links[0].url).toBe(url);
      expect(links[0].confidence).toBe('high');
    }
  });

  it('should extract multi-language unsubscribe links (Spanish)', () => {
    const html = '<a href="https://example.com/cancelar-suscripcion">Cancelar suscripción</a>';
    const links = extractUnsubscribeLinks(html);

    expect(links.length).toBeGreaterThan(0);
    expect(links[0].url).toBe('https://example.com/cancelar-suscripcion');
  });

  it('should extract multi-language unsubscribe links (French)', () => {
    const html = '<a href="https://example.com/desabonner">Se désabonner</a>';
    const links = extractUnsubscribeLinks(html);

    expect(links.length).toBeGreaterThan(0);
    expect(links[0].url).toBe('https://example.com/desabonner');
  });

  it('should extract multi-language unsubscribe links (German)', () => {
    const html = '<a href="https://example.com/abmelden">Abmelden</a>';
    const links = extractUnsubscribeLinks(html);

    expect(links.length).toBeGreaterThan(0);
    expect(links[0].url).toBe('https://example.com/abmelden');
  });

  it('should detect tracking redirects with unsubscribe params', () => {
    const html = '<a href="https://click.example.com/track?action=unsubscribe&user=123">Click</a>';
    const links = extractUnsubscribeLinks(html);

    // Should find the link (either via url-pattern for "unsubscribe" or redirect-analysis)
    expect(links.length).toBeGreaterThan(0);
    expect(links[0].url).toBe('https://click.example.com/track?action=unsubscribe&user=123');
    expect(links[0].confidence).toMatch(/^(high|medium)$/); // Can be either depending on method
  });

  it('should handle complex HTML with multiple links', () => {
    const html = `
      <div>
        <a href="https://example.com/home">Home</a>
        <a href="https://example.com/unsubscribe/token123">Unsubscribe</a>
        <a href="https://example.com/about">About</a>
      </div>
    `;
    const links = extractUnsubscribeLinks(html);

    expect(links.length).toBeGreaterThan(0);
    const unsubLink = links.find(l => l.url.includes('/unsubscribe/'));
    expect(unsubLink).toBeDefined();
    expect(unsubLink?.confidence).toBe('high');
  });

  it('should handle obfuscated text patterns', () => {
    const html = '<a href="https://example.com/action">uns****ribe</a>';
    const links = extractUnsubscribeLinks(html);

    expect(links.length).toBeGreaterThan(0);
    expect(links[0].method).toBe('body-link');
  });

  it('should return empty array for HTML with no unsubscribe links', () => {
    const html = `
      <div>
        <a href="https://example.com/">Visit our website</a>
        <a href="https://example.com/products">Browse products</a>
      </div>
    `;
    const links = extractUnsubscribeLinks(html);

    expect(links.length).toBe(0);
  });

  it('should handle malformed HTML gracefully', () => {
    const html = '<a href="not-a-url">Broken link</a><div><p>Unclosed tags';
    const links = extractUnsubscribeLinks(html);

    // Should not crash, may or may not find links
    expect(Array.isArray(links)).toBe(true);
  });
});

describe('extractUnsubFromHeader', () => {
  it('should extract HTTPS URL from List-Unsubscribe header', () => {
    const header = '<https://example.com/unsubscribe/abc123>';
    const result = extractUnsubFromHeader(header);

    expect(result).toBeDefined();
    expect(result?.url).toBe('https://example.com/unsubscribe/abc123');
    expect(result?.method).toBe('header');
    expect(result?.confidence).toBe('high');
  });

  it('should extract first HTTPS URL when multiple URLs present', () => {
    const header = '<mailto:unsub@example.com>, <https://example.com/unsubscribe>';
    const result = extractUnsubFromHeader(header);

    expect(result).toBeDefined();
    expect(result?.url).toBe('https://example.com/unsubscribe');
  });

  it('should skip mailto URLs', () => {
    const header = '<mailto:unsub@example.com>';
    const result = extractUnsubFromHeader(header);

    expect(result).toBeNull();
  });

  it('should skip localhost URLs', () => {
    const header = '<https://localhost/unsubscribe>';
    const result = extractUnsubFromHeader(header);

    expect(result).toBeNull();
  });

  it('should skip .local domain URLs', () => {
    const header = '<https://test.local/unsubscribe>';
    const result = extractUnsubFromHeader(header);

    expect(result).toBeNull();
  });

  it('should handle malformed headers gracefully', () => {
    const testCases = [
      null,
      '',
      'not-a-url',
      '<>',
      '<javascript:alert(1)>',
    ];

    for (const header of testCases) {
      const result = extractUnsubFromHeader(header);
      expect(result).toBeNull();
    }

    // Double brackets: extracts the valid inner URL (acceptable behavior)
    const doubleResult = extractUnsubFromHeader('<<https://example.com>>');
    expect(doubleResult).not.toBeNull();
    expect(doubleResult?.url).toBe('https://example.com/');
  });

  it('should accept HTTP URLs (not just HTTPS)', () => {
    const header = '<http://example.com/unsubscribe>';
    const result = extractUnsubFromHeader(header);

    expect(result).toBeDefined();
    expect(result?.url).toBe('http://example.com/unsubscribe');
  });
});

describe('isLikelyUnsubscribeUrl', () => {
  it('should identify URLs with "unsubscribe" in path', () => {
    const result = isLikelyUnsubscribeUrl('https://example.com/unsubscribe/token123');

    expect(result.isLikely).toBe(true);
    expect(result.reason).toContain('unsubscribe');
  });

  it('should identify URLs with "optout" in query params', () => {
    const result = isLikelyUnsubscribeUrl('https://example.com/action?type=optout&id=123');

    expect(result.isLikely).toBe(true);
    expect(result.reason).toContain('optout');
  });

  it('should identify tracking redirects with unsubscribe hints', () => {
    const result = isLikelyUnsubscribeUrl('https://click.newsletter.com/?action=unsub');

    expect(result.isLikely).toBe(true);
  });

  it('should reject URLs without unsubscribe patterns', () => {
    const testCases = [
      'https://example.com/',
      'https://example.com/products',
      'https://example.com/about-us',
    ];

    for (const url of testCases) {
      const result = isLikelyUnsubscribeUrl(url);
      expect(result.isLikely).toBe(false);
    }
  });

  it('should handle invalid URLs gracefully', () => {
    const testCases = ['not-a-url', 'javascript:alert(1)', ''];

    for (const url of testCases) {
      const result = isLikelyUnsubscribeUrl(url);
      expect(result.isLikely).toBe(false);
      expect(result.reason).toBe('Invalid URL');
    }
  });
});

describe('rankUnsubscribeLinks', () => {
  it('should deduplicate identical URLs', () => {
    const links = [
      { url: 'https://example.com/unsub', method: 'url-pattern' as const, confidence: 'high' as const },
      { url: 'https://example.com/unsub', method: 'body-link' as const, confidence: 'medium' as const },
    ];

    const ranked = rankUnsubscribeLinks(links);

    expect(ranked.length).toBe(1);
    expect(ranked[0].url).toBe('https://example.com/unsub');
  });

  it('should keep higher confidence when deduplicating', () => {
    const links = [
      { url: 'https://example.com/unsub', method: 'url-pattern' as const, confidence: 'medium' as const },
      { url: 'https://example.com/unsub', method: 'body-link' as const, confidence: 'high' as const },
    ];

    const ranked = rankUnsubscribeLinks(links);

    expect(ranked.length).toBe(1);
    expect(ranked[0].confidence).toBe('high');
  });

  it('should sort by confidence (high > medium > low)', () => {
    const links = [
      { url: 'https://example.com/low', method: 'body-text' as const, confidence: 'low' as const },
      { url: 'https://example.com/high', method: 'url-pattern' as const, confidence: 'high' as const },
      { url: 'https://example.com/medium', method: 'redirect-analysis' as const, confidence: 'medium' as const },
    ];

    const ranked = rankUnsubscribeLinks(links);

    expect(ranked.length).toBe(3);
    expect(ranked[0].confidence).toBe('high');
    expect(ranked[1].confidence).toBe('medium');
    expect(ranked[2].confidence).toBe('low');
  });

  it('should skip links with empty URLs', () => {
    const links = [
      { url: '', method: 'body-text' as const, confidence: 'low' as const },
      { url: 'https://example.com/unsub', method: 'url-pattern' as const, confidence: 'high' as const },
    ];

    const ranked = rankUnsubscribeLinks(links);

    expect(ranked.length).toBe(1);
    expect(ranked[0].url).toBe('https://example.com/unsub');
  });

  it('should handle empty input', () => {
    const ranked = rankUnsubscribeLinks([]);

    expect(ranked.length).toBe(0);
  });
});
