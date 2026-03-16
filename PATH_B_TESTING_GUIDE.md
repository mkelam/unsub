# Path B Navigation Testing — Task 1B.1

**Objective:** Validate that the browser navigation engine (`navigator.ts`) can successfully automate unsubscribe flows without using `chrome.debugger`.

**Acceptance Criteria:** 7+ out of 10 test pages succeed (clicked unsubscribe button and navigated to confirmation).

---

## Test Strategy

We'll test the navigator against 10 real unsubscribe URLs representing different complexity levels:

| Complexity | Count | Description | Example Platforms |
|------------|-------|-------------|-------------------|
| **Simple** | 4 | Single "Unsubscribe" link/button → confirmation page | Substack, Beehiiv, individual blogs |
| **Form** | 3 | Link → page with "Confirm Unsubscribe" button (simple form) | Mailchimp, Klaviyo, SendGrid |
| **Complex** | 2 | Multi-option preference center (should pause) | ConvertKit, HubSpot, Campaign Monitor |
| **Hostile** | 1 | CAPTCHA, login wall, or dark pattern (should pause) | Sketchy marketing sites |

**Total:** 10 URLs

---

## How to Get Test URLs

### Option 1: From Your Inbox (Recommended)
1. Run the extension scan on your Gmail
2. Click "Export Data (JSON)"
3. Open the export file
4. Look at `sendersByPath.B` (Path B senders)
5. For each sender, find one of their emails in Gmail
6. Click "Show original"
7. Search for `List-Unsubscribe:` header
8. Extract the HTTPS URL (between `<` and `>`)

**Example:**
```
List-Unsubscribe: <https://example.com/unsubscribe/abc123>, <mailto:unsub@example.com>
```
→ Use `https://example.com/unsubscribe/abc123`

### Option 2: Use Known Newsletter Platforms
Sign up for free newsletters from these platforms, then get their unsubscribe links:

**Simple (high success expected):**
- Substack newsletter
- Beehiiv newsletter
- Ghost newsletter
- WordPress.com newsletter

**Form (medium success expected):**
- Mailchimp campaign
- Klaviyo newsletter
- SendGrid newsletter

**Complex (should pause):**
- ConvertKit preference center
- ActiveCampaign multi-list manager

**Hostile (should pause):**
- Find a sketchy marketing email with CAPTCHA

---

## Testing Method

### Step 1: Prepare Test URLs

Create a file `test-urls.json`:

```json
{
  "testUrls": [
    {
      "id": 1,
      "url": "https://example.substack.com/unsubscribe/...",
      "sender": "Example Newsletter",
      "platform": "Substack",
      "expectedComplexity": "simple"
    },
    {
      "id": 2,
      "url": "https://example.com/unsubscribe/...",
      "sender": "Another Newsletter",
      "platform": "Unknown",
      "expectedComplexity": "form"
    }
    // ... add 8 more
  ]
}
```

### Step 2: Test Each URL Manually

For each URL:

1. **Load extension** at `chrome://extensions`
2. **Open service worker console**:
   - Click "Inspect views: service worker" on the Unsub extension
3. **Run test command**:
   ```javascript
   // Copy navigator function into console (see test script below)
   // Or trigger via message:
   chrome.runtime.sendMessage({
     type: 'BATCH_START',
     payload: {
       senderIds: ['test-sender-1'] // Will need to add test sender to map
     }
   });
   ```

**Better approach:** Use the built-in batch mechanism with a test sender.

### Step 3: Use the Batch Interface (Easiest)

**Setup:**
1. Run a scan on your Gmail to populate sender data
2. From the exported JSON, pick 10 Path B senders
3. In the extension popup, select ONLY those 10 senders
4. Click "Unsubscribe Selected"
5. **Observe the batch processing**

**What to watch:**
- Does tab open?
- Does page load?
- Does script inject?
- Does button click?
- Does navigation occur?
- Is outcome classified correctly?

**Record:**
- ✅ **Success**: Clicked button, navigated, detected confirmation
- ⚠️ **Likely Success**: Clicked button, navigated, no confirmation detected
- ⏸️ **Paused**: Correctly identified pause trigger (CAPTCHA, complex form, etc.)
- ❌ **Failed**: Timeout, couldn't find button, error

---

## Automated Test Harness (Console Script)

Copy this into the service worker console to test individual URLs:

