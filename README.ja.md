<div align="center">
  <p>
    <a href="https://cirrel.app">
      <img src="./docs/assets/banner-ja.jpg" alt="Cirrel — ウェブを軽やかに要約、いつでも自在に対話。" width="100%" />
    </a>
  </p>
  <h1>Cirrel</h1>
  <p><strong>ウェブページを軽やかに精読し、自在に対話できる AI ブラウザ拡張機能（Chrome · Edge · Firefox 対応）</strong></p>
  <p>
    Chrome · Edge · Firefox 対応 · マルチタブチャット · ローカル履歴 · クロスブラウザ設定移行 · ローカル Magpie ゲートウェイ · 動画 HD キーフレーム · Telegra.ph ワンクリック公開 · Web 検索 · マルチモーダル画像理解 · Intelligent UI
  </p>
  <p>
    <a href="./README.md">English</a> | <a href="./README.zh-CN.md">简体中文</a> | <strong>日本語</strong> | <a href="./README.ko.md">한국어</a>
  </p>
  <p>
    <a href="https://cirrel.app">
      <img src="https://img.shields.io/badge/%E5%85%AC%E5%BC%8F%E3%82%B5%E3%82%A4%E3%83%88-cirrel.app-4F46E5?style=for-the-badge&amp;labelColor=0F172A" alt="公式サイト — cirrel.app" />
    </a>
    &nbsp;
    <a href="https://chromewebstore.google.com/detail/cirrel/oekgapjommoehlclbfcflcneanapllkc">
      <img src="https://img.shields.io/badge/Chrome_Web_Store-%E4%BB%8A%E3%81%99%E3%81%90%E3%82%A4%E3%83%B3%E3%82%B9%E3%83%88%E3%83%BC%E3%83%AB-4285F4?style=for-the-badge&amp;logo=googlechrome&amp;logoColor=white" alt="Chrome ウェブストアからインストール" />
    </a>
    &nbsp;
    <a href="https://microsoftedge.microsoft.com/addons/detail/foehblllecjnpfnciedmlocghaacdjii">
      <img src="https://img.shields.io/badge/Edge_Add--ons-%E4%BB%8A%E3%81%99%E3%81%90%E3%82%A4%E3%83%B3%E3%82%B9%E3%83%88%E3%83%BC%E3%83%AB-0078D7?style=for-the-badge" alt="Microsoft Edge アドオンからインストール" />
    </a>
    &nbsp;
    <a href="https://addons.mozilla.org/firefox/addon/cirrel/">
      <img src="https://img.shields.io/badge/Firefox_Add--ons-%E4%BB%8A%E3%81%99%E3%81%90%E3%82%A4%E3%83%B3%E3%82%B9%E3%83%88%E3%83%BC%E3%83%AB-FF7139?style=for-the-badge&amp;logo=firefox&amp;logoColor=white" alt="Firefox Add-ons からインストール" />
    </a>
  </p>
</div>

---

## スクリーンショット

<table>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/screenshots/ja-summary-light.png" alt="Intelligent UI 要約と原文引用バッジ（ライトモード）" width="340" /><br />
      <sub><strong>Intelligent UI と原文引用（ライト）</strong> · 指標カード、比較表、クリック可能な <code>[n]</code> 引用バッジ</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/screenshots/ja-code-dark.png" alt="ダークモード、追加質問とコードハイライト" width="340" /><br />
      <sub><strong>ダークモードと技術解説</strong> · 追加質問、タブ切替、シンタックスハイライト付きコード</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/screenshots/en-models-light.png" alt="マルチプロトコルモデル設定" width="340" /><br />
      <sub><strong>マルチプロトコルモデル設定</strong> · OpenAI / Anthropic / Gemini と 1M コンテキスト自動推定</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/screenshots/ja-preferences-dark.png" alt="ブラウザ言語連動・テーマ・設定（ダークモード）" width="340" /><br />
      <sub><strong>言語・テーマ連動設定</strong> · ブラウザの既定言語や明暗モードに自動連動、4 つのテーマと日本語要約出力に対応</sub>
    </td>
  </tr>
</table>

---

## 主な特徴

