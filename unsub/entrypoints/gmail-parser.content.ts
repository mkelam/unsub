/**
 * Content script injected into Gmail.
 * Parses the inbox DOM and extracts subscription/header data.
 *
 * Flow: SCAN_START → parse inbox rows → fetch headers per sender → classify → SCAN_RESULTS
 */

import { log } from '../src/utils/logger';
import { buildSenderRecord } from '../src/utils/detection';
import type { RawEmailData } from '../src/utils/detection';
import type { SenderGroup, SenderRecord } from '../src/types/state';

/** Gmail DOM selector sets with fallbacks (Gmail obfuscates class names) */
const SELECTORS = {
  /** Inbox message rows — try multiple selectors, pick the one that finds the most */
  rows: [
    'tr.zA',
    'tr[role="row"]',
    'div.ae4 tr',
    'table.F.cf.zt tr',
    'div[role="main"] table tbody tr',
  ],
  /** Sender element with email attribute */
  senderEmail: [
    'span[email]',
    'span[data-hovercard-id]',
    'span[data-hovercardid]',
  ],
  /** Sender display name */
  senderName: ['.yW span[email]', '.yP', '.zF', 'span[name]'],
  /** Promotions tab indicator */
  promotionsTab: [
    'div[data-tab-id="promotions_category_social"]',
    'div[aria-label*="romotion"]',
    '.aKz',
  ],
  /** Gmail unsubscribe indicator in message list */
  unsubIndicator: [
    '.av4',                         // Gmail's classic unsub indicator
    '.aBb span',                    // Alternative unsub label
    'span[role="link"][data-action-type]', // Action-link unsub indicator
    'span.bA4',                     // Another Gmail unsub class variant
  ],
  /** Scrollable message list container */
  scrollContainer: [
    'div.AO',
    'div.Cp',
    'div[role="main"] div[style*="overflow"]',
  ],
} as const;

/** Maximum messages to scan before stopping (performance budget) */
const MAX_MESSAGES = 500;
/** Timeout for fetching a single message source (ms) */
const HEADER_FETCH_TIMEOUT = 5000;
/** Max concurrent header fetches */
const HEADER_FETCH_CONCURRENCY = 5;

interface InboxRow {
  senderName: string;
  senderEmail: string;
  messageId: string | null;
  hasUnsubIndicator: boolean;
}

export default defineContentScript({
  matches: ['*://mail.google.com/*'],
  runAt: 'document_idle',
  main() {
    log.info('Gmail content script loaded', 'gmail-parser');

    browser.runtime.onMessage.addListener(
      (message: unknown, _sender, sendResponse) => {
        if (message == null || typeof message !== 'object') return false;
        const msg = message as Record<string, unknown>;
        if (typeof msg['type'] !== 'string') return false;

        if (msg['type'] === 'SCAN_START') {
          log.info('Starting inbox scan...', 'gmail-parser');
          // Run async scan, send results when done
          runScan()
            .then((groups) => {
              browser.runtime.sendMessage({
                type: 'SCAN_RESULTS',
                payload: { groups },
              });
            })
            .catch((err) => {
              log.error('Scan failed', 'gmail-parser', err);
              browser.runtime.sendMessage({
                type: 'SCAN_ERROR',
                payload: {
                  error: err instanceof Error ? err.message : String(err),
                  recoverable: true,
                },
              });
            });
          // Acknowledge immediately — results come via separate message
          sendResponse({ status: 'scanning' });
        }

        return false;
      },
    );
  },
});

// ---------------------------------------------------------------------------
// Core scan pipeline
// ---------------------------------------------------------------------------

