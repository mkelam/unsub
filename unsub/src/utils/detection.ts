/**
 * Subscription detection signal engine.
 * Scores email senders on how likely they are newsletter/promotional subscriptions.
 */

import type { SenderRecord, UnsubPath } from '../types/state';
import { matchNewsletterDomain } from './domains';
import { log } from './logger';
import { extractUnsubscribeLinks, extractUnsubFromHeader, rankUnsubscribeLinks } from './unsubscribe-extractor';

/** Detection signal weights */
const WEIGHTS = {
  LIST_UNSUBSCRIBE_HEADER: 40,
  BODY_UNSUB_LINK: 30,
  RFC_8058_HEADER: 20,
  GMAIL_UNSUB_INDICATOR: 35,
  SENDER_FREQUENCY: 10,
  KNOWN_NEWSLETTER_DOMAIN: 15,
  PROMOTIONS_TAB: 10,
  SENDER_EMAIL_PATTERN: 12,
} as const;

/** Minimum score to surface as a subscription candidate */
const DETECTION_THRESHOLD = 30;

/** Sender local-part patterns common in promotional/newsletter emails */
const NEWSLETTER_LOCAL_PARTS = [
  'noreply', 'no-reply', 'no_reply',
  'newsletter', 'newsletters',
  'news', 'updates', 'update',
  'marketing', 'promo', 'promotions',
  'info', 'hello', 'team',
  'notifications', 'notification', 'notify',
  'support', 'digest', 'weekly', 'daily',
  'mailer', 'mail', 'email', 'emails',
  'deals', 'offers', 'alert', 'alerts',
] as const;

/** Raw email metadata extracted from Gmail DOM */
export interface RawEmailData {
  messageId: string;
  senderName: string;
  senderEmail: string;
  subject: string;
  listUnsubscribeHeader: string | null;
  listUnsubscribePostHeader: string | null;
  bodyUnsubLink: string | null;
  isPromotionsTab: boolean;
  messageCount: number;
  /** True if Gmail shows its native "Unsubscribe" indicator for this sender */
  hasGmailUnsubIndicator?: boolean;
  /** Optional: Email body HTML for advanced link extraction */
  htmlBody?: string;
}

/**
 * Extract and validate an HTTP/HTTPS URL from a List-Unsubscribe header value.
 * Header format: <mailto:unsub@example.com>, <https://example.com/unsub>
 * Returns null for malformed URLs or non-HTTP(S) schemes.
 */
function extractHttpUrl(header: string | null): string | null {
  if (!header) return null;
  const match = header.match(/<(https?:\/\/[^>]+)>/);
  const raw = match?.[1];
  if (!raw) return null;

  try {
    const url = new URL(raw);
    // Only allow HTTP(S) schemes — block javascript:, data:, etc.
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    // Block URLs pointing to private/reserved hosts
    if (url.hostname === 'localhost' || url.hostname.endsWith('.local')) return null;
    return url.href;
  } catch {
    return null;
  }
}

/**
 * Score a sender based on detection signals and determine the unsubscribe path.
 */
