<div align="center">
  <p>
    <a href="https://cirrel.app">
      <img src="./docs/assets/banner-ko.jpg" alt="Cirrel — 웹페이지를 가볍게 요약, 어디서나 자유로운 대화." width="100%" />
    </a>
  </p>
  <h1>Cirrel</h1>
  <p><strong>웹페이지를 가볍게 요약하고 자연스럽게 대화하는 AI 읽기 동반자 브라우저 확장 프로그램 (Chrome · Edge · Firefox)</strong></p>
  <p>
    Chrome · Edge · Firefox 지원 · 멀티탭 채팅 · 로컬 기록 · 크로스 브라우저 설정 마이그레이션 · 로컬 Magpie 게이트웨이 · 영상 HD 키프레임 · Telegra.ph 원클릭 공유 · 웹 검색 · 멀티모달 이미지 이해 · Intelligent UI
  </p>
  <p>
    <a href="./README.md">English</a> | <a href="./README.zh-CN.md">简体中文</a> | <a href="./README.ja.md">日本語</a> | <strong>한국어</strong>
  </p>
  <p>
    <a href="https://cirrel.app">
      <img src="https://img.shields.io/badge/%EA%B3%B5%EC%8B%9D_%EC%9B%B9%EC%82%AC%EC%9D%B4%ED%8A%B8-cirrel.app-4F46E5?style=for-the-badge&amp;labelColor=0F172A" alt="공식 웹사이트 — cirrel.app" />
    </a>
    &nbsp;
    <a href="https://chromewebstore.google.com/detail/cirrel/oekgapjommoehlclbfcflcneanapllkc">
      <img src="https://img.shields.io/badge/Chrome_Web_Store-%EC%A7%80%EA%B8%88_%EC%84%A4%EC%B9%98-4285F4?style=for-the-badge&amp;logo=googlechrome&amp;logoColor=white" alt="Chrome 웹 스토어에서 설치" />
    </a>
    &nbsp;
    <a href="https://microsoftedge.microsoft.com/addons/detail/foehblllecjnpfnciedmlocghaacdjii">
      <img src="https://img.shields.io/badge/Edge_Add--ons-%EC%A7%80%EA%B8%88_%EC%84%A4%EC%B9%98-0078D7?style=for-the-badge" alt="Microsoft Edge 추가 기능에서 설치" />
    </a>
    &nbsp;
    <a href="https://addons.mozilla.org/firefox/addon/cirrel/">
      <img src="https://img.shields.io/badge/Firefox_Add--ons-%EC%A7%80%EA%B8%88_%EC%84%A4%EC%B9%98-FF7139?style=for-the-badge&amp;logo=firefox&amp;logoColor=white" alt="Firefox 부가 기능 스토어에서 설치" />
    </a>
  </p>
</div>

---

## 스크린샷

<table>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/screenshots/ko-summary-light.png" alt="Intelligent UI 요약 및 원문 인용 배지 (라이트 모드)" width="340" /><br />
      <sub><strong>Intelligent UI 및 원문 인용 (라이트)</strong> · 지표 카드, 비교표, 클릭 가능한 <code>[n]</code> 인용 배지</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/screenshots/ko-code-dark.png" alt="다크 모드, 추가 질문 및 코드 하이라이팅" width="340" /><br />
      <sub><strong>다크 모드 및 기술 심층 분석</strong> · 추가 질문, 인터랙티브 탭, 문법 강조 코드 블록</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/screenshots/en-models-light.png" alt="멀티 프로토콜 모델 설정" width="340" /><br />
      <sub><strong>멀티 프로토콜 모델 설정</strong> · OpenAI / Anthropic / Gemini 및 1M 컨텍스트 자동 추론</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/screenshots/ko-preferences-dark.png" alt="브라우저 언어 연동, 테마 및 환경설정 (다크 모드)" width="340" /><br />
      <sub><strong>언어 및 테마 자동 연동</strong> · 브라우저 기본 언어·다크/라이트 모드 연동, 4가지 테마 및 한국어 요약 출력 지원</sub>
    </td>
  </tr>
