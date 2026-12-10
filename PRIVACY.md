# Privacy Policy for Zephyr

**Last Updated:** December 10, 2026

Zephyr ("the Extension") is an open-source, Bring-Your-Own-Key (BYOK) Chrome Side Panel and Centered Floating Modal reading and video companion extension. We are committed to protecting your privacy and minimizing data access to what is strictly required for the Extension to function.

## 1. No Developer Server & Zero Tracking

- Zephyr does **not** operate any developer-owned backend server.
- Zephyr does **not** collect, log, store, sell, or share your personal information, browsing history, API keys, or conversation content with the developer or any advertising/analytics third party.
- Zephyr contains **no** third-party analytics, telemetry, crash reporting SDKs, or ad trackers.

## 2. Data Accessed and How It Is Used

All data processing occurs locally in your browser or directly between your browser and the AI API provider you explicitly configure:

- **Website & Video Content:** When you open Zephyr (Side Panel or Centered Modal) or trigger a summary/chat action — or switch tabs while the panel is open with an empty conversation and "Auto-summarize on open" enabled (can be turned off in Settings) — the Extension reads the active tab's title, URL, main article/forum text, substantive same-origin/public article images (compressed locally for multimodal models), or video captions/subtitles (e.g., on Bilibili or YouTube) solely to generate summaries, highlight source citations, jump to video timestamps, and answer your follow-up questions.
- **Direct Transmission to Your Chosen AI & Search Providers:** When you trigger a summary or send a chat message, the extracted page/video content (including compressed page images when applicable) and your prompt are sent **directly from your browser** to the AI API endpoint you configured (such as DeepSeek, OpenAI, Anthropic, Google Gemini, or a custom compatible endpoint). Web search is enabled by default in tool-calling mode (and can be toggled off anytime in the prompt bar or Settings): only when the AI model decides external verification or up-to-date facts are needed does it invoke web search using your configured search provider (native provider search, your Exa/Tavily API key, or Exa's official keyless hosted MCP endpoint `https://mcp.exa.ai/mcp`), sending only the model's concise search query directly from your browser. How those providers handle API requests is governed by their respective privacy policies.
- **Local Configuration & Session Cache:** Your API keys (AI & optional search), provider profiles, custom prompt templates, UI preferences, and per-page conversation cache are stored exclusively on your device via Chrome's `chrome.storage.local` API. Model capability specs use an offline built-in catalog and metadata already returned by your configured `/models` endpoint with zero extra external requests.

## 3. Permissions Usage

- `sidePanel`: Displays Zephyr's reading and conversation interface alongside the current tab.
- `activeTab` & `scripting` (plus content script on `<all_urls>`): Extracts readable content/comments/subtitles from the active page, hosts the optional Centered Floating Modal UI, highlights cited paragraphs, and seeks video playback when you click a citation or timestamp.
- `storage`: Persists your API settings, prompt templates, preferences, and local conversation cache inside `chrome.storage.local` (and short-lived session state in `chrome.storage.session`).
- `tabs`: Detects active tab switches and page navigations so the Side Panel can sync or prompt you when moving to a new page.
- `favicon`: Reads cached website icons locally via Chrome's internal `/_favicon/` endpoint so the top bar can display the active tab's icon under strict CSP (`img-src 'self' data: blob:`) without fetching remote images.
- Host permissions (`<all_urls>`): Enables content extraction, same-origin image/subtitle reading, and citation highlighting on webpages you read, and allows the Extension's background service worker to connect directly to whichever official or custom LLM API base URL you configure.

## 4. Data Retention and Deletion

- Because no data is stored on developer servers, you remain in full control of all locally stored data.
- You can clear the current conversation from the top bar, clear all cached conversations in **Settings → Preferences → Local Session Cache**, or remove API keys and custom prompts at any time.
- Uninstalling the Extension permanently removes all data stored in `chrome.storage.local`.

## 5. Chrome Web Store User Data Policy

Zephyr's use and transfer of information received from Chrome APIs strictly adheres to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including the Limited Use requirements.

## 6. Changes to This Policy

If this privacy policy is updated, the revised version and updated date will be published in this file in the official repository.

## 7. Contact

If you have any questions about this privacy policy, please open an issue in the repository:
https://github.com/linqiu919/Zephyr/issues

---

# Zephyr（轻萃）隐私政策

**最后更新日期：** 2026 年 12 月 10 日

Zephyr（轻萃，以下简称「本扩展」）是一款开源、自带 API Key（BYOK）的 Chrome 侧边栏与居中悬浮窗 AI 网页与视频精读扩展。我们高度重视您的隐私，所有数据处理均坚持最小化与本地优先原则。

## 1. 无开发者服务器与零追踪

- 本扩展**不设任何开发者自有后端服务器**。
- 本扩展**不会**收集、上传、出售或向开发者及任何第三方广告/统计机构共享您的个人信息、浏览记录、API Key 或对话内容。
- 本扩展**不包含**任何第三方埋点、统计分析、遥测或广告追踪代码。

## 2. 访问的数据及用途

所有数据处理均在您的浏览器本地完成，或在您主动触发时由浏览器直接与您自行配置的 AI 接口通信：

- **网页与视频内容：** 当您打开侧边栏或居中悬浮窗、主动触发总结/提问，或在面板已打开且当前无对话、开启了「打开时自动总结」（可在设置中关闭）的情况下切换标签页时，本扩展会读取当前标签页的标题、URL、正文/论坛评论、正文核心图片（在本地压缩后供多模态模型理解）或视频字幕（如 Bilibili、YouTube），仅用于生成结构化总结、原文引用高亮定位、视频时间戳跳转及多轮问答。
- **直连您配置的 AI 与搜索服务商：** 当您发起总结或对话时，提取的文本内容（及适用场景下本地压缩的正文图片）与提示词会**直接从您的浏览器**发送至您自行配置的第三方 AI 接口（如 DeepSeek、OpenAI、Anthropic、Google Gemini 或您自定义的兼容端点）。联网搜索默认以模型自主工具调用（Tool Calling）模式开启（您可随时在底部输入栏或设置中关闭）：仅当模型判断需要外部查证或最新事实时才会发起检索，按您的配置走厂商原生联网、您自己的 Exa / Tavily Key 或 Exa 官方免 Key 托管接口 `https://mcp.exa.ai/mcp`，仅将模型提炼的搜索词直接从浏览器发送至对应搜索接口。相关接口的数据处理规则遵循对应服务商自身的隐私政策。
- **本地配置与会话缓存：** 您的 API Key（大模型与可选搜索密钥）、模型配置、自定义提示词模板、界面偏好以及按页面缓存的对话记录仅保存在本地浏览器的 `chrome.storage.local` 中。模型参数推荐仅依赖离线内置规格表与您所配置接口自身 `/models` 返回的元数据，不发送任何额外第三方请求。

## 3. 权限说明

- `sidePanel`：用于在浏览器侧边栏展示精读总结与多轮对话界面。
- `activeTab`、`scripting` 及全站内容脚本：用于提取当前网页正文、论坛评论或视频字幕，承载可选的居中悬浮窗界面，并在点击引用/时间戳时执行原文高亮或视频进度跳转。
- `storage`：通过 `chrome.storage.local` 在本地持久化保存您的模型配置、提示词、偏好设置与对话历史（并通过 `chrome.storage.session` 保存临时会话校验态）。
- `tabs`：用于监听标签页切换与页面跳转，以便在侧边栏及时同步或提示是否切换至新页面上下文。
- `favicon`：通过 Chrome 内置 `/_favicon/` 通道从本地缓存读取当前页面图标，在严格 CSP（禁止扩展页加载远程图片）下安全展示顶栏网站图标。
- 主机权限（`<all_urls>`）：用于在您阅读的网页上进行正文提取、同源图片/字幕读取与引用定位，并允许后台 Service Worker 直接请求您自行配置的任意官方或自定义 Base URL 的大模型 API。

## 4. 数据保留与删除

- 由于不存在开发者服务器，您对所有本地数据拥有完全控制权。
- 您可随时在顶栏清空当前页对话、在「设置 → 偏好 → 本地对话缓存」中一键清除全部缓存对话，或随时删除 API Key 与自定义提示词。
- 卸载本扩展后，存储在 `chrome.storage.local` 中的所有本地数据将被浏览器永久清除。

## 5. 合规声明

本扩展对 Chrome 浏览器 API 所获取信息的使用与传输严格遵守 [Chrome Web Store 用户数据政策](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq) 及其限制使用（Limited Use）条款。

## 6. 政策更新

本隐私政策如有更新，将在官方开源仓库的本文件中同步发布并更新生效日期。

## 7. 联系方式

如对本隐私政策有任何疑问，请通过 GitHub Issues 联系我们：
https://github.com/linqiu919/Zephyr/issues
