<div align="center">
  <p>
    <a href="https://cirrel.app">
      <img src="./docs/assets/banner-en.jpg" alt="Cirrel — Distill Any Webpage. Converse Effortlessly." width="100%" />
    </a>
  </p>
  <h1>Cirrel</h1>
  <p><strong>A gentle AI reading companion browser extension (Chrome · Edge · Firefox) — distill webpages and converse effortlessly</strong></p>
  <p>
    Chrome · Edge · Firefox · Multi-Tab Chat · Local History · Cross-Browser Config Sync · Local Magpie Gateway · Video HD Keyframes · Telegra.ph Publishing · Web Search · Multimodal Vision · Intelligent UI
  </p>
  <p>
    <strong>English</strong> | <a href="./README.zh-CN.md">简体中文</a> | <a href="./README.ja.md">日本語</a> | <a href="./README.ko.md">한국어</a>
  </p>
  <p>
    <a href="https://cirrel.app">
      <img src="https://img.shields.io/badge/Website-cirrel.app-4F46E5?style=for-the-badge&amp;labelColor=0F172A" alt="Official Website — cirrel.app" />
    </a>
    &nbsp;
    <a href="https://chromewebstore.google.com/detail/cirrel/oekgapjommoehlclbfcflcneanapllkc">
      <img src="https://img.shields.io/badge/Chrome_Web_Store-Install_Now-4285F4?style=for-the-badge&amp;logo=googlechrome&amp;logoColor=white" alt="Install on Chrome Web Store" />
    </a>
    &nbsp;
    <a href="https://microsoftedge.microsoft.com/addons/detail/foehblllecjnpfnciedmlocghaacdjii">
      <img src="https://img.shields.io/badge/Edge_Add--ons-Install_Now-0078D7?style=for-the-badge" alt="Install on Microsoft Edge Add-ons" />
    </a>
    &nbsp;
    <a href="https://addons.mozilla.org/firefox/addon/cirrel/">
      <img src="https://img.shields.io/badge/Firefox_Add--ons-Install_Now-FF7139?style=for-the-badge&amp;logo=firefox&amp;logoColor=white" alt="Install on Firefox Add-ons" />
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
      <img src="./docs/screenshots/en-code-dark.png" alt="Dark Mode, Follow-up Question & Code Highlighting" width="340" /><br />
      <sub><strong>Dark Mode &amp; Deep Dive</strong> · Follow-up questions, interactive tabs &amp; syntax-highlighted code</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/screenshots/en-models-light.png" alt="Multi-Protocol Model Configuration" width="340" /><br />
      <sub><strong>Multi-Protocol Models</strong> · OpenAI / Anthropic / Gemini with 1M context auto-inference</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/screenshots/en-preferences-dark.png" alt="Browser Language, Theme & Preferences" width="340" /><br />
      <sub><strong>Preferences &amp; Localization</strong> · Auto-follows browser language &amp; dark/light mode, with four themes</sub>
    </td>
  </tr>
</table>

---

## Highlights

- **Effortless Side-by-Side Reading, Forums & Multimodal Vision**
  - Summon the native browser sidebar (**Chrome / Edge Side Panel** or **Firefox Sidebar**) or **Centered Floating Modal** anytime via toolbar icon or OS-aware shortcuts; extracts clean articles (up to `500k` chars, including scroll-reveal & `div`-heavy layouts) and structured forum threads (Discourse full-thread JSON without scrolling, V2EX, GitHub, Reddit, Hacker News, Stack Exchange) with dedicated community comment-direction synthesis.
  - **Multimodal Image Understanding**: Automatically captures substantive article/post images (including Discourse lightbox & lazy-loaded images), compresses them locally in the background worker, and sends them to vision-capable models (OpenAI/DeepSeek, Anthropic, Gemini) — with automatic plain-text fallback on text-only models.
  - Inline `[n]` citation badges scroll smoothly to the exact source paragraph on the page and highlight it with a subtle pulse.
  - **Local Summary & Chat History**: Tiered hot/cold local archive (up to 200 records across pages, videos, and threads, with search, type filters, time grouping, SPA hash-route isolation, and direct follow-up chat) plus a non-intrusive tab-switch banner so switching pages never interrupts an active conversation.

