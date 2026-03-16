/**
 * Minimal service worker for CWS permissions test.
 * Tests the following permissions:
 * - activeTab: Access to the current tab when user clicks the extension icon
 * - scripting: Inject scripts into Gmail for DOM parsing
 * - storage: Store user preferences and blocklist
 * - offscreen: Background DOM parsing without disrupting Gmail
 * - alarms: Keep service worker alive during batch processing
 * - host_permissions (mail.google.com): Access Gmail DOM
 * - optional_host_permissions (*): Navigate to unsubscribe pages
 */

console.log('[Unsub Test] Service worker started');

// Test chrome.storage
chrome.runtime.onInstalled.addListener(async (details) => {
  console.log('[Unsub Test] Extension installed:', details.reason);

  // Test storage permission
  try {
    await chrome.storage.local.set({ testKey: 'testValue' });
    const result = await chrome.storage.local.get('testKey');
    console.log('[Unsub Test] Storage test:', result.testKey === 'testValue' ? 'PASS' : 'FAIL');
  } catch (err) {
    console.error('[Unsub Test] Storage test FAIL:', err);
  }

  // Test alarms permission
  try {
    await chrome.alarms.create('test-alarm', { delayInMinutes: 1 });
    console.log('[Unsub Test] Alarms test: PASS');
  } catch (err) {
    console.error('[Unsub Test] Alarms test FAIL:', err);
  }
});

// Test message passing from content script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log('[Unsub Test] Message received:', message);
  sendResponse({ status: 'ok', echo: message });
  return false;
});

// Test optional_host_permissions request
chrome.action.onClicked.addListener(async (tab) => {
  console.log('[Unsub Test] Action clicked');

  // Request optional permissions for arbitrary URLs (for unsubscribe navigation)
  try {
    const granted = await chrome.permissions.request({
      origins: ['https://*/*']
    });
    console.log('[Unsub Test] Optional permissions:', granted ? 'GRANTED' : 'DENIED');
  } catch (err) {
    console.error('[Unsub Test] Permission request failed:', err);
  }
});