</table>

---

## 주요 기능

- **쾌적한 나란히 읽기, 포럼 여론 요약 & 멀티모달 이미지 이해**
  - 툴바 아이콘이나 OS 맞춤형 단축키로 브라우저 기본 사이드바(**Chrome / Edge Side Panel** 또는 **Firefox Sidebar**)나 **중앙 플로팅 모달**을 즉시 호출할 수 있습니다. 최대 `500k`자의 아티클 본문(스크롤 표시 영역 및 `div` 중심 모던 레이아웃 포함)과 포럼 스레드(Discourse 스크롤 없는 전체 JSON 수집, V2EX, GitHub, Reddit, Hacker News, Stack Exchange)를 깔끔하게 추출하고, 커뮤니티 댓글 흐름과 핵심 논점을 별도로 정리합니다.
  - **멀티모달 이미지 이해**: 본문과 게시글의 핵심 이미지·스크린샷(Discourse 원본 라이트박스 및 지연 로딩 이미지 포함)을 자동 수집해 백그라운드에서 로컬 압축 후 비전 지원 모델(OpenAI/DeepSeek, Anthropic, Gemini)로 전송합니다. 이미지 중심 게시물도 원클릭 요약이 가능하며, 텍스트 전용 모델에서는 자동으로 텍스트 모드로 안전하게 폴백합니다.
  - 인라인 `[n]` 인용 배지를 클릭하면 원문 페이지의 정확한 문단으로 부드럽게 스크롤하고 은은한 펄스 하이라이트로 위치를 표시합니다.
  - **로컬 요약 및 대화 기록**: 핫/콜드 계층형 로컬 아카이브(웹페이지·영상·포럼 통합 최대 200건 보관, 검색, 유형 필터, 날짜별 그룹화, SPA 해시 라우트 분리 및 기록에서 바로 이어 대화하기 지원)와 현재 대화를 방해하지 않는 가벼운 탭 전환 안내 배너를 제공합니다.

- **선택한 텍스트로 바로 질문**
  - 페이지에서 텍스트를 선택하고 옆에 나타나는 작은 버튼을 클릭하면 그 자리에서 **설명**하거나 **번역**합니다. 앞뒤 문장을 함께 참고해 의미를 파악합니다.
  - **Ask more**를 클릭하면 선택한 부분이 인용된 상태로 Cirrel이 열려 페이지 전체를 바탕으로 계속 질문할 수 있습니다. 사이드 패널이 이미 열려 있으면 선택한 텍스트가 입력창에 바로 인용되고 페이지에는 아무것도 표시되지 않습니다.
- **페이지 일부만 요약**
  - 텍스트를 선택하고 **Summarize**를 클릭하거나, 사이드 패널의 **…** 메뉴에서 **Pick part of the page**를 선택한 뒤 문단, 표, 목록 또는 섹션 전체를 클릭하세요. ↑↓로 범위를 조절하고 `Esc`로 취소합니다.
  - 후속 질문과 인용은 해당 부분에만 적용됩니다. 부분 요약은 각각 별도의 기록으로 저장되며, 클릭 한 번으로 전체 페이지로 돌아갈 수 있습니다.
  - 기본으로 켜져 있으며 **Settings → Features**에서 끌 수 있습니다. 클릭하기 전에는 아무것도 전송되지 않습니다.

- **멀티탭 채팅**
  - 하나의 대화에서 최대 5개의 탭을 함께 놓고 질문할 수 있습니다. `@`를 입력해 탭을 검색하거나, 입력창의 탭 버튼을 클릭하거나, 페이지 전환 시 나타나는 배너에서 **Attach**를 선택하세요. 절전 상태의 탭은 현재 포커스를 빼앗지 않고 백그라운드에서 깨어납니다.
  - `[2-8]`(출처 2의 8번째 문단)과 같은 탭 간 인용 배지를 클릭하면 해당 탭으로 전환해 원문 문단을 하이라이트합니다.
  - 긴 페이지는 공유 컨텍스트 예산에 맞춰 줄여서 전송하며, 컨텍스트 사용량 팝오버에서 탭별 예상 토큰 수를 확인할 수 있습니다. 멀티탭 채팅은 텍스트만 전송하며, 기록에서 전용 필터로 모아 볼 수 있습니다.

