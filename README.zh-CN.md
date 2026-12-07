<div align="center">
  <img src="./public/icon/128.png" alt="Zephyr" width="76" height="76" />
  <h1>Zephyr</h1>
  <p><strong>轻萃 · 优雅的 AI 网页精读与随行对话 Chrome 扩展</strong></p>
  <p>
    联网搜索与事实核查 · 多模态图文理解 · B 站 / YouTube 视频字幕跳播 · 论坛评论风向 · OpenAI / Anthropic / Gemini · Intelligent UI
  </p>
  <p>
    <a href="./README.md">English</a> | <strong>简体中文</strong>
  </p>
  <p>
    <a href="https://chromewebstore.google.com/detail/zephyr/oekgapjommoehlclbfcflcneanapllkc">
      <img src="https://img.shields.io/badge/Chrome_Web_Store-%E7%AB%8B%E5%8D%B3%E5%AE%89%E8%A3%85-4285F4?style=for-the-badge&amp;logo=googlechrome&amp;logoColor=white" alt="从 Chrome 网上应用店安装" />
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
      <img src="./docs/screenshots/zh-code-dark.png" alt="暗黑模式、多段分隔与代码高亮" width="340" /><br />
      <sub><strong>深色模式与技术拆解</strong> · 居中胶囊分隔条、标签卡与语法高亮代码块</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/screenshots/zh-models-light.png" alt="多协议模型配置" width="340" /><br />
      <sub><strong>多协议模型配置</strong> · OpenAI / Anthropic / Gemini 与上下文窗口自动推断</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/screenshots/zh-preferences-dark.png" alt="语言跟随与偏好设置（深色模式）" width="340" /><br />
      <sub><strong>语言与主题跟随</strong> · 自动跟随浏览器默认语言、明暗模式与阅读字号预览</sub>
    </td>
  </tr>
</table>

---

## 核心特性

- **轻萃精读、论坛评论风向与多模态图文理解**
  - 通过工具栏图标或快捷键即时唤起 Chrome Side Panel，自动提取去噪文章正文（最高支持 `500k` 字，兼容滚动淡入区块、表格与现代 `div` 排版）及论坛讨论帖（支持 Discourse 免滚动 JSON 全帖拉取、V2EX、GitHub、Reddit、HN 等），单独提炼「评论区观点与风向」。
  - **多模态图片理解**：自动采集正文与帖子核心截图/配图（支持 Discourse 原图与懒加载图片），在后台无 CORS 压缩转 Base64 发送给支持视觉的模型（OpenAI/DeepSeek、Anthropic、Gemini），纯图帖也可一键总结；遇纯文本模型自动降级纯文本。
  - 摘要与回答支持靛蓝色可点击 `[n]` 原文段落角标，点击后自动在原网页平滑滚动并脉冲高亮对应段落。
  - 按标签页与 URL 缓存近期会话，切换网页时以轻量提示条告知而不打断当前阅读与对话。

- **联网搜索与真伪核查（随时一键开关）**
  - 默认开启，可在输入栏底部点击 🌐 图标或前往「设置 → 偏好」自由开关与切换策略。
  - 双引擎支持：**BYOK 免费 AI 搜索**（**Exa** 每月 $10 免费免卡、**Tavily** 每月 1,000 次免费免卡，仅追问时触发以节省额度）与 **模型原生联网**（**DeepSeek**、**Gemini**、**OpenRouter**），不支持时自动 400 无感降级。
  - 联网参考来源默认单行折叠收纳，点击展开可直达外部网页出处，不遮挡总结正文阅读视野。

- **B 站 & YouTube 视频字幕总结与时间戳跳播**
  - 纯客户端字幕提取，无需任何后端服务器：原生支持 **Bilibili**（WBI 签名、人工/AI 字幕与多分 P `?p=N` 视频）及 **YouTube**（`watch` / `shorts` / `live` / `embed` 人工与自动字幕）。
  - 正文引用、行内时间戳、Intelligent UI `Timeline` 章节卡片与顶栏字幕预览均配备蓝色高亮的**可点击时间胶囊（`▶ 08:12`）**，点击即可直接跳转到视频对应画面并继续播放。
  - 自动监听 B 站分 P 与 YouTube SPA 切视频变化；遇到无字幕或 B 站未登录等情况时平滑降级为标题与简介（避免自动总结浪费额度），并给出清晰提示。

