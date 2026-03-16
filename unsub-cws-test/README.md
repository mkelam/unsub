# Unsub Permissions Test Extension

**Purpose:** Validate Chrome Web Store approval for the permission set required by Unsub.

**Status:** Ready for CWS submission

**Package:** `unsub-permissions-test-v0.0.1.zip` (4.8 KB)

## What This Tests

This minimal extension tests whether Chrome Web Store will approve:
- `activeTab` + `scripting` — Inject scripts into active tab
- `storage` — Local data persistence
- `offscreen` — Background DOM parsing
- `alarms` — Service worker keep-alive
- `https://mail.google.com/*` — Gmail DOM access (required)
- `https://*/*` — Arbitrary URL navigation (optional, runtime-requested)

## Files

- `manifest.json` — Extension manifest with target permissions
- `background.js` — Service worker with permission tests
- `content.js` — Gmail content script
- `popup.html` / `popup.js` — Extension popup with test UI
- `offscreen.html` — Offscreen document
- `icon*.png` — Extension icons (16, 32, 48, 128)

## Local Testing

1. Open `chrome://extensions`
2. Enable "Developer mode"
3. Click "Load unpacked"
4. Select this directory
5. Navigate to Gmail
6. Click the extension icon
7. Click "Run Permission Tests"
8. Check console for test results

## Submission

See [CWS_SUBMISSION_GUIDE.md](./CWS_SUBMISSION_GUIDE.md) for detailed submission instructions.

## Expected Result

**If approved:** Proceed with full Unsub development using this permission set.

**If rejected:** Evaluate architecture pivots based on specific rejection reason (see guide).