export function scoreSender(data: RawEmailData): {
  score: number;
  path: UnsubPath;
  signals: string[];
} {
  let score = 0;
  const signals: string[] = [];
  let path: UnsubPath = 'C';

  // Signal 1: List-Unsubscribe header present
  if (data.listUnsubscribeHeader) {
    score += WEIGHTS.LIST_UNSUBSCRIBE_HEADER;
    signals.push('List-Unsubscribe header');
    path = 'B'; // default to browser nav
  }

  // Signal 2: Visible unsubscribe link in email body
  if (data.bodyUnsubLink) {
    score += WEIGHTS.BODY_UNSUB_LINK;
    signals.push('Body unsubscribe link');
    if (path === 'C') path = 'B';
  }

  // Signal 2b: Advanced body link extraction (for edge cases)
  // Only run if we have htmlBody and didn't already find a basic body link
  if (data.htmlBody && !data.bodyUnsubLink) {
    log.debug(`Running advanced extraction for ${data.senderEmail} (HTML body: ${data.htmlBody.length} chars)`, 'detection');
    const extracted = extractUnsubscribeLinks(data.htmlBody);
    log.debug(`Advanced extractor found ${extracted.length} potential links`, 'detection');

    if (extracted.length > 0) {
      extracted.forEach((link, idx) => {
        log.debug(`  [${idx}] ${link.url.substring(0, 80)} (${link.confidence}, ${link.method}, pattern: ${link.matchedPattern ?? 'none'})`, 'detection');
      });
    }

    const ranked = rankUnsubscribeLinks(extracted);

    if (ranked.length > 0) {
      const best = ranked[0];
      log.debug(`Best link: ${best.url.substring(0, 100)} (confidence: ${best.confidence})`, 'detection');
      if (best.confidence === 'high') {
        score += WEIGHTS.BODY_UNSUB_LINK - 5; // Slightly lower than explicit link
        signals.push(`Advanced extraction: ${best.matchedPattern ?? best.method}`);
        if (path === 'C') path = 'B';
      } else if (best.confidence === 'medium') {
        score += 15; // Medium confidence - partial credit
        signals.push(`Possible unsub link: ${best.matchedPattern ?? best.method}`);
        if (path === 'C') path = 'B';
      }
    } else {
      log.debug(`No links found after ranking`, 'detection');
    }
  } else if (!data.htmlBody) {
    log.debug(`No HTML body available for ${data.senderEmail}, skipping advanced extraction`, 'detection');
  }

  // Signal 3: RFC 8058 one-click support
  // NOTE: Only use Path A if we can actually extract an HTTP URL
  // Some senders have RFC 8058 headers but only mailto: links (non-compliant)
  const hasRfc8058Header = data.listUnsubscribePostHeader?.includes('List-Unsubscribe=One-Click') ?? false;
  if (hasRfc8058Header && data.listUnsubscribeHeader) {
    const httpUrl = extractHttpUrl(data.listUnsubscribeHeader);
    if (httpUrl) {
      score += WEIGHTS.RFC_8058_HEADER;
      signals.push('RFC 8058 one-click');
      path = 'A'; // prefer standards path only if we have a valid URL
    } else {
      // RFC 8058 header exists but no HTTP URL — treat as Path B
      score += WEIGHTS.RFC_8058_HEADER / 2; // partial credit
      signals.push('RFC 8058 one-click (mailto only)');
      if (path === 'C') path = 'B';
    }
  }

  // Signal 4: Gmail's native unsubscribe indicator
  // DISABLED: The DOM-based detection is unreliable (matches too many elements).
  // Gmail's obfuscated class names change frequently and cause false positives.
  // Rely on List-Unsubscribe headers and body links instead.
  // TODO: Re-enable once we have accurate Gmail DOM selectors.
  if (false && data.hasGmailUnsubIndicator) {
    score += WEIGHTS.GMAIL_UNSUB_INDICATOR;
    signals.push('Gmail unsubscribe indicator');
    if (path === 'C') path = 'B'; // at minimum it's a browser nav candidate
  }

  // Signal 5: Sender frequency
  if (data.messageCount > 3) {
    score += WEIGHTS.SENDER_FREQUENCY;
    signals.push(`High frequency (${data.messageCount} messages)`);
  }

  // Signal 6: Known newsletter domain
  const senderDomain = data.senderEmail.split('@')[1] ?? '';
  const platformMatch = matchNewsletterDomain(senderDomain);
  if (platformMatch) {
    score += WEIGHTS.KNOWN_NEWSLETTER_DOMAIN;
    signals.push(`Known platform: ${platformMatch.name}`);
  }

  // Also check List-Unsubscribe URL domain
  if (data.listUnsubscribeHeader) {
    const urlMatch = data.listUnsubscribeHeader.match(/https?:\/\/([^/>\s]+)/);
    if (urlMatch?.[1]) {
      const unsubDomainMatch = matchNewsletterDomain(urlMatch[1]);
      if (unsubDomainMatch && !platformMatch) {
        score += WEIGHTS.KNOWN_NEWSLETTER_DOMAIN;
        signals.push(`Known unsub domain: ${unsubDomainMatch.name}`);
      }
    }
  }

  // Signal 7: Promotions tab
  if (data.isPromotionsTab) {
    score += WEIGHTS.PROMOTIONS_TAB;
    signals.push('Gmail Promotions tab');
  }

  // Signal 8: Sender email pattern (noreply@, newsletter@, etc.)
  const localPart = data.senderEmail.split('@')[0]?.toLowerCase() ?? '';
  if (NEWSLETTER_LOCAL_PARTS.some((p) => localPart === p || localPart.startsWith(p + '+'))) {
    score += WEIGHTS.SENDER_EMAIL_PATTERN;
    signals.push(`Newsletter sender pattern: ${localPart}@`);
  }

  return { score, path, signals };
}