- **Intelligent UI 智能视图**
  - 在流式 Markdown 中按需混排 7 类窄屏声明式交互组件：**核心指标卡 (`metrics`)**、**分视角标签卡 (`tabs`)**、**可筛选对比表 (`table`)**、**时间线 (`timeline`)**、**正反观点卡 (`proscons`)**、**轻量图表 (`chart`)**、**交互行动清单 (`checklist`)**。
  - 支持全局/单会话一键切换智能视图或纯文本模式；复制时自动降级为干净可读的纯 Markdown。

- **多协议与新模型深度兼容**
  - 首位内置开箱即用的 **DeepSeek** 预设（支持 OpenAI / Anthropic 双协议及对应 Base URL 自动切换，仅填 API Key 即可使用），并原生支持 **OpenAI**、**Anthropic Messages API**、**Google Gemini API** 及 OpenRouter、Ollama / vLLM 等自定义兼容接口。
  - 内置一键拉取远程模型列表、关键词检索、连通性测试、深度思考（Thinking）按需手动开启（兼容 OpenRouter 统一 `reasoning` 控制与强制思考模型自动降级）及清晰的 HTTP 402 余额提示。
  - 独立配置 **上下文窗口（Context Window）**（默认按模型自动推断，覆盖 2026 新一代 1M 级窗口，支持 `128k / 200k / 512k / 1M` 快捷档位与手动覆盖）与 **单次最大输出（Max Output Tokens）**（`8k / 16k / 32k / 64k`，默认 `16k`）。
  - 支持对话中同协议无缝切换模型，并在跨协议切换时提供「从头开始并切换」安全入口。

- **提示词与 `/slash` 工作流**
  - 内置 4 套高频模板：**默认总结**、**精简速览**、**深度拆解**、**技术拆解**（支持只读克隆微调）。
  - 支持自定义提示词的新增、编辑、排序、置顶、`/` 斜杠模糊检索、动态变量（`{{title}}`、`{{url}}`、`{{language}}`、`{{content}}`）以及 JSON 导入导出。

- **浏览器原生语言与明暗跟随**
  - **自动跟随浏览器默认语言**：启动时自动识别 Chrome 默认语言，同步切换扩展界面语言（支持在「设置 → 偏好」手动锁定 `跟随浏览器 / 简体中文 / English`）与首次默认输出语言（`简体中文` / `繁體中文` / `English` / `日本語` / `한국어`）。
  - **实时跟随浏览器/系统明暗模式**：支持浅/深色自适应与手动切换，并提供 4 档阅读字号调节、代码语法高亮（`rehype-highlight`）一键复制、多段总结居中胶囊分隔条与底部 **上下文占比圆环**。

- **本地优先与隐私安全**
  - 所有 API Key、模型配置与会话历史仅保存在本机浏览器的 `chrome.storage.local`，直接由扩展请求目标接口，无第三方中转。
  - 导出的提示词 JSON 文件不包含任何密钥信息。

---

## 快捷键

Zephyr 会按操作系统自动适配显示键帽，默认快捷键如下：

| 功能 | macOS | Windows / Linux |
| --- | --- | --- |
| 打开 / 关闭侧边栏 | `⌥ Z` | `Alt + Z` |
| 打开侧边栏并立即总结当前页 | `⌥ ⇧ Z` | `Alt + Shift + Z` |

> 如与其它扩展快捷键冲突，可在 `chrome://extensions/shortcuts` 中自由修改，设置页会实时同步最新绑定状态。

---

## 快速开始

### 从 Chrome 网上应用店安装（推荐）

