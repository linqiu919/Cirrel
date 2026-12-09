import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: {
    name: '__MSG_extName__',
    short_name: 'Zephyr',
    default_locale: 'en',
    description: '__MSG_extDescription__',
    version: '0.1.3',
    permissions: ['sidePanel', 'activeTab', 'scripting', 'storage', 'tabs'],
    host_permissions: ['<all_urls>'],
    web_accessible_resources: [
      {
        resources: ['sidepanel.html'],
        matches: ['<all_urls>'],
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