- **快適な並走リーディング・フォーラム議論要約・マルチモーダル画像理解**
  - ツールバーアイコンや OS に合わせたショートカットで、ブラウザ標準のサイドパネル（**Chrome / Edge Side Panel**、**Firefox Sidebar**）または**中央フローティングモーダル**を瞬時に呼び出し。最大 `500k` 文字の記事本文（スクロール表示領域や `div` 中心のモダンなレイアウトにも対応）やフォーラムスレッド（Discourse のスクロール不要な全件 JSON 取得、V2EX、GitHub、Reddit、Hacker News、Stack Exchange）をノイズ除去して抽出し、コミュニティの意見・論調も的確に整理します。
  - **マルチモーダル画像理解**：記事や投稿内の主要な図版・スクリーンショット（Discourse の高解像度画像や遅延読み込み画像を含む）を自動収集し、バックグラウンドでローカル圧縮して Vision 対応モデル（OpenAI / DeepSeek、Anthropic、Gemini）へ送信。画像中心の投稿もワンクリックで要約でき、テキスト専用モデルでは自動でテキストのみにフォールバックします。
  - インライン `[n]` 引用バッジをクリックすると、元ページの該当段落へスムーズにスクロールし、繊細なパルスハイライトで位置を示します。
  - **ローカル要約・会話履歴**：ホット／コールド階層型ローカルアーカイブ（ウェブページ・動画・スレッド横断で最大 200 件保存、キーワード検索、種別フィルター、日付グループ化、SPA ハッシュルート分離、履歴からの継続チャットに対応）。タブを切り替えても控えめな通知バーで知らせるため、進行中の会話を妨げません。

- **選択テキストにすぐ質問**
  - ページ上のテキストを選択し、横に表示される小さなボタンをクリックすると、その場で**解説**または**翻訳**できます。前後の文章も踏まえて意味を判断します。
  - **Ask more** をクリックすると、選択箇所を引用した状態で Cirrel が開き、ページ全体をもとに質問を続けられます。サイドパネルを開いているときは、選択したテキストがそのまま入力欄に引用され、ページ上には何も表示されません。
- **ページの一部だけを要約**
  - テキストを選択して **Summarize** をクリックするか、サイドパネルの **…** メニューから **Pick part of the page** を選び、段落・表・リスト・セクション全体をクリックします。↑↓ で範囲を調整、`Esc` でキャンセルできます。
  - 追加の質問と引用はその部分だけが対象です。部分ごとの要約は個別の履歴として保存され、ワンクリックでページ全体に戻れます。
  - デフォルトで有効です。**Settings → Features** でオフにできます。クリックするまで何も送信されません。

- **マルチタブチャット**
  - 1 つの会話で最大 5 つのタブをまとめて質問できます。`@` を入力してタブを検索するか、入力欄のタブボタンをクリック、またはページ切替時の通知バーで **Attach** を選択します。スリープ中のタブは、フォーカスを奪わずにバックグラウンドで復帰します。
  - `[2-8]`（ソース 2 の第 8 段落）のようなタブ横断の引用バッジをクリックすると、該当タブに切り替わり、元の段落をハイライトします。
  - 長いページは共有のコンテキスト予算に合わせて短縮され、コンテキスト使用量のポップオーバーでタブごとの推定トークン数を確認できます。マルチタブチャットはテキストのみを送信し、履歴では専用フィルターで絞り込めます。

- **Web 検索とファクトチェック（いつでもワンクリック切替）**
  - デフォルトで有効化されており、入力欄の 🌐 アイコンでいつでもオン／オフできます。検索エンジンの選択と API Key の設定は **Settings → Features** で行います。
  - **BYOK 無料 AI 検索**（**Exa**・**Tavily** の無料枠、およびキー不要の **Exa MCP** と **Bing** フォールバック）と、**モデル標準の Web 検索**（**DeepSeek** `deepseek_web_search`、**Gemini** `googleSearch`、**OpenRouter** `web`、**OpenAI Responses** `web_search`、ローカル **Magpie**）の双方に対応。**Auto** 戦略では、エンジンの失敗時やレート制限時に別のエンジンへ自動で切り替わります。最終ラウンドの空応答防止ガードも備えています。
  - 外部参照元は回答下部に折りたたみ可能な **Web Sources** ピルとしてすっきり収納され、要約の閲覧スペースを圧迫しません。