```javascript
// Path B Navigation Test Harness
// Run this in the service worker console (chrome://extensions → Unsub → service worker)

async function testPathBNavigation(url, testId, senderName) {
  console.log(`\n=== Test ${testId}: ${senderName} ===`);
  console.log(`URL: ${url}`);

  const startTime = Date.now();

  try {
    // Import the navigator (adjust path if needed)
    const { navigateAndExecute } = await import('./src/agent/navigator.js');

    // Create a test sender ID
    const senderId = `test-${testId}`;

    // Execute navigation
    const result = await navigateAndExecute(url, senderId);

    const duration = Date.now() - startTime;

    // Display result
    console.log(`✓ Completed in ${duration}ms`);
    console.log(`  Path: ${result.path}`);
    console.log(`  Outcome: ${result.outcome}`);
    console.log(`  Method: ${result.method}`);
    console.log(`  Summary: ${result.summary}`);

    if (result.pauseReason) {
      console.log(`  ⏸️  Pause Reason: ${result.pauseReason}`);
    }

    if (result.screenshotDataUrl) {
      console.log(`  📸 Screenshot captured (${Math.round(result.screenshotDataUrl.length / 1024)}KB)`);
    }

    return {
      testId,
      senderName,
      url,
      outcome: result.outcome,
      pauseReason: result.pauseReason,
      duration,
      success: result.outcome === 'verified_success' || result.outcome === 'likely_success'
    };
  } catch (err) {
    console.error(`✗ Test ${testId} failed:`, err);
    return {
      testId,
      senderName,
      url,
      outcome: 'failed',
      error: err.message,
      duration: Date.now() - startTime,
      success: false
    };
  }
}

// Run all tests
async function runAllTests(testUrls) {
  console.log('='.repeat(60));
  console.log('PATH B NAVIGATION TEST SUITE');
  console.log('='.repeat(60));

  const results = [];

  for (const test of testUrls) {
    const result = await testPathBNavigation(test.url, test.id, test.sender);
    results.push(result);

    // Wait 2 seconds between tests to avoid rate limiting
    await new Promise(resolve => setTimeout(resolve, 2000));
  }

  // Summary
  console.log('\n' + '='.repeat(60));
  console.log('TEST SUMMARY');
  console.log('='.repeat(60));

  const successes = results.filter(r => r.success).length;
  const pauses = results.filter(r => r.pauseReason).length;
  const failures = results.filter(r => !r.success && !r.pauseReason).length;

  console.log(`Total Tests: ${results.length}`);
  console.log(`✅ Successes: ${successes} (${Math.round(successes / results.length * 100)}%)`);
  console.log(`⏸️  Paused (expected): ${pauses} (${Math.round(pauses / results.length * 100)}%)`);
  console.log(`❌ Failures: ${failures} (${Math.round(failures / results.length * 100)}%)`);
  console.log(`\nAcceptance: ${successes >= 7 ? '✅ PASS (7+/10)' : '❌ FAIL (< 7/10)'}`);

  return results;
}

// Example usage:
// const testUrls = [
//   { id: 1, url: 'https://example.substack.com/unsubscribe/...', sender: 'Example Newsletter' },
//   // ... add more
// ];
// const results = await runAllTests(testUrls);
```

---

## Results Tracking Template

| Test ID | Sender | Platform | URL | Expected | Actual Outcome | Pause Reason | Duration | Status |
|---------|--------|----------|-----|----------|----------------|--------------|----------|--------|
| 1 | Example Newsletter | Substack | https://... | Simple | verified_success | - | 3.2s | ✅ |
| 2 | Marketing Email | Mailchimp | https://... | Form | likely_success | - | 4.1s | ✅ |
| 3 | ConvertKit List | ConvertKit | https://... | Complex | needs_user_confirmation | complex_preference_center | 2.8s | ⏸️ (expected) |
| 4 | ... | ... | ... | ... | ... | ... | ... | ... |
| 5 | ... | ... | ... | ... | ... | ... | ... | ... |
| 6 | ... | ... | ... | ... | ... | ... | ... | ... |
| 7 | ... | ... | ... | ... | ... | ... | ... | ... |
| 8 | ... | ... | ... | ... | ... | ... | ... | ... |
| 9 | ... | ... | ... | ... | ... | ... | ... | ... |
| 10 | Sketchy Marketing | Unknown | https://... | Hostile | needs_user_confirmation | captcha | 5.0s | ⏸️ (expected) |

