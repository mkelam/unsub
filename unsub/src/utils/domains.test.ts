import { describe, it, expect } from 'vitest';
import { matchNewsletterDomain, NEWSLETTER_DOMAINS } from './domains';

describe('matchNewsletterDomain', () => {
  it('matches exact domain', () => {
    const result = matchNewsletterDomain('mailchimp.com');
    expect(result).not.toBeNull();
    expect(result?.name).toBe('Mailchimp');
  });

  it('matches subdomain', () => {
    const result = matchNewsletterDomain('mail.substack.com');
    expect(result).not.toBeNull();
    expect(result?.name).toBe('Substack');
  });

  it('returns null for unknown domain', () => {
    expect(matchNewsletterDomain('random-website.xyz')).toBeNull();
  });

  it('is case-insensitive', () => {
    const result = matchNewsletterDomain('MAILCHIMP.COM');
    expect(result).not.toBeNull();
  });

  it('trims whitespace', () => {
    const result = matchNewsletterDomain('  klaviyo.com  ');
    expect(result).not.toBeNull();
    expect(result?.name).toBe('Klaviyo');
  });

  it('has at least 50 domains', () => {
    expect(NEWSLETTER_DOMAINS.length).toBeGreaterThanOrEqual(50);
  });
});
