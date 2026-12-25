import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  zip: {
    // Keep AMO source archive clean and reproducible without unrelated README screenshot binaries
    excludeSources: ['docs/**'],
  },
  hooks: {
    'build:manifestGenerated': (wxt, manifest) => {
      if (wxt.config.browser === 'firefox') {
        manifest.sidebar_action = {
          default_panel: 'sidepanel.html',
          default_title: 'Cirrel',
          default_icon: {
            16: 'icon/16.png',
            32: 'icon/32.png',
            48: 'icon/48.png',
            128: 'icon/128.png',
          },
          open_at_install: false,
        };
      }
    },
  },
  vite: () => ({
    plugins: [tailwindcss()],
    build: {
      // Emit static brand SVG icons as standalone assets instead of inlining base64 data URIs into sidepanel.js
      assetsInlineLimit: 0,
    },
  }),
  manifest: ({ browser }) => {
    const isFirefoxTarget = browser === 'firefox';

    return {
      name: '__MSG_extName__',
      short_name: 'Cirrel',
      default_locale: 'en',
      description: '__MSG_extDescription__',
      version: '0.2.4',
      permissions: isFirefoxTarget
        ? ['activeTab', 'scripting', 'storage', 'tabs']
        : ['sidePanel', 'activeTab', 'scripting', 'storage', 'tabs', 'favicon'],
      host_permissions: ['<all_urls>'],
      // Defense in depth against prompt-injection exfiltration: extension pages may not load remote images
      content_security_policy: {
        extension_pages: "script-src 'self'; object-src 'self'; img-src 'self' data: blob:",
      },
      web_accessible_resources: [
        isFirefoxTarget
          ? {
              resources: ['sidepanel.html'],
              matches: ['<all_urls>'],
            }
          : {
              resources: ['sidepanel.html'],
              matches: ['<all_urls>'],
              use_dynamic_url: true,
            },
      ],
      ...(isFirefoxTarget
        ? {
            browser_specific_settings: {
              gecko: {
                id: 'cirrel@cirrel.app',
                strict_min_version: '140.0',
                // Required by Mozilla AMO for MV3 extensions submitted after Nov 3, 2025
                data_collection_permissions: {
                  required: ['websiteContent'],
                  optional: ['searchTerms'],
                },
              } as Record<string, unknown>,
            },
          }
        : {}),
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
    };
  },
});