- **Bilibili & YouTube 動画字幕要約・HD キーフレーム・タイムスタンプ頭出し**
  - バックエンドサーバー不要の純クライアント側字幕抽出：**Bilibili**（WBI 署名対応、手動・AI 字幕、複数パート `?p=N` 動画）と **YouTube**（`watch` / `shorts` / `live` / `embed` の手動・自動生成字幕）にネイティブ対応します。
  - **ビジュアルキーフレーム要約（LLM 遅延ゼロ）**：ストリーミング完了後、要約ポイントのタイムスタンプに合わせて 2〜4 枚の動画フレームを自動挿入。ストーリーボード画像で即時表示したのち、バックグラウンドで 720px HD フレームへサイレント昇格（オフスクリーン MP4 / 一時停止プレイヤーフォールバック）します。クリックで動画ジャンプやライトボックス拡大が可能で、メモリ内キャッシュのみのためストレージ容量を消費しません。
  - 本文引用、インラインタイムスタンプ、Intelligent UI の `Timeline` チャプター、上部の展開式字幕プレビューにクリック可能なシークピル（`▶ 08:12`）を配置し、ワンクリックで `<video>` プレイヤーを該当箇所へジャンプ再生できます。
  - 動画切替や Bilibili パート変更時の SPA 遷移を自動検知。字幕が存在しない場合や Bilibili 未ログイン時はタイトル・概要ベースへ穏やかにフォールバック（自動要約によるトークン浪費を防止）し、分かりやすく案内します。

- **Telegra.ph ワンクリック公開・共有**
  - 回答下部の共有アクションから、**単一の要約**または**マルチターン会話全体**を `telegra.ph` にワンクリックで公開可能。初回は設定不要で匿名アカウントを自動生成でき、**Settings → Features** で独自の `@Telegraph` トークンや著者プロフィールを紐付けることもできます。
  - Markdown、表、Intelligent UI ウィジェットを美しい Telegraph ページへ自動変換し、動画の `[mm:ss]` タイムスタンプは元動画の該当秒数への直リンクへ自動変換。出典・Web ソースの付与、既存ページの上書き更新（`editPage`）、64 KB 上限内の安全なトリミングにも対応しています。

- **Intelligent UI（宣言的ビジュアルウィジェット）**
  - ストリーミング Markdown の中に、幅の狭いサイドパネル向けに最適化された 7 種の宣言的コンポーネントを自動混在表示：**指標カード (`metrics`)**、**タブ切替 (`tabs`)**、**絞り込み対応比較表 (`table`)**、**タイムライン (`timeline`)**、**メリット・デメリット (`proscons`)**、**ミニチャート (`chart`)**、**インタラクティブチェックリスト (`checklist`)**。
  - グローバルまたはメッセージ単位で Intelligent UI とプレーン Markdown をワンクリック切替でき、コピー時は読みやすい純 Markdown へ自動変換されます。

- **ローカル Magpie ゲートウェイ & マルチプロトコル完全互換**
  - **設定不要のローカル Magpie 対応**：ローカルで稼働する Magpie ゲートウェイ（標準ポート・カスタムポート）を自動検出し、初回起動時にワンクリック接続ガイドを表示。オンライン／バージョン状態表示、フォーカス・メニュー展開時のサイレントモデル一覧同期、キー不要のローカル利用に対応し、手動 API Key 設定とは完全に独立して動作します。
  - すぐに使える **DeepSeek** プリセットを先頭に内蔵（OpenAI / Anthropic デュアルプロトコル対応・エンドポイント自動切替、API Key を貼るだけで利用可能）。さらに **OpenAI**（Chat Completions & Responses API）、**Anthropic Messages API**、**Google Gemini API**、OpenRouter やキー不要のローカル Ollama / vLLM などのカスタム互換ゲートウェイにも対応しています。
  - 入力欄のモデル切替ドロップダウンと設定画面に**あいまい検索ボックス**（複数語・略語・ハイフン無視マッチ＋キーボード操作対応）を常設。ヘッダー／フッター固定のプロファイル編集画面、リモートモデル一覧取得、接続テスト、手動 **Deep Thinking** オプトイン、分かりやすい HTTP 402 残高不足ヒントを備えています。
  - **コンテキストウィンドウ**（2026 年世代の 1M+ モデル自動推定、または `128k / 200k / 512k / 1M` 手動指定）と **最大出力トークン（Max Output Tokens）**（`8k / 16k / 32k / 64k`）を独立設定可能。コンテキスト使用率リングと各メッセージ統計にリアルタイムの **トークン生成速度（`tok/s`）** を表示します。
  - 同一プロトコル内なら会話途中でもシームレスにモデルを切り替えられ、異プロトコルへの切替時には安全なリセット確認を提供します。

