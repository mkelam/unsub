# Chrome Web Store Permissions Test — Submission Guide

## Purpose

This test extension validates whether Chrome Web Store will approve the permission set required by the Unsub extension. This is a **critical go/no-go decision point** before investing further in development.

---

## Permission Set Being Tested

```json
{
  "permissions": [
    "activeTab",      // Access active tab when user clicks extension
    "scripting",      // Inject scripts for DOM parsing
    "storage",        // Store user preferences and blocklist
    "offscreen",      // Background DOM parsing
    "alarms"          // Keep service worker alive
  ],
  "host_permissions": [
    "https://mail.google.com/*"  // Required: Access Gmail DOM
  ],
  "optional_host_permissions": [
    "https://*/*"     // Optional: Navigate to unsubscribe pages
  ]
}
```

---

## Submission Steps

### 1. Create Chrome Web Store Developer Account
- Go to: https://chrome.google.com/webstore/devconsole
- Pay one-time $5 registration fee (if not already registered)
- Complete developer profile

### 2. Upload Extension
1. Click "New Item"
2. Upload: `unsub-permissions-test-v0.0.1.zip`
3. Fill out store listing:

#### **Store Listing Details**

**Extension Name:**
```
Unsub Permissions Test
```

**Description (minimum 132 characters):**
```
This is a test extension to validate Chrome Web Store approval for the permission set required by Unsub, a privacy-focused Gmail unsubscribe automation tool. It does not provide real functionality — it only tests permissions compatibility with Chrome Web Store policies. The extension requests: activeTab (access current tab), scripting (inject scripts for DOM parsing), storage (save preferences), offscreen (background tasks), alarms (keep service worker alive), mail.google.com access (required for Gmail integration), and optional https://*/* access (for navigating to unsubscribe pages). If approved, this confirms that the full Unsub extension can proceed to development. Users should NOT install this — it is for developer testing only.
```

**Category:**
- Productivity

**Language:**
- English

**Visibility:**
- Unlisted (NOT Public)

**Single Purpose:**
```
Test Chrome Web Store permission approval for activeTab, scripting, storage, offscreen, alarms, and optional host permissions needed by Unsub (Gmail unsubscribe automation).
```

**Permission Justifications (if prompted):**

1. **activeTab** — Access the current tab when user clicks extension icon to test permission handling
2. **scripting** — Inject test scripts into Gmail to validate DOM access permissions
3. **storage** — Store test data to validate storage API access
4. **offscreen** — Test background DOM parsing capability (required for Manifest V3 compliance)
5. **alarms** — Test service worker keep-alive mechanism (Manifest V3 requirement)
6. **https://mail.google.com/*** — Required to access Gmail DOM for testing Gmail integration
7. **https://*/** (optional) — Optional permission for testing navigation to arbitrary URLs (used for unsubscribe page visits in the full product)

**Privacy Policy URL:**
```
https://github.com/[YOUR-GITHUB-USERNAME]/unsub-permissions-test/blob/main/PRIVACY.md
```
*(Create a simple privacy.md on GitHub stating this is a test extension with no data collection)*

**Screenshots:**
- Take 1-2 screenshots of the popup showing the permission test interface
- 1280×800 or 640×400 recommended

---

### 3. Submit for Review
- Select "Unlisted" visibility
- Check "This item meets the following requirements" (after reviewing CWS policies)
- Click "Submit for Review"

---

## Tracking & Analysis

### Timeline Tracking
Record these timestamps:

| Event | Date/Time | Notes |
|-------|-----------|-------|
| Submitted | ___________ | |
| Review started | ___________ | Check email notifications |
| Additional info requested | ___________ | If CWS asks for clarification |
| Approved / Rejected | ___________ | Final decision |

**Target:** < 3 business days for standard review

---

### Expected Outcomes

#### ✅ **APPROVED** → Go Decision
- **Interpretation:** Permission set is acceptable to Chrome Web Store
- **Next Steps:**
  1. Document approval in spike decision document
  2. Proceed with full Unsub development (Phase 2)
  3. Use the exact same permission set in production extension
  4. Archive this test extension (do not publish)

#### ❌ **REJECTED** → Pivot Decision

**Possible rejection reasons and responses:**

| Rejection Reason | Interpretation | Mitigation |
|------------------|----------------|------------|
| `optional_host_permissions` too broad | CWS doesn't allow `https://*/*` | **Pivot:** Request specific domains only (top 100 newsletter domains). Fallback: Ask user to manually visit unsubscribe pages. |
| `scripting` permission flagged | Injecting scripts is considered risky | **Pivot:** Use Gmail API instead of DOM scraping (requires OAuth, changes architecture). |
| `offscreen` permission not justified | Offscreen documents are scrutinized | **Pivot:** Move DOM parsing to content script only (may impact performance). |
| Lack of clear use case | "Test extension" looks suspicious | **Resubmit:** Clarify this is a developer validation step before building the full product. Include link to product spec. |

#### 🔄 **ADDITIONAL INFO REQUESTED**
- Respond within 24 hours with detailed explanations
- Emphasize: no third-party servers, no credential storage, local-only processing
- Provide link to CLAUDE.md as product specification

---

## Post-Approval Actions

1. **Update MEMORY.md:**
   ```markdown
   ## CWS Permissions Test
   - Status: APPROVED ✓
   - Date: [DATE]
   - Review duration: [X] days
   - Reviewer feedback: [NONE / details]
   ```

2. **Update TODO.md:**
   - Check off Task 1B.3
   - Mark spike deliverables task (1C.1) as ready

3. **Proceed to Phase 2:**
   - Begin building storage layer (2.1)
   - Full confidence that production extension will pass CWS review

---

## Rollback Plan (if rejected)

If rejected and mitigation fails:

1. **Evaluate Electron/Tauri fallback:**
   - Desktop app architecture (no CWS approval needed)
   - More powerful permissions
   - Trade-off: harder distribution, no Chrome integration

2. **Evaluate reduced-permission MVP:**
   - Remove optional_host_permissions
   - Path B becomes "click to open unsubscribe page" (no automation)
   - Still valuable for Path A (RFC 8058) batching

3. **Re-spike with adjusted architecture:**
   - Gmail API OAuth (replaces DOM scraping)
   - Higher friction (users must authorize)
   - Fully compliant with CWS policies

---

## File Locations

- **Test extension source:** `c:\Users\Mac\OneDrive\Desktop\Projects\Work Projects\Gmailbox cleanner\unsub-cws-test\`
- **ZIP package:** `unsub-permissions-test-v0.0.1.zip`
- **CWS Dashboard:** https://chrome.google.com/webstore/devconsole
- **Submission tracking:** Record results in this document

---

## Contact Chrome Web Store Support (if needed)

- Developer Support: https://support.google.com/chrome_webstore/contact/developer_support
- Policy Clarifications: Use "Policy and Guideline Questions" category
- Include:
  - Extension ID (after first upload)
  - Specific permission(s) in question
  - Use case explanation (reference Unsub product)