- **웹 검색 및 팩트체크 (언제든 원클릭 토글)**
  - 기본 활성화되어 있으며, 입력창의 🌐 버튼으로 언제든 켜고 끌 수 있습니다. 검색 엔진 선택과 API Key 설정은 **Settings → Features**에서 할 수 있습니다.
  - **BYOK 무료 AI 검색**(**Exa**, **Tavily** 무료 티어 및 키 없는 **Exa MCP**·**Bing** 폴백)과 **모델 네이티브 웹 검색**(**DeepSeek** `deepseek_web_search`, **Gemini** `googleSearch`, **OpenRouter** `web`, **OpenAI Responses** `web_search`, 로컬 **Magpie**)을 모두 지원합니다. **Auto** 전략은 엔진이 실패하거나 호출 한도에 걸리면 다른 엔진으로 자동 전환하며, 마지막 라운드 빈 응답 방지 보호 로직을 내장했습니다.
  - 외부 참고 출처는 답변 하단에 접이식 **Web Sources** 필로 깔끔하게 정리되어 요약 읽기 영역을 가리지 않습니다.

- **Bilibili & YouTube 영상 자막 요약, HD 키프레임 & 타임스탬프 이동**
  - 별도 백엔드 서버 없는 순수 클라이언트 자막 추출: **Bilibili**(WBI 서명, 수동/AI 자막, 다중 파트 `?p=N` 영상) 및 **YouTube**(`watch`, `shorts`, `live`, `embed` 수동·자동 생성 자막)를 기본 지원합니다.
  - **비주얼 키프레임 요약 (LLM 지연 없음)**: 스트리밍 완료 후 핵심 요약 타임스탬프 아래에 관련 영상 프레임 2~4장을 자동 배치합니다. 스토리보드 미리보기를 즉시 표시한 뒤 백그라운드에서 720px HD 프레임으로 조용히 업그레이드(오프스크린 MP4 / 일시정지 플레이어 폴백)하며, 클릭해 해당 시점으로 이동하거나 라이트박스로 확대할 수 있고 메모리 캐시만 사용해 저장 공간을 차지하지 않습니다.
  - 본문 인용, 인라인 타임스탬프, Intelligent UI `Timeline` 챕터, 상단 확장형 자막 미리보기 모두 클릭 가능한 시크 배지(`▶ 08:12`)를 제공해 클릭 한 번으로 `<video>` 플레이어를 해당 지점으로 이동합니다.
  - 영상 전환 및 Bilibili 파트 변경 시 SPA 내비게이션을 자동 감지하며, 자막이 없거나 Bilibili 로그인이 필요한 경우에는 제목·설명 기반 요약으로 부드럽게 폴백(자동 요약 토큰 낭비 방지)하고 명확히 안내합니다.

- **Telegra.ph 원클릭 발행 및 공유**
  - 답변 하단 액션 바에서 **단일 요약** 또는 **멀티턴 대화 전체**를 `telegra.ph` 공개 페이지로 원클릭 발행할 수 있습니다. 최초 사용 시 별도 설정 없이 익명 계정이 자동 생성되며, **Settings → Features**에서 본인 `@Telegraph` 토큰과 작성자 프로필을 연결할 수도 있습니다.
  - Markdown, 표, Intelligent UI 위젯을 깔끔한 Telegraph 노드로 자동 변환하고, 영상 `[mm:ss]` 타임스탬프를 원 영상 해당 초로 바로 이동하는 링크로 바꿔 주며, 출처·웹 소스 첨부, 기존 페이지 덮어쓰기 업데이트(`editPage`), 64 KB 제한 내 안전 절단을 지원합니다.

