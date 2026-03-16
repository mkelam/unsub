# Unsub Testing Guide — Path Ratio Analysis

## Quick Start

### 1. Reload Extension
```
1. Open chrome://extensions
2. Find "Unsub" extension
3. Click the refresh/reload icon
4. Confirm version is 0.1.0 with "downloads" permission
```

### 2. Open Gmail
```
1. Navigate to https://mail.google.com
2. Ensure you're in the Inbox or Promotions tab
3. Extension content script will auto-inject (check console for "[Unsub][gmail-parser] Gmail content script loaded")
```

### 3. Run Scan
```
1. Click Unsub extension icon (pin it to toolbar for easy access)
2. Click "Scan Inbox" button
3. Wait for scan to complete (~5-15 seconds depending on inbox size)
4. Popup will show "X senders found" with path breakdown
```

### 4. Review Results in Console
```
1. Open DevTools (F12)
2. Check Console tab
3. Look for these log entries:

[Unsub][gmail-parser] Found X inbox rows in Xms
[Unsub][gmail-parser] Row stats: X/Y have message IDs, Z have unsub indicator
[Unsub][gmail-parser] Gmail ik parameter found: abc...
[Unsub][gmail-parser] Header extraction complete in Xms
[Unsub][gmail-parser] Detection: X subscription candidates, Y filtered out
[Unsub][gmail-parser] Path distribution: Path A (RFC 8058): X (Y%), Path B (browser nav): X (Y%), Path C (manual): X (Y%)
[Unsub][gmail-parser] Scan complete in Xms — X groups, Y senders
[Unsub][gmail-parser] Performance breakdown: DOM Xms, headers Xms, detection Xms...
```

### 5. Export Data
```
1. In the extension popup, click "Export Data (JSON)"
2. Save file to Downloads folder
3. Filename format: unsub-scan-YYYY-MM-DDTHH-MM-SS.json
4. Button will show "✓ Exported X senders" for 3 seconds
```

### 6. Analyze Results
```
1. Open exported JSON file
2. Check `pathDistribution` section for percentages
3. Review `topSendersByFrequency` to see most common senders
4. Use PATH_RATIO_ANALYSIS.md template to record findings
```

---

## What to Look For

### Good Signs ✅
- **Scan completes in < 8 seconds** (performance target)
- **Path A + B >= 70%** (automation viability)
- **Most top senders are Path A or B** (real value)
- **Few or no errors in console** (robustness)
- **Message ID extraction > 80%** (header fetch success)

### Warning Signs ⚠️
- **Path C > 30%** (too many manual-review senders)
- **Header fetch failures** (ik parameter not found, 0 headers)
- **Path A < 20%** (low RFC 8058 adoption → weak differentiation vs Gmail native)
- **Scan takes > 15 seconds** (performance issue)
- **DOM selectors fail** (Gmail layout changed)

### Red Flags 🔴
- **Scan crashes or times out**
- **Path A + B < 50%** (product not viable)
- **No senders detected despite promotions visible**
- **Extension can't inject into Gmail tab**
- **"Could not establish connection" errors persist**

---

## Troubleshooting

### Issue: No senders found
**Possible causes:**
- Gmail DOM has changed → check console for selector diagnostics
- User has no promotional emails → test with different inbox
- Detection threshold too high → check filtered sender logs

**Debug:**
```javascript
// In Gmail console:
document.querySelectorAll('tr[role="row"]').length  // Should show message rows
document.querySelector('span[email]')  // Should find sender element
```

### Issue: Headers not fetching
**Possible causes:**
- `ik` parameter extraction failed → Gmail's internal structure changed
- Message IDs not extracted → DOM parsing issue
- Gmail API rate limiting (unlikely with batching)

**Debug:**
Check console for:
```
[Unsub][gmail-parser] Gmail ik parameter NOT found — header extraction will be limited
[Unsub][gmail-parser] Skipping header fetch for X: no ik / no message IDs
```

### Issue: Export button does nothing
**Possible causes:**
- Downloads permission not granted (check manifest)
- No scan results in memory (click "Scan Inbox" first)
- Browser blocking download (check Downloads bar)

**Debug:**
```javascript
// In extension popup console:
chrome.permissions.contains({ permissions: ['downloads'] })
  .then(result => console.log('Has downloads permission:', result))
```

### Issue: Path distribution seems wrong
**Possible causes:**
- RFC 8058 header detection not working → check raw email source
- Detection engine threshold too low/high
- Known newsletter domains not in heuristics

**Verify:**
1. Pick a sender that shows as Path B
2. Open one of their emails in Gmail
3. Click "Show original"
4. Search for `List-Unsubscribe-Post` header
5. If present with `One-Click`, it should be Path A (bug)
6. If absent, Path B is correct

---

## Performance Benchmarking

From console logs, record these metrics:

| Metric | Target | Your Result | Status |
|--------|--------|-------------|--------|
| Total scan time | < 8s for 500 msgs | _______ | ✅ / ⚠️ / 🔴 |
| DOM parsing | < 3s | _______ | |
| Header fetching | < 4s | _______ | |
| Detection | < 500ms | _______ | |
| Message ID extraction % | > 80% | _______ | |
| Header fetch success % | > 70% | _______ | |

**If any targets are missed:**
- DOM parsing slow → virtualized scrolling issue, too many selectors
- Header fetching slow → batching not working, too many concurrent requests
- Low message ID % → add more extraction methods
- Low header fetch % → ik parameter extraction failing

---

## Multiple Inbox Testing

**Recommended test cases:**

| Inbox Type | Why Test | Expected Characteristics |
|------------|----------|--------------------------|
| **Personal newsletter-heavy** | Typical user | High Path B (indie newsletters), some Path A (major platforms) |
| **Work/professional** | B2B use case | High Path A (professional ESPs), low Path B |
| **Old/abandoned** | High clutter | Mixed paths, many old/dead senders |
| **New/fresh** | Edge case | Very few senders, might hit "no results" |
| **Promotions tab only** | Gmail power user | All senders pre-filtered by Gmail, mostly newsletters |

**How to switch inboxes:**
1. Sign out of Gmail
2. Sign in with different account
3. Reload extension (important!)
4. Run scan
5. Export with descriptive filename (e.g., `unsub-scan-work-email-2026-03-16.json`)

---

## Console Commands (Advanced Debugging)

### Check extension state
```javascript
// In service worker console (chrome://extensions → Unsub → service worker)
// (Note: service worker variables are not accessible from console directly)
// Use messaging instead:
chrome.runtime.sendMessage({ type: 'EXPORT_SCAN' }, (response) => {
  console.log('Export result:', response);
});
```

### Trigger scan manually
```javascript
// In Gmail tab console:
chrome.runtime.sendMessage({ type: 'SCAN_START' }, (response) => {
  console.log('Scan started:', response);
});
```

### Check permissions
```javascript
// In any extension context:
chrome.permissions.getAll((perms) => {
  console.log('Permissions:', perms);
});
```

---

## After Testing

1. **Document results in PATH_RATIO_ANALYSIS.md**
2. **Save all exported JSON files** (name them by inbox type)
3. **Take screenshots** of path distribution for report
4. **Update MEMORY.md** with findings
5. **Prepare for Phase 1C.1** (Spike Decision Document)

---

## Expected Timeline

- **Per inbox:** 5 minutes (scan + export + record)
- **5 inboxes:** 30 minutes total
- **Analysis:** 30-60 minutes
- **Total:** ~2 hours to complete Task 1A.3

**Deadline:** Complete within 1 week of starting feasibility spike (aligns with CWS review timeline).
