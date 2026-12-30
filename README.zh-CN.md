<div align="center">
  <p>
    <a href="https://cirrel.app">
      <img src="./docs/assets/banner-zh.jpg" alt="Cirrel 轻萃 — 轻萃万象网页，优雅随行对话。" width="100%" />
    </a>
  </p>
  <h1>Cirrel</h1>
  <p><strong>轻萃 · 优雅的 AI 网页精读与随行对话浏览器扩展（支持 Chrome · Edge · Firefox）</strong></p>
  <p>
    Chrome · Edge · Firefox 三端支持 · 多标签页联合聊天 · 本地历史记录 · 跨浏览器配置迁移 · 本地 Magpie 网关 · 视频高清关键帧 · Telegra.ph 一键分享 · 联网搜索 · 多模态图文理解 · Intelligent UI
  </p>
  <p>
    <a href="./README.md">English</a> | <strong>简体中文</strong> | <a href="./README.ja.md">日本語</a> | <a href="./README.ko.md">한국어</a>
  </p>
  <p>
    <a href="https://cirrel.app">
      <img src="https://img.shields.io/badge/%E5%AE%98%E6%96%B9%E7%BD%91%E7%AB%99-cirrel.app-4F46E5?style=for-the-badge&amp;labelColor=0F172A" alt="官方网站 — cirrel.app" />
    </a>
    &nbsp;
    <a href="https://chromewebstore.google.com/detail/cirrel/oekgapjommoehlclbfcflcneanapllkc">
      <img src="https://img.shields.io/badge/Chrome_Web_Store-%E7%AB%8B%E5%8D%B3%E5%AE%89%E8%A3%85-4285F4?style=for-the-badge&amp;logo=googlechrome&amp;logoColor=white" alt="从 Chrome 网上应用店安装" />
    </a>
    &nbsp;
    <a href="https://microsoftedge.microsoft.com/addons/detail/foehblllecjnpfnciedmlocghaacdjii">
      <img src="https://img.shields.io/badge/Edge_Add--ons-%E7%AB%8B%E5%8D%B3%E5%AE%89%E8%A3%85-0078D7?style=for-the-badge" alt="从 Microsoft Edge 加载项商店安装" />
    </a>
    &nbsp;
    <a href="https://addons.mozilla.org/firefox/addon/cirrel/">
      <img src="https://img.shields.io/badge/Firefox_Add--ons-%E7%AB%8B%E5%8D%B3%E5%AE%89%E8%A3%85-FF7139?style=for-the-badge&amp;logo=firefox&amp;logoColor=white" alt="从 Firefox 附加组件商店安装" />
    </a>
  </p>
</div>

---

## 界面预览

<table>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/screenshots/zh-summary-light.png" alt="智能视图总结与原文角标（浅色模式）" width="340" /><br />
      <sub><strong>智能视图与原文角标（浅色）</strong> · 指标卡、对比表与可点击 <code>[n]</code> 原文定位</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/screenshots/zh-code-dark.png" alt="深色模式、追问与代码高亮" width="340" /><br />
      <sub><strong>深色模式与技术拆解</strong> · 连续追问、标签卡与语法高亮代码块</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/screenshots/zh-models-light.png" alt="多协议模型配置" width="340" /><br />
      <sub><strong>多协议模型配置</strong> · OpenAI / Anthropic / Gemini 与上下文窗口自动推断</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/screenshots/zh-preferences-dark.png" alt="语言跟随与偏好设置（深色模式）" width="340" /><br />
      <sub><strong>语言与主题跟随</strong> · 自动跟随浏览器默认语言、明暗模式，四套主题色可选</sub>
    </td>
  </tr>
</table>

---

## 核心特性

- **轻萃精读、论坛评论风向与多模态图文理解**
  - 通过工具栏图标或快捷键即时唤起原生侧边栏（**Chrome / Edge Side Panel** 或 **Firefox Sidebar**）及可选的**居中悬浮窗**，自动提取去噪文章正文（最高支持 `500k` 字，兼容滚动淡入区块、表格与现代 `div` 排版）及论坛讨论帖（支持 Discourse 免滚动 JSON 全帖拉取、V2EX、GitHub、Reddit、HN 等），单独提炼「评论区观点与风向」。
  - **多模态图片理解**：自动采集正文与帖子核心截图/配图（支持 Discourse 原图与懒加载图片），在后台无 CORS 压缩转 Base64 发送给支持视觉的模型（OpenAI/DeepSeek、Anthropic、Gemini），纯图帖也可一键总结；遇纯文本模型自动降级纯文本。
  - 摘要与回答支持可点击的 `[n]` 原文段落角标，点击后自动在原网页平滑滚动并脉冲高亮对应段落。
  - **历史总结与对话记录**：本地冷热分层归档（至多保存 200 条网页/视频/讨论帖历史，支持搜索、类型筛选、时间分组、SPA 哈希子页独立识别与直接续聊），切换标签页时以轻量提示条告知而不打断当前对话。