**Summary:**
- **Successes:** ____ / 10 (____%)
- **Expected Pauses:** ____ / 10
- **Unexpected Failures:** ____ / 10
- **Acceptance:** ✅ PASS (>= 7 successes) / ❌ FAIL (< 7 successes)

---

## Success Criteria Analysis

### ✅ PASS Criteria
- **7+ successes** (verified_success or likely_success)
- Pause triggers work correctly (CAPTCHA, complex forms detected)
- Average duration < 15 seconds per page
- No crashes or unhandled errors

### ⚠️ PARTIAL PASS (Review Required)
- **5-6 successes** (still viable but needs improvement)
- Some simple pages fail unexpectedly
- Pause triggers too aggressive (pausing on simple pages)

### ❌ FAIL Criteria
- **< 5 successes** (not viable without major improvements)
- Frequent crashes or timeouts
- Cannot detect confirmation pages
- Too many false positives (pausing on simple pages)

---

## Common Failure Modes & Fixes

| Failure Mode | Symptom | Likely Cause | Fix |
|--------------|---------|--------------|-----|
| **Button not found** | `outcome: 'failed'`, "No element found" | Selectors don't match page structure | Add more keyword variations, improve scoring |
| **Timeout** | Takes > 15s, then fails | Page loads slowly, JavaScript-heavy | Increase timeout, wait for specific elements |
| **Wrong button clicked** | Clicked "Manage preferences" instead of "Unsubscribe" | Scoring algorithm wrong | Adjust keyword weights, prefer exact matches |
| **False pause** | Pauses on simple page | Pause trigger too aggressive | Adjust checkbox threshold, language detection |
| **No confirmation detected** | `likely_success` instead of `verified_success` | Confirmation keywords missing | Add more confirmation phrases, check multi-language |

---

## Documenting Results

After testing, create a summary document:

**File:** `PATH_B_TEST_RESULTS.md`

```markdown
# Path B Navigation Test Results — Task 1B.1

**Date:** YYYY-MM-DD
**Tester:** [Your Name]
**Extension Version:** 0.1.0

## Test Summary

- **Total Tests:** 10
- **Successes:** X (X%)
- **Expected Pauses:** X (X%)
- **Unexpected Failures:** X (X%)
- **Acceptance:** ✅ PASS / ❌ FAIL

## Test Results

[Insert filled-out table from template above]

## Analysis

### What Worked Well
- Simple unsubscribe pages (Substack, Beehiiv) worked perfectly
- Form-based pages (Mailchimp) detected and clicked correctly
- Pause triggers caught CAPTCHA and complex forms as expected

### What Needs Improvement
- [Issue 1]
- [Issue 2]

### Recommendations
- [Recommendation 1]
- [Recommendation 2]

## Conclusion

[GO / PIVOT / NO-GO decision based on results]

## Next Steps

- [ ] Update TODO.md Task 1B.1 as complete
- [ ] Document findings in Spike Decision Document (Task 1C.1)
- [ ] [Any improvements needed based on results]
```

---

## Next Steps After Testing

1. **Update TODO.md:**
   - Check off Task 1B.1
   - Record success rate and key findings

2. **Update MEMORY.md:**
   ```markdown
   ## Path B Navigation Testing (Task 1B.1)
   - Tested: 10 real unsubscribe URLs
   - Success rate: X/10 (X%)
   - Acceptance: ✅ PASS / ❌ FAIL
   - Date: [DATE]
   ```

3. **Prepare for Spike Decision (Task 1C.1):**
   - Combine with Path Ratio Analysis (Task 1A.3)
   - Combine with CWS Permissions Test (Task 1B.3)
   - Write final go/no-go recommendation

---

## Quick Testing Checklist

- [ ] Collected 10 unsubscribe URLs (4 simple, 3 form, 2 complex, 1 hostile)
- [ ] Extension loaded and service worker running
- [ ] Tested each URL either via console script or batch interface
- [ ] Recorded outcomes in tracking template
- [ ] Calculated success rate
- [ ] Documented findings
- [ ] Updated TODO.md and MEMORY.md
- [ ] Ready for Spike Decision Document

**Estimated time:** 2-3 hours (finding URLs + testing + documentation)
