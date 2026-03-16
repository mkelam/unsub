# Path Ratio Analysis — Task 1A.3

**Objective:** Measure the distribution of Path A (RFC 8058), Path B (browser navigation), and Path C (manual) senders in real inboxes to validate product viability.

**Success Criteria:**
- Combined Path A + B >= 70% → Product is viable
- Path A >= 30% → RFC 8058 adoption is significant (bonus)
- Path B >= 40% → Browser automation is the primary value prop (expected)

---

## How to Run the Analysis

### Step 1: Load the Extension
1. Open `chrome://extensions`
2. Enable "Developer mode"
3. Click "Reload" on the Unsub extension
4. Navigate to Gmail (https://mail.google.com)

### Step 2: Run the Scan
1. Click the Unsub extension icon
2. Click "Scan Inbox"
3. Wait for scan to complete (should show "X senders found")

### Step 3: Export the Data
1. After scan completes, click "Export Data (JSON)"
2. Save the JSON file (e.g., `unsub-scan-2026-03-16T12-00-00.json`)
3. File will be saved to your Downloads folder

### Step 4: Repeat for Multiple Inboxes
- Ideally test with 3-5 different Gmail accounts
- Vary inbox types:
  - Personal inbox (lots of newsletters)
  - Work inbox (fewer newsletters, more transactional)
  - Old/abandoned inbox (high clutter)
  - New inbox (recently created)
  - Promotions-heavy inbox (newsletter subscriber)

---

## Exported Data Structure

The JSON file contains:

```json
{
  "metadata": {
    "exportedAt": "2026-03-16T12:00:00.000Z",
    "extensionVersion": "0.1.0",
    "totalGroups": 15,          // Number of unique domains
    "totalSenders": 42,         // Total subscription candidates detected
    "totalMessages": 1,247      // Total messages from all senders
  },
  "pathDistribution": {
    "pathA": 18,                // Count of Path A senders
    "pathB": 22,                // Count of Path B senders
    "pathC": 2,                 // Count of Path C senders
    "pathAPercent": 43,         // Path A percentage
    "pathBPercent": 52,         // Path B percentage
    "pathCPercent": 5           // Path C percentage
  },
  "groups": [...],              // Full sender groups with all details
  "sendersByPath": {
    "A": [...],                 // All Path A senders
    "B": [...],                 // All Path B senders
    "C": [...]                  // All Path C senders
  },
  "topSendersByFrequency": [...]  // Top 20 senders by message count
}
```

---

## Analysis Template

### Per-Inbox Summary

| Metric | Value | Notes |
|--------|-------|-------|
| Inbox Type | (Personal/Work/Old/etc.) | |
| Total Senders | | From `metadata.totalSenders` |
| Total Messages | | From `metadata.totalMessages` |
| Path A Count | | From `pathDistribution.pathA` |
| Path B Count | | From `pathDistribution.pathB` |
| Path C Count | | From `pathDistribution.pathC` |
| Path A % | | From `pathDistribution.pathAPercent` |
| Path B % | | From `pathDistribution.pathBPercent` |
| Path C % | | From `pathDistribution.pathCPercent` |
| **Combined A+B %** | | **Critical metric** |

### Aggregate Across All Inboxes

| Metric | Inbox 1 | Inbox 2 | Inbox 3 | Inbox 4 | Inbox 5 | **Total** | **Avg %** |
|--------|---------|---------|---------|---------|---------|-----------|-----------|
| Total Senders | | | | | | | |
| Path A | | | | | | | |
| Path B | | | | | | | |
| Path C | | | | | | | |
| Path A % | | | | | | | |
| Path B % | | | | | | | |
| Path C % | | | | | | | |
| **A+B %** | | | | | | | |

### Top Senders Analysis

From each export's `topSendersByFrequency`, identify the top 20 most frequent senders across all inboxes and classify their paths:

| Sender Domain | Message Count | Path | Has RFC 8058? | Notes |
|---------------|---------------|------|---------------|-------|
| substack.com | 342 | A | Yes | Major platform, excellent support |
| mailchimp.com | 218 | A | Yes | ESP, RFC 8058 compliant |
| klaviyo.com | 156 | B | No | Requires browser nav |
| ... | ... | ... | ... | |

**Key Insights:**
- Do major platforms (Substack, Mailchimp, etc.) support Path A?
- Are Path B senders mostly smaller/indie newsletters?
- Are there any common platforms that are Path C (manual only)?

---

## Go/No-Go Decision Criteria

### ✅ **GO** Decision (Proceed with full build)

**Required:**
- Combined Path A + B >= 70% across all inboxes
- Path C < 30% (most senders are automatable)

**Ideal:**
- Path A >= 30% (significant RFC 8058 adoption)
- Path B >= 40% (browser automation is valuable)
- Top 20 senders are mostly Path A or B

**Interpretation:**
- Product can handle the vast majority of senders automatically
- Path B (browser nav) is the primary differentiator vs. Gmail's native button
- User friction is minimal (few Path C pauses)

### 🔄 **PIVOT** Decision (Adjust scope/architecture)

**Scenario 1: Path A dominates (Path A > 70%)**
- **Implication:** Gmail's native unsubscribe handles most cases already
- **Response:** Focus on **batching** and **verification** as primary value
- **Adjust messaging:** "Batch unsubscribe with proof" not "handle what Gmail can't"

**Scenario 2: Path C is high (Path C > 30%)**
- **Implication:** Too many senders require manual intervention
- **Response:** Improve Path B heuristics OR accept higher manual review rate
- **Adjust targets:** Lower auto-completion target from 85% to 70%

**Scenario 3: Combined A+B < 70%**
- **Implication:** Product cannot automate enough to be valuable
- **Response:** Either improve detection (lower threshold, better signals) OR pivot to different approach

### ❌ **NO-GO** Decision (Cancel project or major pivot)

**Required:**
- Combined Path A + B < 50% (more than half require manual review)
- OR Path C > 50% (majority cannot be automated)
- OR Top 20 senders are mostly Path C

**Interpretation:**
- The "handle what Gmail can't" value prop is invalid (Gmail already handles most)
- The long tail is too complex to automate reliably
- User experience would be too manual/frustrating

**Alternative paths:**
- **Pivot to Gmail API + OAuth:** Accept higher friction but get API-level reliability
- **Pivot to batching-only:** Focus on batching Gmail's native unsubscribe (Path A only)
- **Cancel:** Product is not viable in current form

---

## Example Analysis (Template)

### Inbox 1: Personal (Newsletter-heavy)
- **Total Senders:** 42
- **Path A:** 18 (43%)
- **Path B:** 22 (52%)
- **Path C:** 2 (5%)
- **A+B:** 40 (95%) ✅

**Notes:**
- Mostly major platforms (Substack, Beehiiv, Mailchimp) → strong Path A support
- Path B senders are smaller indie newsletters
- Only 2 Path C (complex preference centers)

### Inbox 2: Work Email
- **Total Senders:** 15
- **Path A:** 12 (80%)
- **Path B:** 3 (20%)
- **Path C:** 0 (0%)
- **A+B:** 15 (100%) ✅

**Notes:**
- Work emails are mostly from professional ESPs (SendGrid, AWS SES) → excellent RFC 8058 support
- Very few newsletters, mostly transactional that weren't filtered

### Aggregate Results (2 inboxes)
- **Total Senders:** 57
- **Path A:** 30 (53%)
- **Path B:** 25 (44%)
- **Path C:** 2 (3%)
- **A+B:** 55 (96%) ✅

**Conclusion:** ✅ **GO** — Product is highly viable. 96% of senders can be automated, with Path B (browser nav) providing significant value for the 44% that Gmail's native button can't handle.

---

## What to Do with the Results

1. **Record results in TODO.md:**
   - Check off Task 1A.3
   - Update Task 1C.1 (Spike Decision Document) with findings

2. **Update MEMORY.md:**
   ```markdown
   ## Path Ratio Analysis (Task 1A.3)
   - Tested: [N] inboxes
   - Aggregate: Path A [X]%, Path B [Y]%, Path C [Z]%
   - Combined A+B: [TOTAL]%
   - Decision: ✅ GO / 🔄 PIVOT / ❌ NO-GO
   - Date: [DATE]
   ```

3. **Prepare for Phase 1C.1 (Spike Decision Document):**
   - Combine path ratio data with:
     - CWS permissions test result (Task 1B.3)
     - DOM parsing benchmark (already tracked)
     - Tab navigation success rate (if tested manually)
   - Write final go/no-go recommendation

---

## Tools for Analysis

### Quick Command-Line Analysis (jq)

If you have `jq` installed, you can quickly analyze the JSON:

```bash
# Path distribution summary
jq '.pathDistribution' unsub-scan-*.json

# Count of senders per path
jq '.pathDistribution | "Path A: \(.pathA), Path B: \(.pathB), Path C: \(.pathC)"' unsub-scan-*.json

# Top 10 senders by message count
jq '.topSendersByFrequency | .[:10] | .[] | "\(.email): \(.messageCount) msgs, Path \(.path)"' unsub-scan-*.json

# Aggregate across multiple files
jq -s 'map(.pathDistribution) | {
  totalPathA: map(.pathA) | add,
  totalPathB: map(.pathB) | add,
  totalPathC: map(.pathC) | add
}' unsub-scan-*.json
```

### Spreadsheet Import

1. Open exported JSON in a text editor
2. Copy the `sendersByPath` section
3. Use an online JSON-to-CSV converter or:
   ```bash
   jq -r '.sendersByPath.A[] | [.email, .messageCount, .path, .hasRfc8058, .confidenceScore] | @csv' unsub-scan-*.json > pathA.csv
   jq -r '.sendersByPath.B[] | [.email, .messageCount, .path, .hasRfc8058, .confidenceScore] | @csv' unsub-scan-*.json > pathB.csv
   jq -r '.sendersByPath.C[] | [.email, .messageCount, .path, .hasRfc8058, .confidenceScore] | @csv' unsub-scan-*.json > pathC.csv
   ```
4. Import CSV into Google Sheets or Excel
5. Create pivot tables and charts

---

## Next Steps After Analysis

1. **If GO:** Proceed to Phase 2 (Storage Layer + Agent Controller)
2. **If PIVOT:** Adjust architecture/scope, re-test with updated detection
3. **If NO-GO:** Evaluate fallback options (Gmail API, batching-only, cancel)

**Timeline:** Complete analysis within 1 week of CWS permissions test submission.
