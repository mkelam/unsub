# Quick Manual Path B Testing

**Goal:** Test the Path B navigator without writing code. Use the built-in batch interface.

---

## Step-by-Step Testing (Easiest Method)

### 1. Get Test Data
1. Load extension at `chrome://extensions` → Reload Unsub
2. Navigate to Gmail
3. Click Unsub icon → "Scan Inbox"
4. Wait for scan to complete
5. Click "Export Data (JSON)"
6. Open the JSON file
7. Look at `sendersByPath.B` — these are all Path B senders

### 2. Select Test Senders
From the exported JSON, pick **10 Path B senders** with variety:
- Look for different platforms (Substack, Mailchimp, Klaviyo, etc.)
- Mix of high message count and low message count
- Preferably from newsletters you're willing to unsubscribe from (or create test subscriptions)

**Write down their names/emails.**

### 3. Run the Test
1. In the extension popup (after scan), you'll see all senders listed
2. **Deselect All**
3. **Manually select ONLY the 10 test senders** you chose
4. Click "Unsubscribe Selected (10)"
5. **Watch what happens** (keep DevTools open)

### 4. Observe Each Attempt
For each sender, watch the console and tab behavior:

**What you'll see:**
- New tab opens with the unsubscribe URL
- Page loads
- Script injects
- Button clicks (or page pauses if complex)
- Screenshot captured
- Tab closes
- Result logged

**Record the outcome:**
- ✅ **verified_success** → Confirmation detected (e.g., "You've been unsubscribed")
- ✅ **likely_success** → Form submitted but no explicit confirmation
- ⏸️ **needs_user_confirmation** → Paused (CAPTCHA, complex form, etc.) — **Expected for some**
- ❌ **failed** → Error, timeout, or couldn't find button

### 5. Check Results
After all 10 complete:
1. Look at the Results screen in the extension
2. Count how many are ✅ success (verified or likely)
3. Count how many are ⏸️ paused (check if they're legitimately complex)
4. Count how many are ❌ failed

**Success rate = (verified_success + likely_success) / 10**

---

## Tracking Table

| # | Sender | Platform | Outcome | Pause Reason | Notes |
|---|--------|----------|---------|--------------|-------|
| 1 | | | | | |
| 2 | | | | | |
| 3 | | | | | |
| 4 | | | | | |
| 5 | | | | | |
| 6 | | | | | |
| 7 | | | | | |
| 8 | | | | | |
| 9 | | | | | |
| 10 | | | | | |

**Summary:**
- ✅ **Successes:** ____ / 10
- ⏸️ **Paused (expected):** ____ / 10
- ❌ **Failed (unexpected):** ____ / 10

---

## Acceptance Criteria

| Result | Interpretation | Action |
|--------|----------------|--------|
| **7+ successes** | ✅ **PASS** — Navigator works! | Document and proceed to Phase 2 |
| **5-6 successes** | ⚠️ **PARTIAL** — Mostly works, needs tuning | Review failures, adjust selectors/keywords |
| **< 5 successes** | ❌ **FAIL** — Needs major work | Investigate why buttons aren't found, improve heuristics |

---

## Quick Checks

### Before Testing
- [ ] Extension loaded and up to date (v0.1.0)
- [ ] Gmail scan completed successfully
- [ ] Export shows Path B senders (check `sendersByPath.B` in JSON)
- [ ] Selected 10 diverse Path B senders
- [ ] DevTools console open to watch progress

### During Testing
- [ ] Tabs open correctly
- [ ] Pages load within 15 seconds
- [ ] Scripts inject (check console: "[Unsub][navigator] Injecting page agent")
- [ ] Buttons are found and clicked
- [ ] Tabs close after completion

### After Testing
- [ ] Results screen shows outcomes
- [ ] Success rate calculated
- [ ] Screenshots captured for paused/failed cases
- [ ] Notes taken on any failures

---

## Console Commands (Optional)

### Check service worker state
Open service worker console (`chrome://extensions` → Unsub → "service worker"):

```javascript
// Check if batch is running
// (Note: can't directly access controller, but can send messages)

chrome.runtime.sendMessage({ type: 'PROGRESS_UPDATE' }, console.log);
```

### Check last error
```javascript
chrome.runtime.lastError
```

### Force stop batch
```javascript
chrome.runtime.sendMessage({ type: 'BATCH_CANCEL' });
```

---

## What Success Looks Like

**Good test result:**
```
✅ 8 successes (verified or likely)
⏸️ 2 paused (complex preference centers or CAPTCHAs — expected)
❌ 0 unexpected failures
```

**Interpretation:** Navigator works well! 80% automation rate is excellent.

---

## What Failure Looks Like

**Bad test result:**
```
✅ 3 successes
⏸️ 1 paused
❌ 6 failed (couldn't find button, timeouts)
```

**Interpretation:** Button detection heuristics need improvement. Check console logs for why buttons weren't found.

---

## Troubleshooting

### Issue: All tests fail immediately
- Check: Is `optional_host_permissions` granted?
- Fix: Extension should request it on first batch run. Check browser permission prompt.

### Issue: Tabs open but nothing happens
- Check: Is content script injecting? Look for console logs.
- Fix: Check `chrome://extensions` for errors. Reload extension.

### Issue: Many "No element found" failures
- Check: Are unsubscribe URLs valid? Open them manually.
- Fix: URLs might be expired or require authentication. Use fresh scan data.

### Issue: Takes forever / times out
- Check: Is page loading? Check network tab.
- Fix: Some pages are very slow. Increase timeout in navigator.ts (currently 15s).

---

## After Testing

1. **Fill out PATH_B_TEST_RESULTS.md** (see PATH_B_TESTING_GUIDE.md for template)
2. **Update TODO.md:**
   ```
   - [x] 1B.1 Tab Navigation Without chrome.debugger
     - Success rate: X/10
     - Date: YYYY-MM-DD
   ```
3. **Update MEMORY.md:**
   ```markdown
   ## Path B Testing (Task 1B.1)
   - Tested: 10 real URLs
   - Success: X/10 (X%)
   - Status: ✅ PASS / ❌ FAIL
   ```
4. **Prepare for Spike Decision Document** (Task 1C.1)

---

**Total Time:** 1-2 hours (including finding test URLs and documenting)

**Next:** Combine with Task 1A.3 (Path Ratio Analysis) and Task 1B.3 (CWS Permissions) for final spike go/no-go decision.