- **选中即问**
  - 在网页上选中文字，点击旁边的小圆点即可就地**解释**或**翻译**，并结合前后文判断含义。
  - 点击「追问」会打开 Cirrel 并引用这段文字，继续结合整篇文章提问；侧边栏已打开时，选中的文字直接出现在输入框上方，网页上不弹出任何内容。
- **只总结网页的一部分**
  - 选中文字后点击「总结」，或在侧边栏「…」菜单里点「选择网页区域」，再点选一段、一个表格、一个列表或一整节；↑↓ 调整范围，`Esc` 退出。
  - 追问和引用角标只针对这部分内容。每次局部总结单独存为一条历史记录，点一下即可回到整个网页。
  - 默认开启，可在「设置 → 功能」中关闭；点击之前不会发送任何内容。

- **多标签页联合聊天**
  - 一次对话可同时针对最多 5 个标签页提问：输入 `@` 搜索标签页、点击输入栏的多标签按钮，或在切换页面时点「加入对话」。休眠标签会在后台自动唤醒，不抢占当前焦点。
  - 跨页引用角标形如 `[2-8]`（来源 2 第 8 段），点击即可切换到对应标签页并高亮原文段落。
  - 长页面按共享的上下文预算截取，并在上下文浮层中列出每个标签页的 Token 估算。多标签对话仅发送文本，并可在历史记录中单独筛选。

- **联网搜索与真伪核查（随时一键开关）**
  - 默认开启，点击输入栏底部的 🌐 图标即可开关；搜索引擎策略与 Key 在「设置 → 功能」中配置。
  - 双引擎支持：**BYOK 免费 AI 搜索**（**Exa** / **Tavily**，以及免 Key 的 Exa 托管检索与 Bing 兜底）及 **模型原生联网**（**DeepSeek**、**Gemini**、**OpenRouter**、**OpenAI Responses**、本地 **Magpie**）。「自动」策略会在引擎失败或限流时切换备用引擎，并内置多轮搜索终轮防空响应兜底。
  - 联网参考来源默认单行折叠收纳，点击展开可直达外部网页出处，不遮挡总结正文阅读视野。

- **B 站 & YouTube 视频字幕总结、高清关键帧与时间戳跳播**
  - 纯客户端字幕提取，无需任何后端服务器：原生支持 **Bilibili**（WBI 签名、人工/AI 字幕与多分 P `?p=N` 视频）及 **YouTube**（`watch` / `shorts` / `live` / `embed` 人工与自动字幕）。
  - **图文并茂关键帧（零模型输出延迟）**：流式结束后按要点时间戳自动穿插 2~4 张视频关键帧——雪碧图秒出占位并默认静默升级 720px 高清帧（离屏 MP4 / 暂停态兜底），点击直接跳播或灯箱放大，仅内存缓存不占存储配额。
  - 正文引用、行内时间戳、Intelligent UI `Timeline` 章节卡片与顶栏字幕预览均配备**可点击时间胶囊（`▶ 08:12`）**，点击即可直接跳转到视频对应画面并继续播放。
  - 自动监听 B 站分 P 与 YouTube SPA 切视频变化；遇到无字幕或 B 站未登录等情况时平滑降级为标题与简介（避免自动总结浪费额度），并给出清晰提示。

- **Telegra.ph 一键发布分享**
  - 每条总结底栏提供「分享」入口，支持发布**单条总结**或**整段追问对话**至 `telegra.ph` 生成公开阅读页；首次使用免配置自动生成匿名 Token，也可在「设置 → 功能」自定义署名、主页链接或绑定个人 `@Telegraph` 账号。
  - 自动将 Markdown、表格与 Intelligent UI 转换为干净排版，视频 `[mm:ss]` 时间戳自动转为直达原视频秒数的外链，支持覆盖更新原页（`editPage`）与 64 KB 字节上限安全截断。

- **Intelligent UI 智能视图**
  - 在流式 Markdown 中按需混排 7 类窄屏声明式交互组件：**核心指标卡 (`metrics`)**、**分视角标签卡 (`tabs`)**、**可筛选对比表 (`table`)**、**时间线 (`timeline`)**、**正反观点卡 (`proscons`)**、**轻量图表 (`chart`)**、**交互行动清单 (`checklist`)**。
  - 支持全局/单会话一键切换智能视图或纯文本模式；复制时自动降级为干净可读的纯 Markdown。

