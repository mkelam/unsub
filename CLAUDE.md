# CLAUDE.md — Unsub (Gmail Unsubscribe Chrome Extension)

## Project Overview

**Unsub** is a Chrome extension (Manifest V3) that lets Gmail users batch-unsubscribe from promotional clutter without granting any third-party app permanent mailbox access. It operates entirely inside the user's already-authenticated browser session using a local browser-agent model.

**Core value proposition:** Unsub handles the 30-50% of senders that Gmail's native unsubscribe *cannot* handle (non-RFC 8058 compliant senders), while batching everything — standards-compliant and non-compliant — into a single, verified workflow. The real differentiation is Path B (browser automation for the long tail), not Path A (which Gmail increasingly handles natively).

**Core differentiators:** Zero stored credentials, human-in-the-loop for ambiguity, verifiable outcomes (DOM snapshots + screenshots + audit log), and standards-first execution (RFC 8058).

**Product type:** Chrome Extension (Browser Agent)
**Status:** Engineering-Ready (pending feasibility spike)
**Platform:** Gmail web on Chrome desktop only (MVP)

## Tech Stack

- **Extension platform:** Chrome Manifest V3
- **Content scripts:** Parse Gmail DOM, extract `List-Unsubscribe` headers from message source
- **Offscreen document:** Background tasks (Manifest V3 requirement — no persistent background pages)
- **Agent controller:** Local state machine (NOT a cloud AI call) — navigates tabs, fills forms, captures proof using `chrome.tabs`, `chrome.scripting`, `chrome.tabs.captureVisibleTab()`
- **Storage:** Encrypted IndexedDB for audit log + blocklist (NOT SQLite — Manifest V3 does not support persistent SQLite). See [Storage & Encryption Strategy](#storage--encryption-strategy) for details.
- **Language:** TypeScript (strict mode)
- **Build:** Vite + CRXJS (Chrome extension Vite plugin) or Webpack with `copy-webpack-plugin`
- **Testing:** Vitest (unit/integration) + Puppeteer (e2e extension testing)
- **Linting:** ESLint + Prettier
- **No cloud dependencies** in the execution path. The only outbound network calls are RFC 8058 POST requests and unsubscribe page navigations.

## Architecture

```
User Browser (Gmail tab)
       │
Chrome Extension (Manifest V3)
   ├── Content Script (parse headers + DOM)
   │       ↕ chrome.runtime message passing
   ├── Service Worker (orchestration + state machine)
   │       ↕ chrome.runtime message passing
   ├── Offscreen Document (DOM parsing for background tasks)
   ├── Encrypted IndexedDB (blocklist + audit log)
   └── Extension UI (popup + overlay + results)
       │
Standards Path (RFC 8058 POST) or Browser Navigation
       │
Verification + DOM Snapshot + Screenshot → Results UI
```

### Unsubscribe Execution Paths (in preference order)

1. **Path A (preferred):** RFC 8058 one-click HTTPS POST — deterministic, fast, verifiable. Note: Google's Feb 2024 bulk sender mandate means 50-70% of legitimate bulk senders now support this. Gmail's native button handles these too — our value here is *batching*, not capability.
2. **Path B (primary differentiator):** Browser navigation + form completion via local agent controller — handles the long tail of non-compliant senders. This is where we win. Invest heavily in heuristics and reliability.
3. **Path C (rare):** Preferences-center flow requiring human approval — complex multi-option forms.

### Outcome States

Every unsubscribe attempt must be classified as one of:
- **Verified success** — confirmation page detected ("You have been unsubscribed" or equivalent)
- **Likely success** — form submitted but no explicit confirmation detected
- **Needs user confirmation** — ambiguous outcome requiring manual check
- **Failed** — error, timeout, or blocked flow

## Project Principles — MUST Follow

1. **Standards-first.** Always try RFC 8058 / Gmail one-click before browser fallback.
2. **Human-in-the-loop.** Any ambiguity (confidence < 90%) triggers a pause for user approval. Never act without explicit user consent.
3. **Session-local trust model.** No credentials stored. No cloud dependencies in execution. No OAuth in free tier.
4. **Radical transparency.** Explain every action: why classified, what will happen, what happened. Every step shown in plain English + confidence score.
5. **Never delete mail.** The extension must NEVER delete any email. Only unsubscribe, label, or archive. Archive of multiple threads requires explicit user confirmation.
6. **Least privilege.** Request only the minimum Chrome extension permissions needed. No unnecessary network calls. Avoid `chrome.debugger` — see [Chrome Web Store Permissions Strategy](#chrome-web-store-permissions-strategy).
7. **Privacy-preserving telemetry.** No execution telemetry (what the agent does in your inbox) is ever transmitted. Opt-in anonymous aggregate metrics only (success/fail counts, no PII, no sender data). Clearly explained to user. See [Telemetry Guidelines](#telemetry-guidelines).

## Safety Controls — Critical Implementation Rules

- **Never delete mail** — this is absolute
- **"Never touch this sender"** one-click blocklist must persist locally
- **Must pause on:** CAPTCHA, login wall, payment page, account-closure language, ambiguous preference centers (7+ checkboxes), non-English pages, "confirm your email" flows
- **Undo** only for local actions (labels/archive) — unsubscribes are not reversible
- **No action** taken without explicit user approval
- **Batch archive confirmation** — archiving 10+ threads at once requires a separate confirmation prompt

## Key Functional Requirements

### Inbox Discovery
- Scan Promotions tab + recent inbox
- Detection signal priority: List-Unsubscribe header → visible unsub link in body → RFC 8058 headers → sender frequency patterns → known newsletter domain heuristics (Substack, Mailchimp, Klaviyo, Beehiiv, etc. — ~50 domains) → Promotions tab context + low open rate
- Cluster results by sender domain/list
- Must complete scan in **< 8 seconds for 500 messages**

### Batch Processing
- Process 20 senders in **< 4 minutes**
- Sequential execution with live progress bar
- Cancel option available at all times
- Pause correctly on all defined ambiguity triggers

### Verification & Audit Trail
- Per attempt: sender, subject, method, timestamp, outcome, DOM snapshot (default) + optional screenshot
- DOM snapshots are the **default proof format** (~5-10 KB each). Full screenshots (~150-300 KB) captured only on failure, ambiguity, or user request. See [Storage & Encryption Strategy](#storage--encryption-strategy).
- Stored locally in encrypted IndexedDB
- Free tier: last 30 days, no export
- Pro tier: full log with CSV/PDF export including screenshots

## UX Flow (7 Steps)

1. Install Chrome extension → opens Gmail (already signed in)
2. Click "Review subscriptions" overlay
3. Grouped list by sender/list with checkboxes, "Select all" / "Deselect all"
4. Big "Run batch unsubscribe" button → sequential processing with live progress bar
5. On ambiguity: pause + show screenshot + three options: Unsubscribe / Reduce frequency / Cancel and block sender
6. Results screen: completed / needs attention / failed + "never touch" button on every row
7. One-click "Apply suggested labels/archive" for successes (with confirmation if 10+ threads)

## MVP Success Targets (Post-Spike)

| Metric | Target | How Measured |
|---|---|---|
| Verified completion rate (first attempt) | >= 85% | Auto-classified outcomes (local) + opt-in aggregate reporting |
| Users complete first session in < 12 min | >= 85% | Local session timer + opt-in aggregate |
| False-positive rate | <= 3% | "Never touch" button usage (local) |
| User trust score (post-session survey) | >= 4.5/5 | In-extension survey (opt-in) |

## Business Model

- **Free:** Unlimited manual-review unsubscribes, verification + DOM snapshots, local blocklist, single Gmail account, 30-day audit log
- **Pro ($4.99/mo):** Scheduled re-scans, full audit export (CSV/PDF with screenshots), smart clustering, confidence score breakdown per sender, priority support
- **Teams ($9.99/user/mo, Phase 3):** Multi-account, Gmail API integration, admin dashboard, centralized blocklist

**Monetization principle:** The trust moat is the product's core asset. Paid features extend the free experience, never gate it.

## Edge Cases to Handle

- Non-English unsubscribe pages → pause for user
- "Confirm your email" step → auto-prefill from Gmail session
- Preference centers with multiple checkboxes → pause + highlight
- Partial unsubscribe (one list, not all from sender) → detect and flag as "partial"
- Dark patterns ("unsubscribe" leads to "manage preferences") → pause
- CAPTCHA → stop and notify user
- Gmail DOM update breaks content script → graceful degradation + user notification
- Extension installed but Gmail not open → prompt to open Gmail tab
- Service worker terminated mid-batch → resume from last completed item on restart
- Tab closed during Path B navigation → mark as "failed", advance to next sender
- Storage quota approaching limit → warn user, auto-purge oldest snapshots beyond 30-day window

---

## Chrome Web Store Permissions Strategy

**Critical risk: `chrome.debugger` will likely cause Chrome Web Store rejection.**

The `chrome.debugger` API grants near-full DevTools Protocol access and is aggressively flagged by reviewers. Do NOT use it unless the feasibility spike proves no alternative exists.

### Preferred API approach (no `chrome.debugger`):
- **Tab navigation:** `chrome.tabs.update()` + `chrome.tabs.onUpdated` listener
- **DOM interaction:** `chrome.scripting.executeScript()` to inject content scripts into unsubscribe pages
- **Form filling:** Injected content scripts find and submit forms directly
- **Screenshots:** `chrome.tabs.captureVisibleTab()` (requires `activeTab` permission only)
- **Page content reading:** Injected content scripts extract confirmation text and DOM snapshots

### Required permissions (target minimal set):
```json
{
  "permissions": ["activeTab", "scripting", "storage", "offscreen"],
  "host_permissions": ["https://mail.google.com/*"],
  "optional_host_permissions": ["https://*/*"]
}
```

`optional_host_permissions` for `https://*/*` is needed for Path B (navigating to arbitrary unsubscribe pages). Request it at runtime with `chrome.permissions.request()` on first batch run, with clear user explanation.

### Spike requirement:
Submit a minimal test extension with the proposed permission set to Chrome Web Store during Week 1. Measure review timeline and outcome. This is a **go/no-go** criterion.

---

## Storage & Encryption Strategy

### Threat Model
We are protecting against:
1. **Other extensions reading our data** → Chrome's origin isolation handles this natively
2. **Exfiltration if device is compromised** → Encrypt at rest in IndexedDB
3. **Cloud sync leaking data** → IndexedDB does not sync via Chrome profile by default

### Encryption Approach
- Use **Web Crypto API** (`SubtleCrypto`) for AES-GCM encryption
- Derive encryption key from a **randomly generated key stored in `chrome.storage.local`** (extension-scoped, not accessible to web pages)
- This protects against direct IndexedDB file access but NOT against an attacker with full Chrome profile access. Document this limitation honestly in the privacy policy.
- Do NOT require a user-entered password — it conflicts with the fast/easy UX promise

### Storage Budget
- **DOM snapshots** (default proof): ~5-10 KB each → 100 unsubscribes = ~1 MB
- **Screenshots** (failures/ambiguity only): ~150-300 KB each → ~10 per session = ~3 MB
- **Total per session:** ~4 MB typical, ~15 MB worst case
- **30-day retention:** Auto-purge entries older than 30 days on free tier
- **Quota monitoring:** Check `navigator.storage.estimate()` before each batch. Warn at 80% usage. Auto-purge oldest DOM snapshots (keep screenshots) if quota is critically low.

---

## Telemetry Guidelines

### What is NEVER transmitted:
- Email content, subjects, or sender addresses
- Unsubscribe URLs or page content
- Any data that could identify specific emails or senders
- Screenshots or DOM snapshots
- Blocklist contents

### What CAN be transmitted (opt-in only, clearly explained):
- Aggregate counts: unsubscribes attempted, Path A/B/C distribution, success/fail/ambiguous counts
- Session duration (bucketed, not exact)
- Extension version + Chrome version
- Error codes (generic, no URL or content context)

### Implementation:
- Telemetry is **OFF by default**
- First-run prompt: "Help improve Unsub by sharing anonymous usage statistics? We never see your emails or senders. [Details] [Yes] [No]"
- Must be toggleable in settings at any time
- No third-party analytics SDKs — simple fetch to our own endpoint if/when a backend exists

---

## Message Passing Architecture

Manifest V3 requires careful message passing between isolated contexts. Use `chrome.runtime.sendMessage` and `chrome.runtime.onMessage` exclusively.

### Communication flows:

```
Content Script (Gmail tab)
    │  chrome.runtime.sendMessage({ type: 'SCAN_RESULTS', payload })
    ▼
Service Worker (background)
    │  Maintains agent state machine
    │  chrome.runtime.sendMessage({ type: 'PROGRESS_UPDATE', payload })
    ▼
Extension UI (popup/overlay)
    │  Renders state, receives user actions
    │  chrome.runtime.sendMessage({ type: 'USER_ACTION', payload })
    ▼
Service Worker
    │  chrome.scripting.executeScript() into unsubscribe tab
    ▼
Injected Content Script (unsubscribe page)
    │  chrome.runtime.sendMessage({ type: 'PAGE_RESULT', payload })
    ▼
Service Worker → updates state → notifies UI
```

### Message type convention:
```typescript
type MessageType =
  | 'SCAN_START' | 'SCAN_RESULTS' | 'SCAN_ERROR'
  | 'BATCH_START' | 'BATCH_PAUSE' | 'BATCH_CANCEL' | 'BATCH_RESUME'
  | 'UNSUB_ATTEMPT' | 'UNSUB_RESULT'
  | 'PROGRESS_UPDATE'
  | 'USER_ACTION' | 'USER_CONFIRM' | 'USER_BLOCK_SENDER'
  | 'PAGE_RESULT' | 'PAGE_SCREENSHOT'
  | 'STORAGE_WARNING';
```

All messages must include a `type` field and a `payload` field. Service worker must handle `chrome.runtime.onMessage` synchronously for the `sendResponse` callback — return `true` if responding asynchronously.

---

## Agent Controller State Machine

The agent controller is the core orchestrator. It runs in the service worker as a finite state machine.

```
           ┌──────────┐
           │   IDLE   │
           └────┬─────┘
                │ SCAN_START
                ▼
           ┌──────────┐
           │ SCANNING │──── error ───→ SCAN_ERROR → IDLE
           └────┬─────┘
                │ SCAN_RESULTS
                ▼
       ┌─────────────────┐
       │ AWAITING_REVIEW │ ← user reviews subscription list
       └────────┬────────┘
                │ BATCH_START
                ▼
       ┌─────────────────┐
       │  PROCESSING     │──── cancel ───→ RESULTS
       │  (per-sender    │──── error  ───→ mark failed, next sender
       │   sequential)   │──── ambiguity → PAUSED_FOR_USER
       └────────┬────────┘
                │           ┌────────────────────┐
                │ ◄─────────│  PAUSED_FOR_USER   │
                │           │  (awaiting confirm) │
                │           └────────────────────┘
                │ all senders processed
                ▼
           ┌──────────┐
           │ RESULTS  │ → user reviews outcomes → IDLE
           └──────────┘
```

### State persistence:
- Current state + progress must be saved to `chrome.storage.session` on every transition
- On service worker restart (Manifest V3 can kill it), read last state from storage
- If state was `PROCESSING`, resume from the next unprocessed sender in the batch
- If state was `PAUSED_FOR_USER`, restore the pause screen with the same context

---

## Error Handling Patterns

### Network errors (Path A - RFC 8058 POST):
- Retry once after 2-second delay
- On second failure, mark as "Failed" with error code, move to next sender
- Do NOT retry indefinitely — respect the "< 4 minutes for 20 senders" budget

### Tab/navigation errors (Path B - browser automation):
- If target tab is closed by user → mark "Failed", notify user, continue batch
- If navigation times out (15-second limit per page) → mark "Failed", move on
- If injected content script can't find form elements → classify as Path C, pause for user

### Service worker termination:
- Manifest V3 service workers can be killed after ~30 seconds of inactivity
- Keep alive during batch processing using `chrome.alarms` (minimum 1-minute interval) or active port connections from the UI
- Always persist state to `chrome.storage.session` before any async operation
- On restart: check for in-progress batch, resume or surface "batch interrupted" UI

### Gmail DOM changes:
- Content script selectors must be resilient — use multiple fallback selectors, `data-*` attributes, and ARIA labels
- If Gmail DOM parsing fails, surface a user notification: "Gmail's layout has changed. Please update the extension."
- Auto-report DOM parsing failures (if telemetry opted in) to prioritize patches

### Storage errors:
- If IndexedDB write fails (quota), warn user and skip proof storage for that attempt (still complete the unsubscribe)
- Never let a storage failure block the unsubscribe execution path

---

## Testing Strategy

### Unit tests (Vitest):
- Detection signal logic (`utils/detection.ts`)
- Newsletter domain matching (`utils/domains.ts`)
- State machine transitions (`agent/controller.ts`)
- Outcome classification (`agent/verification.ts`)
- Safety/pause trigger logic (`agent/safety.ts`)
- Storage encryption/decryption roundtrips (`storage/indexed-db.ts`)
- Message type validation

### Integration tests (Vitest + mocks):
- Content script → service worker message flow
- Batch processing with mixed Path A/B/C senders (mocked)
- Blocklist enforcement across scan → execute → results flow
- Storage retention and auto-purge logic

### E2E tests (Puppeteer with extension loaded):
- Load extension in Chrome, navigate to Gmail (test account)
- Verify overlay renders and subscription list populates
- Run a batch against known test senders (set up test newsletter subscriptions)
- Verify outcome classification and proof capture
- Verify blocklist persistence across extension reload

### Test conventions:
- Test files live next to source: `controller.ts` → `controller.test.ts`
- Minimum 80% coverage on `agent/`, `storage/`, and `utils/` directories
- All state machine transitions must have explicit test cases
- Safety/pause triggers must have dedicated test cases for every trigger condition

---

## Chrome Extension Debugging

### Loading the extension locally:
1. `npm run dev` → outputs to `dist/`
2. Open `chrome://extensions`
3. Enable "Developer mode" (top right)
4. Click "Load unpacked" → select `dist/` folder
5. Pin the extension to the toolbar

### Debugging contexts:
- **Service worker:** Click "Inspect views: service worker" on `chrome://extensions` → opens DevTools for background script
- **Content scripts:** Open Gmail tab → F12 → Sources → Content Scripts → find your extension
- **Popup/overlay UI:** Right-click extension icon → "Inspect popup" (or inspect the overlay element in Gmail tab's DevTools)
- **Offscreen document:** Check `chrome://extensions` for the offscreen document inspector link

### Common Manifest V3 issues:
- Service worker goes inactive → add `console.log` to `chrome.runtime.onInstalled` and `chrome.runtime.onStartup` to confirm lifecycle
- Message passing fails silently → always check `chrome.runtime.lastError` in callbacks
- Content script not injecting → verify `matches` pattern in manifest and check `chrome://extensions` for errors

---

## Code Style & Conventions

- **TypeScript strict mode** — `"strict": true` in tsconfig
- **ESLint** with `@typescript-eslint/recommended` + `prettier` plugin
- **Prettier** defaults (2-space indent, single quotes, trailing commas)
- **No `any` types** — use `unknown` + type guards where type is genuinely unknown
- **Naming:** `camelCase` for variables/functions, `PascalCase` for types/interfaces/components, `UPPER_SNAKE_CASE` for constants
- **File naming:** `kebab-case.ts` for all source files
- **Message types:** Define all in `src/types/messages.ts` — single source of truth
- **No barrel exports** (`index.ts` re-exporting everything) — import directly from source files to keep tree-shaking effective
- **Error handling:** Never swallow errors silently. Log with context and surface to user when actionable.
- **Chrome API calls:** Always wrap in try/catch and check `chrome.runtime.lastError`

---

## CI/CD Pipeline

```bash
# Local development
npm run dev          # Build with watch mode + source maps → dist/
npm run test         # Run Vitest unit + integration tests
npm run test:e2e     # Run Puppeteer e2e tests (requires Chrome)
npm run lint         # ESLint + Prettier check
npm run typecheck    # tsc --noEmit

# Production build
npm run build        # Optimized build → dist/
npm run package      # zip dist/ → unsub-vX.X.X.zip for Chrome Web Store upload

# Pre-commit (all must pass)
npm run lint && npm run typecheck && npm run test
```

### Chrome Web Store publishing:
1. Increment version in `manifest.json` and `package.json`
2. `npm run build && npm run package`
3. Upload zip to [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole)
4. Submit for review (expect 1-3 days for standard review, longer if using sensitive permissions)

---

## Risks — Updated Severity Assessment

| Risk | Severity | Mitigation | Fallback |
|---|---|---|---|
| **Google platform dependency** (ToS change, API deprecation, CWS policy) | **CRITICAL** | Minimal permission footprint, avoid `chrome.debugger`, maintain clean CWS listing | Electron/Tauri desktop app fallback architecture |
| **Chrome Web Store rejection** (permissions) | **HIGH** | Avoid `chrome.debugger`, use `activeTab` + `scripting`, submit test extension in spike | Sideload distribution, Electron fallback |
| Browser brittleness (DOM changes) | High | Standards-first + retry logic + multiple fallback selectors | Phase 3 hybrid Gmail API path |
| Trust erosion | High | Visible proof + blocklist + confidence scores + open-source audit log format | Public transparency report |
| Low RFC 8058 adoption | High | Feasibility spike validates real ratios; invest heavily in Path B heuristics | Path B is the product — double down |
| False positives | Medium | Explicit blocklist + conservative detection threshold + user feedback loop | Lower detection sensitivity, require higher signal count |
| Dark patterns / CAPTCHA | Medium | Explicit pause + user handles once | Crowdsourced pattern database (Phase 2) |
| Manifest V3 service worker termination | Medium | State persistence in `chrome.storage.session` + keep-alive patterns | User-facing "resume batch" button |
| Screenshot/storage bloat | Medium | DOM snapshots as default proof, screenshots only on failure | Auto-purge policy, user-configurable retention |

---

## Release Phases

| Phase | Timeline | Scope |
|---|---|---|
| Spike | Weeks 1-2 | Path A/B ratio measurement (5 real inboxes), CWS permissions test submission, Manifest V3 navigation prototype, DOM parsing benchmark |
| Phase 1 (MVP) | Weeks 3-8 | Gmail desktop, manual review + batch mode, verification, blocklist, encrypted local log, freemium triggers |
| Phase 2 | Weeks 9-14 | Confidence scoring, retry queue, auto-archive/label, mobile companion (read-only PWA), Pro tier |
| Phase 3 | Months 4-6 | Hybrid Gmail API layer, smarter clustering, multi-account, Teams tier |

---

## File Structure

```
unsub/
├── manifest.json              # Manifest V3 config
├── package.json
├── tsconfig.json
├── vite.config.ts             # (or webpack.config.ts)
├── .eslintrc.json
├── .prettierrc
├── src/
│   ├── background/
│   │   └── service-worker.ts  # Extension service worker + state machine host
│   ├── content/
│   │   ├── gmail-parser.ts    # Content script for Gmail DOM/header parsing
│   │   └── page-agent.ts     # Injected into unsubscribe pages for Path B
│   ├── offscreen/
│   │   ├── offscreen.html
│   │   └── offscreen.ts      # Offscreen document for background DOM tasks
│   ├── agent/
│   │   ├── controller.ts     # Finite state machine orchestrator
│   │   ├── controller.test.ts
│   │   ├── paths/
│   │   │   ├── rfc8058.ts    # Path A: RFC 8058 one-click POST
│   │   │   ├── rfc8058.test.ts
│   │   │   ├── browser.ts    # Path B: Browser navigation + form fill
│   │   │   ├── browser.test.ts
│   │   │   └── manual.ts     # Path C: Human-approval flow
│   │   ├── verification.ts   # Outcome classification + proof capture
│   │   ├── verification.test.ts
│   │   ├── safety.ts         # Pause triggers + blocklist enforcement
│   │   └── safety.test.ts
│   ├── storage/
│   │   ├── crypto.ts         # WebCrypto AES-GCM wrapper + key management
│   │   ├── crypto.test.ts
│   │   ├── indexed-db.ts     # Encrypted IndexedDB wrapper + quota monitoring
│   │   ├── indexed-db.test.ts
│   │   ├── blocklist.ts      # "Never touch" sender list
│   │   └── audit-log.ts      # Per-attempt records + retention policy
│   ├── ui/
│   │   ├── popup/            # Extension popup (minimal — opens overlay)
│   │   ├── overlay/          # Gmail overlay (subscription list + batch controls)
│   │   └── results/          # Results screen + proof viewer
│   ├── utils/
│   │   ├── domains.ts        # Known newsletter domain heuristics (~50)
│   │   ├── domains.test.ts
│   │   ├── detection.ts      # Subscription detection signal logic
│   │   └── detection.test.ts
│   └── types/
│       ├── messages.ts       # All message types (single source of truth)
│       ├── state.ts          # State machine types
│       └── storage.ts        # IndexedDB schema types
├── tests/
│   └── e2e/
│       ├── setup.ts          # Puppeteer extension loading helpers
│       └── batch-unsub.test.ts
└── dist/                     # Build output (gitignored)
```