直接前往 **[Chrome 网上应用店](https://chromewebstore.google.com/detail/zephyr/oekgapjommoehlclbfcflcneanapllkc)** 一键安装（需要 Chrome `116+` 以支持 Side Panel API）。

### 本地源码构建（开发者选项）

需准备 Node.js `v22+` / npm `10+` 与 Chrome `116+`：

```bash
# 1. 克隆仓库
git clone https://github.com/linqiu919/Zephyr.git
cd Zephyr

# 2. 安装依赖
npm install

# 3. 生产构建
npm run build
```

构建完成后，在 Chrome 中加载扩展：

1. 地址栏打开 `chrome://extensions`
2. 开启右上角「**开发者模式**」
3. 点击「**加载已解压的扩展程序**」，选择项目下的 `.output/chrome-mv3` 目录即可。

### 首次配置模型

1. 点击工具栏中的 Zephyr 图标（或按 `Alt+Z` / `⌥ Z`）打开侧边栏，进入右上角 **设置 → 模型与协议**。
2. 展开首位 **DeepSeek** 预设，直接填入 API Key 保存即可开始使用；或展开 **OpenAI / Anthropic / Gemini**（也可点击「新建配置」）配置其他渠道（本地 Ollama 等接口可留空 Key）。
3. 点击「**获取模型**」拉取并选择模型（或手动填写 Model ID），点击「**测试连通性**」确认可用后保存。

---

## 开发脚本

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 启动 WXT 开发模式（热重载） |
| `npm run typecheck` | 运行 `wxt prepare && tsc --noEmit` 严格类型检查 |
| `npm run build` | 构建 Chrome MV3 生产产物至 `.output/chrome-mv3/` |
| `npm run zip` | 打包可分发 `.zip` 安装包 |

---

## 技术栈

- **扩展框架**：WXT 0.20（Manifest V3）
- **前端界面**：React 19 + TypeScript 5.8 + Tailwind CSS v4 + Motion (`motion/react`)
- **正文与渲染**：`@mozilla/readability`、`react-markdown`、`remark-gfm`、`rehype-highlight`
- **图标体系**：`lucide-react` + `@lobehub/icons-static-svg`（离线打包主流 AI 品牌标准图标）

---

## 项目结构

```text
Zephyr/
├── wxt.config.ts                      # WXT 配置、MV3 权限、多语言清单与快捷键声明
├── public/
│   ├── _locales/{en,zh_CN}/           # Chrome 原生多语言清单包
│   └── icon/                          # 16 / 32 / 48 / 128 多尺寸扩展图标
├── entrypoints/
│   ├── background.ts                  # Service Worker：Side Panel、Port 流式代理、YouTube 字幕提取与跳播转发
│   ├── content.ts                     # Content Script：Readability / B 站字幕提取、原文高亮与 <video> 进度跳转
│   └── sidepanel/
│       ├── index.html                 # 侧边栏入口（内置浅/深色防闪白配置）
│       ├── style.css                  # 视觉令牌、浅/深色自适应、视频跳转胶囊、Markdown 与代码高亮样式
│       └── App.tsx                    # 侧边栏主应用、SPA 切页监听、语言提供器与会话/流式状态管理
└── src/
    ├── types/index.ts                 # 核心领域类型定义（含视频元信息与带时间戳段落）
    ├── lib/
    │   ├── i18n.ts                    # 浏览器默认语言检测、界面国际化与内置模板本地化
    │   ├── defaults.ts                # 协议元信息、DeepSeek / 主流厂商预设、内置提示词与配置校验
    │   ├── contextUsage.ts            # 上下文窗口推断与中英文 Token 占用计算
    │   ├── iui.ts                     # Intelligent UI 规范提示词、容错解析与纯文本降级
    │   ├── prompts.ts                 # 提示词变量插值、文章/视频 System Prompt 组装与 JSON 导入导出
    │   ├── shortcuts.ts               # 跨平台快捷键识别与 chrome.commands 实时读取
    │   ├── storage.ts                 # chrome.storage.local 持久化与 LRU 会话缓存
    │   ├── motion.ts                  # Functional Motion 弹簧与抽屉/浮层动效配置
    │   ├── extractors/                # B 站（WBI）与 YouTube（InnerTube）视频字幕提取器
    │   └── llm/                       # OpenAI / Anthropic / Gemini 统一 SSE 流式适配
    └── components/
        ├── ContextCard.tsx            # 顶栏网页上下文卡片、正文预览与切页提示条
        ├── StreamingMessage.tsx       # 流式 Markdown + 代码高亮 + Intelligent UI 混排渲染
        ├── PromptBar.tsx              # 复合输入栏、/ 指令面板、模型切换器与上下文占比环
        ├── SettingsDrawer.tsx         # 设置抽屉（模型配置、提示词管理、语言与外观偏好）
        ├── FineTunePopover.tsx        # 当前会话临时参数微调浮层
        ├── ThinkingTrace.tsx          # 可折叠思考链与步骤轨迹面板
        ├── ModelIcon.tsx              # 官方 AI 品牌矢量图标（深浅色自适应）
        ├── PromptIcon.tsx             # 提示词模板专属语义图标
        └── iui/IntelligentUIBlock.tsx # 7 类声明式智能视图原语组件
```
