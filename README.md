<div align="center">
  <img src="./public/icon/128.png" alt="Zephyr" width="76" height="76" />
  <h1>Zephyr</h1>
  <p><strong>A gentle AI reading companion Chrome extension — distill webpages and converse effortlessly</strong></p>
  <p>
    Web Search &amp; Fact-Checking · Multimodal Image Reading · Bilibili &amp; YouTube Video Summaries · OpenAI / Anthropic / Gemini · Intelligent UI · Clickable Citations
  </p>
  <p>
    <strong>English</strong> | <a href="./README.zh-CN.md">简体中文</a>
  </p>
  <p>
    <a href="https://chromewebstore.google.com/detail/zephyr/oekgapjommoehlclbfcflcneanapllkc">
      <img src="https://img.shields.io/badge/Chrome_Web_Store-Install_Now-4285F4?style=for-the-badge&amp;logo=googlechrome&amp;logoColor=white" alt="Install on Chrome Web Store" />
    </a>
  </p>
</div>

---

## Screenshots

<table>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/screenshots/en-summary-light.png" alt="Intelligent UI Summary & Citations (Light Mode)" width="340" /><br />
      <sub><strong>Intelligent UI &amp; Citations (Light)</strong> · Metric cards, tables &amp; clickable <code>[n]</code> badges</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/screenshots/en-code-dark.png" alt="Dark Mode, Turn Divider & Code Highlighting" width="340" /><br />
      <sub><strong>Dark Mode &amp; Deep Dive</strong> · Turn divider, interactive tabs &amp; syntax-highlighted code</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/screenshots/en-models-light.png" alt="Multi-Protocol Model Configuration" width="340" /><br />
      <sub><strong>Multi-Protocol Models</strong> · OpenAI / Anthropic / Gemini with 1M context auto-inference</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/screenshots/en-preferences-dark.png" alt="Browser Language, Theme & Preferences" width="340" /><br />
      <sub><strong>Preferences &amp; Localization</strong> · Auto-follows browser language &amp; dark/light theme</sub>
    </td>
  </tr>
</table>

---

## Highlights

- **Effortless Side-by-Side Reading, Forums & Multimodal Vision**
  - Summon the Chrome Side Panel anytime via toolbar icon or OS-aware shortcuts; extracts clean articles (up to `500k` chars, including scroll-reveal & `div`-heavy layouts) and structured forum threads (Discourse full-thread JSON without scrolling, V2EX, GitHub, Reddit, Hacker News, Stack Exchange) with dedicated community comment-direction synthesis.
  - **Multimodal Image Understanding**: Automatically captures substantive article/post images (including Discourse lightbox & lazy-loaded images), compresses them locally in the background worker, and sends them to vision-capable models (OpenAI/DeepSeek, Anthropic, Gemini) — with automatic plain-text fallback on text-only models.
  - Inline indigo `[n]` citation badges scroll smoothly to the exact source paragraph on the page and highlight it with a subtle pulse.
  - Per-tab/URL LRU session caching with a non-intrusive tab-switch banner so switching pages never interrupts an active conversation.

- **Web Search & Fact-Checking (Toggleable Anytime)**
  - Enabled by default with a one-click 🌐 toggle in the composer bar and full controls in **Settings → Preferences**.
  - Supports **BYOK AI Search** (**Exa** & **Tavily** free monthly tiers, triggered on follow-up questions to conserve quota) plus **native model search** (**DeepSeek** `deepseek_web_search`, **Gemini** `googleSearch`, **OpenRouter** `web`) with automatic 400 fallback.
  - Displays collapsible **Web Sources** pills below replies so external references never crowd out the summary viewport.

- **Bilibili & YouTube Video Summarization & Timestamp Seeking**
  - Pure client-side transcript extraction with zero backend server: supports **Bilibili** (manual & AI captions with WBI signing, plus multi-part `?p=N` videos) and **YouTube** (`watch`, `shorts`, `live`, `embed` manual & auto-generated captions).
  - Highlighted clickable seek pills (`▶ 08:12`) across summary citations, inline timestamps, Intelligent UI `Timeline` chapters, and the expandable top transcript preview — click any pill to jump the `<video>` player directly to that moment.
  - Automatic SPA navigation detection when switching videos or Bilibili parts, plus graceful title/description fallback (without wasting tokens on auto-summary) when captions are unavailable or require Bilibili sign-in.