- **Intelligent UI (선언형 비주얼 위젯)**
  - 스트리밍 Markdown 본문 속에 좁은 사이드바에 최적화된 7종의 선언형 컴포넌트를 자연스럽게 혼합 렌더링합니다: **핵심 지표 (`metrics`)**, **탭 (`tabs`)**, **필터링 비교표 (`table`)**, **타임라인 (`timeline`)**, **장단점 (`proscons`)**, **미니 차트 (`chart`)**, **인터랙티브 체크리스트 (`checklist`)**.
  - 전역 또는 메시지 단위로 Intelligent UI와 순수 Markdown 모드를 원클릭 전환할 수 있으며, 복사 시 읽기 깔끔한 일반 Markdown으로 자동 변환됩니다.

- **로컬 Magpie 게이트웨이 & 멀티 프로토콜 폭넓은 호환**
  - **무설정 로컬 Magpie 지원**: 로컬에서 실행 중인 Magpie 게이트웨이(기본 및 사용자 지정 포트)를 자동 탐지해 첫 실행 화면에서 원클릭 연결을 안내합니다. 실시간 온라인·버전 상태 표시, 창 포커스/열기 시 자동 무음 모델 목록 동기화, 키 없는 로컬 연동을 지원하며 수동 API Key 프로필과 완전히 독립적으로 작동합니다.
  - 바로 사용할 수 있는 **DeepSeek** 프리셋을 기본 탑재(OpenAI / Anthropic 듀얼 프로토콜 및 엔드포인트 자동 동기화 — API Key만 붙여 넣으면 즉시 사용)했으며, **OpenAI**(Chat Completions 및 Responses API), **Anthropic Messages API**, **Google Gemini API**, OpenRouter 및 키 없는 로컬 Ollama / vLLM 등 커스텀 OpenAI 호환 게이트웨이를 지원합니다.
  - 입력창 모델 선택 드롭다운과 설정 화면에 **퍼지 모델 검색**(다중 단어·약어·하이픈 무시 매칭 + 키보드 탐색)을 상시 제공하며, 헤더/푸터 고정 프로필 편집기, 원격 모델 목록 가져오기, 연결 테스트, 수동 **Deep Thinking** 옵트인, 명확한 HTTP 402 크레딧 안내를 포함합니다.
  - **컨텍스트 윈도우**(2026년 세대 1M+ 모델 자동 추론 또는 `128k / 200k / 512k / 1M` 수동 지정)와 **최대 출력 토큰(Max Output Tokens)**(`8k / 16k / 32k / 64k`)을 독립 설정할 수 있으며, 컨텍스트 링과 메시지 통계에 실시간 **토큰 생성 속도(`tok/s`)** 를 표시합니다.
  - 동일 프로토콜 내에서는 대화 도중에도 매끄럽게 모델을 전환할 수 있고, 다른 프로토콜로 전환할 때는 안전한 초기화 확인을 제공합니다.

- **프롬프트 템플릿 & `/slash` 워크플로우**
  - 복제 후 자유롭게 수정할 수 있는 4종의 기본 템플릿(**Default Summary**, **Quick TL;DR**, **Deep Dive**, **Tech Breakdown**)을 제공합니다.
  - 사용자 프롬프트 추가/편집/정렬/고정, `/` 퍼지 명령 팔레트, 템플릿 변수(`{{title}}`, `{{url}}`, `{{language}}`, `{{content}}`), JSON 가져오기/내보내기를 지원합니다.

- **브라우저 기본 언어·테마 연동 & 타이포그래피**
  - **브라우저 언어 자동 연동**: 실행 시 브라우저 기본 언어를 자동 감지해 확장 인터페이스 언어(`Follow Browser / 简体中文 / English`)와 초기 기본 요약 출력 언어(`简体中文`, `繁體中文`, `English`, `日本語`, `한국어`)를 자동으로 맞춥니다.
  - **브라우저 다크/라이트 모드 실시간 연동**: 시스템·브라우저 테마 자동 추종(수동 고정 가능), **Ink / Plum / Pine / Olive** 4가지 테마(기본값 Ink, **Settings → General**에서 변경), 4단계 읽기 글꼴 크기, 원클릭 복사 기능이 포함된 `rehype-highlight` 코드 하이라이팅, CJK 문장부호에 친화적인 Markdown 굵게 렌더링, 「…」 메뉴의 토큰 속도 포함 **컨텍스트 사용량 상세**을 제공합니다.