- **プロンプトテンプレートと `/slash` ワークフロー**
  - 4 種の内蔵テンプレート（**Default Summary**、**Quick TL;DR**、**Deep Dive**、**Tech Breakdown**）を収録し、複製して自由にカスタマイズ可能。
  - カスタムプロンプトの作成・編集・並び替え・ピン留め、`/` あいまいコマンドパレット、テンプレート変数（`{{title}}`、`{{url}}`、`{{language}}`、`{{content}}`）、JSON インポート／エクスポートに対応しています。

- **ブラウザ連動のローカライズ・テーマ・タイポグラフィ**
  - **ブラウザ言語に自動連動**：起動時にブラウザの既定言語を自動検出し、拡張 UI 言語（`Follow Browser / 简体中文 / English`）および初回デフォルト要約出力言語（`简体中文`、`繁體中文`、`English`、`日本語`、`한국어`）を自動で最適化します。
  - **ダーク／ライトモード自動連動**：システムやブラウザの配色にリアルタイム同期（手動固定も可能）。**Ink / Plum / Pine / Olive** の 4 種類のテーマ（既定は Ink、**Settings → General** で切替）、4 段階の閲覧フォントサイズ、`rehype-highlight` によるワンクリックコピー付きコードブロック、CJK 句読点に配慮した Markdown 太字描画、ターン区切りカプセル、「…」メニュー内のトークン速度付き**コンテキスト使用量の内訳**を搭載しています。

- **ローカルファーストのプライバシー設計 & クロスブラウザ設定移行**
  - すべての API Key、モデルプロファイル、会話履歴はブラウザ内のローカル拡張ストレージ（`storage.local`）のみに保存されます。リクエストは拡張機能から設定先エンドポイントへ直接送信され、中継サーバーは一切介しません。
  - **ワンクリック・クロスブラウザ設定移行**：**Settings → General** から設定一式（モデルプロファイル、カスタムプロンプト、各種環境設定。API Key の同梱は明示的なオプトインチェック式）をワンクリックでコピーまたは JSON エクスポートし、別ブラウザ（Chrome ↔ Edge ↔ Firefox）へ数秒で貼り付け・インポートできます。プロンプト単体 JSON エクスポートには API Key を一切含みません。

---

## キーボードショートカット

Cirrel はご利用の OS に合わせてキー表記を自動調整します：

| 操作 | macOS | Windows / Linux |
| --- | --- | --- |
| サイドパネルを開く / 閉じる | `⌥ Z` | `Alt + Z` |
| サイドパネルを開いて現在のページを要約 | `⌥ ⇧ Z` | `Alt + Shift + Z` |

> 他の拡張機能とショートカットが競合する場合は、`chrome://extensions/shortcuts`（Chrome）、`edge://extensions/shortcuts`（Edge）、または `about:addons` 右上の歯車アイコン →「拡張機能のショートカットを管理」（Firefox）から自由に変更できます。

---

## はじめかた

### 拡張機能ストアからインストール（推奨）