- **本地 Magpie 网关与多协议深度兼容**
  - **本地 Magpie 免配置一键连接**：自动探测本机默认与自定义端口的 Magpie LLM 网关，初次安装首页一键引导接入，支持在线版本状态显示、窗口聚焦/打开菜单自动静默同步新供应商与新模型，完全不影响现有手动 API Key 模式。
  - 首位内置开箱即用的 **DeepSeek** 预设（支持 OpenAI / Anthropic 双协议及对应 Base URL 自动切换，仅填 API Key 即可使用），并原生支持 **OpenAI**（Chat Completions 与 Responses API）、**Anthropic Messages API**、**Google Gemini API** 及 OpenRouter、Ollama / vLLM 等自定义兼容接口。
  - 总结页底栏模型下拉列表与设置页均常驻**模糊搜索框**（支持空格多词、忽略连字符与缩写匹配及键盘快捷选择），并配有四分区分组设置抽屉（`模型 / 提示词 / 功能 / 通用`）与固定顶栏/底栏的模型编辑视图。
  - 独立配置 **上下文窗口（Context Window）**（覆盖 2026 新一代 1M 级窗口）与 **单次最大输出（Max Output Tokens）**，并在底部上下文占比圆环与单条回答统计中实时展示 **Token 生成速度（`tok/s`）**。
  - 支持对话中同协议无缝切换模型，并在跨协议切换时提供「从头开始并切换」安全入口。

- **提示词与 `/slash` 工作流**
  - 内置 4 套高频模板：**默认总结**、**精简速览**、**深度拆解**、**技术拆解**（支持只读克隆微调）。
  - 支持自定义提示词的新增、编辑、排序、置顶、`/` 斜杠模糊检索、动态变量（`{{title}}`、`{{url}}`、`{{language}}`、`{{content}}`）以及 JSON 导入导出。

- **浏览器原生语言与明暗跟随**
  - **自动跟随浏览器默认语言**：启动时自动识别 Chrome 默认语言，同步切换扩展界面语言（支持在「设置 → 通用」手动锁定 `跟随浏览器 / 简体中文 / English`）与首次默认输出语言（`简体中文` / `繁體中文` / `English` / `日本語` / `한국어`）。
  - **实时跟随浏览器/系统明暗模式**：支持浅/深色自适应与手动切换，内置**纯墨 / 桑葚紫红 / 松绿 / 茶青**四套主题（默认纯墨，在「设置 → 通用」切换），并提供 4 档阅读字号调节、代码语法高亮（`rehype-highlight`）一键复制、中文标点紧邻粗体 Markdown 修复、多段总结居中胶囊分隔条与顶栏「…」菜单中的 **上下文用量明细（含 Token 生成速度）**。

- **本地优先、隐私安全与跨浏览器一键迁移**
  - 所有 API Key、模型配置与会话历史仅保存在本机浏览器的本地扩展存储（`storage.local`），直接由扩展请求目标接口，无第三方中转。
  - **跨浏览器配置迁移**：可在「设置 → 通用」一键复制配置串或导出 JSON（支持显式勾选是否包含 API 密钥），在 Chrome / Edge / Firefox 之间 3 秒完成渠道、自定义提示词与偏好迁移；单独导出的提示词 JSON 不包含任何密钥。

---

## 快捷键

Cirrel 会按操作系统自动适配显示键帽，默认快捷键如下：

| 功能 | macOS | Windows / Linux |
| --- | --- | --- |
| 打开 / 关闭侧边栏 | `⌥ Z` | `Alt + Z` |
| 打开侧边栏并立即总结当前页 | `⌥ ⇧ Z` | `Alt + Shift + Z` |

> 如与其它扩展快捷键冲突，可在 `chrome://extensions/shortcuts`（Chrome）、`edge://extensions/shortcuts`（Edge）或 `about:addons` 右上角齿轮 →「管理扩展快捷键」（Firefox）中自由修改。

---

## 快速开始

### 从应用商店安装（推荐）