- **Ask About Selected Text**
  - Select text on any page and click the small button next to it to **explain** or **translate** it on the spot, using the surrounding text to get the meaning right.
  - **Ask more** opens Cirrel with the passage quoted, so you can go on with the whole page as context. When the side panel is already open, the selection goes straight into the composer and nothing pops up on the page.
- **Summarize Part of a Page**
  - Select text and click **Summarize**, or choose **Pick part of the page** in the side panel's **…** menu and click a paragraph, table, list or whole section. Use ↑↓ to resize the area and `Esc` to cancel.
  - Follow-up questions and citations stay within that part. Each one is saved as its own record in History, and one click takes you back to the whole page.
  - On by default; turn it off in **Settings → Features**. Nothing is sent until you click.

- **Multi-Tab Chat**
  - Ask across up to 5 open tabs in one conversation: type `@` to search your tabs, click the tabs button in the composer, or choose **Attach** when you switch pages. Sleeping tabs are woken in the background without stealing focus.
  - Cross-tab citations such as `[2-8]` (source 2, paragraph 8) switch to the right tab and highlight the original paragraph.
  - Long pages are trimmed to fit a shared context budget, with per-tab token estimates in the context popover. Multi-tab chats are text-only and get their own filter in History.

- **Web Search & Fact-Checking (Toggleable Anytime)**
  - Enabled by default with a one-click 🌐 toggle in the composer bar; choose the search engine and add keys in **Settings → Features**.
  - Supports **BYOK AI Search** (**Exa** & **Tavily** free tiers, plus **Exa keyless MCP** and **Bing** fallbacks) and **native model search** (**DeepSeek** `deepseek_web_search`, **Gemini** `googleSearch`, **OpenRouter** `web`, **OpenAI Responses** `web_search`, and local **Magpie**). The **Auto** strategy switches engines when one fails or is rate-limited, with final-round empty-response protection.
  - Displays collapsible **Web Sources** pills below replies so external references never crowd out the summary viewport.

- **Bilibili & YouTube Video Summaries, HD Keyframes & Timestamp Seeking**
  - Pure client-side transcript extraction with zero backend server: supports **Bilibili** (manual & AI captions with WBI signing, plus multi-part `?p=N` videos) and **YouTube** (`watch`, `shorts`, `live`, `embed` manual & auto-generated captions).
  - **Visual Keyframe Summaries (Zero LLM Latency)**: Automatically interleaves 2–4 relevant video frames directly under matching summary points after streaming finishes — instant storyboard previews silently upgraded to 720px HD frames (offscreen MP4 / paused-player fallback), click to seek or open lightbox, stored in memory only.
  - Highlighted clickable seek pills (`▶ 08:12`) across summary citations, inline timestamps, Intelligent UI `Timeline` chapters, and the expandable top transcript preview — click any pill to jump the `<video>` player directly to that moment.
  - Automatic SPA navigation detection when switching videos or Bilibili parts, plus graceful title/description fallback (without wasting tokens on auto-summary) when captions are unavailable or require Bilibili sign-in.

- **One-Click Telegra.ph Publishing**
  - Publish any single summary or an entire multi-turn conversation to `telegra.ph` directly from the reply action bar — zero-config auto account creation out of the box, or link your own `@Telegraph` token & author profile in **Settings → Features**.
  - Automatically converts Markdown, tables, and Intelligent UI widgets into clean Telegraph nodes, turns video `[mm:ss]` timestamps into direct jump links, appends source/web references, supports overwriting existing pages (`editPage`), and stays safely within the 64 KB limit.

- **Intelligent UI (Declarative Visual Widgets)**
  - Mixes 7 narrow-width declarative components inline with streaming Markdown: **Metrics (`metrics`)**, **Tabs (`tabs`)**, **Filterable Table (`table`)**, **Timeline (`timeline`)**, **Pros & Cons (`proscons`)**, **Mini Chart (`chart`)**, and **Interactive Checklist (`checklist`)**.
  - One-click toggle between Intelligent UI and plain Markdown globally or per message; copying automatically exports clean, readable Markdown.