async function runScan(): Promise<SenderGroup[]> {
  const startTime = performance.now();
  const benchmarks: Record<string, number> = {};

  // Step 1: Check if we're on a tab with messages
  const isPromotions = detectPromotionsTab();
  log.info(`In Promotions tab: ${isPromotions}`, 'gmail-parser');

  // Step 2: Parse inbox rows (scrolls to load more from Gmail's virtual list)
  const t1 = performance.now();
  const rows = await parseInboxRowsWithScroll();
  benchmarks.domParsing = Math.round(performance.now() - t1);
  log.info(`Found ${rows.length} inbox rows in ${benchmarks.domParsing}ms`, 'gmail-parser');

  if (rows.length === 0) {
    log.warn('No inbox rows found — Gmail DOM may have changed', 'gmail-parser');
    // Log what selectors see for debugging
    for (const sel of SELECTORS.rows) {
      const count = document.querySelectorAll(sel).length;
      if (count > 0) log.info(`  Selector "${sel}" matched ${count} elements`, 'gmail-parser');
    }
    return [];
  }

  // Log message ID extraction stats
  const rowsWithId = rows.filter((r) => r.messageId !== null).length;
  const rowsWithUnsub = rows.filter((r) => r.hasUnsubIndicator).length;
  log.info(
    `Row stats: ${rowsWithId}/${rows.length} have message IDs, ${rowsWithUnsub} have unsub indicator`,
    'gmail-parser',
  );

  // Step 3: Aggregate by sender (deduplicate, count)
  const t2 = performance.now();
  const senderMap = aggregateBySender(rows);
  benchmarks.aggregation = Math.round(performance.now() - t2);
  log.info(`Found ${senderMap.size} unique senders from ${rows.length} rows (${benchmarks.aggregation}ms)`, 'gmail-parser');

  // Step 4: Extract headers for each unique sender (batched)
  const t3 = performance.now();
  const ik = await extractGmailIk();
  if (ik) {
    log.info(`Gmail ik parameter found: ${ik.substring(0, 4)}...`, 'gmail-parser');
  } else {
    log.warn('Gmail ik parameter NOT found — header extraction will be limited', 'gmail-parser');
  }

  const rawEmails = await extractHeadersForSenders(senderMap, ik, isPromotions);
  benchmarks.headerFetch = Math.round(performance.now() - t3);
  log.info(`Header extraction complete in ${benchmarks.headerFetch}ms`, 'gmail-parser');

  // Step 5: Score and classify through detection engine
  const t4 = performance.now();
  const records: SenderRecord[] = [];
  let filteredCount = 0;
  const pathCounts = { A: 0, B: 0, C: 0 };

  for (const raw of rawEmails) {
    const record = buildSenderRecord(raw);
    if (record) {
      records.push(record);
      pathCounts[record.detectedPath]++;
    } else {
      filteredCount++;
    }
  }
  benchmarks.detection = Math.round(performance.now() - t4);

  log.info(
    `Detection: ${records.length} subscription candidates, ${filteredCount} filtered out (below threshold) — ${benchmarks.detection}ms`,
    'gmail-parser',
  );

  if (records.length > 0) {
    log.info(
      `Path distribution: Path A (RFC 8058): ${pathCounts.A} (${Math.round((pathCounts.A / records.length) * 100)}%), ` +
      `Path B (browser nav): ${pathCounts.B} (${Math.round((pathCounts.B / records.length) * 100)}%), ` +
      `Path C (manual): ${pathCounts.C} (${Math.round((pathCounts.C / records.length) * 100)}%)`,
      'gmail-parser',
    );
  }

  // Step 6: Group by domain
  const t5 = performance.now();
  const groups = groupByDomain(records);
  benchmarks.grouping = Math.round(performance.now() - t5);

  const totalElapsed = Math.round(performance.now() - startTime);
  log.info(
    `Scan complete in ${totalElapsed}ms — ${groups.length} groups, ${records.length} senders`,
    'gmail-parser',
  );
  log.info(
    `Performance breakdown: DOM ${benchmarks.domParsing}ms, headers ${benchmarks.headerFetch}ms, ` +
    `detection ${benchmarks.detection}ms, aggregation ${benchmarks.aggregation}ms, grouping ${benchmarks.grouping}ms`,
    'gmail-parser',
  );

  return groups;
}

// ---------------------------------------------------------------------------
// DOM parsing helpers
// ---------------------------------------------------------------------------

/** Try multiple selectors, return first match */
function querySelectorFallback(
  parent: Element | Document,
  selectors: readonly string[],
): Element | null {
  for (const sel of selectors) {
    const el = parent.querySelector(sel);
    if (el) return el;
  }
  return null;
}

/** Try multiple selectors for querySelectorAll, return the one with the most matches */
function querySelectorAllFallback(
  parent: Element | Document,
  selectors: readonly string[],
): Element[] {
  let best: Element[] = [];
  let bestSelector = '';
  for (const sel of selectors) {
    try {
      const els = Array.from(parent.querySelectorAll(sel));
      if (els.length > best.length) {
        best = els;
        bestSelector = sel;
      }
    } catch {
      // Invalid selector — skip
    }
  }
  if (bestSelector) {
    log.debug(`Best selector "${bestSelector}" matched ${best.length} elements`, 'gmail-parser');
  }
  return best;
}

/** Check if the Promotions tab is currently active */
function detectPromotionsTab(): boolean {
  // Check URL hash for category
  if (window.location.hash.includes('category/promotions')) return true;

  // Check for active Promotions tab element
  const tab = querySelectorFallback(document, SELECTORS.promotionsTab);
  if (tab?.getAttribute('aria-selected') === 'true') return true;

  return false;
}

/** Maximum scroll attempts to load more rows */
const MAX_SCROLL_ATTEMPTS = 15;
/** Delay between scroll steps (ms) */
const SCROLL_DELAY = 400;

/**
 * Parse inbox rows, scrolling the message list to capture rows that Gmail
 * hasn't rendered yet (virtual scrolling). Collects rows across scroll
 * positions and deduplicates by senderEmail + messageId.
 */
async function parseInboxRowsWithScroll(): Promise<InboxRow[]> {
  // Collect initial rows
  const seen = new Set<string>();
  const results: InboxRow[] = [];
  collectVisibleRows(results, seen);
  log.info(`Initial DOM scan: ${results.length} parseable rows`, 'gmail-parser');

  // Find scrollable container for the message list
  const scrollContainer = findScrollContainer();
  if (!scrollContainer) {
    log.info('No scroll container found, using initial rows only', 'gmail-parser');
    return results;
  }

  // Scroll down incrementally to trigger Gmail's virtual rendering
  let noNewCount = 0;
  for (let i = 0; i < MAX_SCROLL_ATTEMPTS; i++) {
    const prevCount = results.length;
    scrollContainer.scrollTop += scrollContainer.clientHeight;
    await sleep(SCROLL_DELAY);

    collectVisibleRows(results, seen);

    if (results.length === prevCount) {
      noNewCount++;
      if (noNewCount >= 2) break; // two consecutive scrolls with no new rows
    } else {
      noNewCount = 0;
    }

    if (results.length >= MAX_MESSAGES) break;
  }

  // Scroll back to top so the user's view isn't disrupted
  scrollContainer.scrollTop = 0;

  log.info(`After scrolling: ${results.length} total rows collected`, 'gmail-parser');
  return results;
}

