# Unsub — Detailed Project Plan

> Every task has a clear deliverable, acceptance criteria, and dependency chain.
> Phases are sequential. Tasks within a phase are parallelizable unless marked with a dependency.

---

## PHASE 0: PROJECT SCAFFOLDING (Week 1, Days 1-2)
> Get the repo buildable and loadable in Chrome before any feature work.

### 0.1 Repository Setup
- [ ] Initialize git repo, `.gitignore` (node_modules, dist, .env, *.zip)
- [ ] `npm init` — create `package.json` with project metadata
- [ ] Install core dev dependencies:
  - TypeScript, Vite + CRXJS plugin (or Webpack alternative)
  - Vitest, @vitest/coverage-v8
  - ESLint + @typescript-eslint/parser + @typescript-eslint/eslint-plugin
  - Prettier + eslint-config-prettier
  - Puppeteer (devDependency for e2e)
- [ ] Create `tsconfig.json` — strict mode, paths, chrome types (`@types/chrome`)
- [ ] Create `.eslintrc.json` — extend `@typescript-eslint/recommended` + prettier
- [ ] Create `.prettierrc` — 2-space indent, single quotes, trailing commas
- **Acceptance:** `npm run lint` and `npm run typecheck` pass on empty src

### 0.2 Manifest & Extension Shell
- [ ] Create `src/manifest.json` — Manifest V3, minimal permissions:
  ```json
  {
    "manifest_version": 3,
    "name": "Unsub",
    "version": "0.1.0",
    "permissions": ["activeTab", "scripting", "storage", "offscreen"],
    "host_permissions": ["https://mail.google.com/*"],
    "optional_host_permissions": ["https://*/*"],
    "background": { "service_worker": "background/service-worker.js" },
    "content_scripts": [{
      "matches": ["https://mail.google.com/*"],
      "js": ["content/gmail-parser.js"]
    }],
    "action": { "default_popup": "ui/popup/popup.html" }
  }
  ```
- [ ] Create stub files for all entry points:
  - `src/background/service-worker.ts` — logs `onInstalled`
  - `src/content/gmail-parser.ts` — logs injection
  - `src/offscreen/offscreen.html` + `offscreen.ts`
  - `src/ui/popup/popup.html` + `popup.ts`
- [ ] Create build scripts in `package.json`:
  - `dev` — Vite watch mode → `dist/`
  - `build` — Vite production build
  - `package` — zip `dist/` → `unsub-v0.1.0.zip`
  - `test`, `test:e2e`, `lint`, `typecheck`
- [ ] Verify: `npm run build`, load unpacked in Chrome, extension icon appears, service worker active, content script logs on Gmail
- **Acceptance:** Extension loads in Chrome with no errors on `chrome://extensions`

### 0.3 Type Foundations
- [ ] Create `src/types/messages.ts` — all `MessageType` union + payload interfaces
- [ ] Create `src/types/state.ts` — `AgentState` enum (IDLE, SCANNING, AWAITING_REVIEW, PROCESSING, PAUSED_FOR_USER, RESULTS, SCAN_ERROR), `BatchProgress` type, `SenderRecord` type
- [ ] Create `src/types/storage.ts` — `AuditEntry`, `BlocklistEntry`, `EncryptedBlob` interfaces
- **Acceptance:** All types compile, imported in stub files without error

### 0.4 Message Passing Skeleton
- [ ] Implement typed message helper in `src/utils/messaging.ts`:
  - `sendMessage<T>(type, payload)` wrapper
  - `onMessage(type, handler)` typed listener
- [ ] Wire up: content script → service worker → popup round-trip with a test message
- [ ] Add `chrome.runtime.lastError` checking in all callbacks
- **Acceptance:** Sending `SCAN_START` from popup reaches service worker, response reaches popup. No silent failures.
- **Depends on:** 0.2, 0.3

---

## PHASE 1: FEASIBILITY SPIKE (Weeks 1-2)
> Validate the three critical assumptions before committing to the full build.
> **All three spike tracks can run in parallel with 2 engineers.**

### SPIKE TRACK A: Path Ratio Measurement (Engineer 1)

#### 1A.1 Test Inbox Setup
- [ ] Recruit 5 Gmail users (team members or volunteers) with 500+ promo messages
- [ ] Get explicit consent for inbox scanning (read-only, no actions taken)
- [ ] Document each inbox: approximate promo count, primary email usage pattern
- **Acceptance:** 5 inboxes accessible, consent documented

#### 1A.2 Header Extraction Script
- [ ] Build a standalone content script that:
  - Opens Gmail Promotions tab
  - Iterates through messages and extracts: sender address, `List-Unsubscribe` header, `List-Unsubscribe-Post` header (RFC 8058 indicator), visible "unsubscribe" links in body
- [ ] Output as JSON: `{ sender, hasListUnsubscribe, hasRFC8058, hasBodyLink, estimatedPath }`
- **Acceptance:** Script runs on a Gmail tab and exports structured JSON for all scanned messages
- **Depends on:** 0.2