- **Local Magpie Gateway & Multi-Protocol Compatibility**
  - **Zero-Config Local Magpie Support**: Auto-discovers local Magpie gateways (default & custom ports) with one-click first-run onboarding, live online/version status, automatic silent model list syncing on focus/open, and keyless local attribution — completely independent of manual API Key profiles.
  - Ships with a ready-to-use **DeepSeek** primary preset (OpenAI & Anthropic dual-protocol with auto-synced endpoints — just paste your API key), alongside **OpenAI** (Chat Completions & Responses API), **Anthropic Messages API**, **Google Gemini API**, and custom OpenAI-compatible gateways (OpenRouter, keyless local Ollama / vLLM, etc.).
  - Always-available **fuzzy model search** (multi-word & abbreviation matching + keyboard navigation) in the composer switcher and settings, fixed-header/footer profile editor, remote model fetching, connection testing, manual **Deep Thinking** opt-in, and clear HTTP 402 billing hints.
  - Independent **Context Window** (auto-inferred up to 1M+ for 2026 models, or manual `128k / 200k / 512k / 1M` override), **Max Output Tokens** (`8k / 16k / 32k / 64k`), and real-time **Token Speed (`tok/s`)** telemetry in the context ring and message stats.
  - Seamless mid-chat model switching within the same protocol, plus a safe reset confirmation when switching across protocols.

- **Prompt Templates & `/slash` Workflow**
  - Includes 4 built-in templates (**Default Summary**, **Quick TL;DR**, **Deep Dive**, **Tech Breakdown**) that can be cloned and customized.
  - Full CRUD, ordering, pinning, `/` fuzzy command palette, template variables (`{{title}}`, `{{url}}`, `{{language}}`, `{{content}}`), and JSON import/export.

- **Browser-Native Localization, Theme & Typography**
  - **Follows Browser Language**: Automatically detects Chrome's default UI language for both the extension interface (`Follow Browser / 简体中文 / English`) and initial summary output language (`简体中文`, `繁體中文`, `English`, `日本語`, `한국어`).
  - **Follows Browser Dark/Light Mode**: Syncs live with system/browser color scheme (or manual lock), with four themes — **Ink, Plum, Pine, Olive** (Ink by default, switch in **Settings → General**) — 4 reading font sizes, `rehype-highlight` syntax-highlighted code blocks with 1-click copy, CJK-friendly Markdown bold rendering, and a **context usage breakdown** with token speed (`tok/s`) in the “…” menu.

- **Local-First, Private & Cross-Browser Config Migration**
  - All API keys, model profiles, and chat history stay strictly inside your browser's local extension storage (`storage.local`). Requests go directly from the extension to your configured endpoints with no intermediary server.
  - **1-Click Cross-Browser Migration**: Copy or export your full setup (model profiles, custom prompts, preferences, with an explicit opt-in toggle for API keys) in **Settings → General**, then paste or import it in another browser (Chrome ↔ Edge ↔ Firefox) in seconds. Prompt-only JSON exports never contain API keys.

---

## Keyboard Shortcuts

Cirrel adapts keycap labels to your OS automatically:

| Action | macOS | Windows / Linux |
| --- | --- | --- |
| Open / Close Side Panel | `⌥ Z` | `Alt + Z` |
| Open Side Panel & Summarize Page | `⌥ ⇧ Z` | `Alt + Shift + Z` |

> If a shortcut conflicts with another extension, customize it anytime in `chrome://extensions/shortcuts` (Chrome), `edge://extensions/shortcuts` (Edge), or `about:addons` → gear icon → **Manage Extension Shortcuts** (Firefox).

---

## Getting Started

### Install from Extension Stores (Recommended)

