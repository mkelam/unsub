/**
 * Advanced unsubscribe link extraction for edge cases.
 * Handles obfuscated links, multi-language, and hidden patterns.
 */

/** Common unsubscribe URL path patterns (case-insensitive) */
const UNSUB_URL_PATTERNS = [
  // English
  'unsubscribe', 'unsub', 'optout', 'opt-out', 'opt_out',
  'remove', 'leave', 'stop', 'cancel',
  'manage-preferences', 'email-preferences', 'subscription',

  // Spanish
  'cancelar-suscripcion', 'darsedebaja', 'eliminar',

  // French
  'desabonner', 'desinscription', 'se-desabonner',

  // German
  'abmelden', 'austragen', 'abbestellen',

  // Portuguese
  'cancelar-inscricao', 'descadastrar',

  // Italian
  'cancellare-iscrizione', 'disiscriversi',
] as const;

/** Common unsubscribe link text patterns (multi-language) */
const UNSUB_TEXT_PATTERNS = [
  // English
  'unsubscribe', 'opt out', 'opt-out', 'click here to unsubscribe',
  'remove me', 'stop emails', 'no longer wish to receive',
  'manage subscription', 'email preferences', 'update preferences',

  // Spanish
  'cancelar suscripción', 'darse de baja', 'dejar de recibir',

  // French
  'se désabonner', 'ne plus recevoir', 'gérer les préférences',

  // German
  'abmelden', 'austragen', 'keine e-mails mehr',

  // Portuguese
  'cancelar inscrição', 'parar de receber',

  // Italian
  'cancellare iscrizione', 'non ricevere più',

  // Common obfuscations
  'uns****ribe', 'opt***out', 'un-sub',
] as const;

/** Domain patterns for link tracking/redirect services */
const TRACKING_DOMAINS = [
  'click.', 'link.', 'go.', 'track.', 'redirect.',
  'mail.', 'email.', 'newsletter.',
  'links.', 'r.', 't.', 'e.',
] as const;

export interface ExtractedUnsubLink {
  url: string;
  method: 'header' | 'body-link' | 'body-text' | 'url-pattern' | 'redirect-analysis';
  confidence: 'high' | 'medium' | 'low';
  matchedPattern?: string;
}

/**
 * Extract unsubscribe links from email HTML body.
 * Handles obfuscated text, multi-language, and hidden links.
 */
export function extractUnsubscribeLinks(htmlBody: string): ExtractedUnsubLink[] {
  const results: ExtractedUnsubLink[] = [];
  const seen = new Set<string>();

  // Parse HTML into DOM
  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlBody, 'text/html');

  // Method 1: Find links with unsubscribe URL patterns
  const links = doc.querySelectorAll('a[href]');
  for (const link of links) {
    const href = link.getAttribute('href');
    if (!href || seen.has(href)) continue;

    const normalized = href.toLowerCase();

    // Check URL path for unsubscribe patterns
    for (const pattern of UNSUB_URL_PATTERNS) {
      if (normalized.includes(pattern)) {
        seen.add(href);
        results.push({
          url: href,
          method: 'url-pattern',
          confidence: 'high',
          matchedPattern: pattern,
        });
        break;
      }
    }

    // Check link text for unsubscribe keywords
    const text = link.textContent?.toLowerCase().trim() ?? '';
    if (text && !seen.has(href)) {
      for (const pattern of UNSUB_TEXT_PATTERNS) {
        if (text.includes(pattern.toLowerCase())) {
          seen.add(href);
          results.push({
            url: href,
            method: 'body-link',
            confidence: 'high',
            matchedPattern: pattern,
          });
          break;
        }
      }
    }
  }

  // Method 2: Find tracking redirects that might lead to unsubscribe
  // (lower confidence - needs verification)
  for (const link of links) {
    const href = link.getAttribute('href');
    if (!href || seen.has(href)) continue;

    try {
      const url = new URL(href);
      const hostname = url.hostname.toLowerCase();

      // Check if it's a tracking domain
      const isTrackingDomain = TRACKING_DOMAINS.some(prefix =>
        hostname.startsWith(prefix) || hostname.includes(`.${prefix}`)
      );

      if (isTrackingDomain) {
        // Check query params for unsubscribe hints
        const params = url.searchParams.toString().toLowerCase();
        for (const pattern of UNSUB_URL_PATTERNS) {
          if (params.includes(pattern)) {
            seen.add(href);
            results.push({
              url: href,
              method: 'redirect-analysis',
              confidence: 'medium',
              matchedPattern: `redirect:${pattern}`,
            });
            break;
          }
        }
      }
    } catch {
      // Invalid URL - skip
    }
  }

  // Method 3: Find text mentions of unsubscribe with nearby links
  // (for "To unsubscribe, click here" patterns where link text isn't descriptive)
  const bodyText = doc.body?.textContent?.toLowerCase() ?? '';
  for (const pattern of UNSUB_TEXT_PATTERNS.slice(0, 10)) { // Only check most common
    if (bodyText.includes(pattern.toLowerCase())) {
      // Find all links in close proximity (within 200 chars)
      const index = bodyText.indexOf(pattern.toLowerCase());
      const snippet = bodyText.slice(Math.max(0, index - 100), index + 100);

      // This is a heuristic - we found the text, but need to identify the link
      // For now, mark that unsubscribe text was found
      // (In real implementation, would need more sophisticated proximity matching)
      if (results.length === 0) { // Only if we didn't find any other links
        results.push({
          url: '', // No specific URL yet
          method: 'body-text',
          confidence: 'low',
          matchedPattern: pattern,
        });
      }
    }
  }

  return results;
}