/** Collect parsed rows from the current DOM, skipping already-seen entries */
function collectVisibleRows(results: InboxRow[], seen: Set<string>): void {
  const rowElements = querySelectorAllFallback(document, SELECTORS.rows);
  for (let i = 0; i < Math.min(rowElements.length, MAX_MESSAGES); i++) {
    const row = rowElements[i]!;
    const parsed = parseRow(row);
    if (!parsed) continue;
    const key = `${parsed.senderEmail}|${parsed.messageId ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(parsed);
  }
}

/** Find the scrollable container for the Gmail message list */
function findScrollContainer(): Element | null {
  // Try known Gmail scrollable containers
  for (const sel of SELECTORS.scrollContainer) {
    const el = document.querySelector(sel);
    if (el && el.scrollHeight > el.clientHeight) return el;
  }

  // Fallback: find the scrollable ancestor of the first message row
  const firstRow = querySelectorFallback(document, SELECTORS.rows);
  if (firstRow) {
    let parent = firstRow.parentElement;
    while (parent && parent !== document.documentElement) {
      if (parent.scrollHeight > parent.clientHeight + 50) {
        const style = window.getComputedStyle(parent);
        if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
          return parent;
        }
      }
      parent = parent.parentElement;
    }
  }

  return null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Extract sender data from a single inbox row */
function parseRow(row: Element): InboxRow | null {
  // Find sender email
  const senderEl = querySelectorFallback(row, SELECTORS.senderEmail);
  if (!senderEl) return null;

  const senderEmail =
    senderEl.getAttribute('email') ||
    senderEl.getAttribute('data-hovercard-id') ||
    '';
  if (!senderEmail || !senderEmail.includes('@')) return null;

  // Find sender name
  const nameEl = querySelectorFallback(row, SELECTORS.senderName);
  const senderName =
    nameEl?.getAttribute('name') ||
    nameEl?.textContent?.trim() ||
    senderEmail.split('@')[0] ||
    '';

  // Extract message ID from the row
  const messageId = extractMessageIdFromRow(row);

  // Check for Gmail's "Unsubscribe" indicator
  const hasUnsubIndicator = checkUnsubIndicator(row);

  return { senderName, senderEmail, messageId, hasUnsubIndicator };
}

/** Extract a message ID from a row element */
function extractMessageIdFromRow(row: Element): string | null {
  const rawId = extractMessageIdFromRowRaw(row);
  if (!rawId) return null;

  // Clean up Gmail URL prefixes (#thread-f:, #inbox/, etc.)
  // Gmail format: #thread-f:DECIMAL or #thread-a:DECIMAL -> extract just the DECIMAL
  const threadMatch = rawId.match(/#thread-[a-z]:(\d+)/i);
  if (threadMatch?.[1]) return threadMatch[1];

  // Gmail format: #inbox/HEXID or #label/NAME/HEXID -> extract just the HEXID
  const pathMatch = rawId.match(/#[^/]*\/([a-f0-9]{10,})/i);
  if (pathMatch?.[1]) return pathMatch[1];

  // Strip any leading # if present
  const cleanId = rawId.startsWith('#') ? rawId.substring(1) : rawId;
  return cleanId;
}

function extractMessageIdFromRowRaw(row: Element): string | null {
  // DIAGNOSTIC: Log all attributes to understand Gmail's DOM structure
  const allAttrs = Array.from(row.attributes).map(attr => `${attr.name}="${attr.value.substring(0, 50)}"`);
  log.info(`[MSG-ID-DEBUG] Row attributes (${allAttrs.length} total): ${allAttrs.slice(0, 10).join(', ')}${allAttrs.length > 10 ? '...' : ''}`, 'gmail-parser');

  // Method 1: data-legacy-message-id (most reliable when present)
  const legacyId = row.getAttribute('data-legacy-message-id');
  if (legacyId) {
    log.info(`[MSG-ID-DEBUG] ✓ Extracted via Method 1 (data-legacy-message-id): ${legacyId}`, 'gmail-parser');
    return legacyId;
  }

  // Method 2: data-thread-perm-msg-id
  const permMsgId = row.getAttribute('data-thread-perm-msg-id');
  if (permMsgId) {
    log.info(`[MSG-ID-DEBUG] ✓ Extracted via Method 2 (data-thread-perm-msg-id): ${permMsgId}`, 'gmail-parser');
    return permMsgId;
  }

  // Method 3: data-message-id
  const dataMsgId = row.getAttribute('data-message-id');
  if (dataMsgId) {
    log.info(`[MSG-ID-DEBUG] ✓ Extracted via Method 3 (data-message-id): ${dataMsgId}`, 'gmail-parser');
    return dataMsgId;
  }

  // Method 4: jsdata attribute — Gmail sometimes stores thread info here
  // Format varies: "somePrefix;threadId;otherData"
  const jsdata = row.getAttribute('jsdata');
  if (jsdata) {
    const parts = jsdata.split(';');
    for (const part of parts) {
      // Look for hex strings that are long enough to be message/thread IDs
      const trimmed = part.trim();
      if (/^[0-9a-f]{10,}$/i.test(trimmed)) return trimmed;
    }
  }

  // Method 5: Extract from links within the row
  const links = row.querySelectorAll('a[href]');
  for (const link of links) {
    const href = link.getAttribute('href') || '';

    // Gmail thread/message URLs in decimal format: #thread-f:DECIMAL or #thread-a:DECIMAL
    // Return just the decimal ID without the #thread-f: prefix
    const threadDecimalMatch = href.match(/#thread-[a-z]:(\d+)/i);
    if (threadDecimalMatch?.[1]) {
      return threadDecimalMatch[1]; // Return decimal ID as-is
    }

    // Gmail message URLs: #inbox/HEXID or #label/NAME/HEXID
    const hashMatch = href.match(/#[^/]*\/([a-f0-9]{10,})/i);
    if (hashMatch?.[1]) return hashMatch[1];

    // Also try ?th=HEXID in URL parameters
    const thMatch = href.match(/[?&]th=([a-f0-9]+)/i);
    if (thMatch?.[1]) return thMatch[1];
  }

  // Method 6: data-thread-id on the row or a parent
  const threadEl = row.closest('[data-thread-id]');
  if (threadEl) {
    const tid = threadEl.getAttribute('data-thread-id');
    if (tid) return tid;
  }

  // Method 7: Try the row's own id attribute (some Gmail versions use hex IDs)
  const rowId = row.id || row.getAttribute('id');
  if (rowId && /^[a-f0-9]{10,}$/i.test(rowId)) return rowId;

  // Method 8: Look for data-thread-id directly on the row
  const directThreadId = row.getAttribute('data-thread-id');
  if (directThreadId) return directThreadId;

  // Method 9: Check nested elements with data attributes containing IDs
  const nestedWithId = row.querySelector('[data-legacy-message-id], [data-thread-id], [data-message-id]');
  if (nestedWithId) {
    const extractedId = nestedWithId.getAttribute('data-legacy-message-id')
      || nestedWithId.getAttribute('data-thread-id')
      || nestedWithId.getAttribute('data-message-id');
    if (extractedId) {
      log.info(`[MSG-ID-DEBUG] ✓ Extracted via Method 9 (nested element): ${extractedId}`, 'gmail-parser');
      return extractedId;
    }
  }

  log.info(`[MSG-ID-DEBUG] ✗ FAILED all extraction methods. Row tag: ${row.tagName}, class: ${row.className}`, 'gmail-parser');
  return null;
}

/** Check if a row has Gmail's unsubscribe indicator */
function checkUnsubIndicator(row: Element): boolean {
  // Only check for Gmail's actual unsubscribe button/indicator elements
  // Do NOT just search for the word "unsubscribe" in text - that's too broad
  // and matches email body previews containing "click here to unsubscribe"
  const indicator = querySelectorFallback(row, SELECTORS.unsubIndicator);

  if (indicator) {
    // Verify it's actually Gmail's unsub button, not just an element that happens to match
    // Gmail's unsub indicator typically has specific aria labels or data attributes
    const ariaLabel = indicator.getAttribute('aria-label')?.toLowerCase() || '';
    const text = indicator.textContent?.toLowerCase() || '';

    // Only return true if it looks like Gmail's actual unsub button
    if (ariaLabel.includes('unsubscribe') || text.trim() === 'unsubscribe') {
      return true;
    }
  }

  return false;
}

// ---------------------------------------------------------------------------
// Sender aggregation
// ---------------------------------------------------------------------------

interface AggregatedSender {
  senderName: string;
  senderEmail: string;
  messageCount: number;
  messageIds: string[];
  hasUnsubIndicator: boolean;
}

/** Group rows by sender email, count messages, collect IDs */
function aggregateBySender(rows: InboxRow[]): Map<string, AggregatedSender> {
  const map = new Map<string, AggregatedSender>();

  for (const row of rows) {
    const key = row.senderEmail.toLowerCase();
    const existing = map.get(key);

    if (existing) {
      existing.messageCount++;
      if (row.messageId && existing.messageIds.length < 3) {
        existing.messageIds.push(row.messageId);
      }
      if (row.hasUnsubIndicator) existing.hasUnsubIndicator = true;
    } else {
      map.set(key, {
        senderName: row.senderName,
        senderEmail: row.senderEmail,
        messageCount: 1,
        messageIds: row.messageId ? [row.messageId] : [],
        hasUnsubIndicator: row.hasUnsubIndicator,
      });
    }
  }

  return map;
}

// ---------------------------------------------------------------------------
// Header extraction via Gmail "Show Original"
// ---------------------------------------------------------------------------

/** Regex patterns for ik parameter in Gmail's inline scripts */
const IK_PATTERNS = [
  /\["ik"\s*,\s*"([a-f0-9]+)"\]/,         // ["ik","abc123"]
  /\["ik","([a-f0-9]+)"\]/,                // ["ik","abc123"] (no space)
  /"ik"\s*:\s*"([a-f0-9]+)"/,              // "ik":"abc123"
  /ik\s*:\s*'([a-f0-9]+)'/,                // ik:'abc123'
  /ik\s*:\s*"([a-f0-9]+)"/,                // ik:"abc123"
  /\bik=([a-f0-9]{6,})/,                   // ik=abc123 (in URLs/strings, min 6 chars)
  /GLOBALS\s*=\s*\[(?:[^,]*,){10}"([a-f0-9]+)"/, // GLOBALS=[..., "ik" at index 10, ...]
  /GM_ID_KEY\s*=\s*"([a-f0-9]+)"/,         // GM_ID_KEY="abc123"
] as const;

/**
 * Extract Gmail's `ik` parameter from the page.
 * Tries local DOM approaches first (fast), then asks the background service
 * worker to inject a MAIN world script via chrome.scripting API (bypasses CSP).
 */
async function extractGmailIk(): Promise<string | null> {
  // Approach 1: Search inline script tag contents
  const fromScripts = extractIkFromScriptTags();
  if (fromScripts) return fromScripts;

  // Approach 2: Extract from current URL
  const urlMatch = window.location.href.match(/[?&]ik=([a-f0-9]+)/);
  if (urlMatch?.[1]) return urlMatch[1];

  // Approach 3: Look in link/form elements that contain ik= param
  const fromLinks = extractIkFromLinks();
  if (fromLinks) return fromLinks;

  // Approach 4: Ask background service worker to extract via MAIN world injection.
  // This uses chrome.scripting.executeScript({ world: 'MAIN' }) which bypasses
  // Gmail's CSP — unlike blob: URL or inline script injection from content scripts.
  try {
    const response = await browser.runtime.sendMessage({
      type: 'EXTRACT_IK',
      payload: undefined,
    }) as { ik?: string | null } | undefined;
    if (response?.ik) return response.ik;
  } catch {
    // Background may not be ready yet
  }

  return null;
}

/** Search inline <script> tags for ik patterns */
function extractIkFromScriptTags(): string | null {
  try {
    const scripts = document.querySelectorAll('script:not([src])');
    for (const script of scripts) {
      const text = script.textContent || '';
      if (text.length < 10) continue; // skip trivially small scripts
      for (const pattern of IK_PATTERNS) {
        const match = text.match(pattern);
        if (match?.[1] && match[1].length >= 6) return match[1];
      }
    }
  } catch {
    // DOM access may fail in some contexts
  }
  return null;
}

/** Search href/action attributes for ik= parameter */
function extractIkFromLinks(): string | null {
  try {
    // Gmail embeds ik in many internal links
    const candidates = document.querySelectorAll(
      'a[href*="ik="], form[action*="ik="], link[href*="ik="]',
    );
    for (const el of candidates) {
      const url = el.getAttribute('href') || el.getAttribute('action') || '';
      const match = url.match(/[?&]ik=([a-f0-9]{6,})/);
      if (match?.[1]) return match[1];
    }
  } catch {
    // Ignore
  }
  return null;
}

/**
 * Fetch raw email headers for each unique sender.
 * Uses Gmail's "view=om" (original message) endpoint.
 * Batched with concurrency control for performance.
 */
async function extractHeadersForSenders(
  senderMap: Map<string, AggregatedSender>,
  ik: string | null,
  isPromotions: boolean,
): Promise<RawEmailData[]> {
  const results: RawEmailData[] = [];
  const entries = Array.from(senderMap.values());
  let headersFound = 0;
  let headersSkipped = 0;

  // Process in batches to avoid overwhelming the browser
  for (let i = 0; i < entries.length; i += HEADER_FETCH_CONCURRENCY) {
    const batch = entries.slice(i, i + HEADER_FETCH_CONCURRENCY);
    const batchResults = await Promise.all(
      batch.map((sender) => extractHeadersForSender(sender, ik, isPromotions)),
    );
    for (const r of batchResults) {
      if (r.listUnsubscribeHeader || r.bodyUnsubLink) headersFound++;
      else headersSkipped++;
    }
    results.push(...batchResults);
  }

  log.info(
    `Headers: ${headersFound} with unsub data, ${headersSkipped} without (${entries.length} total senders)`,
    'gmail-parser',
  );
  return results;
}

/** Extract headers for a single sender */
async function extractHeadersForSender(
  sender: AggregatedSender,
  ik: string | null,
  isPromotions: boolean,
): Promise<RawEmailData> {
  const base: RawEmailData = {
    messageId: sender.messageIds[0] || `sender-${sender.senderEmail}`,
    senderName: sender.senderName,
    senderEmail: sender.senderEmail,
    subject: '', // not critical for detection
    listUnsubscribeHeader: null,
    listUnsubscribePostHeader: null,
    bodyUnsubLink: null,
    isPromotionsTab: isPromotions,
    messageCount: sender.messageCount,
    hasGmailUnsubIndicator: sender.hasUnsubIndicator,
    htmlBody: undefined, // Will be populated from headers if available
  };

  // Without ik or message IDs, we can't fetch raw headers — rely on other signals
  if (!ik || sender.messageIds.length === 0) {
    log.debug(
      `Skipping header fetch for ${sender.senderEmail}: ${!ik ? 'no ik' : 'no message IDs'}`,
      'gmail-parser',
    );
    return base;
  }

  // Try to fetch the raw message to extract actual headers
  try {
    const headers = await fetchMessageHeaders(ik, sender.messageIds[0]!);
    if (headers) {
      base.listUnsubscribeHeader = headers.listUnsubscribe;
      base.listUnsubscribePostHeader = headers.listUnsubscribePost;
      base.bodyUnsubLink = headers.bodyUnsubLink;
      base.htmlBody = headers.htmlBody ?? undefined; // Pass HTML body for advanced extraction

      // Debug log what data we're passing to detection
      log.debug(
        `Sender: ${sender.senderEmail} - List-Unsub: ${headers.listUnsubscribe ? 'YES' : 'NO'}, Body link: ${headers.bodyUnsubLink ? 'YES' : 'NO'}, HTML body: ${headers.htmlBody ? `${headers.htmlBody.length} chars` : 'NO'}`,
        'gmail-parser',
      );
    } else {
      log.info(`No headers returned for ${sender.senderEmail}`, 'gmail-parser');
    }
  } catch (err) {
    log.warn(
      `Failed to fetch headers for ${sender.senderEmail}`,
      'gmail-parser',
      err,
    );
    // hasGmailUnsubIndicator already set — detection engine will use it
  }

  return base;
}

interface ParsedHeaders {
  listUnsubscribe: string | null;
  listUnsubscribePost: string | null;
  bodyUnsubLink: string | null;
  htmlBody: string | null;
}

/**
 * Fetch the raw message source from Gmail's "Show Original" endpoint
 * and extract the relevant headers.
 *
 * Gmail supports multiple URL formats:
 *   - `th=HEX_ID` — accepts the hex thread/message IDs from the DOM (preferred)
 *   - `permmsgid=msg-f:DECIMAL_ID` — requires decimal format (fallback)
 *   - `permmsgid=msg-a:r...` — for draft messages (not relevant here)
 *
 * We use `th=` as primary since DOM always provides hex IDs.
 */
async function fetchMessageHeaders(
  ik: string,
  messageId: string,
): Promise<ParsedHeaders | null> {
  const isHex = /^[0-9a-f]+$/i.test(messageId);
  const isDecimal = /^\d+$/.test(messageId);
  log.info(`Fetching headers for message ID: ${messageId} (length: ${messageId.length}, format: ${isHex ? 'hex' : isDecimal ? 'decimal' : 'other'})`, 'gmail-parser');

  // Try multiple Gmail "Show original" URL formats
  const urls: string[] = [];

  // If we have a decimal ID (like from #thread-f:DECIMAL links)
  if (isDecimal) {
    // Format 1: permmsgid with msg-f: prefix (primary for decimal IDs)
    urls.push(`https://mail.google.com/mail/u/0/?ui=2&ik=${ik}&view=om&permmsgid=msg-f%3A${messageId}`);

    // Format 2: Try converting decimal to hex for th= parameter
    try {
      const hexId = BigInt(messageId).toString(16);
      urls.push(`https://mail.google.com/mail/u/0/?ui=2&ik=${ik}&view=om&th=${hexId}`);
    } catch {
      // BigInt conversion failed
    }
  }

  // If we have a hex ID (traditional Gmail format)
  if (isHex && messageId.length >= 10) {
    // Format 3: th= with hex ID (primary for hex IDs)
    urls.push(`https://mail.google.com/mail/u/0/?ui=2&ik=${ik}&view=om&th=${messageId}`);

    // Format 4: msg= for individual message
    urls.push(`https://mail.google.com/mail/u/0/?ui=2&ik=${ik}&view=om&msg=${messageId}`);

    // Format 5: permmsgid with decimal conversion
    try {
      const decimal = BigInt('0x' + messageId).toString();
      urls.push(`https://mail.google.com/mail/u/0/?ui=2&ik=${ik}&view=om&permmsgid=msg-f%3A${decimal}`);
    } catch {
      // BigInt conversion failed
    }
  }

  // Fallback: try th= with whatever ID format we have
  if (!isDecimal && !isHex) {
    urls.push(`https://mail.google.com/mail/u/0/?ui=2&ik=${ik}&view=om&th=${messageId}`);
  }

  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    // Determine format name for logging
    let formatName = 'unknown';
    if (url.includes('msg=')) formatName = 'msg';
    else if (url.includes('th=') && url.includes('ui=2')) formatName = 'ui2-th';
    else if (url.includes('th=')) formatName = 'th';
    else if (url.includes('permmsgid=')) formatName = 'permmsgid';

    log.info(`Trying URL format ${i + 1}/${urls.length}: ${formatName}`, 'gmail-parser');

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), HEADER_FETCH_TIMEOUT);

    try {
      const response = await fetch(url, {
        credentials: 'include', // use Gmail session cookies
        signal: controller.signal,
      });

      if (!response.ok) {
        clearTimeout(timeout);
        log.info(
          `Format ${formatName} failed: ${response.status} ${response.statusText}`,
          'gmail-parser',
        );
        continue; // try next URL format
      }

      const text = await response.text();
      clearTimeout(timeout);

      // Log response size for debugging
      log.info(
        `Header fetch SUCCESS: got ${text.length} bytes for URL format ${url.includes('th=') ? 'th' : 'permmsgid'}`,
        'gmail-parser',
      );

      // Verify we got actual email content (not an error page)
      const isErrorPage = text.includes('<title>Error</title>')
        || text.includes('The message you requested does not exist')
        || text.includes('Message not found')
        || text.length < 50;

      if (isErrorPage) {
        const preview = text.substring(0, 300).replace(/\r?\n/g, ' ');
        log.info(`ERROR PAGE DETECTED (${text.length} bytes): ${preview}...`, 'gmail-parser');
        log.info(`This means messageId ${messageId} is not recognized by Gmail's view=om API`, 'gmail-parser');
        continue; // try next URL format
      }

      // Log success
      log.info(`Got valid email content: ${text.length} bytes`, 'gmail-parser');

      const headers = parseRawEmailHeaders(text);

      if (headers.listUnsubscribe || headers.listUnsubscribePost || headers.bodyUnsubLink) {
        log.info(`SUCCESS: Found unsub headers - List-Unsubscribe=${!!headers.listUnsubscribe}, bodyLink=${!!headers.bodyUnsubLink}`, 'gmail-parser');
        return headers;
      }

      // Got a response but no unsub headers — still return it (sender might just not have them)
      log.info(`No unsubscribe headers found in this message (searched ${text.length} bytes)`, 'gmail-parser');
      return headers;
    } catch (err) {
      clearTimeout(timeout);
      if (err instanceof DOMException && err.name === 'AbortError') {
        log.info(`Header fetch timed out for URL format: ${url.includes('th=') ? 'th' : 'permmsgid'}`, 'gmail-parser');
      } else {
        log.info(
          `Header fetch error for URL format ${url.includes('th=') ? 'th' : 'permmsgid'}: ${err instanceof Error ? err.message : String(err)}`,
          'gmail-parser',
        );
      }
      // Try next URL format
    }
  }

  log.info(
    `All header fetch attempts failed for message ${messageId} (tried ${urls.length} URL format${urls.length !== 1 ? 's' : ''})`,
    'gmail-parser',
  );
  return null;
}