- **Chrome**：直接前往 **[Chrome 网上应用店](https://chromewebstore.google.com/detail/cirrel/oekgapjommoehlclbfcflcneanapllkc)** 一键安装（需 Chrome `116+`）。
- **Microsoft Edge**：直接前往 **[Microsoft Edge 加载项商店](https://microsoftedge.microsoft.com/addons/detail/foehblllecjnpfnciedmlocghaacdjii)** 一键安装（需 Edge `116+`）。
- **Firefox**：直接前往 **[Firefox 附加组件商店](https://addons.mozilla.org/firefox/addon/cirrel/)** 一键安装（需 Firefox `140+`）。

### 本地源码构建（开发者选项）

需准备 Node.js `v22+` / npm `10+`：

```bash
# 1. 克隆仓库
git clone https://github.com/linqiu919/Cirrel.git
cd Cirrel

# 2. 安装依赖
npm install

# 3. 按目标浏览器构建（MV3）
npm run build           # Chrome  -> .output/chrome-mv3/
npm run build:edge      # Edge    -> .output/edge-mv3/
npm run build:firefox   # Firefox -> .output/firefox-mv3/
npm run build:all       # 一次性构建三端
```

构建完成后在对应浏览器加载：

- **Chrome / Edge**：访问 `chrome://extensions` 或 `edge://extensions` → 开启「开发者模式」→ 点击「加载已解压的扩展程序」→ 选择 `.output/chrome-mv3` 或 `.output/edge-mv3`。
- **Firefox（`140+`）**：访问 `about:debugging#/runtime/this-firefox` → 点击「临时载入附加组件…」→ 选中 `.output/firefox-mv3/manifest.json`。

### 首次配置模型

1. 点击工具栏中的 Cirrel 图标（或按 `Alt+Z` / `⌥ Z`）打开侧边栏。如果本机已运行 **Magpie** 网关，可直接点击首页提示「一键连接」免配置启用。
2. 或从右上角「…」菜单进入 **设置 → 模型**，点击首位 **DeepSeek** 预设，填入 API Key 保存即可开始使用；也可配置 **OpenAI / Anthropic / Gemini** 或点击「新建」接入其他渠道（本地 Ollama 等接口可留空 Key）。
3. 点击「**获取模型**」模糊搜索并选择模型（或手动填写 Model ID），点击「**测试连通性**」确认可用后保存。

---

## 开发脚本

| 命令 | 说明 |
| --- | --- |
| `npm run dev` / `dev:edge` / `dev:firefox` | 启动 Chrome / Edge / Firefox（MV3）WXT 开发热重载模式 |
| `npm run typecheck` | 运行 `wxt prepare && tsc --noEmit` 严格类型检查 |
| `npm run build` / `build:edge` / `build:firefox` / `build:all` | 构建三端 MV3 生产产物至 `.output/{chrome,edge,firefox}-mv3/` |
| `npm run zip` / `zip:edge` / `zip:firefox` / `zip:all` | 打包三端 `.zip` 安装包（Firefox 同步生成 AMO 审阅用 `-sources.zip`） |

---

## 技术栈

- **扩展框架**：WXT 0.20（Manifest V3）
- **前端界面**：React 19 + TypeScript 5.8 + Tailwind CSS v4 + Motion (`motion/react`)
- **正文与渲染**：`@mozilla/readability`、`react-markdown`、`remark-gfm`、`rehype-highlight`
- **图标体系**：`lucide-react` + `@lobehub/icons-static-svg`（离线打包主流 AI 品牌标准图标）

---

## 友情链接

<table>
  <tr>
    <td align="center">
      <a href="https://linux.do/" target="_blank" rel="noopener noreferrer">
        <img src="./docs/assets/linux-do.svg" alt="LINUX DO" width="44" height="44" /><br />
        <strong>LINUX DO</strong>
      </a><br />
      <sub>新的理想型社区</sub>
    </td>
  </tr>
</table>

---

## Star History

[![Star History Chart](https://api.star-history.com/image?repos=linqiu919/cirrel&type=date&legend=top-left)](https://www.star-history.com/?repos=linqiu919%2Fcirrel&type=date&legend=top-left)

---

## 支持与赞赏

如果 Cirrel 帮到了你的日常阅读与效率提升，欢迎点个 Star ⭐ 或请作者喝杯咖啡，感谢支持！

<table>
  <tr>
    <td align="center">
      <img src="./docs/assets/wechat-reward.jpg" alt="微信赞赏码" width="220" /><br />
      <sub><strong>微信赞赏</strong></sub>
    </td>
  </tr>
</table>

---

## 授权协议

Copyright © 2026 **linqiu919**。

本项目采用 **[PolyForm Strict License 1.0.0](./LICENSE)**（`PolyForm-Strict-1.0.0`，源码可见 · 仅限非商业使用）授权：

- **允许**：个人学习、研究、测试、兴趣使用以及非营利/教育等非商业用途。
- **禁止**：未经作者书面授权，禁止任何形式的商业用途、修改衍生作品及二次分发（包括改名重新打包上架应用商店等行为）。