- **Chrome**: Install directly from the **[Chrome Web Store](https://chromewebstore.google.com/detail/cirrel/oekgapjommoehlclbfcflcneanapllkc)** (requires Chrome `116+`).
- **Microsoft Edge**: Install directly from **[Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/foehblllecjnpfnciedmlocghaacdjii)** (requires Edge `116+`).
- **Firefox**: Install directly from **[Firefox Add-ons](https://addons.mozilla.org/firefox/addon/cirrel/)** (requires Firefox `140+`).

### Build & Load Locally (For Developers)

Requires Node.js `v22+` / npm `10+`:

```bash
# 1. Clone the repository
git clone https://github.com/linqiu919/Cirrel.git
cd Cirrel

# 2. Install dependencies
npm install

# 3. Build for Chrome, Edge, or Firefox (MV3)
npm run build           # Chrome  -> .output/chrome-mv3/
npm run build:edge      # Edge    -> .output/edge-mv3/
npm run build:firefox   # Firefox -> .output/firefox-mv3/
npm run build:all       # All three browsers
```

Load the extension locally:

- **Chrome / Edge**: Open `chrome://extensions` or `edge://extensions` → enable **Developer mode** → click **Load unpacked** → select `.output/chrome-mv3` or `.output/edge-mv3`.
- **Firefox (`140+`)**: Open `about:debugging#/runtime/this-firefox` → click **Load Temporary Add-on…** → select `.output/firefox-mv3/manifest.json`.

### First-Time Model Setup

1. Click the Cirrel icon in Chrome's toolbar (or press `Alt+Z` / `⌥ Z`). If a local **Magpie** gateway is running, click **Connect** directly on the home screen for zero-config setup.
2. Otherwise open **Settings → Models**, edit the top **DeepSeek** preset and paste your API Key to start right away, or edit **OpenAI / Anthropic / Gemini** (or click **New**) to configure another provider (leave Key blank for local Ollama / vLLM).
3. Click **Fetch Models** to pick a model (with fuzzy search) or type a Model ID manually, click **Test Connection**, and **Save Profile**.

---

## Development Scripts

| Script | Description |
| --- | --- |
| `npm run dev` / `dev:edge` / `dev:firefox` | Start WXT development mode with hot reload for Chrome / Edge / Firefox (MV3) |
| `npm run typecheck` | Run strict TypeScript checking (`wxt prepare && tsc --noEmit`) |
| `npm run build` / `build:edge` / `build:firefox` / `build:all` | Build production MV3 bundles into `.output/{chrome,edge,firefox}-mv3/` |
| `npm run zip` / `zip:edge` / `zip:firefox` / `zip:all` | Package distributable `.zip` archives (plus AMO `-sources.zip` for Firefox) |

---

## Tech Stack

- **Extension Framework**: WXT 0.20 (Manifest V3)
- **Frontend**: React 19 + TypeScript 5.8 + Tailwind CSS v4 + Motion (`motion/react`)
- **Extraction & Rendering**: `@mozilla/readability`, `react-markdown`, `remark-gfm`, `rehype-highlight`
- **Icons**: `lucide-react` + `@lobehub/icons-static-svg` (offline bundled AI brand SVGs)

---

## Friends & Community

<table>
  <tr>
    <td align="center">
      <a href="https://linux.do/" target="_blank" rel="noopener noreferrer">
        <img src="./docs/assets/linux-do.svg" alt="LINUX DO" width="44" height="44" /><br />
        <strong>LINUX DO</strong>
      </a><br />
      <sub>Where possible begins · Tech &amp; AI Community</sub>
    </td>
  </tr>
</table>

---

## Star History

[![Star History Chart](https://api.star-history.com/image?repos=linqiu919/cirrel&type=date&legend=top-left)](https://www.star-history.com/?repos=linqiu919%2Fcirrel&type=date&legend=top-left)

---

## Support

If Cirrel makes your daily reading and research smoother, consider giving it a Star ⭐ or buying the author a coffee via WeChat!

<table>
  <tr>
    <td align="center">
      <img src="./docs/assets/wechat-reward.jpg" alt="WeChat Reward QR Code" width="220" /><br />
      <sub><strong>WeChat Reward</strong></sub>
    </td>
  </tr>
</table>

---

## License

Copyright © 2026 **linqiu919**.

This project is licensed under the **[PolyForm Strict License 1.0.0](./LICENSE)** (`PolyForm-Strict-1.0.0`, source-available / noncommercial):

- **Allowed**: Personal study, research, experimentation, hobby use, and noncommercial organization use.
- **Not Allowed**: Any commercial use, modification / derivative works, or redistribution (including repackaging or re-uploading to extension stores) without explicit written permission from the author.
