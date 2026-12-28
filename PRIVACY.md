# Privacy Policy for Cirrel

**Last Updated:** December 28, 2026

Cirrel ("the Extension") is a source-available, Bring-Your-Own-Key (BYOK) browser sidebar and Centered Floating Modal reading and video companion extension for Chrome, Microsoft Edge, and Firefox. We are committed to protecting your privacy and minimizing data access to what is strictly required for the Extension to function.

## 1. No Developer Server & Zero Tracking

- Cirrel does **not** operate any developer-owned backend server.
- Cirrel does **not** collect, log, store, sell, or share your personal information, browsing history, API keys, or conversation content with the developer or any advertising/analytics third party.
- Cirrel contains **no** third-party analytics, telemetry, crash reporting SDKs, or ad trackers.

## 2. Data Accessed and How It Is Used

All data processing occurs locally in your browser or directly between your browser and the AI API provider you explicitly configure:

- **Website & Video Content:** When you open Cirrel (Side Panel or Centered Modal) or trigger a summary/chat action — or switch tabs while the panel is open with an empty conversation and "Auto-summarize on open" enabled (can be turned off in Settings) — the Extension reads the active tab's title, URL, main article/forum text, substantive same-origin/public article images (compressed locally for multimodal models), or video captions/subtitles and optional storyboard/video frames (e.g., on Bilibili or YouTube) solely to generate summaries, display in-memory video keyframes, highlight source citations, jump to video timestamps, and answer your follow-up questions. Captured video keyframes are kept strictly in transient memory and are never persisted to `chrome.storage.local` or uploaded to any server.
- **Multi-Tab Chat (Only Tabs You Attach):** When you open the tab picker (toolbar button or `@`), the Extension reads the titles, URLs, and icons of your open tabs locally to display the list; this list is not sent anywhere. Besides the current page, page text is extracted only from tabs you explicitly attach (up to 5 pages per chat in total), and a sleeping tab you attach is reloaded in the background so it can be read. The titles, URLs, and text of attached tabs are sent to your configured AI endpoint together with your question; images are not sent in multi-tab chats. You can detach a tab at any time so its page text is no longer added to later requests; anything already in the conversation stays until you clear it.
- **Text You Select (Can Be Turned Off):** When you select text on a page with the mouse, the Extension reads the selection locally to show a small button next to it, or to quote it in the side panel if that is open on the same page. Text in form fields and editable areas is ignored. Selecting text sends nothing. Only when you click the button (or **Explain** / **Translate**) are the selected text, up to 600 characters of page text before and after it, and the page title sent to your configured AI endpoint. When you ask a question about a quoted selection, it is sent as part of that chat message. You can turn this off under **Settings → Features → Ask about selected text**.
- **Part of a Page You Choose:** When you click **Summarize** on a selection, or choose **Pick part of the page** and click an area, only the text of that part (and its images, when images are sent to your model), the page title, and the page URL are sent to your configured AI endpoint, together with your later questions about it. While you are picking, the Extension reads the page under the pointer locally to outline it; nothing is sent until you click. The chat is saved in your local history like any other.
- **Direct Transmission to Your Chosen AI, Local Gateway & Search Providers:** When you trigger a summary or send a chat message, the extracted page/video content (including compressed page images when applicable) and your prompt are sent **directly from your browser** to the AI API endpoint you configured (such as DeepSeek, OpenAI, Anthropic, Google Gemini, a local loopback gateway like Magpie on `127.0.0.1`, or a custom compatible endpoint). When local Magpie auto-discovery runs, the Extension only probes loopback (`127.0.0.1`) `/api/hello` and `/v1/models` endpoints with zero external transmission. Web search is enabled by default in tool-calling mode (and can be toggled off anytime with the 🌐 button in the prompt bar): only when the AI model decides external verification or up-to-date facts are needed does it invoke web search using your configured search provider (native provider search, your Exa/Tavily API key, or Exa's official keyless hosted MCP endpoint `https://mcp.exa.ai/mcp`), sending only the model's concise search query directly from your browser. If the first engine fails or is rate-limited under the default **Auto** strategy, or a model using native search emits a malformed search call that the Extension has to run itself, the same query may be sent to a fallback engine: Exa, Tavily (only if you added a key), or Microsoft Bing's public RSS search (`https://www.bing.com/search`, requested without cookies). How those providers handle API requests is governed by their respective privacy policies.
- **Optional Telegra.ph Public Sharing:** Only when you explicitly click **Share** on a reply and confirm publishing in the modal, the Extension sends the chosen summary or conversation directly from your browser to `https://api.telegra.ph` (`createAccount`, `createPage`, or `editPage`) to generate a public web link. Published Telegra.ph pages are publicly accessible and cannot be permanently deleted (only overwritten via `editPage`), so avoid publishing private or sensitive pages. Any auto-created or custom Telegra.ph access token stays strictly in `chrome.storage.local`.
- **Local Configuration, History Archive & Optional Migration:** Your API keys (AI, optional search, and optional Telegra.ph token), provider profiles, custom prompt templates, UI preferences, and tiered local summary/chat history (up to 200 records) are stored exclusively on your device via browser extension `storage.local`. Model capability specs use an offline built-in catalog and metadata already returned by your configured `/models` endpoint with zero extra external requests. The optional cross-browser configuration export/import feature in **Settings → General** runs 100% locally (via your clipboard or a local JSON file) and strips all API keys by default unless you explicitly opt in for personal migration.

## 3. Permissions Usage

- `sidePanel` (Chrome & Edge) / `sidebar_action` (Firefox): Displays Cirrel's reading and conversation interface alongside the current tab.
- `activeTab` & `scripting` (plus content script on `<all_urls>`): Extracts readable content/comments/subtitles from the active page and any tabs you attach to a multi-tab chat, hosts the optional Centered Floating Modal UI, shows the button and answer card for text you select and the outline while you pick part of a page, highlights cited paragraphs, and seeks video playback when you click a citation or timestamp.
- `storage`: Persists your API settings, prompt templates, preferences, and local conversation history inside `storage.local` (and short-lived session state in `storage.session`).
- `tabs`: Detects active tab switches and page navigations so the sidebar can sync or prompt you when moving to a new page, lists open tabs in the multi-tab picker, wakes sleeping tabs you attach, and switches to the source tab when you click a cross-tab citation.
- `favicon` (Chrome & Edge): Reads cached website icons locally via the browser's internal `/_favicon/` endpoint under strict CSP (`img-src 'self' data: blob:`). On Firefox (which lacks `/_favicon/`), active-page favicons are optionally converted in-memory by the background script with strict SSRF, MIME, and 64 KB size limits and are never persisted to storage.
- Host permissions (`<all_urls>`): Enables content extraction, same-origin image/subtitle reading, and citation highlighting on webpages you read, and allows the Extension's background worker to connect directly to whichever official or custom LLM API base URL you configure.

## 4. Data Retention and Deletion

- Because no data is stored on developer servers, you remain in full control of all locally stored data.
- You can clear the current conversation from the top bar, delete individual records in the History drawer, clear all saved history in **Settings → General → History & Session Cache**, or remove API keys and custom prompts at any time.
- Uninstalling the Extension permanently removes all data stored in `storage.local`.

## 5. Browser Store Policies & Limited Use

Cirrel's use and transfer of information received from browser extension APIs strictly adheres to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq) (including Limited Use requirements), Microsoft Edge Add-ons Developer Policies, and Mozilla Add-on Policies (including Firefox `data_collection_permissions` disclosures).

## 6. Changes to This Policy

If this privacy policy is updated, the revised version and updated date will be published in this file in the official repository.

## 7. Contact

If you have any questions about this privacy policy, please open an issue in the repository:
https://github.com/linqiu919/Cirrel/issues

---

# Cirrel（轻萃）隐私政策

**最后更新日期：** 2026 年 12 月 28 日

Cirrel（轻萃，以下简称「本扩展」）是一款源码可见、自带 API Key（BYOK）的浏览器侧边栏与居中悬浮窗 AI 网页与视频精读扩展，支持 Chrome、Microsoft Edge 与 Firefox。我们高度重视您的隐私，所有数据处理均坚持最小化与本地优先原则。

## 1. 无开发者服务器与零追踪

- 本扩展**不设任何开发者自有后端服务器**。
- 本扩展**不会**收集、上传、出售或向开发者及任何第三方广告/统计机构共享您的个人信息、浏览记录、API Key 或对话内容。
- 本扩展**不包含**任何第三方埋点、统计分析、遥测或广告追踪代码。

## 2. 访问的数据及用途

所有数据处理均在您的浏览器本地完成，或在您主动触发时由浏览器直接与您自行配置的 AI 接口通信：

- **网页与视频内容：** 当您打开侧边栏或居中悬浮窗、主动触发总结/提问，或在面板已打开且当前无对话、开启了「打开时自动总结」（可在设置中关闭）的情况下切换标签页时，本扩展会读取当前标签页的标题、URL、正文/论坛评论、正文核心图片（在本地压缩后供多模态模型理解）或视频字幕与可选关键帧/雪碧图（如 Bilibili、YouTube），仅用于生成结构化总结、在本地内存展示视频关键帧、原文引用高亮定位、视频时间戳跳转及多轮问答。视频关键帧仅暂存于内存缓存中，不会写入 `chrome.storage.local`，也不会上传至任何服务器。
- **多标签页联合聊天（仅限您主动挂载的标签页）：** 当您打开标签页选择面板（底部按钮或输入 `@`）时，本扩展会在本地读取已打开标签页的标题、URL 与图标用于展示列表，该列表不会发送至任何地方。除当前页外，只有您主动挂载的标签页才会被提取正文（每个对话合计最多 5 个页面）；若挂载的标签页处于休眠状态，会在后台重新加载以便读取。已挂载标签页的标题、URL 与正文文本会随您的提问一并发送至您配置的 AI 接口；多标签对话不发送图片。您可随时移出标签页，后续请求将不再附带其正文；已出现在对话中的内容会保留，直至您清空对话。
- **您选中的文字（可关闭）：** 当您用鼠标在网页上选中文字时，本扩展会在本地读取选中的内容，用于在旁边显示一个小按钮；若侧边栏已在同一网页打开，则显示为输入框上方的引用。表单输入框与可编辑区域中的文字会被忽略。仅选中文字不会发送任何内容；只有当您点击该按钮（或「解释」「翻译」）时，选中的文字、其前后各至多 600 字的网页文字以及网页标题才会发送至您配置的 AI 接口。就引用的文字提问时，该段文字会作为对话消息的一部分发送。您可在「设置 → 功能 → 选中即问」中关闭此功能。
- **您选取的网页局部：** 当您对选中的文字点击「总结」，或使用「选择网页区域」点选一块内容时，只有这部分文字（以及向模型发送图片时其中的图片）、网页标题与网址会发送至您配置的 AI 接口，之后就这部分的提问也一并发送。点选过程中，本扩展仅在本地读取指针所在的内容以显示边框，点击之前不会发送任何内容。对话与其他对话一样保存在本地历史记录中。
- **直连您配置的 AI、本地网关与搜索服务商：** 当您发起总结或对话时，提取的文本内容（及适用场景下本地压缩的正文图片）与提示词会**直接从您的浏览器**发送至您自行配置的 AI 接口（如 DeepSeek、OpenAI、Anthropic、Google Gemini、本机 `127.0.0.1` 上的 Magpie 等本地网关或您自定义的兼容端点）。本地 Magpie 自动探测仅请求本机回环地址 `127.0.0.1` 的 `/api/hello` 与 `/v1/models`，不向外部发送任何数据。联网搜索默认以模型自主工具调用（Tool Calling）模式开启（您可随时点击底部输入栏的 🌐 图标关闭）：仅当模型判断需要外部查证或最新事实时才会发起检索，按您的配置走厂商原生联网、您自己的 Exa / Tavily Key 或 Exa 官方免 Key 托管接口 `https://mcp.exa.ai/mcp`，仅将模型提炼的搜索词直接从浏览器发送至对应搜索接口。在默认的「自动」策略下，若首选引擎失败或被限流，或使用原生联网的模型输出了格式异常的搜索调用而需由本扩展代为检索时，同一搜索词可能会发送至备用引擎：Exa、Tavily（仅在您填写了 Key 时）或微软 Bing 的公开 RSS 搜索（`https://www.bing.com/search`，请求不携带 Cookie）。相关接口的数据处理规则遵循对应服务商自身的隐私政策。
- **可选的 Telegra.ph 公开分享发布：** 仅当您主动点击某条回复底部的「分享」并在确认弹窗中确认发布时，本扩展才会将您选择的总结或整段对话直接从浏览器发送至 `https://api.telegra.ph`（`createAccount` / `createPage` / `editPage`）以生成公开阅读链接。Telegra.ph 页面为公开网页且不支持彻底删除（仅可覆盖编辑），请勿发布私密或内部敏感内容；自动生成或您自行填写的 Telegra.ph Access Token 仅保存在本地 `chrome.storage.local` 中。
- **本地配置、历史归档与可选迁移：** 您的 API Key（大模型、可选搜索密钥与可选 Telegra.ph Token）、模型配置、自定义提示词模板、界面偏好以及本地冷热分层历史记录（至多 200 条）仅保存在本地浏览器的 `storage.local` 中。模型参数推荐仅依赖离线内置规格表与您所配置接口自身 `/models` 返回的元数据，不发送任何额外第三方请求。「设置 → 通用」中可选的跨浏览器配置迁移功能 100% 在本地通过剪贴板或本地 JSON 文件完成，默认剥离所有密钥，仅在您显式勾选时包含。

## 3. 权限说明

- `sidePanel`（Chrome / Edge）与 `sidebar_action`（Firefox）：用于在浏览器侧边栏展示精读总结与多轮对话界面。
- `activeTab`、`scripting` 及全站内容脚本：用于提取当前网页及您挂载到多标签对话的标签页的正文、论坛评论或视频字幕，承载可选的居中悬浮窗界面，显示选中文字旁的按钮与解答卡片以及点选网页区域时的边框，并在点击引用/时间戳时执行原文高亮或视频进度跳转。
- `storage`：通过 `storage.local` 在本地持久化保存您的模型配置、提示词、偏好设置与对话历史（并通过 `storage.session` 保存临时会话校验态）。
- `tabs`：用于监听标签页切换与页面跳转，以便在侧边栏及时同步或提示是否切换至新页面上下文；并用于在多标签选择面板中列出已打开的标签页、唤醒您挂载的休眠标签页，以及在点击跨页引用时切换到来源标签页。
- `favicon`（Chrome / Edge）：通过浏览器内置 `/_favicon/` 通道从本地缓存读取当前页面图标，在严格 CSP（禁止扩展页加载远程图片）下安全展示顶栏网站图标。Firefox 端无此端点，当前页图标由后台按严格内网拦截、MIME 与 64 KB 限制在内存转换，不写入本地存储。
- 主机权限（`<all_urls>`）：用于在您阅读的网页上进行正文提取、同源图片/字幕读取与引用定位，并允许后台脚本直接请求您自行配置的任意官方或自定义 Base URL 的大模型 API。

## 4. 数据保留与删除

- 由于不存在开发者服务器，您对所有本地数据拥有完全控制权。
- 您可随时在顶栏清空当前页对话、在历史记录抽屉单条删除、在「设置 → 通用 → 历史记录与对话缓存」中一键清除全部历史，或随时删除 API Key 与自定义提示词。
- 卸载本扩展后，存储在 `storage.local` 中的所有本地数据将被浏览器永久清除。

## 5. 合规声明

本扩展对浏览器扩展 API 所获取信息的使用与传输严格遵守 [Chrome Web Store 用户数据政策](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)（含 Limited Use 限制使用条款）、Microsoft Edge 扩展开发者政策及 Mozilla 附加组件政策（含 Firefox `data_collection_permissions` 数据声明规范）。

## 6. 政策更新

本隐私政策如有更新，将在官方开源仓库的本文件中同步发布并更新生效日期。

## 7. 联系方式

如对本隐私政策有任何疑问，请通过 GitHub Issues 联系我们：
https://github.com/linqiu919/Cirrel/issues