- **Intelligent UI (Declarative Visual Widgets)**
  - Mixes 7 narrow-width declarative components inline with streaming Markdown: **Metrics (`metrics`)**, **Tabs (`tabs`)**, **Filterable Table (`table`)**, **Timeline (`timeline`)**, **Pros & Cons (`proscons`)**, **Mini Chart (`chart`)**, and **Interactive Checklist (`checklist`)**.
  - One-click toggle between Intelligent UI and plain Markdown globally or per message; copying automatically exports clean, readable Markdown.

- **Multi-Protocol & Modern Model Compatibility**
  - Ships with a ready-to-use **DeepSeek** primary preset (OpenAI & Anthropic dual-protocol with auto-synced endpoints — just paste your API key), alongside **OpenAI**, **Anthropic Messages API**, **Google Gemini API**, and custom OpenAI-compatible gateways (OpenRouter, keyless local Ollama / vLLM, etc.).
  - Built-in remote model list fetching, search, connection testing, manual **Deep Thinking** opt-in (off by default, with automatic fallback for mandatory-reasoning gateways), and clear HTTP 402 billing hints.
  - Independent **Context Window** (auto-inferred up to 1M+ for 2026 models, or manual `128k / 200k / 512k / 1M` override) and **Max Output Tokens** (`8k / 16k / 32k / 64k`, default `16k`).
  - Seamless mid-chat model switching within the same protocol, plus a safe reset confirmation when switching across protocols.

- **Prompt Templates & `/slash` Workflow**
  - Includes 4 built-in templates (**Default Summary**, **Quick TL;DR**, **Deep Dive**, **Tech Breakdown**) that can be cloned and customized.
  - Full CRUD, ordering, pinning, `/` fuzzy command palette, template variables (`{{title}}`, `{{url}}`, `{{language}}`, `{{content}}`), and JSON import/export.

- **Browser-Native Localization, Theme & Typography**
  - **Follows Browser Language**: Automatically detects Chrome's default UI language for both the extension interface (`Follow Browser / 简体中文 / English`) and initial summary output language (`简体中文`, `繁體中文`, `English`, `日本語`, `한국어`).
  - **Follows Browser Dark/Light Mode**: Syncs live with system/browser color scheme (or manual lock) with 4 reading font sizes, `rehype-highlight` syntax-highlighted code blocks with 1-click copy, and a live **Context Usage Ring**.

- **Local-First & Private**
  - All API keys, model profiles, and chat sessions stay strictly inside your browser's `chrome.storage.local`. Requests go directly from the extension to your configured endpoints with no intermediary server.
  - Exported prompt JSON files never contain API keys.

---

## Keyboard Shortcuts

Zephyr adapts keycap labels to your OS automatically:

| Action | macOS | Windows / Linux |
| --- | --- | --- |
| Open / Close Side Panel | `⌥ Z` | `Alt + Z` |
| Open Side Panel & Summarize Page | `⌥ ⇧ Z` | `Alt + Shift + Z` |

> If a shortcut conflicts with another extension, customize it anytime at `chrome://extensions/shortcuts` — Zephyr syncs live bindings automatically.

---

## Getting Started

### Install from Chrome Web Store (Recommended)

