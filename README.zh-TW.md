# engChatRoom

*[English](README.md)*

類 **SpotVirtual** 的 3D 英語口說練習虛擬咖啡廳。使用者操控 avatar 在 3D 咖啡廳走動，
走進「對話區」或靠近他人就自動開啟語音／視訊，模擬真實的語言交換練習。

- **前端** `web/` — Vite + React + TypeScript + Babylon.js 8
- **realtime 伺服器** `realtime/` — Go（`coder/websocket`），權威 transform 廣播
- **媒體** — LiveKit Cloud（Phase 1 起）
- 完整設計與進度見 [`docs/PLAN.md`](docs/PLAN.md)（活文件）。

目前進度：**Phase 0、Phase 1 已完成；Phase 2（產品化＋語言交換活動模式＋初階 AI）進行中**
——詳見下方 Roadmap 與 `docs/PLAN.md`。

---

## 需求

| 工具 | 版本 |
|---|---|
| Node.js | ≥ 20（開發用 22） |
| pnpm | 9.12.3（`corepack enable` 即可） |
| Go | ≥ 1.21 |

## 首次設定

```bash
pnpm install
```

Go 依賴在第一次 `go run` / `go test` 時自動下載。

## 本機啟動

開兩個終端機：

```bash
# 終端 1 — realtime 伺服器（預設 :8787）
cd realtime
go run ./cmd/server
```

```bash
# 終端 2 — 前端 dev server（預設 :5173，被佔用會自動換埠）
pnpm dev
```

瀏覽器開 `http://localhost:5173`。**開兩個分頁**即可看到彼此的 avatar。

### 環境變數

| 變數 | 預設 | 說明 |
|---|---|---|
| `ADDR` | `:8787` | realtime 伺服器監聽位址 |
| `TICK_RATE` | `15` | 每秒 snapshot 廣播次數 |
| `VITE_REALTIME_URL` | `ws://localhost:8787/ws` | 前端連線的 WebSocket 位址（放 `web/.env.local`） |

### LiveKit（語音／視訊，Phase 1）

