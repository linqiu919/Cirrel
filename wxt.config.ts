import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: {
    name: 'Zephyr',
    description: '伴随式 AI 网页总结与持续提问侧边栏，支持 OpenAI、Anthropic、Gemini 协议与自定义提示词',
    version: '0.1.0',
    permissions: ['sidePanel', 'activeTab', 'scripting', 'storage', 'tabs'],
    host_permissions: ['<all_urls>'],
    action: {
      default_title: '打开 Zephyr 侧边栏',
    },
    commands: {
      _execute_action: {
        suggested_key: {
          default: 'Alt+Z',
          mac: 'Alt+Z',
        },
        description: '打开或关闭 Zephyr 网页总结侧边栏',
      },
      'summarize-current-page': {
        suggested_key: {
          default: 'Alt+Shift+Z',
          mac: 'Alt+Shift+Z',
        },
        description: '打开 Zephyr 并立即总结当前网页',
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