Install directly from the **[Chrome Web Store](https://chromewebstore.google.com/detail/zephyr/oekgapjommoehlclbfcflcneanapllkc)** (requires Chrome `116+` for the Side Panel API).

### Build & Load Locally (For Developers)

Requires Node.js `v22+` / npm `10+` and Chrome `116+`:

```bash
# 1. Clone the repository
git clone https://github.com/linqiu919/Zephyr.git
cd Zephyr

# 2. Install dependencies
npm install

# 3. Build for production
npm run build
```

Load the extension in Chrome:

1. Navigate to `chrome://extensions`
2. Enable **Developer mode** in the top-right corner
3. Click **Load unpacked** and select `.output/chrome-mv3` inside this repository

### First-Time Model Setup

1. Click the Zephyr icon in Chrome's toolbar (or press `Alt+Z` / `⌥ Z`) and open **Settings → Models**.
2. Expand the top **DeepSeek** preset and paste your API Key to start right away, or expand **OpenAI / Anthropic / Gemini** (or click **Add Profile**) to configure another provider (leave Key blank for local Ollama / vLLM).
3. Click **Fetch Models** to pick a model (or type a Model ID manually), click **Test Connection**, and **Save Profile**.

---

## Development Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Start WXT development mode with hot reload |
| `npm run typecheck` | Run strict TypeScript checking (`wxt prepare && tsc --noEmit`) |
| `npm run build` | Build production Chrome MV3 bundle into `.output/chrome-mv3/` |
| `npm run zip` | Package a distributable `.zip` archive for Chrome Web Store |

---

## Tech Stack

- **Extension Framework**: WXT 0.20 (Manifest V3)
- **Frontend**: React 19 + TypeScript 5.8 + Tailwind CSS v4 + Motion (`motion/react`)
- **Extraction & Rendering**: `@mozilla/readability`, `react-markdown`, `remark-gfm`, `rehype-highlight`
- **Icons**: `lucide-react` + `@lobehub/icons-static-svg` (offline bundled AI brand SVGs)

---

## Project Structure

```text
Zephyr/
├── wxt.config.ts                      # WXT config, MV3 permissions, i18n manifest & shortcuts
├── public/
│   ├── _locales/{en,zh_CN}/           # Chrome native manifest locale bundles
│   └── icon/                          # 16 / 32 / 48 / 128 extension icons
├── entrypoints/
│   ├── background.ts                  # Service Worker: Side Panel, Port streaming, YouTube extraction & seek relay
│   ├── content.ts                     # Content Script: Readability/Bilibili extraction, citation highlight & <video> seek
│   └── sidepanel/
│       ├── index.html                 # Side Panel entry with dark-mode flash prevention
│       ├── style.css                  # Design tokens, light/dark themes, seek pills, Markdown & code highlight
│       └── App.tsx                    # Main Side Panel app, SPA tab detection, i18n & session/stream state
└── src/
    ├── types/index.ts                 # Core domain types (including video metadata & timed paragraphs)
    ├── lib/
    │   ├── i18n.ts                    # Browser language detection, UI locale provider & prompt localization
    │   ├── defaults.ts                # Protocol metadata, DeepSeek/vendor presets, built-in prompts & validation
    │   ├── contextUsage.ts            # Context window inference & CJK-aware token estimation
    │   ├── iui.ts                     # Intelligent UI prompt spec, resilient JSONL parser & fallback
    │   ├── prompts.ts                 # Template interpolation, article/video system prompt builder & JSON I/O
    │   ├── shortcuts.ts               # Cross-platform shortcut formatting & chrome.commands reader
    │   ├── storage.ts                 # chrome.storage.local persistence & LRU session cache
    │   ├── motion.ts                  # Functional Motion springs & drawer/popover variants
    │   ├── extractors/                # Bilibili (WBI) & YouTube (InnerTube) video caption extractors
    │   └── llm/                       # Unified OpenAI / Anthropic / Gemini SSE adapters
    └── components/
        ├── ContextCard.tsx            # Top webpage context bar, paragraph preview & tab-switch banner
        ├── StreamingMessage.tsx       # Streaming Markdown + code highlight + Intelligent UI renderer
        ├── PromptBar.tsx              # Composer, / command menu, model switcher & context usage ring
        ├── SettingsDrawer.tsx         # Settings drawer (models, prompts, language, theme & preferences)
        ├── FineTunePopover.tsx        # Per-session parameter fine-tuning popover
        ├── ThinkingTrace.tsx          # Collapsible thought process & step trace panel
        ├── ModelIcon.tsx              # Theme-adaptive official AI brand SVG icons
        ├── PromptIcon.tsx             # Semantic icons for prompt templates
        └── iui/IntelligentUIBlock.tsx # 7 narrow-width declarative Intelligent UI primitives
```