- **로컬 우선 프라이버시 & 크로스 브라우저 설정 마이그레이션**
  - 모든 API Key, 모델 프로필, 대화 기록은 브라우저의 로컬 확장 저장소(`storage.local`)에만 저장됩니다. 요청은 확장 프로그램에서 사용자가 설정한 엔드포인트로 직접 전송되며 중계 서버를 거치지 않습니다.
  - **원클릭 크로스 브라우저 설정 마이그레이션**: **Settings → General**에서 전체 설정(모델 프로필, 커스텀 프롬프트, 환경설정 — API Key 포함 여부는 명시적 선택 토글 제공)을 복사하거나 JSON으로 내보낸 뒤, 다른 브라우저(Chrome ↔ Edge ↔ Firefox)에 붙여 넣거나 가져와 몇 초 만에 이전을 완료할 수 있습니다. 프롬프트 전용 JSON 내보내기에는 API Key가 절대 포함되지 않습니다.

---

## 키보드 단축키

Cirrel은 사용 중인 운영체제에 맞춰 키캡 표기를 자동으로 조정합니다:

| 동작 | macOS | Windows / Linux |
| --- | --- | --- |
| 사이드 패널 열기 / 닫기 | `⌥ Z` | `Alt + Z` |
| 사이드 패널 열고 현재 페이지 요약 | `⌥ ⇧ Z` | `Alt + Shift + Z` |

> 다른 확장 프로그램과 단축키가 충돌하는 경우 `chrome://extensions/shortcuts`(Chrome), `edge://extensions/shortcuts`(Edge), 또는 `about:addons` 우측 상단 톱니바퀴 → **확장 기능 단축키 관리**(Firefox)에서 자유롭게 변경할 수 있습니다.

---

## 시작하기

### 확장 프로그램 스토어에서 설치 (권장)