- **Chrome**：**[Chrome ウェブストア](https://chromewebstore.google.com/detail/cirrel/oekgapjommoehlclbfcflcneanapllkc)** からワンクリックでインストール（Chrome `116+` が必要）。
- **Microsoft Edge**：**[Microsoft Edge アドオン](https://microsoftedge.microsoft.com/addons/detail/foehblllecjnpfnciedmlocghaacdjii)** からワンクリックでインストール（Edge `116+` が必要）。
- **Firefox**：**[Firefox Add-ons](https://addons.mozilla.org/firefox/addon/cirrel/)** からワンクリックでインストール（Firefox `140+` が必要）。

### ローカルでビルドして読み込む（開発者向け）

Node.js `v22+` / npm `10+` が必要です：

```bash
# 1. リポジトリをクローン
git clone https://github.com/linqiu919/Cirrel.git
cd Cirrel

# 2. 依存パッケージをインストール
npm install

# 3. Chrome / Edge / Firefox (MV3) 向けにビルド
npm run build           # Chrome  -> .output/chrome-mv3/
npm run build:edge      # Edge    -> .output/edge-mv3/
npm run build:firefox   # Firefox -> .output/firefox-mv3/
npm run build:all       # 3 ブラウザ一括ビルド
```

各ブラウザへの読み込み手順：

- **Chrome / Edge**：`chrome://extensions` または `edge://extensions` を開く →「デベロッパー モード」を有効化 →「パッケージ化されていない拡張機能を読み込む」をクリック → `.output/chrome-mv3` または `.output/edge-mv3` を選択。
- **Firefox（`140+`）**：`about:debugging#/runtime/this-firefox` を開く →「一時的なアドオンを読み込む…」をクリック → `.output/firefox-mv3/manifest.json` を選択。

### 初回モデル設定

1. ブラウザのツールバーにある Cirrel アイコンをクリック（または `Alt+Z` / `⌥ Z`）。ローカルで **Magpie** ゲートウェイが起動している場合は、ホーム画面の **Connect** をクリックするだけで設定不要ですぐに使えます。
2. それ以外の場合は **Settings → Models** を開き、先頭の **DeepSeek** プリセットに API Key を貼り付けて保存するか、**OpenAI / Anthropic / Gemini** の編集（または **New**）から任意のプロバイダーを設定します（ローカル Ollama / vLLM は API Key 空欄で可）。
3. **Fetch Models** をクリックしてあいまい検索でモデルを選択（または Model ID を手入力）し、**Test Connection** で疎通を確認して **Save Profile** をクリックします。

---

## 開発スクリプト

| コマンド | 説明 |
| --- | --- |
| `npm run dev` / `dev:edge` / `dev:firefox` | Chrome / Edge / Firefox（MV3）向け WXT ホットリロード開発サーバーを起動 |
| `npm run typecheck` | 厳格な TypeScript 型チェックを実行（`wxt prepare && tsc --noEmit`） |
| `npm run build` / `build:edge` / `build:firefox` / `build:all` | 3 ブラウザ向け本番 MV3 バンドルを `.output/{chrome,edge,firefox}-mv3/` へ出力 |
| `npm run zip` / `zip:edge` / `zip:firefox` / `zip:all` | 配布用 `.zip` パッケージを作成（Firefox は AMO 審査用 `-sources.zip` も同時生成） |

---

## 技術スタック

- **拡張機能フレームワーク**：WXT 0.20（Manifest V3）
- **フロントエンド**：React 19 + TypeScript 5.8 + Tailwind CSS v4 + Motion (`motion/react`)
- **本文抽出・レンダリング**：`@mozilla/readability`、`react-markdown`、`remark-gfm`、`rehype-highlight`
- **アイコン**：`lucide-react` + `@lobehub/icons-static-svg`（主要 AI ブランド SVG をオフライン同梱）

---

## コミュニティ・リンク

<table>
  <tr>
    <td align="center">
      <a href="https://linux.do/" target="_blank" rel="noopener noreferrer">
        <img src="./docs/assets/linux-do.svg" alt="LINUX DO" width="44" height="44" /><br />
        <strong>LINUX DO</strong>
      </a><br />
      <sub>Where possible begins · テック &amp; AI コミュニティ</sub>
    </td>
  </tr>
</table>

---

## Star History

[![Star History Chart](https://api.star-history.com/image?repos=linqiu919/cirrel&type=date&legend=top-left)](https://www.star-history.com/?repos=linqiu919%2Fcirrel&type=date&legend=top-left)

---

## サポート・応援

Cirrel が日々のリーディングや情報収集に役立ったら、ぜひ Star ⭐ や WeChat でのコーヒー 1 杯分の応援をお願いします！

<table>
  <tr>
    <td align="center">
      <img src="./docs/assets/wechat-reward.jpg" alt="WeChat 応援 QR コード" width="220" /><br />
      <sub><strong>WeChat で応援する</strong></sub>
    </td>
  </tr>
</table>

---

## ライセンス

Copyright © 2026 **linqiu919**.

本プロジェクトは **[PolyForm Strict License 1.0.0](./LICENSE)**（`PolyForm-Strict-1.0.0`、ソース公開・非商用限定）のもとでライセンスされています：

- **許可**：個人の学習・研究・検証・趣味での利用、および非営利組織での利用。
- **禁止**：作者の書面による明示的な許可がない商用利用、改変・派生物の作成、および再配布（リパッケージや拡張機能ストアへの再アップロードを含む）。