#### 1A.3 Path Classification & Analysis
- [ ] Run extraction script across all 5 inboxes
- [ ] Classify each sender:
  - **Path A:** Has `List-Unsubscribe-Post: List-Unsubscribe=One-Click` header → RFC 8058
  - **Path B:** Has `List-Unsubscribe` with mailto/http but no RFC 8058, OR has body link only
  - **Path C:** No machine-detectable unsubscribe mechanism
- [ ] Produce **Path Ratio Report** (spreadsheet):
  - Per-inbox breakdown: total senders, Path A count, Path B count, Path C count, percentages
  - Aggregate across all 5 inboxes
  - Top 20 sender domains by frequency — which path each resolves to
- [ ] Flag: If aggregate Path A < 30% or combined A+B < 70%, document implications
- **Acceptance:** Spreadsheet delivered with per-inbox and aggregate ratios. Go/no-go recommendation.
- **Depends on:** 1A.1, 1A.2

#### 1A.4 Path B Difficulty Spectrum
- [ ] From Path B senders, manually categorize 50 representative unsubscribe flows:
  - **Simple:** Single link → confirmation page (no form)
  - **Form:** Link → page with "confirm unsubscribe" button
  - **Complex form:** Link → preference center with multiple options
  - **Hostile:** Dark pattern, CAPTCHA, login wall, redirect chain
- [ ] Produce **Path B Difficulty Report**: distribution of simple/form/complex/hostile
- **Acceptance:** 50 senders categorized. Estimate of Path B auto-completion feasibility.
- **Depends on:** 1A.3

### SPIKE TRACK B: Manifest V3 Navigation Prototype (Engineer 2)

#### 1B.1 Tab Navigation Without chrome.debugger
- [ ] Build prototype that:
  - Opens a new tab to a known unsubscribe URL using `chrome.tabs.create()`
  - Waits for page load via `chrome.tabs.onUpdated` (status: 'complete')
  - Injects a content script via `chrome.scripting.executeScript()`
  - Content script finds an unsubscribe button/link by text content and clicks it
  - Captures a screenshot via `chrome.tabs.captureVisibleTab()`
  - Extracts page text as DOM snapshot
  - Reports result back to service worker via `chrome.runtime.sendMessage()`
- [ ] Test against 10 real unsubscribe pages (mix of simple/form/complex)
- [ ] Document: which pages succeed, which fail, and why
- **Acceptance:** 7+ out of 10 pages navigated and form submitted successfully without `chrome.debugger`
- **Depends on:** 0.2

#### 1B.2 Service Worker Lifecycle Testing
- [ ] Confirm service worker stays alive during a 4-minute batch simulation
- [ ] Test keep-alive strategies:
  - `chrome.alarms.create()` with 25-second interval
  - Long-lived port connection from popup/overlay
  - `chrome.offscreen.createDocument()` with active task
- [ ] Test service worker kill + restart recovery:
  - Save state to `chrome.storage.session`
  - Kill worker (close DevTools inspector, wait 30s)
  - Verify state restored on next `chrome.runtime.onStartup`
- [ ] Document which keep-alive strategy works most reliably
- **Acceptance:** Service worker survives a 4-minute simulated batch. State recovery works after kill.
- **Depends on:** 0.2

#### 1B.3 Chrome Web Store Permissions Test
- [ ] Create a minimal "hello world" extension with the exact permission set from CLAUDE.md
- [ ] Submit to Chrome Web Store (unlisted)
- [ ] Track: review timeline, approval/rejection, any feedback from reviewers
- [ ] If rejected: document reason, adjust permissions, resubmit
- **Acceptance:** Extension approved on CWS with the proposed permission set, OR documented fallback plan.
- **Depends on:** 0.2

#### 1B.4 DOM Parsing Benchmark
- [ ] Build the Gmail content script header parser (early version of `gmail-parser.ts`):
  - Navigate to Promotions tab
  - Extract message metadata: sender, subject, date, `List-Unsubscribe` header
  - Return array of parsed sender records
- [ ] Benchmark: time to parse 100, 250, 500 messages
- [ ] Target: < 8 seconds for 500 messages
- [ ] If > 8 seconds: profile bottleneck, try pagination/virtualized scanning
- **Acceptance:** Benchmark data documented. < 8s for 500 messages, OR mitigation strategy if slower.
- **Depends on:** 0.2

### SPIKE DELIVERABLES & GO/NO-GO (End of Week 2)

#### 1C.1 Spike Decision Document
- [ ] Compile findings into a single decision document:
  - **Path ratios:** actual A/B/C percentages, Path B difficulty spectrum
  - **Manifest V3 viability:** navigation success rate, keep-alive reliability, CWS approval status
  - **DOM parsing:** benchmark numbers
  - **Revised success targets** (if spike data warrants changes)
