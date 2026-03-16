/**
 * Popup script for testing permissions.
 */

document.getElementById('testBtn').addEventListener('click', async () => {
  const statusEl = document.getElementById('status');
  statusEl.innerHTML = 'Running tests...<br>';

  const tests = [];

  // Test 1: activeTab + scripting
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab.id) {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          console.log('[Unsub Test] Script injected via activeTab + scripting');
          return document.title;
        }
      });
      tests.push('✓ activeTab + scripting');
    }
  } catch (err) {
    tests.push('✗ activeTab + scripting: ' + err.message);
  }

  // Test 2: storage
  try {
    await chrome.storage.local.set({ popupTest: Date.now() });
    const data = await chrome.storage.local.get('popupTest');
    if (data.popupTest) {
      tests.push('✓ storage');
    } else {
      tests.push('✗ storage: read failed');
    }
  } catch (err) {
    tests.push('✗ storage: ' + err.message);
  }

  // Test 3: alarms
  try {
    await chrome.alarms.create('popup-test', { delayInMinutes: 1 });
    const alarms = await chrome.alarms.getAll();
    if (alarms.length > 0) {
      tests.push('✓ alarms');
    } else {
      tests.push('✗ alarms: create failed');
    }
  } catch (err) {
    tests.push('✗ alarms: ' + err.message);
  }

  // Test 4: optional permissions (https://*/*)
  try {
    const hasPermission = await chrome.permissions.contains({
      origins: ['https://*/*']
    });
    tests.push(hasPermission ? '✓ optional_host_permissions (already granted)' : '○ optional_host_permissions (not yet requested)');
  } catch (err) {
    tests.push('✗ optional_host_permissions: ' + err.message);
  }

  statusEl.innerHTML = '<strong>Test Results:</strong><br>' + tests.join('<br>');
});
