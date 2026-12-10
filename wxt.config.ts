import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  vite: () => ({
    plugins: [tailwindcss()],
    build: {
      // Emit static brand SVG icons as standalone assets instead of inlining base64 data URIs into sidepanel.js
      assetsInlineLimit: 0,
    },
  }),
  manifest: {
    name: '__MSG_extName__',
    short_name: 'Zephyr',
    default_locale: 'en',
    description: '__MSG_extDescription__',
    version: '0.1.4',
    permissions: ['sidePanel', 'activeTab', 'scripting', 'storage', 'tabs', 'favicon'],
    host_permissions: ['<all_urls>'],
    // Defense in depth against prompt-injection exfiltration: extension pages may not load remote images
    content_security_policy: {
      extension_pages: "script-src 'self'; object-src 'self'; img-src 'self' data: blob:",
    },
    web_accessible_resources: [
      {
        resources: ['sidepanel.html'],
        matches: ['<all_urls>'],
        use_dynamic_url: true,
      },
    ],
    action: {
      default_title: '__MSG_actionTitle__',
    },
    commands: {
      _execute_action: {
        suggested_key: {
          default: 'Alt+Z',
          mac: 'Alt+Z',
        },
        description: '__MSG_cmdToggleDesc__',
      },
      'summarize-current-page': {
        suggested_key: {
          default: 'Alt+Shift+Z',
          mac: 'Alt+Shift+Z',
        },
        description: '__MSG_cmdSummarizeDesc__',
      },
    },
    icons: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      128: 'icon/128.png',
    },
  },
});