- [ ] **Go criteria (all must be true):**
  - Combined Path A + B first-attempt success >= 70%
  - Manifest V3 tab navigation works for 7+ out of 10 test pages
  - CWS approved (or approved with minor permission adjustments)
  - DOM parsing < 8s for 500 messages
- [ ] **Pivot criteria:**
  - Path B < 50% → evaluate local LLM-assisted form completion
  - CWS rejected for core permissions → evaluate Electron/Tauri
  - Service worker unreliable → evaluate offscreen-document-primary architecture
- [ ] Present to team, make go/pivot/no-go decision
- **Acceptance:** Written decision document, signed off by team.
- **Depends on:** 1A.3, 1A.4, 1B.1, 1B.2, 1B.3, 1B.4

---

## PHASE 2: MVP BUILD — CORE INFRASTRUCTURE (Weeks 3-4)
> Build the storage layer, agent state machine, and detection engine. No UI yet.

### 2.1 Encrypted Storage Layer

#### 2.1.1 WebCrypto Wrapper (`src/storage/crypto.ts`)
- [ ] Implement AES-256-GCM encryption/decryption using `SubtleCrypto`
- [ ] Key generation: random 256-bit key on first install, stored in `chrome.storage.local`
- [ ] `encrypt(plaintext: string): Promise<EncryptedBlob>` — returns IV + ciphertext
- [ ] `decrypt(blob: EncryptedBlob): Promise<string>`
- [ ] Unit tests: roundtrip encryption, tampered ciphertext detection, key rotation
- **Acceptance:** 100% test coverage on crypto module. Roundtrip works. Tampered data throws.

#### 2.1.2 IndexedDB Wrapper (`src/storage/indexed-db.ts`)
- [ ] Database schema: `audit_log` store, `blocklist` store, `settings` store
- [ ] All writes go through crypto layer — encrypted before storage
- [ ] All reads decrypt transparently
- [ ] Quota monitoring: check `navigator.storage.estimate()`, expose `getUsagePercent()`
- [ ] Auto-purge: entries older than retention period (30 days free, unlimited pro)
- [ ] Unit tests: CRUD operations, quota warning trigger, purge logic
- **Acceptance:** Store and retrieve encrypted records. Purge removes old entries. Quota check returns percentage.
- **Depends on:** 2.1.1

#### 2.1.3 Blocklist Module (`src/storage/blocklist.ts`)
- [ ] `addToBlocklist(senderDomain: string): Promise<void>`
- [ ] `removeFromBlocklist(senderDomain: string): Promise<void>`
- [ ] `isBlocked(senderDomain: string): Promise<boolean>`
- [ ] `getBlocklist(): Promise<BlocklistEntry[]>`
- [ ] Persists to encrypted IndexedDB
- [ ] Unit tests: add, remove, check, persistence across mock restarts
- **Acceptance:** Blocklist persists, filters correctly, survives extension reload.
- **Depends on:** 2.1.2

#### 2.1.4 Audit Log Module (`src/storage/audit-log.ts`)
- [ ] `logAttempt(entry: AuditEntry): Promise<void>` — sender, subject, method, timestamp, outcome, DOM snapshot (default), screenshot blob (optional)
- [ ] `getLog(filter?: { since?: Date, sender?: string }): Promise<AuditEntry[]>`
- [ ] `purgeOlderThan(days: number): Promise<number>` — returns count purged
- [ ] `getStorageStats(): Promise<{ totalEntries, totalSizeKB, oldestEntry }>`
- [ ] DOM snapshot stored as compressed HTML string (~5-10 KB)
- [ ] Screenshot stored as JPEG blob (quality 0.7, max 1280px width) only on failure/ambiguity
- [ ] Unit tests: log, retrieve, filter, purge, size calculation
- **Acceptance:** Full CRUD on audit log. Purge works. Size stats accurate.
- **Depends on:** 2.1.2

### 2.2 Agent Controller State Machine