- **Chrome**: **[Chrome 웹 스토어](https://chromewebstore.google.com/detail/cirrel/oekgapjommoehlclbfcflcneanapllkc)**에서 바로 설치하세요 (Chrome `116+` 필요).
- **Microsoft Edge**: **[Microsoft Edge 추가 기능](https://microsoftedge.microsoft.com/addons/detail/foehblllecjnpfnciedmlocghaacdjii)**에서 바로 설치하세요 (Edge `116+` 필요).
- **Firefox**: **[Firefox Add-ons](https://addons.mozilla.org/firefox/addon/cirrel/)**에서 바로 설치하세요 (Firefox `140+` 필요).

### 로컬 빌드 및 불러오기 (개발자용)

Node.js `v22+` / npm `10+` 환경이 필요합니다:

```bash
# 1. 저장소 클론
git clone https://github.com/linqiu919/Cirrel.git
cd Cirrel

# 2. 의존성 설치
npm install

# 3. Chrome / Edge / Firefox (MV3) 타깃 빌드
npm run build           # Chrome  -> .output/chrome-mv3/
npm run build:edge      # Edge    -> .output/edge-mv3/
npm run build:firefox   # Firefox -> .output/firefox-mv3/
npm run build:all       # 3종 브라우저 일괄 빌드
```

브라우저에 로컬로 불러오기:

- **Chrome / Edge**: `chrome://extensions` 또는 `edge://extensions` 접속 → **개발자 모드** 활성화 → **압축해제된 확장 프로그램을 로드합니다** 클릭 → `.output/chrome-mv3` 또는 `.output/edge-mv3` 선택.
- **Firefox (`140+`)**: `about:debugging#/runtime/this-firefox` 접속 → **임시 부가 기능 로드…** 클릭 → `.output/firefox-mv3/manifest.json` 선택.

### 최초 모델 설정

1. 브라우저 툴바의 Cirrel 아이콘을 클릭하거나 `Alt+Z` / `⌥ Z`를 누르세요. 로컬 **Magpie** 게이트웨이가 실행 중이라면 홈 화면에서 **Connect**를 클릭해 설정 없이 바로 연결할 수 있습니다.
2. 그 외에는 **Settings → Models**로 이동해 상단 **DeepSeek** 프리셋에 API Key를 붙여 넣어 바로 시작하거나, **OpenAI / Anthropic / Gemini** 편집(또는 **New**)으로 원하는 공급자를 설정하세요 (로컬 Ollama / vLLM은 Key 공란 가능).
3. **Fetch Models**를 눌러 퍼지 검색으로 모델을 선택하거나 Model ID를 직접 입력한 뒤, **Test Connection**으로 연결을 확인하고 **Save Profile**을 눌러 저장합니다.

---

## 개발 스크립트

| 명령어 | 설명 |
| --- | --- |
| `npm run dev` / `dev:edge` / `dev:firefox` | Chrome / Edge / Firefox(MV3)용 WXT 핫 리로드 개발 모드 실행 |
| `npm run typecheck` | 엄격한 TypeScript 타입 검사 실행 (`wxt prepare && tsc --noEmit`) |
| `npm run build` / `build:edge` / `build:firefox` / `build:all` | `.output/{chrome,edge,firefox}-mv3/`로 프로덕션 MV3 번들 빌드 |
| `npm run zip` / `zip:edge` / `zip:firefox` / `zip:all` | 배포용 `.zip` 패키지 생성 (Firefox는 AMO 심사용 `-sources.zip` 동시 생성) |

---

## 기술 스택

- **확장 프로그램 프레임워크**: WXT 0.20 (Manifest V3)
- **프론트엔드**: React 19 + TypeScript 5.8 + Tailwind CSS v4 + Motion (`motion/react`)
- **본문 추출 및 렌더링**: `@mozilla/readability`, `react-markdown`, `remark-gfm`, `rehype-highlight`
- **아이콘**: `lucide-react` + `@lobehub/icons-static-svg` (주요 AI 브랜드 SVG 오프라인 번들)

---

## 커뮤니티 및 링크

<table>
  <tr>
    <td align="center">
      <a href="https://linux.do/" target="_blank" rel="noopener noreferrer">
        <img src="./docs/assets/linux-do.svg" alt="LINUX DO" width="44" height="44" /><br />
        <strong>LINUX DO</strong>
      </a><br />
      <sub>Where possible begins · 테크 &amp; AI 커뮤니티</sub>
    </td>
  </tr>
</table>

---

## Star History

[![Star History Chart](https://api.star-history.com/image?repos=linqiu919/cirrel&type=date&legend=top-left)](https://www.star-history.com/?repos=linqiu919%2Fcirrel&type=date&legend=top-left)

---

## 후원하기

Cirrel이 일상적인 웹 읽기와 리서치에 도움이 되었다면 Star ⭐ 를 눌러 주시거나 WeChat으로 커피 한 잔 후원해 주세요!

<table>
  <tr>
    <td align="center">
      <img src="./docs/assets/wechat-reward.jpg" alt="WeChat 후원 QR 코드" width="220" /><br />
      <sub><strong>WeChat 후원</strong></sub>
    </td>
  </tr>
</table>

---

## 라이선스

Copyright © 2026 **linqiu919**.

이 프로젝트는 **[PolyForm Strict License 1.0.0](./LICENSE)** (`PolyForm-Strict-1.0.0`, 소스 공개 · 비상업적 용도 한정) 라이선스를 따릅니다:

- **허용**: 개인 학습, 연구, 실험, 취미 활동 및 비영리 단체의 비상업적 사용.
- **금지**: 저작자의 명시적 서면 허가 없는 상업적 이용, 수정·파생 저작물 제작 및 재배포(재패키징 또는 확장 프로그램 스토어 재업로드 포함).