/**
 * Parse raw email text to extract List-Unsubscribe headers,
 * scan the body for unsubscribe links, and extract HTML body.
 */
function parseRawEmailHeaders(rawEmail: string): ParsedHeaders {
  const result: ParsedHeaders = {
    listUnsubscribe: null,
    listUnsubscribePost: null,
    bodyUnsubLink: null,
    htmlBody: null,
  };

  // Headers end at the first blank line (handle both \r\n\r\n and \n\n)
  let headerEndIndex = rawEmail.indexOf('\r\n\r\n');
  if (headerEndIndex < 0) headerEndIndex = rawEmail.indexOf('\n\n');
  const headerSection =
    headerEndIndex > 0 ? rawEmail.substring(0, headerEndIndex) : rawEmail.substring(0, 8192);

  // Extract List-Unsubscribe header (may be multi-line with continuation)
  const unsubMatch = headerSection.match(
    /^List-Unsubscribe:\s*(.+(?:\r?\n\s+.+)*)/im,
  );
  if (unsubMatch?.[1]) {
    result.listUnsubscribe = unsubMatch[1].replace(/\r?\n\s+/g, ' ').trim();
  }

  // Extract List-Unsubscribe-Post header
  const postMatch = headerSection.match(
    /^List-Unsubscribe-Post:\s*(.+)/im,
  );
  if (postMatch?.[1]) {
    result.listUnsubscribePost = postMatch[1].trim();
  }

  // Extract email body section
  const bodySection = headerEndIndex > 0 ? rawEmail.substring(headerEndIndex) : '';
  log.info(`[BODY EXTRACT] bodySection length: ${bodySection.length} chars, headerEndIndex: ${headerEndIndex}`, 'gmail-parser');

  // Extract HTML body (between Content-Type: text/html and next boundary or end)
  // Pattern: Content-Type: text/html → additional headers (including Content-Transfer-Encoding) → blank line → HTML content
  // Capture both headers and content separately to properly handle encoding
  const htmlPartMatch = bodySection.match(
    /Content-Type:\s*text\/html([^\r\n]*(?:\r?\n(?!\r?\n)[^\r\n]+)*)\r?\n\r?\n(.*?)(?=\r?\n--|\r?\n\r?\n--|\Z)/is
  );

  log.info(`[BODY EXTRACT] htmlPartMatch found: ${!!htmlPartMatch}`, 'gmail-parser');

  if (htmlPartMatch) {
    const htmlPartHeaders = htmlPartMatch[1]; // Headers after Content-Type: text/html
    let htmlContent = htmlPartMatch[2].trim(); // The actual content

    // Extract Content-Transfer-Encoding from THIS part's headers
    const encodingMatch = htmlPartHeaders.match(/Content-Transfer-Encoding:\s*([^\r\n]+)/i);
    const encoding = encodingMatch?.[1]?.toLowerCase().trim();

    log.info(`[HTML EXTRACT] Found HTML part, encoding: ${encoding || 'none'}, raw length: ${htmlContent.length}`, 'gmail-parser');

    // Decode based on Content-Transfer-Encoding
    if (encoding === 'quoted-printable') {
      // Quoted-printable decode: =XX → char, =\r\n → soft line break (removed)
      htmlContent = htmlContent
        .replace(/=\r?\n/g, '') // Remove soft line breaks
        .replace(/=([0-9A-F]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
      log.info(`[HTML EXTRACT] After quoted-printable decode: ${htmlContent.length} chars`, 'gmail-parser');
    } else if (encoding === 'base64') {
      try {
        htmlContent = atob(htmlContent.replace(/\s/g, ''));
        log.info(`[HTML EXTRACT] After base64 decode: ${htmlContent.length} chars`, 'gmail-parser');
      } catch (err) {
        log.info(`[HTML EXTRACT] Base64 decode failed: ${err}, using raw content`, 'gmail-parser');
      }
    }

    // Decode HTML entities (&lt; → <, &gt; → >, &quot; → ", &amp; → &)
    // This is critical because Gmail often returns HTML with encoded entities
    htmlContent = htmlContent
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&'); // Must be last to avoid double-decoding
    log.info(`[HTML EXTRACT] After HTML entity decode: ${htmlContent.length} chars`, 'gmail-parser');

    // Store the HTML body (limit to 100KB to avoid memory issues)
    result.htmlBody = htmlContent.substring(0, 102400);
    log.info(`[HTML EXTRACT] Extracted HTML body: ${result.htmlBody.length} chars (capped at 100KB)`, 'gmail-parser');

    // Log a snippet to verify content
    const snippet = result.htmlBody.substring(0, 200).replace(/\s+/g, ' ');
    log.info(`[HTML EXTRACT] HTML snippet: ${snippet}...`, 'gmail-parser');
  } else {
    log.info('[HTML EXTRACT] No HTML part found in email body', 'gmail-parser');
  }

  // Scan body for unsubscribe links (improved extraction)
  // Strategy 1: Find <a> tags with text containing "unsubscribe" or "opt-out"
  // This handles cases like <a href="...">Unsubscribe</a> where URL doesn't contain "unsub"
  const anchorPattern = /<a[^>]*href=["']?(https?:\/\/[^"'\s>]+)["']?[^>]*>([^<]+)<\/a>/gi;
  let match;
  const unsubscribePatterns = /unsubscrib|opt[\s-]?out|opt[\s-]?off|remove[\s-]?me|stop[\s-]?email/i;

  while ((match = anchorPattern.exec(bodySection)) !== null) {
    const url = match[1];
    const linkText = match[2];

    if (unsubscribePatterns.test(linkText)) {
      result.bodyUnsubLink = url;
      log.debug(`Found unsubscribe link by anchor text: "${linkText.trim()}" -> ${url.substring(0, 80)}`, 'gmail-parser');
      break; // Use first match
    }
  }

  // Strategy 2: Fallback to URL pattern matching (original logic)
  // This handles cases where link text doesn't match but URL contains "unsub"
  if (!result.bodyUnsubLink) {
    const linkMatch = bodySection.match(
      /href=["']?(https?:\/\/[^"'\s>]*unsub[^"'\s>]*)/i,
    );
    if (linkMatch?.[1]) {
      result.bodyUnsubLink = linkMatch[1];
      log.debug(`Found unsubscribe link by URL pattern: ${linkMatch[1].substring(0, 80)}`, 'gmail-parser');
    }
  }

  // Strategy 3: Scan the HTML body (if we extracted it and didn't find link yet)
  // This handles emails like GALXBOY where the unsubscribe link is in the rendered HTML
  // but not easily found in the raw MIME source
  if (!result.bodyUnsubLink && result.htmlBody) {
    log.info(`[STRATEGY 3] Scanning HTML body for unsubscribe links (${result.htmlBody.length} chars)...`, 'gmail-parser');

    // Reset regex lastIndex for reuse
    anchorPattern.lastIndex = 0;

    while ((match = anchorPattern.exec(result.htmlBody)) !== null) {
      const url = match[1];
      const linkText = match[2];

      if (unsubscribePatterns.test(linkText)) {
        result.bodyUnsubLink = url;
        log.info(`[STRATEGY 3] Found unsubscribe link in HTML body by anchor text: "${linkText.trim()}" -> ${url.substring(0, 80)}`, 'gmail-parser');
        break;
      }
    }

    // Also try URL pattern in HTML body
    if (!result.bodyUnsubLink) {
      const htmlLinkMatch = result.htmlBody.match(
        /href=["']?(https?:\/\/[^"'\s>]*unsub[^"'\s>]*)/i,
      );
      if (htmlLinkMatch?.[1]) {
        result.bodyUnsubLink = htmlLinkMatch[1];
        log.info(`[STRATEGY 3] Found unsubscribe link in HTML body by URL pattern: ${htmlLinkMatch[1].substring(0, 80)}`, 'gmail-parser');
      } else {
        log.info(`[STRATEGY 3] No unsubscribe link found in HTML body`, 'gmail-parser');
      }
    }
  } else if (!result.bodyUnsubLink) {
    log.info(`[STRATEGY 3] Skipped - no HTML body available`, 'gmail-parser');
  }

  return result;
}

// ---------------------------------------------------------------------------
// Grouping
// ---------------------------------------------------------------------------

/** Group sender records by domain into SenderGroup[] */
function groupByDomain(records: SenderRecord[]): SenderGroup[] {
  const domainMap = new Map<string, SenderRecord[]>();

  for (const record of records) {
    const existing = domainMap.get(record.senderDomain);
    if (existing) {
      existing.push(record);
    } else {
      domainMap.set(record.senderDomain, [record]);
    }
  }

  const groups: SenderGroup[] = [];
  for (const [domain, senders] of domainMap) {
    const totalMessages = senders.reduce((sum, s) => sum + s.messageCount, 0);
    groups.push({
      domain,
      displayName: senders[0]?.senderName || domain,
      totalMessages,
      senders,
    });
  }

  // Sort by total messages descending
  groups.sort((a, b) => b.totalMessages - a.totalMessages);

  return groups;
}