#### 2.2.1 State Machine Core (`src/agent/controller.ts`)
- [ ] Implement finite state machine with states: IDLE, SCANNING, AWAITING_REVIEW, PROCESSING, PAUSED_FOR_USER, RESULTS, SCAN_ERROR
- [ ] Typed transitions: `transition(event: AgentEvent): AgentState`
- [ ] Invalid transitions throw descriptive errors (e.g., can't go from IDLE to PROCESSING)
- [ ] State persistence: save to `chrome.storage.session` on every transition
- [ ] State recovery: on service worker start, read `chrome.storage.session`, restore state
- [ ] Batch progress tracking: current index, total, per-sender result array
- [ ] Unit tests: every valid transition, every invalid transition, persistence roundtrip, recovery after simulated kill
- **Acceptance:** All state transitions tested. Recovery works. Invalid transitions blocked.

#### 2.2.2 Service Worker Keep-Alive (`src/background/service-worker.ts`)
- [ ] Implement keep-alive using `chrome.alarms` (fire every 25 seconds during PROCESSING state)
- [ ] Fallback: long-lived port from UI when overlay is open
- [ ] On alarm: check state from `chrome.storage.session`, if PROCESSING and UI disconnected, hold state
- [ ] On startup: check for interrupted batch, expose `BATCH_INTERRUPTED` state to UI
- [ ] Integration test: simulate 4-minute batch with keep-alive, verify no termination
- **Acceptance:** Service worker survives full batch duration. Interrupted batches are recoverable.
- **Depends on:** 2.2.1

### 2.3 Inbox Discovery Engine

#### 2.3.1 Gmail DOM Parser (`src/content/gmail-parser.ts`)
- [ ] Detect Gmail Promotions tab and navigate to it
- [ ] Extract from visible message list: sender name, sender email, subject line, date
- [ ] For each message, extract from message source/headers:
  - `List-Unsubscribe` header value
  - `List-Unsubscribe-Post` header (RFC 8058 indicator)
- [ ] Multiple fallback selectors for Gmail DOM elements (data-*, ARIA, class-based)
- [ ] Graceful failure: if DOM structure unrecognized, return partial results + error flag
- [ ] Performance: paginate if > 100 visible messages, target < 8s for 500 messages
- **Acceptance:** Parses sender + header data from Gmail. < 8s for 500 messages. Graceful degradation on DOM change.

#### 2.3.2 Detection Signal Engine (`src/utils/detection.ts`)
- [ ] Implement detection signal scoring (priority order from CLAUDE.md):
  1. `List-Unsubscribe` header present → +40 points
  2. Visible "unsubscribe" link in body → +30 points
  3. RFC 8058 header → +20 points (also sets path = A)
  4. Sender frequency > 3 emails/month → +10 points
  5. Known newsletter domain match → +15 points
  6. Gmail Promotions tab → +10 points
- [ ] Threshold: score >= 50 → surface as subscription candidate
- [ ] Path assignment: RFC 8058 header → Path A; List-Unsubscribe HTTP URL → Path B; body link only → Path B; none → Path C
- [ ] Confidence score: 0-100 mapped from detection signal sum
- [ ] Unit tests: all signal combinations, threshold boundary cases, path assignment logic
- **Acceptance:** Correctly classifies known test senders. No false positives on transactional emails (order confirmations, password resets) in test set.
- **Depends on:** 2.3.1

#### 2.3.3 Domain Heuristics (`src/utils/domains.ts`)
- [ ] Hardcoded list of ~50 high-confidence newsletter platform domains:
  - Substack, Mailchimp, Klaviyo, Beehiiv, ConvertKit, SendGrid, Constant Contact, Campaign Monitor, ActiveCampaign, AWeber, Drip, MailerLite, Sendinblue/Brevo, HubSpot, GetResponse, Moosend, Benchmark, Omnisend, MailJet, Postmark newsletters, etc.
- [ ] Matching logic: check sender domain AND `List-Unsubscribe` URL domain
- [ ] Exported as typed constant with domain → platform name mapping
- [ ] Unit tests: known domains match, unknown domains don't match, subdomain matching works
- **Acceptance:** 50 domains listed. Matching logic covers domain + subdomain. Tests pass.

#### 2.3.4 Sender Clustering (`src/utils/clustering.ts`)
- [ ] Group detected subscriptions by sender domain (normalize subdomains)
- [ ] Within a domain group, show distinct lists if different `List-Unsubscribe` URLs
- [ ] Output: `SenderGroup[]` with group name, message count, individual subscription entries, assigned path
- [ ] Sort groups by: message count descending (highest clutter first)
- [ ] Unit tests: grouping logic, subdomain normalization, sort order
- **Acceptance:** Multiple emails from same sender collapse into one group. Different lists from same sender shown separately.
- **Depends on:** 2.3.2, 2.3.3

---

## PHASE 3: MVP BUILD — EXECUTION ENGINE (Weeks 4-5)
> Build the three unsubscribe paths and verification system.

### 3.1 Path A: RFC 8058 Execution (`src/agent/paths/rfc8058.ts`)
- [ ] Extract `List-Unsubscribe-Post` URL from header
- [ ] Send HTTPS POST with body `List-Unsubscribe=One-Click`
- [ ] Parse response: HTTP 200-299 → success, 4xx/5xx → failure
- [ ] Retry logic: one retry after 2-second delay on network error
- [ ] Return structured result: `{ path: 'A', success: boolean, httpStatus, responseSnippet }`
- [ ] Unit tests: success, failure, retry, malformed header handling
- **Acceptance:** Successfully unsubscribes via RFC 8058 against a test endpoint. Retry works. Failures classified correctly.

### 3.2 Path B: Browser Navigation (`src/agent/paths/browser.ts`)
- [ ] Open unsubscribe URL in a new tab via `chrome.tabs.create({ url, active: false })`
- [ ] Wait for load: `chrome.tabs.onUpdated` with status `complete` (15-second timeout)
- [ ] Inject page agent script via `chrome.scripting.executeScript()`
- [ ] Page agent (`src/content/page-agent.ts`) logic:
  - Scan page for unsubscribe confirmation elements (buttons, links)
  - Text matching: "unsubscribe", "confirm", "remove", "opt out" (case-insensitive, multilingual for common languages)
  - If single clear action found → click it → wait for navigation/confirmation
  - If form with < 7 fields → fill and submit
  - If form with >= 7 fields → return `PATH_C` (needs human)
  - If CAPTCHA, login wall, payment page, account-closure language detected → return `PAUSE_TRIGGER`
- [ ] Capture DOM snapshot after final page state
- [ ] Capture screenshot on failure or ambiguity only
- [ ] Close tab after completion
- [ ] Return structured result: `{ path: 'B', success, finalPageText, domSnapshot, screenshot?, pauseReason? }`
- [ ] Handle edge cases: redirect chains (follow up to 5 redirects), popup windows (ignore), new tab spawned by page (close it)
- [ ] Unit tests (mocked): page types—simple link, form, complex form, CAPTCHA, login wall
- **Acceptance:** Handles simple/form pages automatically. Correctly pauses on complex/hostile pages. Timeout at 15s. Tab cleaned up.
- **Depends on:** 2.2.1

### 3.3 Path C: Human Approval Flow (`src/agent/paths/manual.ts`)
- [ ] When triggered: bring the unsubscribe tab to foreground
- [ ] Show in-extension overlay on the tab: "We need your help with this one"
- [ ] Display three options: Unsubscribe (user completes manually) / Reduce frequency / Cancel and block sender
- [ ] If user clicks "Unsubscribe": wait for user to complete, then capture DOM snapshot of final state
- [ ] If user clicks "Block": add sender to blocklist, mark as skipped
- [ ] Return structured result with user's chosen action
- [ ] Timeout: if no user action in 5 minutes, mark as "skipped" and continue batch
- **Acceptance:** User can resolve ambiguous pages. All three options work. Timeout handled.
- **Depends on:** 2.2.1, 2.1.3

### 3.4 Safety Engine (`src/agent/safety.ts`)
- [ ] Pause trigger detection — check page content for:
  - CAPTCHA indicators (reCAPTCHA iframe, hCaptcha, `captcha` in DOM)
  - Login walls (password field, "sign in" / "log in" prominent)
  - Payment pages (credit card fields, "billing", "payment")
  - Account closure language ("delete account", "close account", "deactivate")
  - Complex preference centers (form with >= 7 checkboxes/radio buttons)
  - Non-English pages (detect language via `<html lang="">` or content heuristics)
  - "Confirm your email" flows (input field asking for email address)
- [ ] Blocklist enforcement: check sender against blocklist before any execution
- [ ] Never-delete guard: assert no `DELETE` or `trash` Gmail API calls anywhere in codebase (static check)
- [ ] Unit tests: each pause trigger with representative HTML snippets
- **Acceptance:** Every pause trigger fires on representative test HTML. Blocklist filtering works. No delete operations exist.

### 3.5 Verification Engine (`src/agent/verification.ts`)
- [ ] Outcome classification from page content:
  - **Verified success:** Page contains confirmation phrases ("unsubscribed", "removed from list", "you will no longer receive", "successfully unsubscribed")
  - **Likely success:** Form was submitted, page changed, but no explicit confirmation text
  - **Needs user confirmation:** Ambiguous page content, or Path C was triggered
  - **Failed:** Error message on page, HTTP error, timeout, CAPTCHA blocked
- [ ] Multi-language confirmation detection: English, Spanish, French, German (top 4 only for MVP)
- [ ] DOM snapshot capture: serialize `document.body.innerHTML` truncated to 50 KB max
- [ ] Screenshot capture: `chrome.tabs.captureVisibleTab()` as JPEG (quality 0.7, max 1280px width)
- [ ] Plain-English summary generation: "Unsubscribed from [sender] via [method]. Confirmation page detected."
- [ ] Unit tests: each outcome state with representative HTML, summary generation
- **Acceptance:** Correctly classifies 10+ real confirmation pages. Summary is human-readable. Snapshots captured.
- **Depends on:** 3.2

### 3.6 Batch Orchestrator (integrate into `src/agent/controller.ts`)
- [ ] Accept a list of `SenderRecord[]` from AWAITING_REVIEW state
- [ ] Process sequentially: for each sender, determine path → execute → verify → log
- [ ] Progress tracking: `{ current: number, total: number, results: AttemptResult[] }`
- [ ] On pause trigger: transition to PAUSED_FOR_USER, persist state, wait for user action
- [ ] On user resume: continue from next sender
- [ ] On cancel: transition to RESULTS with partial results
- [ ] On service worker kill: state persisted, resume from `current + 1` on restart
- [ ] Respect time budget: if average time per sender > 12 seconds, log warning (20 senders in < 4 min = 12s each)
- [ ] Integration test: batch of 10 mixed-path senders (mocked), verify correct sequencing, pause/resume, cancel
- **Acceptance:** Batch runs to completion. Pause/resume/cancel all work. State survives service worker restart.
- **Depends on:** 2.2.1, 3.1, 3.2, 3.3, 3.4, 3.5

---

## PHASE 4: MVP BUILD — USER INTERFACE (Weeks 5-7)
> Build the overlay, progress view, and results screen.

### 4.1 Gmail Overlay — Subscription List

#### 4.1.1 Overlay Injection
- [ ] Content script injects a floating panel into Gmail DOM (right sidebar or modal)
- [ ] Panel appears when user clicks the Unsub extension icon (or a toolbar button injected into Gmail)
- [ ] Panel does NOT interfere with Gmail's own UI (no z-index conflicts, no click hijacking)
- [ ] Overlay can be closed/minimized
- [ ] Responsive within Gmail's layout constraints
- **Acceptance:** Overlay renders cleanly in Gmail, doesn't break Gmail functionality, can be opened/closed.

#### 4.1.2 Subscription List View
- [ ] Display sender groups from discovery engine, sorted by message count
- [ ] Each row shows: sender name, sender email/domain, message count, detected path (A/B/C icon), confidence score
- [ ] Checkbox per row + "Select all" / "Deselect all" controls
- [ ] Blocked senders (from blocklist) are excluded from the list
- [ ] "Never touch this sender" button on every row (adds to blocklist, removes from list immediately)
- [ ] Search/filter: filter list by sender name or domain
- [ ] Empty state: "No promotional subscriptions detected" with troubleshooting tips
- **Acceptance:** List renders from real scan data. Select/deselect works. Blocklist filtering works. "Never touch" button works.
- **Depends on:** 2.3.4, 4.1.1

#### 4.1.3 Scan Trigger & Loading State
- [ ] "Scan inbox" button triggers SCAN_START message to service worker
- [ ] Loading indicator with estimated time (based on visible message count)
- [ ] Error state: if scan fails, show user-friendly message + "Try again" button
- [ ] Re-scan: if user returns later, show cached results with "Rescan" option
- **Acceptance:** Scan triggers correctly. Loading state shown. Errors surface. Cached results persist within session.
- **Depends on:** 2.3.1, 4.1.1

### 4.2 Batch Execution View

#### 4.2.1 Progress Bar & Live Status
- [ ] Big "Run batch unsubscribe" button (disabled until at least 1 sender selected)
- [ ] On click: request `optional_host_permissions` for `https://*/*` if not yet granted (with explanation modal)
- [ ] Live progress bar: "Processing 3 of 15... Unsubscribing from [sender name]"
- [ ] Per-sender mini status as it completes (checkmark / warning / X icon)
- [ ] Cancel button: stops batch, transitions to results with partial data
- [ ] Estimated time remaining (based on average time per completed sender)
- **Acceptance:** Progress is live, accurate, and cancellable. Permission request shown clearly.
- **Depends on:** 3.6

#### 4.2.2 Pause Screen
- [ ] When agent hits a pause trigger, overlay shows:
  - Screenshot of the problematic page
  - Plain-English explanation: "This page requires your input" / "CAPTCHA detected" / etc.
  - Three buttons: "Unsubscribe (I'll do it)" / "Reduce frequency" / "Cancel and block this sender"
- [ ] Pause screen is non-blocking for other senders (they queue behind it)
- [ ] 5-minute timeout with "Skip this one" auto-action
- **Acceptance:** Pause screen renders with correct context. All three actions work. Timeout works.
- **Depends on:** 3.3, 3.6

### 4.3 Results Screen

#### 4.3.1 Results Summary
- [ ] Three categories with counts: Completed (green) / Needs attention (yellow) / Failed (red)
- [ ] Each row: sender name, outcome, method used, plain-English summary
- [ ] Click a row to expand: show DOM snapshot or screenshot proof
- [ ] "Never touch" button available on every row (for false positives discovered post-run)
- [ ] "Retry failed" button: re-queue only failed senders for another attempt
- **Acceptance:** Results display correctly from real batch data. Proof is viewable. Retry works.
- **Depends on:** 3.6, 2.1.4

#### 4.3.2 Post-Batch Actions
- [ ] "Apply suggested labels" button: label successful unsubscribes in Gmail (e.g., "Unsub/Done")
- [ ] "Archive all successful" button: archive threads from completed senders
- [ ] Confirmation prompt if archiving 10+ threads
- [ ] Undo for label/archive (removes labels, unarchives) within the same session
- [ ] Trust survey: "How did Unsub do? [1-5 stars]" (results stored locally + opt-in aggregate)
- **Acceptance:** Labels applied correctly. Archive works with confirmation. Undo works. Survey saves.
- **Depends on:** 4.3.1

### 4.4 Extension Popup
- [ ] Minimal popup: "Open Unsub in Gmail" button (focuses/opens Gmail tab with overlay)
- [ ] If Gmail not open: opens new Gmail tab
- [ ] Quick stats: "You've unsubscribed from X senders" (from audit log)
- [ ] Settings link: opens settings page
- **Acceptance:** Popup opens Gmail with overlay. Stats display from audit log.

### 4.5 Settings Page
- [ ] Manage blocklist: view, remove entries
- [ ] Telemetry opt-in toggle (off by default) with clear explanation
- [ ] Storage usage display: "Using X MB of Y MB"
- [ ] "Clear all data" button with double-confirmation
- [ ] Pro tier placeholder: "Coming soon" badges on locked features
- **Acceptance:** All settings functional. Telemetry toggle persists. Data can be cleared.

---

## PHASE 5: MVP BUILD — POLISH & HARDENING (Weeks 7-8)
> Testing, edge cases, performance, and Chrome Web Store preparation.

### 5.1 Edge Case Implementation
- [ ] Non-English page detection: check `<html lang="">`, if not `en*` → pause
- [ ] "Confirm your email" detection: scan for email input fields → auto-fill from Gmail session if possible, else pause
- [ ] Partial unsubscribe detection: after Path A/B, check if sender has multiple lists → flag as "partial" in results
- [ ] Extension installed but no Gmail tab → popup shows "Open Gmail to get started"
- [ ] Gmail DOM update detection → if content script selectors fail, show "Gmail layout changed" notification
- **Acceptance:** Each edge case tested with representative scenarios. All handled gracefully.

### 5.2 Performance Optimization
- [ ] Profile scan performance on a large inbox (500+ messages) — must be < 8s
- [ ] Profile batch execution time — 20 senders must complete in < 4 minutes
- [ ] Minimize memory usage: release screenshot blobs after storing to IndexedDB
- [ ] Content script bundle size: target < 50 KB (minimize what runs on Gmail page)
- **Acceptance:** Benchmarks met. No memory leaks during batch processing.

### 5.3 Test Coverage Completion
- [ ] Unit tests: >= 80% coverage on `agent/`, `storage/`, `utils/`
- [ ] Integration tests: full scan → batch → results flow with mocked Gmail
- [ ] E2E tests (Puppeteer):
  - Extension loads, overlay renders on Gmail
  - Scan populates subscription list
  - Batch processes test senders
  - Results display correctly
  - Blocklist persists across reload
- [ ] Manual QA pass: test on 3 real Gmail accounts with different inbox sizes
- **Acceptance:** Coverage thresholds met. E2E tests pass. Manual QA sign-off.

### 5.4 Chrome Web Store Submission Preparation
- [ ] Write privacy policy (hosted webpage):
  - No credentials stored
  - No email content transmitted
  - Encryption at rest (with honest limitation documentation)
  - Opt-in telemetry details
- [ ] Write Chrome Web Store listing:
  - Title, description, screenshots (5+), promotional images
  - Category: Productivity
  - Single purpose description (CWS requirement)
- [ ] Create extension icons: 16px, 32px, 48px, 128px
- [ ] Final permission audit: remove any unused permissions from manifest
- [ ] `npm run build && npm run package` → test zip installs cleanly
- [ ] Submit to Chrome Web Store for review
- **Acceptance:** Listing complete. Zip installs cleanly. Submitted to CWS.

### 5.5 Freemium Conversion Triggers
- [ ] After first successful batch (>= 3 senders): show re-scan scheduling prompt
  - "New subscriptions pile up. Want us to check weekly? [Pro feature]"
- [ ] At 30-day audit log mark: show export prompt
  - "Your log is reaching its free limit. Export to CSV? [Pro feature]"
- [ ] Prompts are dismissible and don't re-show for 7 days after dismissal
- [ ] Pro purchase flow: link to CWS payment or Stripe checkout (stub for MVP)
- **Acceptance:** Triggers fire at correct moments. Dismissal works. No user harassment.

---

## PHASE 6: POST-MVP — PHASE 2 FEATURES (Weeks 9-14)
> Confidence scoring, retry queue, auto-archive, mobile companion, Pro tier.

### 6.1 Confidence Scoring System
- [ ] Replace binary detection with granular confidence scores (0-100)
- [ ] Score visible to users in subscription list (color-coded: green > 80, yellow 50-80, red < 50)
- [ ] Pro tier: detailed score breakdown per sender (which signals contributed)
- [ ] Adjust pause threshold: confidence < 90% → pause

### 6.2 Retry Queue
- [ ] Failed and "likely success" attempts enter a retry queue
- [ ] Auto-retry after 24 hours (once only) for transient failures
- [ ] Retry results appended to audit log with retry timestamp
- [ ] UI: "X items in retry queue" badge on overlay

### 6.3 Auto-Archive & Label Enhancement
- [ ] After verified success: auto-apply user-configured label + archive
- [ ] Label customization: user picks label name (default: "Unsub/Done")
- [ ] Batch label creation via Gmail DOM interaction

### 6.4 Mobile Companion (Read-Only PWA)
- [ ] Lightweight PWA that displays audit log and blocklist
- [ ] Sync via encrypted cloud backup (opt-in only, user-controlled)
- [ ] No unsubscribe execution on mobile — view-only
- [ ] Requires separate backend service (design + build)

### 6.5 Pro Tier Launch
- [ ] Implement Stripe checkout integration (or CWS payments)
- [ ] Gate features: scheduled re-scans, audit export, confidence breakdown
- [ ] License validation: store pro status in `chrome.storage.sync`

---

## PHASE 7: POST-MVP — PHASE 3 FEATURES (Months 4-6)
> Gmail API hybrid, multi-account, Teams tier.

### 7.1 Hybrid Gmail API Layer
- [ ] OAuth integration (Pro/Teams tier only — free tier remains zero-credential)
- [ ] Use Gmail API for: label management, archive, message metadata queries
- [ ] Keep browser automation for actual unsubscribe execution (API can't do this)
- [ ] Faster scanning: Gmail API message list vs. DOM scraping

### 7.2 Multi-Account Support
- [ ] Switch between Gmail accounts within the extension
- [ ] Separate blocklist and audit log per account
- [ ] Unified dashboard view across accounts (Teams tier)

### 7.3 Teams Tier
- [ ] Admin dashboard: team inbox hygiene metrics across members
- [ ] Centralized blocklist management (admin can push blocklist to all team members)
- [ ] Per-seat billing via Stripe

### 7.4 Smart Clustering (ML-Based)
- [ ] Replace domain-based clustering with ML model for sender grouping
- [ ] Handle subdomains, aliased senders, white-label ESPs
- [ ] Runs locally (no cloud ML) — lightweight model in WASM or ONNX

---

## ONGOING: MAINTENANCE & OPERATIONS

### M.1 Gmail DOM Monitoring
- [ ] Set up weekly manual check: does content script still parse correctly?
- [ ] If telemetry enabled: monitor DOM parsing failure rate
- [ ] Maintain fallback selector list — update within 48 hours of Gmail UI changes

### M.2 Newsletter Domain List Updates
- [ ] Quarterly review of the ~50 domain heuristic list
- [ ] Add new platforms, remove deprecated ones
- [ ] Each update requires extension version bump + CWS review

### M.3 Security Audits
- [ ] Monthly: review for OWASP top 10 vulnerabilities
- [ ] Quarterly: review Chrome extension permission usage — remove anything unused
- [ ] Encryption key rotation strategy (future — not MVP)

### M.4 User Feedback Loop
- [ ] Monitor CWS reviews and support emails
- [ ] Track "never touch" usage — high rates indicate false positive problems
- [ ] Track retry queue failure rates — persistent failures indicate Path B heuristic gaps

---

## DEPENDENCY GRAPH (Critical Path)

```
Phase 0 (Scaffolding)
    │
    ├──→ Spike Track A (Path Ratios) ──┐
    │                                   ├──→ Go/No-Go Decision
    ├──→ Spike Track B (MV3 Prototype) ─┘
    │
    ▼
Phase 2 (Infrastructure) ── all tasks can parallelize except noted deps
    │
    ├── Storage Layer (2.1.1 → 2.1.2 → 2.1.3 + 2.1.4)
    ├── State Machine (2.2.1 → 2.2.2)
    └── Discovery (2.3.1 → 2.3.2 + 2.3.3 → 2.3.4)
         │
         ▼
Phase 3 (Execution Engine) ── paths A/B/C parallelize, then integrate
    │
    ├── Path A (3.1) ──────────┐
    ├── Path B (3.2) ──────────┤
    ├── Path C (3.3) ──────────┼──→ Batch Orchestrator (3.6)
    ├── Safety (3.4) ──────────┤
    └── Verification (3.5) ────┘
         │
         ▼
Phase 4 (UI) ── overlay → execution view → results (sequential)
    │
    ▼
Phase 5 (Polish) ── edge cases + testing + CWS submission
    │
    ▼
Phase 6 & 7 (Post-MVP features)
```

---

## ESTIMATED EFFORT BY PHASE

| Phase | Duration | Engineers | Key Risk |
|---|---|---|---|
| 0: Scaffolding | 2 days | 1 | None — standard setup |
| 1: Spike | 2 weeks | 2 (parallel tracks) | Path B ratio, CWS permissions |
| 2: Infrastructure | 2 weeks | 1-2 | IndexedDB encryption edge cases |
| 3: Execution Engine | 2 weeks | 1-2 | Path B heuristic coverage |
| 4: UI | 2 weeks | 1-2 | Gmail DOM overlay injection |
| 5: Polish | 1.5 weeks | 1-2 | E2E test reliability |
| **Total to MVP** | **~8 weeks** | | |
| 6: Phase 2 | 5 weeks | 2 | Mobile companion backend |
| 7: Phase 3 | 8 weeks | 2-3 | Gmail API OAuth flow |
