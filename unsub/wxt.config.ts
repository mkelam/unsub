import { defineConfig } from 'wxt';

export default defineConfig({
  webExt: {
    binaries: {
      chrome: 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe',
    },
    chromiumArgs: ['--disable-blink-features=AutomationControlled'],
    startUrls: ['https://mail.google.com/'],
  },
  manifest: {
    name: 'Unsub',
    version: '0.1.24',
    description: 'The fastest, safest way to unsubscribe from inbox clutter.',
    permissions: ['activeTab', 'scripting', 'storage', 'offscreen', 'alarms', 'downloads'],
    host_permissions: ['https://mail.google.com/*'],
    optional_host_permissions: ['https://*/*'],
    content_security_policy: {
      extension_pages: "script-src 'self'; object-src 'none'; base-uri 'none';",
    },
    icons: {
      16: '/icon/16.png',
      32: '/icon/32.png',
      48: '/icon/48.png',
      128: '/icon/128.png',
    },
  },
});
