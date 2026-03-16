/**
 * Minimal content script for CWS permissions test.
 * Injected into Gmail to test DOM access (host_permissions).
 */

console.log('[Unsub Test] Content script loaded on:', window.location.href);

// Test DOM access to Gmail
const testGmailAccess = () => {
  const gmailElements = {
    hasInbox: document.querySelector('[role="main"]') !== null,
    hasMessageList: document.querySelectorAll('tr[role="row"]').length > 0,
    hasGmailLogo: document.querySelector('[aria-label*="mail"]') !== null,
  };

  console.log('[Unsub Test] Gmail DOM access:', gmailElements);

  // Send test message to background
  chrome.runtime.sendMessage({
    type: 'DOM_TEST',
    payload: gmailElements
  }).catch(err => {
    console.error('[Unsub Test] Message send failed:', err);
  });
};

// Wait for Gmail to load
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', testGmailAccess);
} else {
  testGmailAccess();
}