1. 到 [cloud.livekit.io](https://cloud.livekit.io) 建立專案，拿 Websocket URL + API Key + API Secret。
2. `cp realtime/.env.example realtime/.env`，填入這三個值（`.env` 已 gitignore，不會進版控）。
3. 啟動 realtime 伺服器時如果印出 `LiveKit token endpoint enabled at /token` 代表接上了；
   沒設環境變數也能正常跑，只是 `/token` 會停用（訊息裡會說明）。

### 語言交換活動模式（主持人）

咖啡廳的核心玩法：主持人開一場活動，分成 N 輪，每輪有計時和一個話題，**每輪結束會提示坐黑椅的人
可以換到下一桌**（最後一桌環繞回第 1 桌；桌數以目前場景實際配置為準，不是寫死的）認識新夥伴——
但**只是提示，不會強制移動**，換不換、什麼時候換由參加者自己決定（自己點椅子走過去）；白椅的人
不受影響。

1. `realtime/.env` 加一行 `HOST_KEY=隨便取一個只有你知道的字串`（沒設就沒人能當主持人），重啟 server。
2. 瀏覽器右下角 **🎓 主持** → 填入同一個金鑰 → 設定輪數、每輪幾分鐘、話題（每行一個，留空用內建話題；
   話題比輪數少會循環使用）→ **▶ 開始活動**。金鑰只存在你自己瀏覽器的 localStorage。
   話題欄位每一行支援三種寫法：
   - 打一句跟內建話題**完全一樣**的英文句子（大小寫不分）→ 自動帶出內建的文章＋4 個追問問題。
   - 打任何其他文字 → 當成自訂標題，沒有文章／問題。
   - 用半形 `|` 自己組一整行 → `標題 | 文章 | 連結(可省略) | 問題 | 問題…`（最多留 5 個問題），
     完全自訂內容；其中一段打 `http://` 或 `https://` 開頭的網址會被當成可嵌入的連結（例如
     YouTube 影片），不算進問題裡——點開燈箱會用 iframe 嵌入，但大部分非 YouTube 網站基於安全性
     設定會拒絕被嵌入，不保證一定顯示得出來。
3. 活動中畫面上方會顯示「第 N / M 輪 · 倒數 · 話題」；每輪換輪時，坐黑椅的人會看到「可以移到桌 N」的
   通知（自行決定要不要移動）。主持人可以 **⏭ 下一輪 / ＋1、＋5 分鐘 / ⏹ 結束活動**，還可以在
   **大看板顯示** 選一個 TOPIC 讓它呈現在北牆的大螢幕上（見下方第 5 點），點「清空」取消。
4. 中途才進來的人也會看到目前進度（倒數以 server 時間為準，不受各人電腦時鐘影響）。
5. 除了畫面上方的 HUD，咖啡廳還有幾塊實體看板：西牆（窄邊）上四塊——**黑板 1/2/3** 是主持人設定的
   前三個話題縮圖（不隨輪次變動），**黑板 4** 是純計時器（沒有活動時顯示 `00:00`）；北牆中央有一座
   **大螢幕**，主持人可以把黑板 1/2/3 其中一個的內容放上去，當作全場目前討論主題的焦點。如果那個
   話題有附嵌入連結（YouTube 影片或可嵌入的網頁），大螢幕上會直接播放/顯示；大部分非 YouTube 網站
   會拒絕被嵌入，那種情況只能點「🔍 內容」看文字。四塊小板＋大螢幕**都能點擊**彈出放大燈箱。

沒有帳號系統前，「主持人」就是「知道 `HOST_KEY` 的人」；同一條連線猜錯 5 次金鑰會被擋，重新整理才能再試。

### 狀態 / Emote / 舉手

畫面下方中間的小工具列，不需要 LiveKit、不需要任何設定：

- **狀態下拉選單**：🟢 有空聊天 / 📅 開會中 / 🍔 用餐中 / 🎯 專注中——別人會在你頭上看到對應圖示
  （「有空聊天」是預設值，不特別顯示，避免大家頭上都掛著圖示很吵）。
- **👋👏❤️😂 emote**：點一下，你的 avatar 頭上會冒出對應表情、往上飄、淡出（約 2 秒），大家都看得到。
- **✋ 舉手**：切換式，會一直顯示在頭上直到你自己按掉。

目前的 avatar 還是佔位膠囊沒有骨架，所以狀態/emote 都是畫在頭上的一個小圖示，不是真的動作動畫。

### AI 對話夥伴（開發中）

先坐到座位上（桌椅或沙發；站著時按鈕是灰的），再按底部工具列的 **🤖 呼叫 AI 夥伴**，會有一位隨機身分的 AI
坐到你對面（對面有人就坐 4 公尺內最近的空位），
頭上有名牌。所有人都看得到它坐在那裡，但對話是私人的：右側的聊天面板和它頭上的對話泡泡只有你看得到。
按 **👋 結束對話** 它就會離開，你斷線時它也會一起離開。另外它也會**自己離開**：

- **互相道別**：你說 bye / I have to go…（或比較委婉的「我該回去工作了」），它道別後約 5 秒離開。
- **你走開太久**：你站起來或坐到別桌，**90 秒**都沒跟它說話，它就把位子讓出來（在遠處用面板跟它聊天不算走開）。
- 全場 AI 夥伴最多佔一半座位（24 位），滿了會請你晚點再呼叫。

它自己離開時，畫面上方會跳通知說明原因。

預設它只會原樣重複你說的話（echo，不需要任何模型或 API key）。要讓它真的跟你聊天，可以接**免費的本機模型
Ollama**（在你自己電腦上跑、不用 key、資料不外流）：

1. 到 <https://ollama.com/download> 安裝 Ollama，裝好後它會在背景執行（`http://localhost:11434`）。
2. 下載模型：`ollama pull llama3.2:1b`（約 1.3 GB；沒有獨立顯卡的電腦建議用 1B 等級的小模型，
   有顯卡可試 `llama3.2:3b` 或 `gemma3:4b`）。
3. 在 `realtime/.env` 設 `AI_BRAIN=ollama`（模型名稱用 `OLLAMA_MODEL` 改），**重新啟動 Go server**。
   啟動訊息會印出 `AI partner brain: ollama llama3.2:1b ...`。

它回話時面板會顯示「正在想…」，期間要等它講完才能再送下一句。只用 CPU 跑的話一句可能要幾秒到十幾秒，
第一句最慢（要先把模型載入記憶體）。

也可以改用 **Gemini API 免費額度**（雲端、比本機小模型聰明也快，但有每分鐘/每天的次數上限，而且免費版的
對話內容可能被 Google 拿去改進產品——開發測試可以，不要拿來放真實用戶的對話）：

1. 到 <https://aistudio.google.com/apikey> 用 Google 帳號建立 API key（不用綁信用卡）。
2. 在 `realtime/.env` 設 `AI_BRAIN=gemini`、`GEMINI_API_KEY=你的key`（模型用 `GEMINI_MODEL` 改，預設
   `gemini-3.5-flash-lite`），**重新啟動 Go server**。
3. 額度用完時面板會顯示「the AI model is busy (free quota) — wait a minute…」，等一下再送就好。

隨時可以把 `AI_BRAIN` 改回 `ollama` 或 `echo`（改完要重啟 server）。

**自動備援**：再加一行 `AI_FALLBACK=ollama`，平常用 Gemini，Gemini 出問題（額度用完、網路斷、key 錯、
超過 30 秒沒回）就自動改用本機 Ollama 回話；額度用完後的 60 秒內會直接用 Ollama，不再一直去試 Gemini。
server log 會印出 `ai fallback: ...` 讓你知道換手了。

### 點角色看資訊 / 私訊

點任何人的角色（第三人稱視角下），右側會打開**人物視窗**；點過的每個人都在同一個視窗裡，**下方用分頁切換**
（分頁上的 × 可以關掉那個人）：

- **真人**：名字、狀態（有空聊天／開會中…）、有沒有舉手、坐在哪裡，下面直接就是跟他的**私訊**——只有你們
  兩個看得到。送出的訊息會先顯示「傳送中…」，server 確認收到才變成正常；5 秒沒確認會標成「⚠ 沒送出」。
- **AI 夥伴**：它的名字、國家和興趣，以及是誰呼叫的。如果是你自己的 AI，可以從這裡打開對話；別人的 AI 的
  對話你看不到。

有人私訊你時，視窗會自動打開到他的分頁（不會搶走你正在打字的輸入框）；視窗收起來後，底部工具列的
**👥 人物** 按鈕可以再打開，上面會顯示未讀數。私訊**不會存檔**：重新整理或斷線重連後就沒了，對方離開後
他的分頁只能看、不能再傳。

### 沙發 / 廣播區

- 西牆（看板牆）那邊有幾張三人沙發，點擊坐下跟桌椅一樣（再點一次站起）；沒有特別的分組機制——
  語音本來就是依 avatar 距離調音量，坐在同一張沙發上自然就在全音量範圍內，等於可以一起聊天。
- 西牆開放區有一塊紫色地板區塊是**廣播區**（長方形）：站進去之後，你的聲音會**無視距離、無視
  別人開的耳機模式**，讓房間裡所有人都聽到（適合主持人宣布事情用）；離開區塊就恢復正常的距離
  音量。站在裡面時畫面上方會顯示「📢 正在廣播給全場」提示。
- 桌椅/沙發/廣播區的確切位置、數量還在持續調整中，細節以 `web/src/engine/environment.ts`
  目前的常數為準。

### 聊天記錄持久化（Postgres，選用）

沒設定也完全能跑，聊天照樣即時互通，只是重啟後歷史會消失、新加入的人看不到之前的對話。

1. `docker compose -f infra/docker-compose.yml up -d`
2. `realtime/.env` 加一行：
   ```
   DATABASE_URL=postgres://engchatroom:engchatroom@localhost:5432/engchatroom?sslmode=disable
   ```
3. 啟動 realtime 伺服器時印出 `chat persistence enabled (Postgres)` 代表接上了；資料表
   由伺服器自己在啟動時建立（`Store.Migrate`），不用額外跑 migration。

## 操作

WASD／方向鍵移動 · 點地板走過去（會自動繞開桌子，navmesh 尋路）· 點椅子坐下（再點一次站起）·
拖曳旋轉鏡頭 · 滾輪縮放 · `V` 切換第一／第三人稱。

HUD 右上角（LiveKit 連上後才能點，耳機模式除外）：
- 🎤 麥克風開關
- 📷 鏡頭開關 — 開啟後對方會在你的 avatar 上方看到一塊視訊畫面（billboard，永遠面向鏡頭）
- 🖥️ 螢幕分享 — 跳瀏覽器的分享畫面選擇視窗；一樣顯示在你的 avatar 上方（跟鏡頭共用同一塊
  billboard，同時開兩個的話畫面優先顯示螢幕分享）；用瀏覽器原生的「停止共用」列結束也會同步
  更新按鈕狀態
- 🎧 耳機模式 — 開啟後不管距離都聽不到任何人（不需要 LiveKit 已連線就能切）
- ⚙️ 裝置 — 選麥克風／鏡頭來源（裝置名稱要先允許過一次權限才看得到，瀏覽器隱私限制）

語音走 LiveKit：進房自動連線（不會自動開麥/開鏡頭，避免一進頁面就跳權限請求），同房間所有人的
聲音會依 avatar 距離調整音量（3m 內全音量、10m 外靜音，耳機模式時無視距離全部靜音）。
沒設 `realtime/.env` 時 HUD 會顯示「語音未設定」，其餘功能不受影響。

---

## 開發指令

### web（在 repo 根目錄）

```bash
pnpm dev          # dev server
pnpm build        # tsc -b + vite build
pnpm typecheck    # tsc -b --noEmit
pnpm lint         # eslint
pnpm --filter web test   # vitest run
```

### realtime

```bash
cd realtime
go run ./cmd/server
go test ./...     # internal/store 的 Postgres 測試沒設 DATABASE_URL_TEST 會自動跳過
go vet ./...
gofmt -l .        # 應無輸出
```

---

## 專案結構

```
engChatRoom/
  web/
    src/engine/   # Babylon 場景、攝影機、角色控制、插值、render-on-demand、視訊 billboard
    src/media/    # livekit-client 封裝：連線、麥克風/鏡頭/螢幕分享、proximity 音量
    src/net/      # WebSocket client + LiveKit token fetch + 對齊 protocol 的型別
    src/ui/       # React overlay（HUD、聊天、裝置選單）
  realtime/
    cmd/server/           # main：路由 + tick loop 啟動
    internal/game/        # room manager、client、tick、配色、聊天廣播+持久化
    internal/event/       # 語言交換活動的輪次狀態機（純函式式，時間由呼叫者傳入，好測試）
    internal/livekit/     # LiveKit join token 簽發（POST /token）
    internal/store/       # Postgres：聊天記錄持久化
    internal/protocol/    # wire 訊息定義（與 web/src/net/types.ts 同步）
  infra/docker-compose.yml  # 本機 Postgres
  docs/PLAN.md    # 技術分析與分階段 Roadmap（活文件）
```

## Roadmap（摘要）

- **Phase 0** — 3D 骨架：能走、能看到別人 ← 已完成
- **Phase 1** — Proximity 媒體（LiveKit）+ 坐下 + 房間文字聊天 ← 已完成
- **Phase 2** — 產品化 + 語言交換活動模式 + 初階 AI（AI Host / 規則 NPC / 召喚夥伴） ← 進行中
- **Phase 3** — 擴增（interest management、多實例）+ 進階 AI（語音）+ 打磨

細節見 [`docs/PLAN.md`](docs/PLAN.md)。