/**
 * Determine if a sender should be surfaced as a subscription candidate.
 */
export function isSubscriptionCandidate(data: RawEmailData): boolean {
  const { score } = scoreSender(data);
  return score >= DETECTION_THRESHOLD;
}

/**
 * Build a SenderRecord from raw email data and scoring results.
 */
export function buildSenderRecord(data: RawEmailData): SenderRecord | null {
  const { score, path, signals } = scoreSender(data);

  if (score < DETECTION_THRESHOLD) {
    log.debug(
      `Filtered out ${data.senderEmail} (score ${score} < ${DETECTION_THRESHOLD}, signals: ${signals.length === 0 ? 'none' : signals.join(', ')})`,
      'detection',
    );
    return null;
  }

  // CRITICAL: Even if score is high enough, we MUST have at least one actionable URL
  // Otherwise we can't actually unsubscribe (e.g., mailto-only List-Unsubscribe headers)
  const hasHttpUrl = extractHttpUrl(data.listUnsubscribeHeader) !== null;
  const hasBodyLink = !!data.bodyUnsubLink;

  if (!hasHttpUrl && !hasBodyLink) {
    log.debug(
      `Filtered out ${data.senderEmail} (score ${score} but no actionable HTTP URL - only mailto:)`,
      'detection',
    );
    return null;
  }

  const senderDomain = data.senderEmail.split('@')[1] ?? '';

  // Try advanced header extraction first, fallback to basic extraction
  let listUnsubUrl = extractHttpUrl(data.listUnsubscribeHeader);
  if (!listUnsubUrl && data.listUnsubscribeHeader) {
    const advanced = extractUnsubFromHeader(data.listUnsubscribeHeader);
    if (advanced) {
      listUnsubUrl = advanced.url;
      log.debug(`Advanced header extraction found URL for ${data.senderEmail}: ${listUnsubUrl.substring(0, 80)}`, 'detection');
    }
  }

  // Use best body link if we found one via advanced extraction
  let bodyLink = data.bodyUnsubLink;
  if (!bodyLink && data.htmlBody) {
    log.debug(`Attempting to extract body link from HTML for ${data.senderEmail}`, 'detection');
    const extracted = extractUnsubscribeLinks(data.htmlBody);
    const ranked = rankUnsubscribeLinks(extracted);
    log.debug(`Body extraction: found ${extracted.length} links, ${ranked.length} after ranking`, 'detection');
    if (ranked.length > 0 && ranked[0].confidence !== 'low') {
      bodyLink = ranked[0].url;
      log.debug(`Using body link for ${data.senderEmail}: ${bodyLink.substring(0, 80)} (confidence: ${ranked[0].confidence})`, 'detection');
    }
  }

  log.debug(
    `Final URLs for ${data.senderEmail}: List-Unsub=${listUnsubUrl ? 'YES' : 'NO'}, Body=${bodyLink ? 'YES' : 'NO'}`,
    'detection',
  );

  return {
    id: `${senderDomain}-${Date.now()}`,
    senderName: data.senderName,
    senderEmail: data.senderEmail,
    senderDomain,
    messageCount: data.messageCount,
    listUnsubscribeUrl: listUnsubUrl,
    hasRfc8058: data.listUnsubscribePostHeader?.includes('List-Unsubscribe=One-Click') ?? false,
    bodyUnsubLink: bodyLink,
    detectedPath: path,
    confidenceScore: Math.min(score, 100),
    detectionSignals: signals,
  };
}