/**
 * Extract unsubscribe link from List-Unsubscribe header with better parsing.
 * Handles complex formats: <mailto:...>, <https://...>, multiple URLs.
 */
export function extractUnsubFromHeader(header: string | null): ExtractedUnsubLink | null {
  if (!header) return null;

  // RFC 2369 format: List-Unsubscribe: <url1>, <url2>
  // Match only properly formatted <URL> entries (single brackets only)
  const urls = header.match(/<(https?:\/\/[^<>]+)>/g);
  if (!urls || urls.length === 0) return null;

  // Prefer first HTTPS URL
  for (const rawUrl of urls) {
    const url = rawUrl.slice(1, -1); // Remove < >

    try {
      const parsed = new URL(url);
      // Only HTTP(S) protocols
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        continue;
      }

      // Validate it's not a localhost/private IP
      if (parsed.hostname === 'localhost' || parsed.hostname.endsWith('.local')) {
        continue;
      }

      // Ensure URL has a hostname (reject empty URLs like "https://")
      if (!parsed.hostname || parsed.hostname.length === 0) {
        continue;
      }

      return {
        url: parsed.href,
        method: 'header',
        confidence: 'high',
      };
    } catch {
      // Invalid URL - continue to next
      continue;
    }
  }

  return null;
}

/**
 * Analyze a URL to determine if it's likely an unsubscribe link.
 * Useful for validating discovered links.
 */
export function isLikelyUnsubscribeUrl(url: string): { isLikely: boolean; reason: string } {
  // Early validation - check if URL is empty or obviously invalid
  if (!url || url.trim().length === 0) {
    return { isLikely: false, reason: 'Invalid URL' };
  }

  // Check for javascript: protocol or other non-http schemes
  const lowerUrl = url.toLowerCase();
  if (lowerUrl.startsWith('javascript:') || lowerUrl.startsWith('data:') || lowerUrl.startsWith('blob:')) {
    return { isLikely: false, reason: 'Invalid URL' };
  }

  try {
    const parsed = new URL(url);

    // Only HTTP(S) allowed
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { isLikely: false, reason: 'Invalid URL' };
    }

    const fullUrl = url.toLowerCase();
    const path = parsed.pathname.toLowerCase();
    const params = parsed.searchParams.toString().toLowerCase();

    // Check for unsubscribe patterns in URL
    for (const pattern of UNSUB_URL_PATTERNS) {
      if (path.includes(pattern) || params.includes(pattern)) {
        return { isLikely: true, reason: `URL contains '${pattern}'` };
      }
    }

    // Check if it's a known tracking redirect
    const isTracking = TRACKING_DOMAINS.some(prefix =>
      parsed.hostname.toLowerCase().startsWith(prefix) ||
      parsed.hostname.toLowerCase().includes(`.${prefix}`)
    );

    if (isTracking && (params.includes('unsub') || params.includes('optout'))) {
      return { isLikely: true, reason: 'Tracking redirect with unsubscribe params' };
    }

    return { isLikely: false, reason: 'No unsubscribe patterns found' };
  } catch {
    return { isLikely: false, reason: 'Invalid URL' };
  }
}

/**
 * Deduplicate and rank extracted unsubscribe links by confidence.
 */
export function rankUnsubscribeLinks(links: ExtractedUnsubLink[]): ExtractedUnsubLink[] {
  // Remove duplicates (same URL)
  const seen = new Map<string, ExtractedUnsubLink>();

  for (const link of links) {
    if (!link.url) continue; // Skip empty URLs

    const existing = seen.get(link.url);
    if (!existing) {
      seen.set(link.url, link);
      continue;
    }

    // Keep the higher confidence version
    const confidenceOrder = { high: 3, medium: 2, low: 1 };
    if (confidenceOrder[link.confidence] > confidenceOrder[existing.confidence]) {
      seen.set(link.url, link);
    }
  }

  // Sort by confidence (high -> medium -> low)
  return Array.from(seen.values()).sort((a, b) => {
    const order = { high: 3, medium: 2, low: 1 };
    return order[b.confidence] - order[a.confidence];
  });
}
