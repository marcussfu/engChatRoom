# 打造類 SpotVirtual 虛擬空間 —— 技術分析與實作計畫（3D 版）

> **這是一份「活文件」（living document）。** 每完成一個里程碑或方向調整，
> 就回來更新對應段落與 §三 Roadmap 的勾選狀態，讓這份計畫始終反映目前實際進度與決策。
>
> **進度紀錄**
> - 2026-09-09：完成初版計畫（3D / Babylon.js、Go realtime、LiveKit Cloud、CI/CD、AI Host + 召喚夥伴 + 規則 NPC）。
> - 2026-09-09：**Phase 0 開工，骨架大致完成（待瀏覽器實測）**。詳見下方「Phase 0 現況」。
> - 2026-09-10：initial commit（`03c192f`，35 檔）、`.gitattributes`（LF 正規化）、
>   根 `README.md`（本機啟動步驟）、`.github/workflows/` 兩條 CI pipeline（web / realtime）。
>   首次瀏覽器實測：其他驗收項都過，但「兩個 avatar 互相看得到」失敗（只顯示一個）。
>   已定位並修正（commit `fb4c29a`）：client 連線後未上報 spawn 座標 → server 對閒置玩家
>   記成世界原點 → 別的分頁把人畫在原點疊在一起。詳見下方「Phase 0 現況」。
>   commit：`03c192f` → `b798dd5`（CI/README）→ `fb4c29a`（spawn 同步修正）。
>   **明天第一件事**：重啟 server + 兩分頁 F12 重測，確認 `[net] snapshot` 印出 2 筆不同座標、
>   看得到另一顆膠囊；過了就收掉 Phase 0，開 Phase 1（LiveKit）。部署（Vercel / Fly.io）待帳號 secrets。
> - 2026-09-11：**Phase 0 驗收通過** ✅ —— 兩分頁互相看得到、各自移動平順。
>   **Phase 0 收尾（骨架部分）完成**，開始 **Phase 1**（LiveKit proximity 媒體 + 坐下 + 房間聊天）。
>   部署（Vercel / Fly.io）仍待帳號 secrets，先不擋 Phase 1 開工。
>   同日接續：Phase 1 先做**不需要外部帳號**的切片並完成 —— 對話區偵測（zone）、點椅子坐下
>   （anchor/rotator 座位、佔位擋重複坐）、房間文字聊天（記憶體版）。全綠（web 4 項 + realtime
>   gofmt/vet/build/test 共 6 個測試）。**LiveKit Cloud 帳號 + Postgres** 仍是 Phase 1 剩餘項的前提。
>   詳見下方「Phase 1 現況」。
> - 2026-09-14：`3bf6c85` push 上 GitHub 後，`realtime` CI **第一次真的在雲端跑**（之前的
>   commit 從沒觸發過），`golangci-lint` 的 errcheck 抓到 `integration_test.go` 7 處
>   `defer x.CloseNow()` 沒檢查回傳值（2 處是 Phase 0 舊 code、5 處是新測試）。
>   修正並 push（`b502713`）：改成 `defer func() { _ = x.CloseNow() }()`。
>   `gh run watch` 確認 **realtime CI 全綠**（gofmt/vet/golangci-lint/test -race/build）；
>   web CI 維持上次的綠燈（這次 commit 沒動到 `web/**`，不會觸發）。
>   使用者實測回報：點椅子會**瞬移**過去，體驗不對。改成跟點地板一樣**走過去**，抵達才吸附坐下
>   （`LocalPlayer.walkToSeat()` + `finishSit()`；該桌 keep-out 半徑走位時暫時解除，
>   否則永遠碰不到座位點）。
>   **使用者提供 LiveKit Cloud 帳號**（websocket URL + API Key/Secret），Phase 1 剩餘項解鎖。
>   `realtime` 新增 `internal/livekit`：`POST /token` 簽發房間 join token。**特意不用**
>   `github.com/livekit/protocol`——那個套件是完整 server SDK（webrtc/redis/nats/prometheus/grpc
>   等 40+ 個間接依賴），還把 go.mod 逼到需要 go1.26（本機是 1.21.4，`go mod tidy` 直接失敗）；
>   改成自己用輕量的 `golang-jwt/jwt/v5` 簽 LiveKit 文件記載的 JWT 格式，零多餘依賴。
>   `.env`（gitignore）放 `LIVEKIT_URL`/`LIVEKIT_API_KEY`/`LIVEKIT_API_SECRET`，`godotenv` 載入、
>   沒設就跳過（`/token` 停用但伺服器仍正常跑）。6 個新測試（mint/handler）全過。
>   前端 LiveKit 連線（加入房間、發布麥克風、proximity 訂閱、視訊貼圖）還沒做——下次接續
>   （**已完成，見下一則**：加入房間、發布麥克風、proximity 音量。視訊貼圖/螢幕分享仍沒做）。
>   CI 這次抓到一個**跟 LiveKit 無關的既有 bug**：`go test -race` 在 `internal/game` 出現
>   data race（`Room.remove()` 關 `c.send` channel，跟 `broadcastSnapshot`/`broadcastCtl` 在鎖外
>   對同一個 channel送資料互撞——本機沒 cgo 一直沒機會用 `-race` 測到，這是它第一次真的抓到）。
>   修法：兩個 broadcast 函式的send迴圈搬進鎖裡（都是非阻塞 send，成本可忽略），讓「關閉」跟
>   「送」互斥。本機驗證非 race 版全過，`-race` 交給 CI 驗證。
>   同日接續：**前端接上 LiveKit**——`media/livekit.ts`（`Media` 類別包 `livekit-client` 的
>   `Room`）+ `net/tokenClient.ts`（呼叫 `/token`）。收到 `welcome`（拿到自己 id）後就去要
>   token、連 LiveKit room；identity 直接沿用 WS 的 player id，讓 LiveKit participant 跟
>   avatar 對得起來。麥克風**預設關**（點 HUD 🎤 按鈕才開，避免一進頁面就跳權限請求）；
>   proximity「音量隨距離」先用簡化版——所有人音訊都 auto-subscribe（房間本來就小），
>   每幀依 avatar 距離調整各自 `<audio>` 元素的 `volume`（3m 內全音量、10m 外靜音），
>   不是真的 LiveKit 選擇性 subscribe（那個要另外設 `autoSubscribe:false` + 手動
>   `track.setSubscribed()`，複雜度高很多，留到之後真的要省頻寬再做）。
>   HUD 加語音狀態燈 + 🎤/🔇 切換鈕（未連線時停用）。**這塊完全沒機會用瀏覽器實測**
>   （包含 identity 對得上、`/token` CORS 真的過、`RoomEvent` 監聽是否如預期觸發、
>   LiveKit Cloud dashboard 看不看得到 participant）——下次第一件事是使用者實測回報。
>   **本日收工**：`03c192f`→`b7ddbfd` 共 12 個 commit 全部 push，GitHub `main` 兩條 CI 都綠燈。
>   **下次開場請使用者做的事**：重啟 `realtime`（吃到 `.env`）+ 兩分頁重整，F12 開 Console，
>   (1) 確認語音狀態燈變化、(2) 點🎤是否跳瀏覽器權限請求、(3) 兩分頁彼此說話音量會不會隨走位
>   遠近改變、(4) 去 LiveKit Cloud dashboard 看房間 `cafe` 有沒有 2 個 participant、
>   (5) Console 有沒有紅字（尤其 CORS / WebSocket / LiveKit 連線錯誤）。回報結果後再决定修
>   bug 還是往下做視訊 billboard。
> - 2026-09-15：使用者實測，Console 貼出真正的錯誤：`/token` 的 CORS preflight 被擋
>   （`No 'Access-Control-Allow-Origin' header is present`）。**根因**：`main.go` 原本只在
>   `livekit.ConfigFromEnv()` ok 時才把 `/token` 註冊到 mux；沒設好（或設了沒重啟 server）時，
>   `/token` 走 Go 內建 404，那個 404 完全沒有 CORS header——瀏覽器連 OPTIONS preflight 都過不去，
>   JS 端連狀態碼都看不到，只會看到一句語意不明的 CORS 錯誤（不會走到我設計好的
>   「404→unavailable」判斷）。
>   **修法**：`/token` 改成**永遠註冊**，`TokenHandler` 多一個 `enabled bool`；沒設定時回
>   **503**（含 CORS header）而不是讓路由整個消失。前端 `tokenClient.ts` 判斷條件從
>   `404` 改成 `503`。新增回歸測試 `TestTokenHandlerDisabledStillSendsCORS`
>   （驗證 disabled 時 OPTIONS 跟 POST 都還是有 `Access-Control-Allow-Origin`）。
>   同時也在 `media/livekit.ts` / `tokenClient.ts` 補上 `console.error` 印真正的錯誤內容，
>   這次能這麼快定位就是靠這個。
>   **這修法解決了 CORS 這一層，但還沒證實使用者的 `realtime/.env` 本身設對了**——如果
>   `.env` 沒建好或沒重啟 server，現在應該會很乾脆地在 HUD 顯示「語音未設定」而不是「連線失敗」，
>   下次重測要先看是不是變成這樣、還是換一種錯誤（那就是 token/LiveKit 本身的問題）。
> - 2026-09-16：`realtime/.env` 一開始根本沒建立（`Glob` 一查只有 `.env.example`），
>   建好+重啟後 `/token` 回 503 變乾脆的成功 200，`main.go` 也印出
>   `LiveKit token endpoint enabled at /token`——CORS/設定那層確認修好。
>   接著換一種錯誤：Console 出現 `[media] room.connect failed: ConnectionError:
>   could not establish signal connection: invalid token`，LiveKit Cloud 端 WebSocket
>   401。**這代表 token 有簽出來、有送到，但 LiveKit 判定簽名/內容無效**——不是我們程式碼的
>   claim 結構問題（結構照文件寫，跟官方 SDK 產出的格式一致），八成是 `.env` 裡的
>   `LIVEKIT_API_SECRET` 複製貼上出錯（打字、漏字、多空白/換行都會讓簽名對不上）。
>   **使用者直接在 LiveKit Cloud 建一組新的 API key 重貼，問題排除**——證實就是舊那組
>   key/secret 有問題（不確定是複製出錯還是那組 key 本身已失效），不是程式碼 bug。
>   收工前使用者要離開，**還沒跑完整驗收清單**（HUD 顯示已連線、dashboard 看到 2 個
>   participant、麥克風權限、音量隨距離），git 沒有新東西要 push（`74c66cf` 已是最新，
>   working tree 乾淨）。**下次回來先跑這個驗收清單**確認 Phase 1 語音真的全通，再決定
>   往下做視訊 billboard/螢幕分享，還是先補 Postgres 聊天持久化。
> - 2026-09-17：使用者這台電腦目前不能測麥克風，語音驗收先擱著，改做
>   **Postgres 聊天持久化**（不需瀏覽器/麥克風就能推進）。`realtime` 新增 `internal/store`
>   （`pgx/v5` 直連，**不用 sqlc**——現階段只有一張表、幾個手寫查詢，先不加程式碼產生器）；
>   `pgx/v5` 最新版要求 go1.25，跟 LiveKit SDK 那次一樣的坑，這次改**釘住 v5.6.0**（相容
>   go1.21，本機工具鏈裝得動）。`Room` 加 `ChatStore` 介面（`SaveChatMessage` +
>   `RecentChatMessages`，回傳型別是 `protocol.ServerMsg`，讓 `store` 套件不用 import
>   `game` 就能滿足介面）；`broadcastChat` 存檔失敗只記 log 不擋廣播；新加入的 client 在
>   `welcome` 之後、加入 room 之前會收到最近 50 筆歷史（`ServeWS` 順手修正一個潛在死結：
>   `writePump` 現在移到 welcome/歷史**送出前**啟動，不然歷史筆數一多會塞爆 16 筆的
>   channel buffer、卡死整個 ServeWS goroutine）。`internal/store` 的整合測試用真的
>   Postgres 跑、沒設 `DATABASE_URL_TEST` 就乾淨 skip；`realtime.yml` CI 加上 Postgres
>   service container 讓這個測試在雲端真的跑到（本機這次沒驗到——Docker Desktop 卡在啟動
>   不知道是不是要手動處理，沒有繼續等）。`infra/docker-compose.yml` + README 補本機
>   啟動步驟。全部沒接 Postgres 也完全能跑（`DATABASE_URL` 不設，行為跟以前一樣）。
>   **下次接續**：(1) 確認這次 push 後 CI 的 Postgres service container 真的跑起來、
>   `TestStoreRoundTrip` 真的執行且過（不是又跳過）；(2) 使用者方便時在自己電腦跑
>   `docker compose up` 驗證本機也接得上；(3) 語音驗收清單還沒跑，找機會補。
>   同日接續：(1) 用 `gh run watch` 確認 CI 的 `TestStoreRoundTrip` 真的執行且過；
>   (2) Docker Desktop 後來自己起來了，當場本機也真的跑了一次、`PASS`——Postgres 持久化
>   本機+CI 都驗證過，收工。使用者接著說「先完成 Phase 1」：把清單裡剩下、**不需要當場測
>   麥克風也能寫完**的四項全部做完——視訊 billboard（掛在對方 avatar 上方的平面，永遠面向
>   鏡頭）、螢幕分享（沒有牆面螢幕 mesh 可貼，暫時跟鏡頭共用同一塊 billboard）、
>   裝置選擇（⚙️ 選單，選麥克風/鏡頭來源）、Headphones Mode（無視距離全部靜音）。
>   跟語音那次一樣完全沒機會用瀏覽器實測，靠 typecheck/lint/test/build 全綠驗證。
>   **至此 Phase 1 除了語音的瀏覽器驗收清單，程式碼全部完成**——下次找到能測麥克風/鏡頭的
>   環境時，把語音 + 這四項一次測掉，再決定進 Phase 2 還是先補真的螢幕 mesh/選擇性 subscribe
>   這類「已知簡化」。
> - 2026-09-18：麥克風還是不能測，使用者選擇先開始 **Phase 2**（列了帳號依賴表格：多房間/
>   語言交換模式/navmesh/emote/部分牆面嵌入不需要外部帳號可以先做；真 Auth/Avatar 自訂/AI
>   要帳號，先擋著）。使用者接著問部署平台，**決定把 web 從 Vercel 改成 Cloudflare Pages**
>   （跟 Cloudflare R2 放模型檔同一個生態圈，省一個帳號、R2 無出站流量費）；Go 仍是 Fly.io，
>   Postgres 仍是 Neon。已更新 §二技術選型表 + §七 CI/CD 表 + Phase 0/1 現況裡「部署」欄位；
>   歷史進度紀錄（2026-09-10/11 那兩則，本檔最上面）保留原文不動，畢竟是「當時決定」的紀錄，
>   不是還沒解決的待辦。**部署本身還沒做**（沒申請帳號），只是把文件上的選型改掉。
>   Phase 2 具體要先做哪一項，使用者還在決定中。
> - 2026-09-21：使用者決定**不做多房間**，改把唯一的房間放大（22×16 → 28×20，`31637b9`）；
>   並確認先做**語言交換活動模式**。後端（`f7311c3`：`internal/event` 輪次狀態機 + 主持人指令 +
>   `HOST_KEY` 授權）與前端（計時器/話題卡/換輪橫幅/主持面板/黑椅自動換桌）都完成，全綠，
>   另外跑了一次真實 process 煙霧測試確認 server 的 tick 迴圈真的會準時換輪。
>   **前端沒用瀏覽器實測——這次不需要麥克風就能測**，步驟見 §「Phase 2 現況（2026-09-21）」。
>   下一步候選：狀態/emote（小）、navmesh、牆上實體 TIMER 看板。
>   **收工檢查點（2026-09-21）**：`5595b97` 已 push，兩條 CI 綠燈，工作區乾淨。
>   **明天第一件事**：請使用者測語言交換活動（不需麥克風）——`realtime/.env` 加 `HOST_KEY=xxx`
>   （目前還沒有）→ 重啟 realtime → 開兩個分頁各坐一張黑椅（如桌 1、桌 2）→ 右下角 🎓 輸入金鑰、
>   開 30 秒 × 3 輪 → 看換輪時是否互換桌、橫幅/倒數/話題卡顯示是否正常。回報後再決定修 bug
>   或往下做（狀態/emote → navmesh → 牆上 TIMER 看板）。語音/視訊驗收清單仍等能測麥克風的環境。
> - 2026-09-22：使用者實測語言交換活動，**功能正常**，但回饋設計不對：不該強制黑椅的人移到
>   下一桌，應該讓參加者自己決定要不要換、什麼時候換。這其實是照回原本 PLAN §八.1 的字面
>   意思（「到點**提示**換桌」，本來就只講提示，是先前實作時自己多做了「自動走」）。
>   修正（`c437bf9`）：`Game.onRoundAdvanced` 拿掉 `standUp()`+`walkToSeat()`，只把建議桌號
>   交給橫幅顯示（「想認識新夥伴？可以移到桌 N（自行決定）」），`rotation.ts` 的純函式邏輯不變。
>   README 用語同步更新。前端全綠，push 後 CI 綠燈。
>   **收工檢查點（2026-09-22）**：`c437bf9` 已 push，工作區乾淨，遠端同步確認過。
>   **明天第一件事**：請使用者重新整理測一次改過的版本（橫幅文字變「可以移到」而非「請移到」，
>   確認真的不會自動走）；沒問題就往下做（狀態/emote → navmesh → 牆上 TIMER 看板，使用者
>   還沒選）。語音/視訊驗收清單仍等能測麥克風的環境。
> - 2026-09-23：使用者測過純提示版本正常。三選一選了**狀態/emote**（最小的）。做完：
>   狀態（有空聊天/開會中/用餐中/專注中，走 `input` 訊息，跟 zoneId/seatId 同模式）、
>   emote（揮手/拍手/愛心/大笑，走獨立一次性訊息，跟 chat 同模式）、舉手（切換式）。
>   前端畫在 `DynamicTexture` 貼圖平面上（佔位 avatar 沒骨架做不了真動作）。全綠含 6 個新
>   Go 測試，見下方「Phase 2 現況（2026-09-23）」。
>   **首次瀏覽器實測回報 bug**：兩個分頁互按狀態/emote，對方畫面看不到。逐檔重查
>   `Game.ts`→`socket.ts`→Go `client.go`/`room.go`→`socket.ts`→`remotePlayers.ts` 整條
>   收發/渲染路徑兩遍，邏輯全部正確，唯一找到的真程式碼缺陷是
>   `remotePlayers.ts`（`paintIcon`）畫 emoji 用 `ctx.font = "...px serif"`——generic
>   serif 字型不保證有彩色 emoji 字形，canvas 2D context 是否 fallback 到系統 emoji 字型
>   本來就是知名的跨瀏覽器/OS 不一致行為；已修成明確指定
>   `"Segoe UI Emoji", "Noto Color Emoji", "Apple Color Emoji", sans-serif`（`920efc7`）。
>   但 root cause 其實是**使用者的 `go run ./cmd/server` 沒重啟**——移動照樣同步（那段
>   程式改之前就存在），但狀態/emote 需要的新程式碼在舊 process 裡完全不存在，訊息被
>   靜默忽略；請使用者確認重啟 realtime 伺服器（`go run` 不會 hot reload）後，**狀態/emote
>   雙分頁互相可見，實測通過**。
>   **教訓記一下**：往後任何「改完程式碼、行為卻沒變」的回報，先確認 Go server process
>   真的重啟過（而不是只重整瀏覽器），這比懷疑程式邏輯划算得多——這次浪費了兩輪完整程式碼
>   複查才想到問這個。
>   下一步候選：navmesh 或牆上實體 TIMER 看板（使用者還沒選）；語言交換活動 + 狀態/emote
>   合併驗收已完成。語音/視訊瀏覽器驗收清單仍等能測麥克風/鏡頭的環境。
>   **收工檢查點（2026-09-23）**：`920efc7` 已 push，工作區乾淨。
> - 2026-09-29：六天沒動工，使用者回來問下一步；navmesh 跟牆上 TIMER 看板兩個候選都先列了
>   實作細節/風險（navmesh 需要新增 `recast-detour` WASM 依賴，且是這系列功能裡第一個真的
>   需要瀏覽器來回驗證的——路徑卡住/繞路怪異這種問題光看程式碼抓不出來）。使用者選了**風險
>   較低、不用新依賴的牆上 TIMER 看板**。做完（純前端，無 protocol 改動）：新檔
>   `engine/timerBoard.ts`——貼在北牆內側的一塊平面，畫法跟狀態徽章同一套（`DynamicTexture`
>   + unlit emissive plane），文字改用重用既有的 `rotation.ts` 的 `remainingMs`/`formatClock`
>   純函式，跟 HUD 的 `SessionPanel` 算的是同一份倒數，只是多畫一份到 3D 場景裡。`paint()`
>   內部用字串 key 比對只在文字真的變了才重繪 canvas，不是每幀都畫。`Game.frame()` 裡加了
>   `if (this.session?.active) this.bump()`——render-on-demand 平常只在有人動/鏡頭轉/有人
>   插值時才畫面，但倒數看板在活動進行中每幀都要重繪畫面本身才看得到數字在跳，所以比照
>   remote 插值的做法，活動進行中持續保持「活動視窗」開著。全綠：`typecheck`/`lint`/
>   `vitest(21，沒新增測試——canvas 畫法跟 remotePlayers.ts 的徽章一樣難用單元測試量化）`/
>   `build`。**完全沒用瀏覽器實測**——看板位置/大小/字體排版好不好看、活動中畫面會不會因為
>   持續 render 而變得比較耗電/發熱，都要實測才知道。
>   **同日續，第一次瀏覽器實測回報 bug**：看板文字左右鏡像＋上下顛倒（`CreatePlane` 預設
>   「貼圖正常那面」法線朝 -Z，剛好背對房間）。修法：`plane.rotation.y = Math.PI`（`72241d7`），
>   使用者確認修好。
>   **同日續，設計回饋**：使用者接著澄清三點需求——(1) 計時器板不該同時秀話題，停止時只顯示
>   `00:00`；(2) TOPIC 應該有三個、各別一塊黑板；(3) 排列順序黑板1(TOPIC1)/2(TOPIC2)/3(TOPIC3)/
>   4(計時器)。問清楚「三個 TOPIC 內容怎麼決定」後，使用者選**固定顯示主持人設定的前三個話題**
>   （不隨輪次動態換，比較簡單）。整個重做成 `engine/sessionBoards.ts`（`timerBoard.ts` 改名），
>   四塊板各司其職，細節見下方「Phase 2 現況（2026-09-29）」——**這次需要 protocol 加欄位**
>   （`SessionState.Topics []string`，跟原本跟著輪次轉的 `Topic` 分開，互不影響）。全綠：web
>   四項 + realtime `gofmt`/`vet`/`build`/`test`。
>   **收工檢查點（2026-09-29）**：`e72b441` 已 push。
> - 2026-09-30：使用者瀏覽器實測第二版，回報三點修改需求——(1) 黑板應改成縮圖，點擊彈出燈箱
>   顯示文章+4~5個問題；(2) 四塊板換到窄邊牆；(3) 內容來源問清楚後選**預設題庫（我寫）+ 主持人
>   也能自己補充（混合）**。整個做成第三版：Go 側 `SessionState.Topics` 從 `[]string` 改成
>   `[]protocol.TopicCard{Title,Article,Questions}`，`event.DefaultTopics` 從純字串改寫成 10 張
>   完整卡片（authored 的文章+4問），host 輸入維持單行 textarea 但支援三種寫法（比對預設庫／
>   純自訂標題／`|` 分隔的完整自訂內容）；前端縮圖+燈箱+窄邊牆（`wallW`），細節見下方
>   「Phase 2 現況（2026-09-30）」。全綠：web 四項 + realtime `gofmt`/`vet`/`build`/`test`
>   （含 3 個新的 `parseTopicLine` 測試）。**完全沒用瀏覽器實測**。
>   **收工檢查點（2026-09-30）**：`85a8e22` 已 push，兩條 CI 綠燈，工作區乾淨。
>   **下次接續**：(1) 請使用者瀏覽器測第三版（縮圖排版、點擊燈箱是否正常開關、燈箱內容是否
>   正確——含預設題庫比對命中/沒命中兩種情況、`|` 自訂內容格式、窄邊牆四塊板位置/大小、跟
>   走路/坐椅子的 pointer pick 有沒有互相干擾）；(2) 沒問題就選 navmesh（下次要先確認
>   `RecastJSPlugin`/`recast-detour` 在目前 Babylon 8 + Vite 設定下能不能順利載入 WASM，這塊
>   還沒驗證過）；(3) 語音/視訊瀏覽器驗收清單仍等能測麥克風/鏡頭的環境。
> - 2026-10-01：第三版看板測過沒問題。使用者問 HOST_KEY 怎麼產生（澄清：純粹是
>   `realtime/.env` 自己設的任意字串，不是系統產生的——沒有改程式碼）。接著問 navmesh 是什麼，
>   解釋完之後使用者改變主意：**在做 navmesh 之前想先把 16 張桌子的排列縮小間距、整體搬到
>   房間一角**，空出西牆（看板牆）+ 北牆附近一大塊地給未來放別的東西，南牆（出生點那側）也要
>   留一點緩衝不要貼牆。從一張截圖的紅框加兩輪文字澄清才問清楚方向（這種「畫面上的方位」光憑
>   單張截圖猜相機朝向風險很高，花兩輪問清楚比直接猜兩個方向都划算）。
>   實作（`environment.ts`）：table 生成迴圈從「填滿整個房間」的公式
>   （`gapX=(ROOM_HALF_X*2-4)/(cols-1)` 等）改成固定的 `TABLE_ORIGIN_X/Z` + `TABLE_GAP_X/Z`
>   常數（原點 x=-1,z=-6，間距統一 4m），16 張桌子桌號/排列順序完全不變（語言交換的換桌輪轉
>   只認桌號，跟座標無關，不受影響）。刻意把南北兩側的牆面間距算成相等（都約 2.8m 扣掉桌椅
>   佔用後），這樣就算我對「前面牆」是指南牆還是北牆猜錯了也沒差，兩側margin一樣。驗證過
>   出生點（0, 8）離最近的桌子還有安全距離，不會一進來就卡在桌子的 keep-out 半徑裡。全綠：
>   web `typecheck`/`lint`/`vitest(21)`/`build`；沒有動到 Go 端，無需重跑 realtime 測試。
>   **完全沒用瀏覽器實測**——實際空出來的西側空間夠不夠大、南北兩側留白夠不夠、桌子間走道
>   夠不夠寬，都要實測才知道。`fdb6c7a` 已 push。
>   **同日續**：使用者還沒測新排列就先回報另一個調整——「椅子從左右改上下」。桌椅的兩張椅子
>   原本是沿 Z 軸對向擺放（`dz=±0.95`），在使用者先前那個相機視角下看起來是左右並排；改成沿
>   X 軸對向擺放（`dx=±0.95`），面向角度跟著從 `yaw:0/π` 改成 `yaw:π/2/-π/2`（沿用同一套
>   「前進向量 = (sin yaw, 0, cos yaw)」換算，邏輯跟之前算西牆看板旋轉角度同一招）。桌號/
>   座位 id 不變，走道淨空計算結果一樣（只是從「列間變窄」換成「欄間變窄」，數字對稱沒有
>   變差）。全綠：web `typecheck`/`lint`/`vitest(21)`/`build`。**同樣沒瀏覽器實測**。
>   `6f1e744` 已 push。
>   **同日再續**：使用者實測後回報「黑色椅子在上」，問清楚是要對調成白色在上——兩個顏色互換
>   `dx` 值即可（`anchor`/白椅改拿 `+0.95`、`rotator`/黑椅改拿 `-0.95`），朝向公式是算 `dx`
>   正負推的，自動跟著對；桌號/id 不受影響。全綠：web 四項。**沒瀏覽器實測**。
>   **收工檢查點（2026-10-01，再續）**：`e4c5770` 已 push。
> - 2026-10-01（再續）：使用者說「那接著進度做吧」，直接進到 **navmesh**（Phase 2 最後一項未
>   動工的）。動工前先查證 `RecastJSPlugin`/`recast-detour` 的現況，發現官方現在都改推
>   `recast-navigation`（純 npm + WASM，`RecastJSPlugin` 舊式 `<script>` 全域載入法已經過時、
>   跟 Vite 不搭）；改用這個套件，**沒有經過 Babylon 自己的 RecastJSPlugin**。合成地板幾何
>   （不從 render mesh 抽頂點，避免 world matrix/纏繞方向這些沒辦法肉眼驗證的坑）+ 寫了會真的
>   執行 WASM 烘焙/查詢的 vitest 測試（不是 mock，直接驗證繞過桌子的路徑算得出來）；`Game.ts`/
>   `localPlayer.ts` 改成 waypoint 路徑追隨，navmesh 沒就緒時退化成原本直線走法保底。細節/
>   已知風險見下方「Phase 2 現況（2026-10-01）」。全綠：web `typecheck`/`lint`/
>   `vitest(25，新增 4 個)`/`build`（確認這個 WASM 依賴真的能被 Vite 打包，這是原本點名的
>   最大風險）；另外手動啟動一次 `vite dev` 確認不跟使用者本來開著的 dev server 衝突、能乾淨
>   啟動。**瀏覽器實際的走路觀感、dev server 載入 WASM 的行為完全沒驗證過**。
>   **收工檢查點（2026-10-01，三續）**：`fe8a923` 已 push，CI 綠燈（含乾淨環境下確認 WASM
>   依賴真的打包得進去）。
> - 2026-10-01（四續）：使用者丟了一張實際 SpotVirtual 類產品的截圖，要求比對「截圖 vs 我們現在」
>   列出差異清單。來回兩輪比對（第一次解析度不夠判斷錯了桌椅樣式，使用者要求重新仔細看一次，
>   第二次修正）後，使用者從落落長的差異清單裡挑了 6 項要做，其他明確說不用管：
>   (1) 椅子樣式改成有椅背（不只換間距/朝向，造型也要像截圖）；(2) 黑板 1/2/3 可以貼連結、
>   嵌入分享畫面；(3) 南牆大看板讓主持人選一個 TOPIC 呈現完整內容；(4) 小黑板跟大看板都能點擊
>   彈出燈箱；(5) 北牆紅沙發可以坐、一起聊天；(6) 大看板前的紫色地板是廣播區，站進去全場都聽得到。
>   分三個 commit 做完：
>   - `923ae48`：椅子改成「座墊+椅背」兩塊方塊（不再是單一方塊）；北牆加兩張三人沙發，完全重用
>     既有的 seat/click-to-sit 機制（新的 `"sofa"` 座位角色，id 不符合桌號+顏色的正則，
>     自動被語言交換的換位機制排除，不用額外寫判斷）；沙發邊坐邊聊不需要額外的 zone 機制——
>     語音本來就是純距離判斷，沙發座位間距 0.8m 本來就在 3m 全音量範圍內。南牆大看板前方加一塊
>     紫色地板（`BROADCAST_ZONE`），`Media.updateProximity` 新增 `broadcasters` 參數，站在
>     廣播區裡的人對所有人都是滿音量（無視距離、無視對方耳機模式），`Game.ts` 每幀算出誰站在
>     區域內傳給它；順手把沙發也餵給 navmesh 當障礙物（不然新加的家具會被穿模）。
>   - 之後（Go 協定變更）：`protocol.TopicCard` 加 `EmbedURL`，`parseTopicLine` 掃到
>     `http(s)://` 開頭的片段就當連結、不算進問題；`SessionState` 加 `FeaturedTopic int`
>     （1-based，0=無，故意不用 `omitempty`——Go 的 int 零值本來就是「無」，每次都要送才能跟
>     「欄位整個不存在」分清楚），新的 host 動作 `"feature"`（`event.Session.FeatureTopic`
>     驗證範圍 0-3，不綁定輪次狀態，活動進行中或剛結束都能切換，純粹是展示選擇不是輪次指令）。
>     新增 6 個 Go 測試（embed URL 解析 2 個、FeatureTopic 驗證/快照各 1 個、WS 端對端 1 個）。
>   - 前端：`sessionBoards.ts` 新增 `FeaturedBoard`（南牆、`rotation.y=0`——跟北牆/西牆案例一樣
>     用同一套「前進向量」公式反推，這次牆在房間正向端、室內在負向端，不需要翻轉，直接套用
>     Babylon `CreatePlane` 預設方向），顯示完整文章+2個問題+連結提示，可點擊；
>     `TopicLightbox.tsx` 新增 `<iframe>` 嵌入（YouTube 連結自動轉成 `/embed/` 格式方便顯示，
>     其他網站很多會因為 X-Frame-Options 拒絕嵌入，這是瀏覽器本身的限制不是我們能解決的）；
>     `HostConsole.tsx` 新增「大看板顯示」按鈕組（TOPIC 1/2/3 + 清空）。
>   全綠：web `typecheck`/`lint`/`vitest(25)`/`build`；realtime `gofmt`/`vet`/`build`/`test`
>   （含新增的 6 個測試）。**完全沒用瀏覽器實測**——這批東西（椅子造型、沙發坐下效果、廣播區
>   音量切換、連結嵌入燈箱、南牆大看板版面、跟 navmesh 一起測走位會不會被沙發卡住）全部都要
>   實測才知道。
>   **收工檢查點（2026-10-01，四續）**：`923ae48`／`89a3a2f` 已 push，兩條 CI 綠燈。
> - 2026-10-01（五續）：使用者瀏覽器實測過這批功能，回報「還有需要改進的地方」但**還沒給
>   具體內容**，先記錄進度、明天再繼續講細節。
> - 2026-10-02：使用者實測後開始密集的場景佈置調整，這次是「使用者直接手動改 `environment.ts`
>   常數 + 不時請我做結構性調整」交替進行，不是整批一次做完：
>   1. 使用者自己把 `TABLE_ORIGIN_X/Z`、`TABLE_GAP_Z` 改了好幾輪（最終落在 -7/-2/3），後來
>      又自己把 `cols` 從 4 改成 5——**桌子現在是 4 排 5 欄＝20 張，不是原本的 4×4=16**。桌號
>      編排是通用迴圈自動接續，不用改程式；但有跟使用者提過 realtime 端的
>      `event.MaxRounds=16`（註解寫「對應 16 張桌子繞一圈」）語意對不上了，使用者目前沒要求
>      跟著改，先記錄著。
>   2. 使用者要求沙發從北牆搬到西牆（黑板那面），從計時器黑板的 Z 座標開始排——改成跟
>      TOPIC/TIMER 看板同一面牆、同一套「不需要旋轉、直接把 box 的 width/depth 參數對調」的
>      技巧（因為是沿牆方向從 X 換成 Z，不是沿牆換到別的牆，所以不用重新推導旋轉角度）。
>      使用者後來自己又加了第三張沙發（`SOFA_Z` 陣列加了 `-8`）。
>   3. 使用者貼截圖要求把廣播區從南牆大看板前的圓形，改成**西牆開放區的長方形**——資料結構從
>      `{x,z,radius}` 改成 `{minX,maxX,minZ,maxZ}`，`Game.ts` 的命中判斷從距離比較改成矩形
>      範圍比較，floor decal 從 `CreateDisc`+旋轉改成 `CreateGround`（天生就是平的，不用轉）。
>      使用者後來自己又把座標改了一輪（目前 `{-7.5,4.5,-10,-5}`）。
>   4. 使用者問「怎麼多一列」+「桌子換乳白色」——解釋了 `rows`/`cols` 在哪、改了會不會撞牆
>      （目前間距下撞牆風險）、以及 `MaxRounds=16` 的語意脫鉤問題；桌子顏色改成乳白色時用了
>      **獨立的新材質 `tableTopMat`**，不能直接改共用的 `tableMat`，因為那個也是黑椅子的顏色
>      （這個坑前幾天剛好才為了黑白椅顏色對調梳理過，這次直接避開）。
>   5. 使用者回報「桌子怎麼是灰色的，要白色」——根因是 `StandardMaterial` 預設高光
>      （specularColor 預設偏亮）在場景的冷色調半球光+方向光下，讓淺色 diffuse 看起來偏灰；
>      改用純白 `(1,1,1)` + 調低 `specularColor`（跟 `floorMat` 同一招）解決。
>   6. 使用者回報「navmesh 桌子之間不能直接穿過去，都要繞一圈」——診斷出兩個疊加的誤差來源：
>      (a) Recast 的 `walkableRadius` 安全邊界（0.4m，從障礙物邊緣內縮，避免角色中心太貼近
>      桌子）、(b) 合成地板用方格挖洞近似圓形，方格越粗誤差越大（舊的 0.5m 方格誤差最多
>      半格=0.25m）。使用者把 `TABLE_GAP_Z` 縮到 3 之後，桌子間淨空只剩 1.1m，疊加上面兩個
>      誤差後基本被吃光，Recast 判定「太窄走不過去」、改走外圍。修法：`navmesh.ts` 的
>      `CELL_SIZE` 從 0.5 降到 0.2（跟 Recast 自己的體素大小 `RECAST_CS` 一致，再更細沒有
>      意義），減少方格誤差；但說清楚了物理上限——淨空扣掉兩側 0.4m 安全邊界後只剩 0.3m，
>      對半徑 0.32m 的角色還是太窄，真的要讓同排桌子間能直接穿過去，`TABLE_GAP_Z` 建議抓
>      3.5~4。使用者目前沒有要求我代為調整，留著給使用者自己決定。
>      （副作用：合成地板三角形數量變 6 倍多，`navmesh.test.ts` 跑完整測試的時間從
>      ~2 秒變成 ~8~24 秒不等——純粹測試時間變長，不影響遊戲本身的非同步烘焙+有保底直線走法。）
>   7. 使用者要求牆壁加高（先到 4.5m，後來因為想在北牆放大螢幕又加到 6m）+ 貼磚牆——改用
>      Babylon **官方**的 `@babylonjs/procedural-textures` 套件（`BrickProceduralTexture`），
>      裝了新依賴（版本釘在 `^8.6.1` 跟 `@babylonjs/core` 對齊，實際都解析到 `8.56.2`）；
>      沒有用隨便的外部圖片素材或自己手刻 DynamicTexture 磚紋，因為這是 Babylon 自家、跟
>      core 同版號節奏維護的套件，風險遠低於 navmesh 那次的第三方 WASM 套件。北牆要放的
>      「大螢幕」使用者還沒說要怎麼呈現（像看板一樣畫靜態內容，還是要嵌入視訊/網頁——後者
>      一樣會撞到「WebGL 貼圖塞不了活 iframe」那個已知限制），下次先問清楚。
>   全綠：web `typecheck`/`lint`/`vitest(25)`/`build`（realtime 這次完全沒動）。**完全沒用
>   瀏覽器實測**——這次全部是數字/材質調整，幾乎不可能肉眼驗證前就先猜對，使用者的「先改幾輪
>   再回報」節奏其實就是在做這件事。
>   **收工檢查點（2026-10-02）**：`c8c799d` 已 push，CI 綠燈。
> - 2026-10-05：使用者要求兩件事：(1) **出生點改到東牆**；(2) **北牆大螢幕**能嵌入視訊/網頁，
>   且 HOST 選 TOPIC 1/2/3 任一項時，內容對應呈現在大螢幕上。
>   - 出生點：`localPlayer.ts` 改成 `(ROOM_HALF_X-2, 0)`、朝向 `-π/2`（面向西、進入房間）；
>     `client.go` 的 `spawnZ=8` 改成 `spawnX=12`/`spawnZ=0` 並寫入 `newClient` 的初始 X（之前只寫
>     Z，X 靠 client 第一次送 input 才正確）。兩邊註解互相指向。
>   - 大螢幕：原本掛在南牆的 `FeaturedBoard` 搬到**北牆正中**，放大成 7.2m×4.05m（16:9，貼圖
>     1280×720），主持人選的 TOPIC 內容照舊顯示在貼圖上（標題/文章/問題/提示，版面按比例放大）。
>   - 嵌入：WebGL 貼圖塞不了活的 iframe，所以採用 **DOM 疊層**：`Game.updateScreenOverlay()` 每幀把
>     螢幕四個角的世界座標用 `Vector3.Project` 投影到畫布像素、取外接框，設定 `App.tsx` 裡一個
>     `.screenOverlay` div 的位置/大小，裡面放 `<iframe>`（沿用 `toEmbeddableUrl`，YouTube 自動轉
>     embed）。相機在牆後面或座標超出畫面時隱藏。右上角有「🔍 內容」按鈕開燈箱。
>     **已知限制**：(a) 疊層不做透視扭曲，只用外接框，從斜角看螢幕會比較「平」；(b) 疊層不被 3D
>     物體遮擋（頭上的 avatar、桌子擋在前面時 iframe 仍蓋在上面）；(c) 大部分非 YouTube 網站拒絕被
>     嵌入，那種情況只能看「🔍 內容」的文字。
>   全綠：web `typecheck`/`lint`/`vitest(25)`/`build`；realtime `gofmt`/`vet`/`test`（spawn 只改常數，
>   沒有新測試）。**完全沒用瀏覽器實測**——特別是疊層位置是否對得準螢幕、iframe 在不同視角下的
>   縮放、出生點朝向跟東牆的距離感。
>   **收工檢查點（2026-10-05）**：`47abb76` 已 push，CI 綠燈。
>   **北牆螢幕不顯示的根因已找到並修好**（`90c3fa9`）：`FeaturedBoard`/`TopicBoard` 的
>   貼圖快取初始 key 是 `undefined`，建構時的 `paint(undefined)` 命中後提前返回，貼圖從未繪製、
>   未上傳，材質未就緒，平面整個不畫（紅色隔離測試證實平面本身正常）。西牆 TOPIC 看板同一個
>   bug，只是活動開始後才會更新所以較不明顯。修法：快取初始值改成 `null`/`"none"` 哨兵。
>   北牆螢幕改成跟西牆 TOPIC 看板同樣的縮圖樣式（「TOPIC n」＋大字標題＋提示），放大為
>   7.2×4.05m、貼圖 1280×720；主持面板「大螢幕顯示」按鈕選哪個 TOPIC 就顯示哪個。有嵌入連結時
>   iframe 疊層會蓋住螢幕（已知設計權衡，文字不會同時可見）。
>   使用者確認：**主持面板的「大螢幕顯示」已足夠，不需要在場景裡點 TOPIC 板直接切換大螢幕**。
>   **尚未瀏覽器實測**修好後的螢幕是否正確顯示、字是否排版正常、疊層對齊。
>   **同日續**：使用者瀏覽器測過，螢幕能正常顯示、也能播放 YouTube 了（`a3b36f8`：主持人把網址
>   直接打成一行話題，網址變成標題，後端只有 `|` 格式才解析嵌入連結——修成整行只有網址時自動當
>   嵌入連結，標題給預設值「影片」，新增 1 個 Go 測試）。接著回報疊層體驗問題：「可以讓 IFRAME
>   貼在牆上就好，不需要因為轉動房間就一直面對鏡頭」——原本的疊層是用投影後 4 個角點的外接矩形
>   （軸對齊），轉鏡頭時永遠是正的矩形，看起來像貼在螢幕前的 HUD 貼紙，不是「貼在牆上」。
>   **改用平面單應性（homography）**：新模組 `engine/homography.ts`，把疊層自己的參考矩形
>   （640×360）用 CSS `matrix3d` warp 到投影後的 4 個角點，這樣疊層會隨鏡頭角度一起歪斜，
>   貼合牆面透視，不再是永遠面向鏡頭的矩形。這段純數學邏輯**用 vitest 完整測試過**（4 個
>   測試：純縮放平移反推應該無透視項、真的歪斜的四邊形能正確還原、中心點映射合理、CSS
>   字串格式正確）——跟 navmesh 那次一樣，是不需要瀏覽器也能高信心驗證正確性的案例。
>   `Game.ts` 的 `updateScreenOverlay()` 從算外接框改成算 homography 並設定
>   `element.style.transform`；`bindScreenOverlay()` 改成只設定一次固定的基準尺寸/
>   `transformOrigin`，不再每幀改 left/top/width/height。全綠：web
>   `typecheck`/`lint`/`vitest(29，新增 4 個)`/`build`。**還沒瀏覽器實測這個 homography 版本**
>   （數學驗證過，但實際跟 Babylon 相機投影搭配起來視覺上順不順，只有瀏覽器能看）。
>   **下次接續**：(1) 請使用者瀏覽器確認新的疊層版本——轉動鏡頭時 iframe 會不會正確貼合牆面
>   歪斜、邊緣對不對齊、會不會跳動或抖動；(2) 出生點（東牆）位置與朝向順不順；(3) 問使用者
>   要不要把 `event.MaxRounds=16` 跟 20 張桌子對齊；(4) 語音/視訊瀏覽器驗收清單仍等能測麥克風/
>   鏡頭的環境。
> - 2026-10-07：使用者瀏覽器測過 homography 版疊層，回報「反的」（影片內容左右鏡像）。根因：
>   我一開始假設面向北牆時世界 `+X` 是觀者的右手邊，但這個專案自己已經established的「右手邊」
>   算法（`localPlayer.ts` 的 `right = (fwd.z, 0, -fwd.x)`）在面向北方（`fwd=(0,0,-1)`）時推出
>   `right=(-1,0,0)`——`+X` 其實是左手邊，跟我假設的相反。修法：把 `Game.ts` 的
>   `OVERLAY_REF_CORNERS` 左右兩個參考角點對調（`188a043`）。使用者確認「畫面正確了」，
>   但接著回報新問題：「為什麼螢幕會透牆看到」——截圖顯示從某個角度看，疊層的影片內容蓋在牆面
>   磚紋前面，應該要被牆擋住看不到才對。
>   **根因**：`updateScreenOverlay()` 只做了兩種可見性檢查——(a) 相機 Z 座標是否已經繞到牆後面、
>   (b) 投影後的角點深度是否落在視錐內（`[0,1]`）——兩者都只管「相機跟螢幕的相對位置」，完全沒有
>   對牆面（或任何其他 3D 物體）做遮擋判定；這正是 2026-10-05 記錄過的已知限制 (b)「疊層不被 3D
>   物體遮擋」的具體案例。3D 的螢幕網格本身有正常深度測試（牆真的會擋住它），但疊在最上層的 DOM
>   iframe 不管牆在不在前面都照畫。
>   **修法**（非完整解法，是最小可行的緩解）：在 `updateScreenOverlay()` 算出疊層四角投影後，
>   取四角中心點，用 `scene.pick()` 對該螢幕像素座標做一次 raycast（`scene.pick` 的座標是引擎的
>   實際算繪緩衝像素，跟疊層用的 `canvas.clientWidth/Height` CSS 像素可能因 devicePixelRatio
>   不同而不同，所以先用 `engine.getRenderWidth()/canvas.clientWidth` 的比例換算）——如果最近命中
>   的網格不是大螢幕本身（`SessionBoards.isFeaturedBoardMesh()`），代表中間有東西擋著（最可能是
>   牆），就把疊層藏起來。**已知仍是近似**：只測中心點一個點，小物體（例如桌子）只擋住螢幕一角時
>   不會被偵測到；要做到逐像素深度合成，DOM 疊層這個架構做不到，需要換成讀 Babylon 深度緩衝之類的
>   作法，目前不打算做到那麼細。
>   全綠：web `typecheck`/`lint`/`vitest(29)`/`build`。**還沒瀏覽器實測**這個遮擋判定——特別是
>   使用者原本回報的那個角度，現在是不是真的把疊層藏起來了，以及會不會因為誤判藏得太敏感（例如
>   螢幕邊緣中心點剛好落在貼圖外一點點）。
>   **下次接續**：(1) 請使用者回到同樣的角度/位置確認疊層不再透牆；(2) 確認正常角度下疊層依舊
>   正常顯示（沒有被誤判藏起來）；(3) 其餘同上次（出生點、`MaxRounds`、語音視訊驗收）。
> - 2026-10-08：使用者要求把 README 改成英文版上傳。做法：把現有中文內容搬到
>   `README.zh-TW.md`（保留，不是刪掉），`README.md` 改寫成英文版，兩邊互相加語言切換連結
>   （`*[English](README.md)*` / `*[繁體中文](README.zh-TW.md)*）——理由：`README.md` 是大多數人
>   （包括非中文讀者）第一眼會看到的檔名，當成英文預設版本比較符合慣例，而不是直接整個覆蓋掉
>   中文內容。翻譯過程中順手修正了兩邊都有的一處過時內容：開頭「目前進度」那行原本寫死
>   「Phase 0（3D 骨架）— 現在」，但實際上 Phase 0/1 早就做完、Phase 2 大部分項目也都完成，
>   已改成「Phase 0、Phase 1 已完成；Phase 2 進行中」，Roadmap 清單的勾選狀態也一併同步。
>   這次是純文件變更，沒動 `web/**`/`realtime/**`，確認 CI 沒被觸發（兩條 pipeline 都只在
>   `web/**`/`realtime/**` 有變動時跑）。
>   git 目前 HEAD = `f4a8951`，已 push。
>   **下次接續**：沿用上一則（透牆遮擋判定、出生點、`MaxRounds`、語音視訊瀏覽器驗收）——
>   這次沒有新的程式碼改動，待辦清單沒變。
> - 2026-11-17：隔了約 40 天回來，只做進度盤點＋整理本機測試步驟（README 的啟動指令仍正確：
>   `realtime/` 下 `go run ./cmd/server`、根目錄 `pnpm dev`，`realtime/.env` 已有 LiveKit 三個值與
>   `HOST_KEY`）。沒有程式碼改動，**尚未實際跑瀏覽器測試**。
>   **明天接續（照順序）**：(1) 先 `pnpm install`（久沒跑）再起兩個 server；(2) 主持面板用一行
>   YouTube 網址當話題 → 開始活動 → 大看板顯示 TOPIC 1；(3) 驗 `aea5081` 遮擋判定：回到上次透牆的
>   角度確認疊層藏起來、正常角度不被誤藏、轉鏡頭貼牆不抖；(4) 東牆出生點位置/朝向；(5) 請使用者
>   決定 `event.MaxRounds` 要不要從 16 改成 20 對齊桌數；(6) 語音/視訊驗收（兩分頁開麥克風/鏡頭）。
>   之後再挑 Phase 2 剩餘項（AI 區塊最大；Auth、Avatar 自訂、白板也未做）。
> - 2026-11-24：仍沒跑瀏覽器測試、沒有程式碼改動。使用者問「跟 SpotVirtual 差多少」，對照
>   §一 B 的 12 項功能清單做了差距盤點，結論：**核心體驗約七成、整體產品約三成**。
>   已追平：3D 走動/navmesh/視角、proximity 音量（簡化版，非選擇性 subscribe）、視訊 billboard、
>   螢幕分享、坐下、聊天、狀態/emote/舉手、耳機模式；多出來的是語言交換活動模式（SpotVirtual 沒有）。
>   差距依影響排序：(1) 觀感——膠囊 avatar 無骨架/動作、場景是程式方塊非 low-poly 模型；
>   (2) 無法給外人用——沒部署、沒帳號/訪客邀請連結、沒 Avatar 自訂、主持靠 `HOST_KEY`；
>   (3) 只有單一房間（使用者 2026-09-21 決定的）；(4) 牆面工具少——沒白板、投票、圖片嵌入；
>   (5) 規模與語音視訊都未驗證。
>   建議順序（**使用者尚未表態**）：先完成手上驗收 → 部署 + 訪客連結 → 真 avatar（Ready Player
>   Me + Mixamo）→ 再做 AI / 白板 / 投票。
>   **明天接續**：照 2026-11-17 那則的 (1)–(6) 跑瀏覽器測試；測完請使用者從上面建議順序挑下一項。
> - 2026-11-25：仍無程式碼改動、沒跑瀏覽器測試。使用者問比較 SpotVirtual 後的優先順序，給的建議：
>   (1) 瀏覽器驗收（約半天，語音距離是核心卻從沒驗過）→ (2) 部署（Cloudflare Pages + Fly.io）+
>   「輸入暱稱即進入」的訪客入口，先不做正式 Auth（2–3 天；真多人語音問題要外人進來才會浮現，
>   上線後找朋友實跑一場拿回饋）→ (3) 真 avatar glb + Mixamo 動作（3–5 天，觀感提升最大）→
>   (4) 依活動回饋再挑 AI 夥伴 / 場景美化 / 白板投票；帳號、多房間、規模優化等有固定使用者再做。
>   **待使用者回答的前提**：目標偏「學技術」還是「真的要辦活動」？若偏學技術，順序改成
>   驗收 → AI 夥伴（LLM + LiveKit Agents）→ avatar，部署不急。
>   **明天接續**：先問使用者上面那個前提；接著照 2026-11-17 的 (1)–(6) 跑瀏覽器測試。
> - 2026-11-30：**`MaxRounds` 決定了：維持 16**，只把 `session.go` 的註解從「繞 16 張桌子一圈」
>   改成「活動長度的上限，跟桌數無關」（實務上很少超過 4–6 輪，沒必要跟 20 桌對齊）。前端
>   `HostConsole.tsx` 的 `max={16}` 不動。待辦清單 2026-11-17 的 (5) 已結案。
>   **目標也決定了：偏「學技術」**（回答 2026-11-25 的前提）→ 優先順序改為：瀏覽器驗收 →
>   **AI 對話夥伴**（§8.2，文字版先做，LLM + 之後 LiveKit Agents 語音）→ 真 avatar + 動作；
>   部署不急，等需要外人測試再做。
>   **下次接續**：照 2026-11-17 的 (1)(2)(3)(4)(6) 跑瀏覽器測試；測完開始規劃 AI 夥伴。
>   **同日稍後：使用者跑完瀏覽器測試，回報「可以」** ✅——2026-11-17 待辦清單的驗收項目
>   （大螢幕 YouTube、`aea5081` 遮擋判定、出生點、語音/視訊與距離音量）視為通過，沒有回報問題。
>   本機 Go 為 1.21.4，符合 `go.mod`，不需升級（部署時再考慮升到穩定版）。
>   **明天接續**：開始規劃 **AI 對話夥伴（§8.2，文字版）**——先討論範圍：LLM 走哪個 provider/
>   模型、server 端放在 Go `internal/ai` 還是獨立 `ai-agent`、persona 與上限/離場規則要做到多少。
> - 2026-12-02：無程式碼改動。向使用者說明 **AI 對話夥伴（§8.2 文字版）的實作計畫**，等使用者回答
>   下方 4 個決定後開工：
>   **架構**：全部放 Go——AI 的世界存在（座位、位置、外觀、離場）由 `internal/game` 當 server-side
>   entity 管（像一個沒有 WS 連線的玩家，所有人都看得到）；對話腦放新的 `internal/ai`，用 Anthropic
>   官方 Go SDK。文字版不需要獨立 `ai-agent`，語音階段（Phase 3）再加。`ANTHROPIC_API_KEY` 放
>   `realtime/.env`，沒設就停用按鈕（比照 LiveKit 的作法）。
>   **分四步**（每步可單獨測、單獨 commit）：
>   M1 人偶——工具列「🤖 呼叫 AI 夥伴」、生成隨機 persona、坐到對面面向使用者、頭上名字、打字先
>   echo 回來（**不需 API key**，先打通 protocol/座位/廣播/前端）；
>   M2 接 Claude——system prompt 帶 persona + 只講英文/短句/開放式問題/溫和糾錯 + 當輪 TOPIC；
>   對話紀錄存記憶體；回話長度上限、每人每分鐘句數上限、穩定前綴做 prompt caching；
>   M3 離場與上限——用結構化輸出讓模型回「要不要道別」欄位（意圖判斷）；離座/走去別桌後約 90 秒
>   無人接話就淡出釋放座位；AI 數 ≤ 座位數一半且真人 ≥ AI；
>   M4 打磨——依程度調難度、換輪跟著換話題、AI avatar 外觀區分。
>   測試：Go 單元測試用假的 LLM 回應，不實際花錢。
>   **待使用者決定**：(1) 模型——Claude Opus 5.5（預設，effort 設 `low`）/ Sonnet 5.5 / Haiku 5.5；
>   (2) 對話顯示——A：頭上泡泡 + 私人「跟 Emma 聊天中」面板（建議）/ B：房間聊天室；
>   (3) 有沒有 Anthropic API key（M2 起才需要）；(4) 要不要先把計畫寫進 §8.2 再開工。
>   另：§8 裡寫的模型名（Sonnet 5、Haiku 4.5、Opus 5）已過時，開工時一併更新成 5.5 世代。
>   **明天接續**：先問上面 4 個決定 → 開始 M1。
>   **同日補充（決定 (1)(3) 的背景）**：使用者問「已付費的 Claude 訂閱能不能直接用」——不行，訂閱
>   （claude.ai / Claude Code）跟 API 分開計費；AI 夥伴要在 platform.claude.com（Console）儲值並
>   建 API key，可設每月花費上限。粗估一場 20 分鐘約 40 句的對話：Opus 5.5 約 $0.3–0.5、
>   Sonnet 5.5 約 $0.15–0.25、Haiku 5.5 約 $0.01（估算，視 prompt 與對話長度而定）。
>   建議：**M1 不呼叫 API、不用付錢，可先開工**；M2 前再儲值，開發期可先用 Haiku 5.5 測，品質
>   不夠再換（只改一個設定值）。使用者尚未決定模型、也還沒有 API key。
> - 2026-12-04：**AI 對話夥伴 M1 完成（程式碼）**——不接 LLM 的「人偶」版，打通 protocol/座位/
>   廣播/前端。對話顯示使用者沒回覆，照建議走**方案 A**（頭上泡泡 + 私人面板）。
>   **Go**：新套件 `internal/ai`——`Persona`（隨機名字/國家/2 個興趣，可注入 seed 測試）、`Brain`
>   介面（`Greeting`/`Reply`）+ `EchoBrain`（原樣回話，M2 換成 Claude）。`internal/game/partner.go`
>   ——AI 是 server-side entity：`Room.partners`（以 owner id 為 key、受 `mu` 保護）併進 snapshot
>   （`PlayerState.AI=true`、固定紫色 `#6e56cf`），所有人看得到它坐著；對話訊息 `aiPartner`/`aiSay`
>   **只送 owner**。新 client 訊息 `{"t":"ai","action":"summon"|"say"|"dismiss"}`。
>   **座位由 client 選**（server 沒有座位表，座位只在 `environment.ts`）：summon 帶 seatId+x/z/yaw，
>   server 只驗證座位沒人（真人或 AI）、座標在房間內、每人最多一位夥伴。owner 斷線或按「結束對話」
>   → AI 離場（broadcast `leave`）。persona/history 只在 owner 的 readPump goroutine 碰，不需鎖；
>   brain 呼叫目前**同步**在 readPump 裡——M1 的 echo 沒差，**M2 接真 LLM 時要改成 goroutine**，
>   否則等回話的幾秒內該玩家的移動輸入會卡住。對話紀錄上限 40 句（`maxPartnerTurns`）。
>   **前端**：`engine/aiSeat.ts` `pickPartnerSeat`——坐在桌邊就選對面那張（沿用座位 yaw），被佔或
>   在沙發/站著就選 4m 內最近的空位並轉向使用者，都沒有就提示「附近沒有空位」；`engine/textWrap.ts`
>   泡泡斷行；`remotePlayers.ts` 加 AI 名牌「🤖 Emma」+ 對話泡泡（9 秒消失；招呼語比 AI 第一次出現
>   在 snapshot 早一個 tick 到，所以先暫存 `pendingSpeech`）；線上人數不算 AI；底部工具列加
>   「🤖 呼叫 AI 夥伴」，右側中間 `AiPartnerPanel` 私人對話面板；斷線重連時清掉前端的夥伴狀態。
>   **測試**：Go 新增 `internal/ai` 3 個 + `partner_test.go` 6 個（召喚後別人看得到、對話只給 owner、
>   各種拒絕、沒夥伴就說話、結束對話後座位釋放、owner 斷線 AI 跟著走）；vitest 新增 `aiSeat` 7 個、
>   `textWrap` 5 個。全綠：realtime `gofmt`/`vet`/`test`（連跑 3 次）、web `typecheck`/`lint`/
>   `vitest(41)`/`build`。注意：第一次跑整套 `go test ./...` 時 `internal/game` 失敗過一次（那次
>   整體跑了 34 秒、livekit 套件也慢到 44 秒，像是機器當下很卡），失敗訊息沒留住；之後單獨跑 8 次、
>   整套跑 3 次都通過，目前判斷是偶發，但若 CI 再出現要回頭查。本機 Go 沒有 cgo，`-race` 跑不了。
>   **還沒瀏覽器實測**。
>   **下次接續**：(1) 瀏覽器實測 M1——坐到桌邊按「🤖 呼叫 AI 夥伴」→ AI 坐對面、頭上名牌、招呼語
>   泡泡、面板打字有 echo、另一個分頁看得到 AI 但看不到對話、「結束對話」後 AI 消失、站著/坐沙發
>   召喚、附近沒空位的提示；(2) 決定模型與 API key 後進 M2（記得把 brain 呼叫移到 goroutine）。
>   **狀態**：M1 已 commit（`3004888`），連同前兩個 docs checkpoint（`e10bdc3`、`afb1283`）都**還沒
>   push**，等使用者說要 push 再推。PLAN §8 的模型名稱（Sonnet 5 / Haiku 4.5 / Opus 5）已過時，
>   M2 開始時改成 5.5 世代（`claude-opus-5-5` / `claude-sonnet-5-5` / `claude-haiku-5-5`）。
> - 2026-12-15：**M1 瀏覽器實測通過**（檢查清單全部 OK），使用者兩個回饋，都做了（程式碼，**還沒瀏覽器實測**）：
>   (1) **坐下才能呼叫 AI**——前端：`Game` 每幀比對 `local.seatId` 發 `onSeated`，工具列按鈕沒坐下時
>   disabled（tooltip 說明），`summonAiPartner` 也先擋；server：`addPartner` 改收 `*Client`，owner
>   `SeatID` 為空回 `errNotSeated`（「sit down first…」）。召喚後站起來 AI **不會**離開——那是 M3 的離場規則。
>   (2) **點角色看資訊 + 真人私訊**——`RemotePlayers` 存每個 avatar 最新的 `PlayerState`，`idForMesh`
>   往 parent 找到 avatar root（點名牌/視訊板也算）；`engine/profile.ts` `buildProfile` 組卡片資料
>   （狀態、舉手、位置「坐在桌 N / 沙發 / 走動中」；AI 另有 persona + 呼叫者）。為了讓**所有人**看得到 AI 的
>   persona，`PlayerState` 加 `owner`/`blurb`（只有 AI 有）進 snapshot——persona 本來就不是秘密，對話才是。
>   卡片在點擊位置旁邊（clamp 在視窗內），點別處/Esc 關閉，對方離開也自動關。私訊：新訊息
>   `{"t":"dm","to","body"}`，server `game/dm.go` 在 read lock 下送給收件人＋回送給寄件人（帶 server ts），
>   找不到人或傳給自己回 `error` 只給寄件人；AI 不是合法收件人。**不存檔**（Postgres 只存公開聊天），重連
>   id 會變，所以斷線時所有私訊分頁標成「已離開」。前端 `ui/DmPanel.tsx`（右側，AI 面板開著時往左讓位，
>   窄螢幕疊上去）+ `ui/dmThreads.ts` 純函式（開分頁、收訊息、未讀、離開）；收到私訊時面板關著就自動打開
>   但**不搶焦點**（只有自己點開才 focus 輸入框）；工具列有私訊後才出現「💬 私訊」+ 未讀紅點。
>   **測試**：Go `partner_test` 改成先坐下再召喚，加「站著召喚被擋」與 snapshot 帶 owner/blurb；新增
>   `dm_test.go` 2 個（只送收件人＋回送、不外洩給第三人、找不到人/傳給自己）；vitest 新增 `profile` 5 個、
>   `dmThreads` 7 個，共 53 個。全綠：realtime `gofmt`/`vet`/`test`，web `typecheck`/`lint`/`vitest`/`build`。
>   同日第二輪回饋：(a) 點角色有出現卡片，但**私訊沒辦法用**；(b) 想要**點很多人都在同一個視窗、下面用分頁
>   切換**。(a) 用實際 build 的 server + 兩條 WebSocket 測過私訊收送與回送都正常，最可能是使用者那邊的
>   Go server 沒重啟（舊 server 不認得 `dm` 會直接忽略，而前端原本只靠 echo 顯示自己的訊息 → 看起來毫無
>   反應）。補上**送出狀態**：自己的訊息先顯示「傳送中…」，echo 回來才確認；5 秒（`DM_ACK_TIMEOUT_MS`）
>   沒 echo 標「⚠ 沒送出」並提示「對方可能已離開，或 Go server 還沒重新啟動到最新版」；server 回 error
>   也把該人所有 pending 標失敗。(b) 拿掉浮動卡片 `ProfileCard` 和獨立的 `DmPanel`，合成一個
>   **`ui/PeoplePanel.tsx` 人物視窗**（右側，AI 面板開著時往左讓位）：點過的每個人一個分頁、分頁列在
>   **下方**、每個分頁可 × 關掉；真人分頁 = 資訊 + 私訊對話，AI 分頁 = persona + 呼叫者（自己的 AI 可打開
>   對話）。點別處**不再**關視窗（走路時會很煩），只有 ✕ 收起；收起後工具列「👥 人物」+ 未讀數可再打開。
>   切換分頁時用 `Game.profileOf(id)` 重新抓一次最新資訊（卡片內容不是即時的）。狀態邏輯在
>   `ui/peopleTabs.ts` 純函式（取代 `dmThreads.ts`），vitest 9 個，共 55 個全綠；typecheck/lint 通過。
>   **下次接續**：(1) **先重啟 Go server**，瀏覽器實測——站著時 AI 按鈕灰掉、坐下可按；連點好幾個人 → 同一個
>   視窗多個分頁；兩個分頁互相私訊（第三個看不到）、傳送中→確認、未讀數、對方離開後顯示已離開；
>   (2) 決定模型與 API key 後進 M2。
>   **狀態**：以上（坐下才能呼叫 + 人物視窗 + 私訊）已 commit（`7ca8d96`）。
> - 2026-12-15（續）：**瀏覽器實測通過**（坐下才能呼叫、人物視窗多分頁、私訊收送/確認/未讀/離開都 OK），
>   全部 push 到 origin/main。**下次接續**：決定模型（Opus 5.5 / Sonnet 5.5 / Haiku 5.5）與 API key 後進
>   **M2**——先把 brain 呼叫移到 goroutine，再接 Anthropic Go SDK；順手更新 §8 過時的模型名稱。
> - 2026-12-16：**M2 第一步——接免費本機模型 Ollama**（程式碼，**還沒瀏覽器實測**，使用者還沒裝 Ollama）。
>   使用者問能不能用免費的（ChatGPT / Gemini）：OpenAI API 基本上沒有免費額度；Gemini 有免費額度但有次數
>   上限、免費版資料可能被拿去用；Ollama 本機完全免費。使用者選 **Ollama 先做**（目標是學技術，之後再接
>   Gemini/Claude 比較各家 API）。使用者電腦：i3-6100、16 GB RAM、只有 Intel 內顯 → 只能 CPU 跑，
>   預設模型 `llama3.2:1b`。
>   **Go**：`internal/ai/prompt.go`——跟廠商無關的 `SystemPrompt`（persona、1–3 短句、日常英文、追問一題、
>   錯誤用「換句話說正確版」帶過不說教、對方講別的語言就用簡單英文鼓勵、不承認是 AI）、`GreetingMessages`
>   （補一句 user cue，有些模型只有 system 會講不出東西）、`ReplyMessages`（只送最近 N 句，開頭不是 user
>   的句子丟掉）、`CleanReply`（去 `<think>`、markdown、外層引號；被 token 上限截斷時切回最後一個完整句子）。
>   `internal/ai/ollama.go` `OllamaBrain`——非串流 `POST /api/chat`，`num_predict` 預設 120、只送最近 12 句
>   （CPU 上 prompt 越短越快），錯誤訊息帶出 Ollama 的原因（模型沒 pull、server 沒開）。
>   **brain 呼叫移出 readPump**：每次 Greeting/Reply 開 goroutine；`partner` 加自己的 `mu` 保護
>   `busy`/`history`；同一時間只一個呼叫（召喚時建立就是 busy，等招呼語）；思考中再 `say` 回
>   `errPartnerBusy`；失敗時把沒被回答的那句從 history 拿掉（重送不會重複）；結果用新的
>   `Room.sendForPartner`（在 `r.mu` read lock 下送、先確認夥伴還在，所以思考中按結束 → 晚到的回話丟掉，
>   也不會跟 `remove()` 關 channel 競爭）。招呼語失敗現在會回 `errNoGreeting`（前端才能停掉「正在想」）。
>   `Room.SetBrain(brain, timeout)`；`main.go` `brainFromEnv`：`AI_BRAIN=ollama|echo`（預設 echo）、
>   `OLLAMA_URL`、`OLLAMA_MODEL`、`OLLAMA_MAX_TOKENS`、`AI_TIMEOUT_SEC`（ollama 預設 120 秒——CPU 第一句
>   要載入模型）；啟動 log 印出用哪個 brain。`.env.example` 補上說明。
>   **前端**：`aiThinking` 狀態——召喚成功或送出後顯示閃爍的「X 正在想…」，送出鈕 disabled（輸入框不鎖，
>   可以先打下一句）；收到 `aiSay`、錯誤（busy 除外）、夥伴離開、斷線都會清掉。
>   **測試**：`ai` 新增 `ollama_test.go` 5 個（假 Ollama server 驗 request 形狀/persona/歷史視窗、招呼 cue、
>   404 錯誤訊息、清完是空的、連不上提示、`CleanReply` 各種情況）；`game` 新增 2 個（用 `gatedBrain` 卡住
>   大腦：思考中 say 被拒、同時聊天照常；思考中結束對話 → 晚到的招呼語不送出）。全綠：`gofmt`/`vet`/
>   `go test ./...`（game 連跑 3 次）、web `typecheck`/`lint`/`vitest(55)`/`build`。§8 模型名稱更新成 5.5 世代。
>   **下次接續**：(1) 使用者安裝 Ollama → `ollama pull llama3.2:1b` → `realtime/.env` 設 `AI_BRAIN=ollama`
>   → **重啟 Go server** → 瀏覽器實測（招呼語、正在想…、回話品質與速度、思考中按結束）；依實測調 prompt /
>   token 上限 / 模型大小；(2) 之後接 Gemini 或 Claude 當第二個 brain；(3) M3 離場規則。
> - 2026-12-16（續）：使用者裝好 Ollama 0.40.22，`ollama pull llama3.2:1b`，`realtime/.env` 設
>   `AI_BRAIN=ollama`。直接打 `/api/chat` 量速度：冷啟動（載入模型）47 秒、之後一句約 1.7 秒（Ollama 閒置
>   5 分鐘會卸載模型，下次又是冷啟動——在 120 秒 timeout 內）。**瀏覽器實測通過**，commit 並 push。
>   **下次接續**：依使用感受調 prompt / 換 3B 模型；接 Gemini 或 Claude 當第二個 brain；M3 離場規則。
> - 2026-12-16（續二）：**第二個 brain——Gemini 免費版**（程式碼，**還沒實測**，使用者還沒申請 key）。
>   查官方文件（2026-12）：免費額度可用的文字模型有 gemini-4-hydrogen、3.8/3.6-flash、3.5/3.1-flash-lite、
>   3-flash-preview、2.5-flash-lite；免費版資料「會被用來改進產品」。Google 另有新的 Interactions API
>   （可存 server 端對話），但 `generateContent` 仍是正式端點、跟 Ollama 一樣是無狀態整段送，學習比較用它。
>   預設 `gemini-3.5-flash-lite`（便宜、預設思考 minimal＝回得快）。
>   `internal/ai/gemini.go` `GeminiBrain`——`POST /v1beta/models/{model}:generateContent`，key 放
>   `x-goog-api-key` header（不進 URL/log）；system → `systemInstruction`、assistant → role `model`；
>   `GEMINI_THINKING_LEVEL` 有設才送 `thinkingConfig.thinkingLevel`（2.x 模型送了會錯）；跳過 `thought`
>   parts；`MAX_TOKENS` 走 `CleanReply` 截斷處理；`promptFeedback.blockReason` 與 Google 錯誤格式都轉成錯誤。
>   **429 → `ai.ErrRateLimited`**，game 用 `brainErr` 對應成給使用者的「free quota — wait a minute」。
>   跟 Ollama 的差別（學習筆記）：Ollama 用 OpenAI 式 `messages[]` + role assistant、system 混在訊息裡；
>   Gemini 用 `contents[].parts[]`、role `model`、system 獨立欄位，認證用 header key，有配額/安全過濾要處理。
>   `main.go`：`AI_BRAIN=gemini` + `GEMINI_API_KEY`（沒 key 退回 echo）、`GEMINI_MODEL`、`GEMINI_MAX_TOKENS`
>   （預設 256，思考 token 也算在內）、timeout 預設 30 秒。
>   **測試**：`gemini_test.go` 3 個（request 形狀/path/key 只在 header/roles/無 thinkingConfig、thinkingLevel
>   透傳、各種錯誤含 429→ErrRateLimited）；game 新增 1 個（額度用完的錯誤訊息）。全綠。
>   **下次接續**：使用者到 aistudio.google.com/apikey 建 key → `.env` 設 `AI_BRAIN=gemini` + key → 重啟 →
>   實測並跟 Ollama 比較品質/速度。
> - 2026-12-16（續三）：**自動備援** `internal/ai/fallback.go` `FallbackBrain`——本身也是 `Brain`（game 不知道有
>   兩個）：先問 Primary，失敗就問 Secondary。Primary 有自己的 timeout（預設＝它平常的上限，Gemini 30 秒），
>   整體上限＝Primary + Secondary 的上限（Gemini 30 + Ollama 120 = 150 秒），慢的 Primary 吃不掉備用的時間；
>   caller 的 ctx 已結束就不再備援；Primary 回 `ErrRateLimited` → 冷卻 60 秒直接用 Secondary（一般錯誤每次都
>   重試 Primary）。`main.go` 拆成 `namedBrain(name)`，`AI_FALLBACK=ollama` 開啟（跟 AI_BRAIN 相同或主腦是
>   echo 時忽略）；`AI_TIMEOUT_SEC` 改成覆寫整體上限。測試：`fallback_test.go` 5 個（優先 Primary、錯誤就
>   備援、429 冷卻與恢復、Primary 卡住不拖垮備用、caller 放棄就不備援）。**端對端實測**：build 出 server、
>   `AI_BRAIN=gemini` + 假 key + `AI_FALLBACK=ollama`，node WebSocket 腳本召喚 → log 顯示 Gemini 400
>   「API key not valid」→ 改用 Ollama，51 秒（冷啟動）收到招呼語。Gemini 本身還沒用真 key 測過。
> - 2026-12-16（續四）：使用者在 AI Studio 建 key。第一把建在**已連帳單帳戶的專案（Billing Tier = Tier 1
>   ＝付費、會扣款）**——Google 專案一連帳單就不是免費額度。改在**沒連帳單的新專案**建 key（Billing Tier 顯示
>   **Free tier**）。`.env` 設 `AI_BRAIN=gemini` + `GEMINI_API_KEY` + `AI_FALLBACK=ollama`，**實測 OK**，
>   Gemini brain + 自動備援 commit 並 push。額度規則（官方 rate-limits 頁）：RPM / TPM / RPD 三種、碰到任一
>   就 429；每日額度**太平洋時間午夜**重置；**以專案計**不是以 key 計；各模型實際數字官方頁沒列，要看
>   aistudio.google.com/rate-limit。
>   **下次接續**：(1) 看 rate-limit 頁的實際免費額度與用量（gemini-3.5-flash-lite），評估一天能聊多少句；
>   (2) 視需要調 prompt（Gemini 比 1B 聰明，可加當輪 TOPIC 當上下文）；(3) M3 離場規則（站起來/走開後 AI
>   離開、全場 AI 數上限）。提醒：第一把 Tier 1 的 key 若不用，建議到 AI Studio 刪掉，避免誤用而扣款。
> - 2026-12-17：**AI 夥伴 M3——離場規則與上限**（瀏覽器實測 OK，已 commit）。
>   **道別就走**（`internal/ai/farewell.go`）：三種訊號任一成立——(a) system prompt 要模型道別時句尾加
>   `[BYE]`（`SplitFarewell` 拿掉再顯示，能抓委婉的結束）；(b) 使用者那句符合道別關鍵字 `SoundsLikeGoodbye`
>   （刻意窄：誤判會讓 AI 聊到一半走掉，比漏判糟——「nice to see you」「I'm off work」都不算；含中文再見/掰掰/
>   先走了）；(c) **AI 自己的回話**符合道別關鍵字（實測 llama3.2:1b 對「I should get back to my work now」沒加
>   標記、卻回了「goodbye」）。走之前 `p.leaving` 拒絕再 say（`errPartnerLeaving`），留 5 秒
>   （`farewellDelay`）讓泡泡看得到再離開。用模型 `[BYE]` 標記而非結構化輸出：Ollama/Gemini 都適用、不用改 Brain 介面。
>   **走開太久就走**（`internal/game/leave.go`）：`Run` 每秒 `sweepPartners`；owner「離開」＝站著，或坐著但離
>   AI 超過 4.5 m（別桌）；離開且最後一次跟它說話都超過 **90 秒**（`partnerIdle`）就走；遠處用面板講話會重新
>   計時、回到旁邊坐下則整個歸零。`awaySince`/`lastTalk` 受 `r.mu` 保護（鎖順序 r.mu → p.mu，沒有反向）。
>   自己離開時送 owner `{"t":"aiPartner","name":"Emma","body":"farewell"|"idle"}`，前端跳通知說明原因。
>   **上限**：全場 AI ≤ 座位一半＝`roomSeatCount`(49，**要跟 environment.ts 同步**)/2＝24，滿了回
>   `errRoomFull`；「真人 ≥ AI」本來就成立（每人最多一位、owner 走 AI 跟著走），不另外檢查。前端按鈕沒有
>   預先灰掉（實務上要 24+ 人才會碰到，server 的錯誤訊息就夠）。`removePartner(ownerID, want)` 加身分比對，
>   計時器不會誤刪新召喚的夥伴；`sendForPartner` 抽出通用 `sendToPlayer`。
>   **測試**：`ai` 新增 2 個（標記解析、道別關鍵字正反例）；`game` 新增 `leave_test.go` 3 個（道別→拒絕再說→
>   通知 owner＋其他人看到 leave；坐著不走/站著但講話不走/回座歸零/別桌滿 90 秒才走；滿額拒絕）。全綠，game
>   連跑 3 次。**Ollama 實測**（腳本 4 句對話）：一般對話沒誤判，委婉道別後 5 秒收到 `farewell`。
>   **瀏覽器實測**（Gemini 大腦）：道別後 5 秒離開＋通知 ✅；站起來走開後因 idle 離開 ✅，但體感比 90 秒久——
>   log 只記離開、看不出計時何時開始（遠處用面板講話會重算），所以 sweep 在「owner 離開／回來」時各印一行 log。
>   **下次接續**：(1) 看 log 裡 `went away` 到 `left on its own (idle)` 是否約 90 秒；(2) 查 Gemini 免費額度；
>   (3) M4（依程度調難度、換輪跟著換話題、AI 外觀區分）。
> - 2026-12-18：M3 的 idle 計時 log 實測約 90 秒 ✅。**AI 夥伴 M4——程度、當輪話題、外觀**（瀏覽器實測 OK，
>   已 commit）。
>   **Brain 介面加 `ai.Setting{Level, Topic}`**（`internal/ai/setting.go`）：Persona 是「它是誰」（不變），Setting
>   是「這段對話現在的狀況」（會變），每次 Greeting/Reply 都帶最新的，所以換程度、換輪下一句就生效。
>   **程度**：初級／中級／高級，`levelGuide` 換掉 system prompt 裡跟程度有關的幾行。實測 llama3.2:1b 被要求
>   「簡單」時會**模仿學習者的破英文**（"Me like cooking too"），所以初級特別加「簡單但文法一定正確、不要學對方的錯」，
>   重測後正常；高級會自然用慣用語（"a lot on your plate"）。前端聊天面板上方「我的程度」選單，存 localStorage，
>   summon 時帶 `level`、聊到一半換送 `{"t":"ai","action":"level"}`。
>   **當輪話題**：`currentTopic()` 讀 session 快照（session 自己的鎖，不在 r.mu 底下呼叫）；system prompt 加
>   「這輪話題是 X，適時帶回、但學習者想聊別的就跟著」。**換輪主動提**（`internal/game/topic.go`）：
>   `broadcastSession` → `noteSession` 比對上次的話題，變了就對每位 AI 發一次 `ai.TopicCue`（新的
>   `SpeakerCue`：送給模型當 user 位置的舞台指示，但**不存進 history**）；AI 正在回話或道別中就跳過（下一句
>   自然會帶 Setting 裡的新話題）；失敗只記 log、不通知（使用者沒問什麼）。因為 AI 可能連講兩句（回話＋提新話題），
>   `ReplyMessages` 把相鄰同角色訊息合併，避免某些 API 要求 user/assistant 交替。
>   **外觀**：`partnerColors` 8 色，新 AI 拿目前最少人用的顏色；web `createAvatar(..., {ai:true})` 頭上加發光
>   光環（torus、unlit、不投影），名牌底色改成它自己的顏色、往上移一點讓出光環。
>   **測試**：ai 新增 4 個（同角色合併、prompt 跟著 Setting、ParseLevel…）；game `topic_test.go` 3 個（程度傳到
>   brain 且可中途換、開始/下一輪 AI 主動提話題且回話帶 Topic、顏色分散）。全綠、連跑 3 次；web typecheck/lint/
>   vitest 57/build 過。**Ollama 腳本實測**：初級→高級→開活動→初級，四段都照預期。
>   **下次接續**：(1) 重啟 Go server → 瀏覽器實測：面板換程度、主持人開活動/下一輪時 AI 主動提話題、
>   兩位以上 AI 顏色不同且有光環；(2) 測完 commit/push；(3) 之後：AI Host（§8.1）或規則 NPC（§8.3）。
> - 2026-12-18（續）：M4 瀏覽器實測 OK（兩位 AI 同色是因為 `go run` 還是 M4 前啟動的舊版，重啟就好）。
>   使用者回報 AI 面板擋住主持人面板，並附 SpotVirtual 截圖希望參考它的排版與選單——**UI 改版**（瀏覽器實測 OK、
>   已 commit）。只參考版面模式（底部工具列、往上彈的選單、右側聊天欄、頭像選單），外觀、文字、品牌都是我們自己的。
>   **底部工具列** `ui/BottomBar.tsx`（取代四個角落散落的 Hud 按鈕、StatusBar、DeviceMenu、主持按鈕）：左邊房間名＋
>   連線狀態＋線上人數＋語音圓點；麥克風／鏡頭／分享螢幕（關著是紅色斜線圖示）；😊 表情、✋ 揮手／舉手、🤖 AI、
>   🎓 主持、⋮ 更多（視角、裝置、操作說明）；右邊 💬 聊天（未讀數）、👥 人物、頭像選單（狀態、耳機模式）。
>   通用元件 `ui/BarMenu.tsx`（按鈕＋往上彈的 popover，點外面或 Esc 關；`keepMounted` 讓主持面板關掉時打到一半的話題不會消失）；
>   tooltip 用 CSS `data-tip`。圖示改用 `lucide-react`（ISC 授權，新依賴）。
>   **房間聊天改成右側整條聊天欄**（`ui/Chat.tsx`，寬螢幕 ≥1100px 預設打開；收起時新訊息算未讀，進房重播的歷史不算）。
>   AI 面板／人物視窗的右邊距改用 CSS 變數 `--dock-right`，聊天欄打開時自動讓到它左邊——主持面板在工具列裡，
>   從此不會再跟它們疊在一起（先前加的 `host__panel--shifted` 就拿掉了）。Hud 只剩對話區提示。
>   **檢查**：web typecheck/lint/vitest 57 過（沒有能截圖的瀏覽器工具，畫面要使用者看）。
>   **下次接續**：(1) 瀏覽器看新排版：每個按鈕的 tooltip 和選單、聊天欄開關與未讀數、AI 面板讓位、窄視窗；
>   (2) 沒問題就 commit/push（M4 和改版一起）；(3) 可再參考的：左側成員名單（線上的人＋AI，點了開資料）。
> - 2026-12-18（續二）：使用者再附 SpotVirtual 截圖（左側成員名單、點人後私訊出現在右側欄、可放大到中間），
>   問跟其他人／AI 的對話能不能這樣呈現——**對話整合**（瀏覽器實測 OK，跟 M4、UI 改版同一個 commit）。
>   **一個 `view` 管右側欄**（`ui/convView.ts`：`room` | `person(id)` | `ai`，null＝收起）：`ui/Conversation.tsx`
>   一次顯示一段對話，訊息統一成「名字＋時間、同一人 5 分鐘內的連續訊息合併」的樣式；標頭有放大（⤢，蓋住中間、
>   寬螢幕限 900px 行寬）和收起。**取代**浮動的 AiPartnerPanel、PeoplePanel（分頁）和上一版的 Chat 側欄。
>   **左側成員名單** `ui/MemberList.tsx`：房間聊天、真人（含自己、狀態圓點、✋）、AI 夥伴（標你的／誰的）、
>   已離開但有私訊的人；每列有未讀數。資料來自 Game 新的 `onRoster`（快照裡名單、名字、狀態、座位、owner 有變才發，
>   不是每個 tick）。私訊資料結構沿用 `peopleTabs.ts`（pending/failed/gone 邏輯不變），只是不再有分頁 UI。
>   未讀：房間／AI 不在畫面上就累加，私訊沿用 receiveDm 的 viewing 判斷；工具列 💬 顯示全部未讀總和。
>   右側欄收起時有人私訊 → 自動打開到那段（不搶焦點），跟舊人物視窗行為一致。狀態（status）從 BottomBar 提到 App，
>   成員名單才能顯示自己的狀態。工具列「人物」改成「成員」開關左側名單。
>   Windows 檔名不分大小寫：`conversation.ts` 跟 `Conversation.tsx` 撞名，型別檔改叫 `convView.ts`。
>   **檢查**：typecheck/lint/vitest 59 過。
>   **下次接續**：(1) 查 Gemini 免費額度；(2) AI Host（§8.1，主持人帶活動、宣布換輪）或規則 NPC（§8.3）；
>   (3) 成員名單可再加：點自己開個人選單、在名單上直接看到 AI 是誰的、搜尋。
> - 2026-12-21：查了 Gemini 免費額度（使用者附 AI Studio 截圖）：`gemini-3.5-flash-lite` 上限 RPM 15 / TPM 250K / RPD 500，
>   過去 28 天最高 3 / 764 / 12，很夠用；最可能撞到的是多個 AI 同時聊天時的 RPM 15，撞到會自動改用 Ollama。
>   上方「Prepay credits depleted」是另一個付費帳單帳戶的提醒，跟免費專案無關。
>   **AI 主持人 v1（§8.1）**：主持面板「🎙 AI 主持人」勾選（預設開），開始活動時送 `aiHost: true`。
>   伺服器 `game/announce.go` 的 `hostTracker`（在 `topicMu` 下）從每次 broadcastSession 的狀態判斷「開場／新一輪／結束」，
>   `hostTick` 每個 room tick 判斷剩 2 分鐘提醒（每輪 ≥5 分鐘才有、每輪一次）。台詞由 `ai/host.go` 產生：
>   新介面 `ai.Writer`（`Complete(ctx, []Message)`，Ollama/Gemini/FallbackBrain 都實作，EchoBrain 沒有）、
>   `HostMessages` 只給事實（輪數、話題、剩幾分鐘）、`HostTemplate` 是保底台詞。大腦失敗或超過 20 秒就說模板。
>   每句有 seq，寫好時已有更新的宣布（例如主持人連按下一輪）就丟掉舊的。台詞以 `ai-host`／「AI Host」進房間聊天
>   （有存 DB 就會被重播），前端在聊天欄用金色標出，並在工具列上方顯示字幕（`HostCaption`，10–25 秒依長度）。
>   換桌提示的說法跟原本的通知一致：「黑椅的人可以移到下一桌，自行決定」。
>   **實測台詞**：Gemini 每句 <1 秒，短且照指示；Ollama llama3.2:1b 每句 4–7 秒（第一次載入模型 42 秒，會超時改用模板），
>   比較囉嗦但內容對。prompt 已限制 ≤3 句、<50 字、不自我介紹、不亂講時段（1b 會說 good morning）。
>   **檢查**：gofmt/vet/go test 全過（新增 ai/host_test、game/announce_test）；web typecheck/lint/vitest 59 過。
>   **瀏覽器實測 OK、已 commit。**（第一次測到「wrong host key」是金鑰欄空著——換了埠或無痕視窗，localStorage 沒帶過去。）
>   **下次接續**：(1) （已完成）瀏覽器實測：開始活動（可用 0.5 分鐘短輪看開場／換輪／結束；提醒要用 ≥5 分鐘的輪，或按 +分鐘），
>   看聊天欄和字幕；記得重啟 `go run`；(2) 之後：AI 主持人 v2（TTS 語音廣播、AI 產生話題）或規則 NPC（§8.3）。
> - 2026-12-21（續）：規則 NPC（§8.3）第一步——使用者附 SpotVirtual 截圖（房間開一扇門、外面一條木頭走道當入口，
>   講解員站在那裡，地上有提示字），希望照這樣做。**入口＋講解員**（只參考版面，外觀文字都是自己的）：
>   - `engine/layout.ts`（新，純函式）：房間、東牆門口（寬 2.6、高 2.7）、門外走道（x 14.15–26, z ±3）用三個重疊的矩形表示；
>     `walkableRects(inset)`、`clampToRects`（不在任何矩形裡就推到最近的點，撞牆會沿牆滑）、`insideAny`、`boundsOf`。
>     `ROOM_HALF_X/Z` 搬到這裡（environment.ts 轉出口，舊 import 不用改）。出生點 `SPAWN` 改到走道尾端 (23.5, 0)，
>     server `client.go spawnX` 跟著改。
>   - LocalPlayer 的邊界從單一矩形換成 `clampToRects`；navmesh 加 `inside` 判斷，網格建在外框上、不在地板上的格子挖掉。
>   - 東牆拆成門兩側＋門上方三塊（`faceUV` 依長度裁貼圖，磚塊大小一致）；室內地板縮到牆外緣，外面是草地（不可點）。
>   - `engine/entrance.ts`（新）：木板走道（DynamicTexture 畫木紋）、白色門框和打開貼在外牆的門、兩段地上提示字
>     （平躺的 plane，朝西閱讀）、兩塊立牌（歡迎／第一次來？點 Guide）、12 棵低多邊形樹、講解員（橘色 avatar＋藍帽＋
>     「ℹ️ Guide · 點我看規則」名牌）。講解員和立牌柱子是障礙物（跟桌子一樣擋路、navmesh 繞開）。
>   - 點講解員 → `ui/GuideCard.tsx` 規則卡（8 條，中英對照，Esc／點外面關）。目前是固定文字，還不會用 AI 回答問題。
>   - **檢查**：typecheck/lint/vitest 65 過（新增 layout.test、navmesh「從走道穿過門進咖啡廳」）；go test 過。
>     沒有能截圖的工具，畫面（門、走道、字的方向、樹）要使用者看。
>   **瀏覽器實測 OK、已 commit。**
>   **下次接續**：(1) 下一步 §8.3 後半：講解員用 AI 回答問題（知識只來自規則表），走近自動打招呼。
> - 2026-12-21（續二）：使用者列優先順序後選「Guide 先」——**§8.3 後半完成**（瀏覽器實測 OK、已 commit）。
>   - 規則搬到伺服器 `game/guide.go` 的 `GuideRules`（9 條，icon／中文／英文，多一條麥克風鏡頭），卡片跟 AI 用同一份。
>     協定 `{"t":"guide","action":"rules"}` → `{"t":"guide","rules":[…]}`；`{"t":"guide","action":"ask","body":"…"}` →
>     `{"t":"guide","body":"…"}` 或 `{"error":…}`，只回給問的人。
>   - 每條連線一個 `guideChat`（自己的鎖）：保留最近 12 句、同時只能一題（busy）、兩題至少隔 2 秒（共用免費額度），
>     問題截 300 字；答不出來就把那題從歷史拿掉（重問不會重複）。大腦不是 `ai.Writer`（echo）就回「AI 關閉，看規則卡」。
>   - `ai/guide.go`：`GuideMessages` 的 system prompt 只放英文規則清單，規則沒有就說 I'm not sure、請問主持人或聊天室；
>     中文提問就先英文再繁中；明講「虛擬咖啡廳沒有真的餐點、營業時間」。`GuideAnswer` 送最近 8 句。
>   - 前端：`GuideCard` 規則改從伺服器拿（每次打開都要一次，很小），下面加問答區（三個範例問題可以直接點、等待中、錯誤）。
>     走近 4 公尺內 Guide 頭上出現固定的招呼泡泡，離開 5.5 公尺才收（中間留緩衝不會閃）。
>   - **實測回答**：Gemini 每題 <1–3 秒，只照規則答、問咖啡和營業時間會說不確定、中文問題英文＋繁中都對。
>     Ollama 1b 原本會亂編（「咖啡 7、8 點打烊」），加了「沒有真的餐點／營業時間」和 I'm not sure 後不再亂編；
>     **但中文問題答得很爛**（「白椅 sits down」），這是 1b 模型能力，prompt 救不了——Gemini 是主大腦，先記成已知限制。
>   - **檢查**：gofmt/vet/go test 全過（新增 ai/guide_test、game/guide_test：規則卡、帶規則的 prompt、太快被擋、echo 時關閉）；
>     web typecheck/lint/vitest 65 過。
>   **下次接續**（2026-12-21 收工時的優先順序）：
>   (1) **AI 產生話題**（§8.4，下一個）：主持面板一個按鈕，選程度／方向 → 產生一組話題卡（標題 | 短文 | 問題…，
>   直接填進話題欄，主持人可再改）；用 `ai.Writer`，echo 時按鈕停用。
>   (2) 攝影機遇牆淡出（有了室外走道更需要）。
>   (3) 部署＋訪客連結（Cloudflare Pages + Fly.io，要使用者註冊帳號；正式給人用前 Gemini 免費版會拿資料訓練，要換）。
>   (4) 對話後回饋報告（§8.4）→ (5) 真角色模型 → 之後：帳號、AI 語音（Phase 3）、白板嵌入、成員名單小改進。
>
> - 2026-12-22：**AI 產生話題（§8.4）**（瀏覽器實測 OK、已 commit）。主持面板話題欄下方：程度選單＋主題輸入＋「✨ AI 產生 N 個話題」
>   （N＝輪數，最多 8），結果**加在**話題欄現有內容下面（用原本的 `標題 | 文章 | 問題…` 語法），開始前可改。
>   - 協定：host action `topics`（要主持金鑰；`level`、`body`＝主題、`rounds`＝張數）→ 只回給要的人
>     `{"t":"hostTopics","lines":[…]}` 或 `{"error":…}`；金鑰錯也回 `hostTopics`（不是 hostResult），等待中的面板才收得到。
>     全房同時只能有一個在寫（`writingTopics` atomic），逾時 max(60s, brainTimeout)。前端 `Game.hostTopics()` 回 Promise（150 秒逾時）。
>   - `ai/output.go`：`WithLongOutput(ctx, maxTokens)`——用 context 告訴大腦「這次要長文、保留換行」（聊天回覆平常會被
>     CleanReply 壓成一行、截 600 字）；Gemini／Ollama 都看它，FallbackBrain 直接傳 ctx，不用改介面。
>   - `ai/topics.go`：prompt 要求每張一行、固定格式、依程度（CEFR）調整、避開政治宗教；`ParseTopicLines` 清掉編號／markdown／
>     `Title:` 標籤、去重複、每段截長度（標題 100、引言 300、問題 150×4），沒有標題＋引言＋至少一題的行丟掉；
>     小模型會把一張卡在標題後斷行，以 `|` 開頭的行接回上一行。`event` 的 `maxTopicLineRunes` 800 → 1100，長卡才不會被截。
>   - **實測**：Gemini 初級 4 張 7 秒、高級（technology and work）3 張很好；一次遇到 Google 503（高負載，正式會改用 Ollama）。
>     Ollama 1b 很弱：初級只寫出 2 張、引言是問題；高級把卡斷行（已修）。先記成已知限制。
>   - **檢查**：gofmt/vet/go test 全過（新增 ai/topics_test、game/topics_test）；web typecheck/lint/vitest 65 過。
>   **下次接續**：(1) 攝影機遇牆淡出；(2) 部署＋訪客連結；(3) 對話後回饋報告。
> - 2026-12-22（續）：**攝影機遇牆淡出**（瀏覽器實測 OK、已 commit）。四面牆各自一份材質（`wallMat.clone`），environment 回傳
>   `walls`（每面的盒子＋材質）。每幀從攝影機到自己頭（y 1.4）拉一條線段，`engine/wallFade.ts` 的 `segmentHitsBox`
>   （slab 測試，純函式）判斷穿過哪面牆，那面 alpha 平滑降到 0.18，不擋了再回 1（`stepAlpha`，指數趨近、接近就停在目標）；
>   還在變就 bump 讓 render-on-demand 繼續畫。第一人稱一律不淡。牆上掛的東西（黑板、大螢幕、門框）不跟著淡——
>   看起來像浮在半空，先這樣，使用者覺得怪再處理。**檢查**：typecheck/lint/vitest 72 過（新增 wallFade.test 7 個）。
>   使用者截圖：角色的影子出現在東牆外側、門上方很高的地方。原因是陰影用的 **blur ESM（指數陰影貼圖）會漏光**：
>   在光源視角下「比遮擋物稍微靠近太陽」的面也會被算暗；加了室外入口和樹以後陰影範圍變大，深度被壓縮，漏得更明顯。
>   改成 **PCF**（`usePercentageCloserFiltering`、QUALITY_MEDIUM，貼圖 1024→2048），正確比較深度、邊緣仍然柔和。
>   **下次接續**：(1) 部署＋訪客連結；(2) 對話後回饋報告；
>   (3) 真角色模型。
> - 2026-12-22（續二）：**對話後回饋報告（§8.4）**（瀏覽器實測 OK、已 commit）。使用者選先做這個（部署往後）。
>   - AI 對話側欄：👋 旁邊加「📝 回饋報告」；夥伴離開後側欄**保留剛才的對話**＋同一顆按鈕（`lastAi`，下次呼叫才換掉）。
>     道別的通知提示可以看回饋。結果用 `FeedbackCard` 燈箱：總結、要改的句子（刪除線 → 綠色更好的說法＋中文原因）、
>     好用的說法、單字（中文意思）、小建議。錯誤顯示在 AI 對話的錯誤列。
>   - 協定：`{"t":"ai","action":"feedback"}` → 只回給本人 `{"t":"aiFeedback","feedback":{…}}` 或 `{"error":…}`。
>     伺服器在 `removePartner` 時把夥伴存到 `r.lastPartner[owner]`（斷線才刪），所以離開後還能要回饋；每人同時一份（`feedbackBusy`）。
>   - `ai/feedback.go`：「老師」prompt 只改 Learner 的句子、依程度調整、原因與意思用繁中；要 JSON。新增 context 選項
>     `WithJSON`（Gemini `responseMimeType: application/json`、Ollama `format: json`）＋`WithLongOutput(1800)`。
>     `ParseFeedback`：容忍 code fence、清長度、去重複；丟掉 said＝better、**不是學生真的說過的句子**（正規化後比對）、
>     以及**照抄 prompt 樣板的值**（1b 會回「its meaning in Traditional Chinese」）；什麼都不剩就 ErrBadFeedback。
>   - **實測**：Gemini 6 秒，抓到 4 個錯（like go → like going、go → went、Is very → It's very / was tired、try climb → try climbing），
>     中文解釋清楚、說法和單字合適（有一個簡體字「词」，小事）。Ollama 1b 只會照抄樣板 → 現在會被擋成「再試一次」。
>     這幾次 Gemini 常遇到 503 high demand，重試就好；正式要考慮 Gemini 503 時先重試一次再換 Ollama。
>   - **檢查**：gofmt/vet/go test 全過（新增 ai/feedback_test、game/feedback_test：離開後還能要、沒說話、echo 關閉）；
>     web typecheck/lint/vitest 72 過。
>   - 實測時一開始卡在「正在寫回饋…」——沒重啟 `go run`，舊伺服器忽略未知 action。前端加 100 秒逾時，提示可能要重啟伺服器。
>   **下次接續**：(1) 部署＋訪客連結；(2) 真角色模型。
> - 2026-12-22（續三）：**部署（Render 免費版）**（2026-12-24 已上線，使用者實測 OK）。使用者選「先 Render、之後轉 Fly」
>   （Fly 約 US$2/月，11 月新出 Free plan 未確認內容；Render 免費但 15 分鐘沒流量會睡、喚醒約 1 分鐘）。
>   **改成一個服務**（不再是 Cloudflare Pages＋Fly 兩個）：Go 伺服器設 `STATIC_DIR` 時直接提供 `web/dist`
>   （index.html no-cache、`/assets/*` immutable），網頁、`/ws`、`/token` 同源 → 不用 CORS、一個帳號。
>   - `STATIC_DIR` 設了就 `SetSameOriginOnly`：WebSocket 只收自己網站的頁面（本機實測：同源 101、別的 Origin 403）。
>   - 前端 production build 沒設 `VITE_REALTIME_URL` 時連「頁面所在網站」的 `/ws`（dev 仍是 localhost:8787）。
>   - 伺服器讀平台給的 `PORT`。瀏覽器每 4 分鐘送 `{"t":"ping"}`——Render 只看「瀏覽器送來的訊息」判斷有沒有人，
>     整桌只用語音聊、不動不打字也不會被睡掉。
>   - Gemini 遇 503/500 先等 1.5 秒重試一次（`RetryDelay`，有測試），雲端沒有 Ollama 備援所以更重要。
>   - 根目錄 `Dockerfile`（node 建 web → go 建 binary → distroless nonroot）、`.dockerignore`（排除 .env）、`render.yaml`
>     （free、singapore、healthz、secrets 用 `sync: false` 在 Render 後台填）。Docker 本機沒開，image **還沒實際 build 過**——
>     第一次在 Render build 時確認。
>   - 2026-12-24：使用者用 GitHub 登入 Render → New → Blueprint 選 repo → 後台填 5 個 secrets → Blueprint sync `8efb946`
>     建出 web service `engchatroom`，Docker build 第一次就過，`*.onrender.com` 網址實測 OK。`autoDeploy: true`：
>     之後每次 push main 都會自動重新部署（連只改文件也會，免費方案 build 幾分鐘，部署中房間會斷一下）。
>   **下次接續**：(1) 真角色模型；之後：帳號登入、AI 語音、白板、成員名單小調整；正式給真人用前把 Gemini 換付費 key。
> - 2026-12-24（續）：**真角色模型（階段 A）**（瀏覽器實測 OK、已 commit）。
>   - 素材：Ready Player Me 已在 2026-01-31 關閉，不能用。試了 Quaternius Universal Base Characters（CC0）——只有穿內衣的
>     半寫實身體、皮膚和內衣同一個材質、貼圖約 20 MB → 不適合。改用 **Kenney Mini Characters 2.0**（CC0）：Q 版、有衣服、
>     15 個角色共用 7 根骨頭（含 `head`）、每個都有同樣 32 個動作（idle/walk/sit/emote-yes…）、771 三角形、共用 10 KB 色票。
>   - `web/scripts/build-characters.mjs`（gltf-transform）：只留 idle/walk/sit/emote-yes、去 tangent、prune/dedup、
>     **要註冊 KHR_texture_transform**（不然色票 UV 會被丟掉）→ `web/public/models/characters/*.glb`（每個約 170 KB，
>     共 15 個 2.6 MB，只下載畫面上有的）。原始素材不進 git。
>   - `engine/characters.ts`：13 個一般人給玩家、robot 給 AI 夥伴（一看就是 AI、也不用猜 persona 性別）、worker 給 Guide
>     （自帶安全帽，拿掉手刻的帽子）。**角色由玩家 id 雜湊決定**（每台電腦算出一樣），階段 B 換裝時改成協定欄位。
>     `MODEL_SCALE=2.3`（約 1.55 m）；sit 動作把屁股放到地上，所以坐著時模型抬高 `SIT_LIFT=0.4` 到椅墊。
>   - `engine/avatar.ts` 改回傳 `AvatarHandle {root, setPose, setVisible, setCharacter, setColor, cheer}`：
>     先顯示原本的膠囊，模型載好才換上（載入失敗就留著膠囊）；每個 avatar 自己一份骨架和動作（`instantiateModelsToScene`）；
>     root 被 dispose 時一起清掉骨架和動作。`onAvatarsChanged(scene, bump)` 讓模型載好時 render-on-demand 會畫一下。
>   - 動作：自己 walk/idle、坐下 sit；遠端「有 seatId 且到位」sit、server 說 walk 或還在追位置就 walk；
>     emote 時播一次 emote-yes 再回原動作。idle 會動但 render-on-demand 停下時會凍結，不會讓畫面一直重畫。
>   - 實測時一開始角色停在膠囊、AI 叫不出來：昨天試部署版設的 `$env:STATIC_DIR` 還留在那個 PowerShell，
>     伺服器以為是部署版、擋掉 Vite 的 origin（403）。`Remove-Item Env:STATIC_DIR` 後重跑就好。
>   **下次接續**：(1) 階段 B 簡易換裝（選 13 個角色之一＋眼鏡等頭部配件；協定加角色欄位、存瀏覽器）；
>   之後：帳號登入、AI 語音、白板、成員名單小調整；正式給真人用前把 Gemini 換付費 key。

## Context（為什麼做這個）

`d:\engChatRoom` 目前是空目錄，要從零打造一個類似 **SpotVirtual** 的虛擬空間，用途是
**「英語口說練習咖啡廳」**：使用者操控 avatar 在 3D 場景走動，走進「對話區（conversation zone）」
或靠近他人就自動開啟語音／視訊，模擬真實咖啡廳的多人分組口說練習。

網址結構 `spotvirtual.com/@english-speaking-cafe/@party-ZMP/@cafe` 對應階層：
**組織 space / 子空間 / 房間 room**。截圖顯示至少有 `Reception` 與 `Cafe` 兩個房間。

### 關鍵結論：這是 3D，不是 2D
截圖佐證：有第一人稱視角、場景可自由旋轉／縮放／平移、透視感（近大遠小、牆面遮擋）、
low-poly 3D 模型（椅子、桌子、雪人、樹、房間結構有體積與陰影）、3D 角色可坐下並播放動作、
視訊以貼圖平面呈現在世界中（地上那張人像 = 某人的鏡頭／分享畫面）。

### SpotVirtual 實際用的技術（已查證）
- **UI：React**
- **3D 引擎：Babylon.js**（非 Three.js）。官方部落格理由：原生 TypeScript、對燈光/陰影的
  細緻控制（`ShadowGenerator` 可綁定個別物件，而非 Three.js 的 scene 級 singleton）、
  **render-on-demand**（場景很少變動時不維持固定 render loop，降低 CPU）、內建導航網格
  (navmesh) 與進階攝影機、Inspector 除錯工具、Blender addon、微軟資源支援、WebGPU 進度較前。
- React 只管 UI overlay；Babylon 用物件導向方式自行管理（**不用** react-babylonjs），
  因為每幀邏輯與系統耦合度高。
- 選擇 web 原生框架而非 Unity WASM，換取快速載入。

### 使用者已確認的方向
- 規模：先做小的 **Learning MVP**，完成後逐步擴增（本計畫分階段，MVP 就把擴增接縫留好）。
- 媒體基礎設施：用 **managed 服務**（LiveKit Cloud），不自架 SFU / TURN。
- 技術棧：**前端 TypeScript**，**realtime／遊戲伺服器用 Go**。
- 世界渲染：用遊戲引擎 → 本計畫採 **Babylon.js**（對齊 SpotVirtual）。

---

## 一、從截圖盤點要建的「場景」與「功能」

### A. 場景（3D assets）
| 區域 | 內容 |
|---|---|
| 戶外 | 雪地地面、low-poly 樹、雪人、禮物盒、天空盒；作為 spaces 之間的中庭 |
| Reception（接待室） | 小房間、門通往 Cafe、歡迎看板（地面文字貼圖）、紅/黃雪人立在門口 |
| Cafe（主廳） | 長方形房間；**編號 1–16 的雙人桌椅**（語言交換配對用）；牆上多張 `spot` 螢幕（嵌入內容）、國旗與人物海報、`TIMER` 看板顯示輪次（9:00–9:20 / 9:20–9:40 / 9:40–10:00）、白板、紅色沙發、向日葵裝飾、`規則：不能講中文，只能講英文` 標語、`TOPIC 1/2/3`、`Random Topics` 話題看板 |

建置方式：用 **glTF/glb** 低多邊形模型組場景。
- 家具/場景：Quaternius、Kenney（CC0 免費）或 Synty POLYGON（付費便宜）。
- 角色 avatar：Ready Player Me（免費 glb，含標準骨架）或自製低多邊形。
- 動作：Mixamo（idle / walk / sit / wave / clap / raise-hand）retarget 到 avatar 骨架。
- 匯出用 Babylon 的 Blender addon；glb 壓縮用 Draco / meshopt，貼圖用 KTX2/Basis。
- 每個 room 存成一份「scene 定義」：glb URL + spawn points + **seats**（每張椅子的
  position/rotation 錨點）+ **zones**（對話區的 box/polygon）+ **embed anchors**（牆上螢幕位置）。

### B. 功能清單（依截圖）
1. **移動與攝影機**：方向鍵移動 + 點地板 click-to-move（navmesh 尋路）；第一人稱／第三人稱切換；
   orbit 旋轉、滾輪縮放、平移；攝影機遇牆淡出或碰撞回收。
2. **坐下**：點椅子 → avatar 吸附到 seat 錨點、播放 sit 動作；再按鍵起身。
3. **對話區 / proximity**：進入 zone 時提示「You entered a conversation zone」；同 zone 或
   半徑內的人才互相看得到視訊、聽得到聲音；音量隨距離衰減。
4. **語音／視訊**：麥克風/鏡頭開關、裝置選擇；視訊以 billboard 貼圖平面顯示在 avatar 附近；
   螢幕分享貼到牆上 `spot` 螢幕 mesh。
5. **牆面嵌入（top toolbar 圖示）**：螢幕分享、圖片、網頁、YouTube、白板、計時器 widget、投票。
6. **房間聊天室**：每個 room 一條 chat feed（截圖 "Message Cafe"）。
7. **側邊欄**：Spaces（`輕鬆聊英文咖啡`）、Channels、Guests；房間清單（Reception / Cafe）並顯示人數。
8. **狀態與模式**：Present / In a meeting / Grabbing lunch / Focus time；Headphones Mode（靜音全部）。
9. **Avatar 自訂**：Change your avatar。
10. **Emote / 舉手**：bottom toolbar 表情、舉手。
11. **訪客邀請**：邀請連結 → `Continue` / `No thanks` 落地頁 → 以 guest 身分進入。
12. **語言交換活動模式（此用途專屬）**：輪次計時器（TIMER 看板）、到點提示換桌換夥伴、
    TOPIC 話題卡輪播、主持人開始/下一輪控制、依編號桌配對。

---

## 二、系統架構

```
┌─────────────── 瀏覽器（前端，TypeScript）───────────────┐
│  React（UI overlay：側欄/聊天/工具列/視訊格）           │
│  Babylon.js（3D 場景、攝影機、角色控制、navmesh、        │
│              render-on-demand、視訊貼圖、PositionalAudio）│
│  livekit-client（媒體）  ·  WebSocket client（狀態同步） │
└───────────────┬──────────────────────┬──────────────────┘
                │ WebSocket            │ WebRTC (SFU)
                ▼                      ▼
   ┌────────────────────────┐   ┌──────────────────────┐
   │ Realtime Server (Go)   │   │  LiveKit Cloud       │
   │ - 房間 manager / tick  │   │  (SFU + TURN + 擴縮) │
   │ - 權威 transform 廣播  │   └──────────────────────┘
   │ - zone 判定 / 配對     │
   │ - LiveKit token 簽發   │
   │ - REST API             │
   └───────┬────────────────┘
           │
     ┌─────▼─────┐   ┌──────────────┐   ┌───────────────┐
     │ Postgres  │   │ Redis(之後)  │   │ 物件儲存 glb  │
     └───────────┘   └──────────────┘   └───────────────┘
```

### 各層技術選型
| 層 | MVP 選擇 | 替代 | 理由 |
|---|---|---|---|
| UI | React + Vite + TS | Next.js | App 不需 SSR，Vite 快 |
| 3D 引擎 | **Babylon.js**（imperative，不用 react-babylonjs） | Three.js + react-three-fiber、PlayCanvas | 對齊 SpotVirtual；內建 navmesh、Inspector、render-on-demand、TS 原生 |
| 尋路/導航 | `recast-navigation`（npm，WASM）+ 自合成地板幾何 | Babylon `RecastJSPlugin`、自刻 A* grid | `RecastJSPlugin` 預期用 `<script>` 載入全域 `Recast()`，跟 Vite ESM 打包不搭（2026-10-01 查證，見「Phase 2 現況」） |
| 碰撞 | ellipsoid + `checkCollisions`（或限制在 navmesh 內） | 完整物理引擎 | MVP 不需物理 |
| 空間音訊 | Babylon `Sound` spatial（Web Audio PannerNode）或手動 gain | LiveKit spatial-audio 範例 | 與 3D 座標整合 |
| 媒體 SFU | **LiveKit Cloud** | Daily / Agora / 100ms；自架 LiveKit | managed TURN + 擴縮，有 Go server SDK |
| 即時傳輸 | WebSocket（Go, `coder/websocket`） | Colyseus(TS)、WebTransport | 符合 Go 偏好、併發模型合適 |
| 同步模式 | 權威伺服器，10–15 Hz transform snapshot，客戶端 interpolation | client-authoritative | 一致性、之後好加防作弊 |
| Auth | Clerk 或 Supabase Auth（含 guest/匿名） | Auth0、自刻 JWT | 快、內建訪客 |
| 資料庫 | Postgres（`pgx` + `sqlc`） | — | 關聯資料 |
| Cache / fan-out（之後） | Redis 或 NATS | — | 多實例 |
| 部署 | **Cloudflare Pages**（web）+ Fly.io/Railway（Go）+ Neon（PG）+ LiveKit Cloud + **Cloudflare R2**（glb） | Vercel/Netlify（web）；AWS（EC2/ECS/RDS/S3，但個人專案/MVP 階段自己接維運成本太高）| 低維運；web 跟 glb 都在 Cloudflare，省一個帳號、R2 無出站流量費對之後的模型檔案有利 |

### 同步的資料（每個 player）
`{ id, roomId, x, y, z, yaw, animState(idle|walk|sit|wave…), seatId?, zoneId?, status, mic, cam }`
— 伺服器權威保存，tick 廣播差異；客戶端對遠端 avatar 做位置/朝向插值並依 animState 播動作。

### Proximity / zone → 媒體訂閱
- 每個 room 對應一個 LiveKit room。
- 進入某 zone 或落在半徑 `R` 內 → 前端 **subscribe** 對方 audio(+video) track；離開 → unsubscribe。
- 音量 = 距離衰減曲線（inverse / 線性 clamp），邊界加 hysteresis（進 0.9R、出 1.1R）。
- zone 內採「群組全連」；zone 外純距離。Headphones Mode = 全部 gain 0。

### 資料模型（Postgres 草稿）
- `users(id, email, display_name, avatar_url, is_guest)`
- `spaces(id, slug, name, owner_id)`
- `rooms(id, space_id, slug, name, scene_id)`
- `scenes(id, glb_url, spawn_points jsonb, seats jsonb, zones jsonb, embeds jsonb)`
  — `seats[]` 每項含 `{id, table, role: anchor|rotator, position, rotation}`（rotator = 黑椅）
- `embeds(room_id, anchor_id, type, url)` — 牆面螢幕內容
- `chat_messages(id, room_id, user_id, body, created_at)`
- `sessions(id, room_id, start_at, end_at, round_count, round_minutes, host_mode)` — 語言交換場次
- `session_rounds(session_id, idx, topic_title, topic_prompt, starts_at, ends_at, source)`
- `rules(id, scope_id, kind, ord, title, body, lang, active)` — 規則講解員 NPC 的知識，管理者可增減
- `npcs(id, room_id, kind: fixed|companion, persona jsonb, seat_id?, owner_user_id?, expires_at?)`
- 即時 transform：MVP 放記憶體；多實例時移到 Redis。

---

## 三、分階段 Roadmap

### Phase 0 — 3D 骨架：能走、能看到別人（約 2–3 週）
- `web/`：Vite + React + Babylon.js。載入一份 Cafe glb；平行光 + 環境光 + `ShadowGenerator`。
- 角色控制：方向鍵移動 + 點地板 click-to-move（先用簡單 raycast，navmesh 可延後）；碰撞用 ellipsoid。
- 攝影機：`ArcRotateCamera`（第三人稱 orbit/zoom）+ 切第一人稱（`UniversalCamera`）。
- `realtime/`（Go）：WebSocket server，一個寫死的 room；收 `move`、以 tick 廣播所有人 transform。
- 遠端 avatar 用膠囊或簡單模型，套插值 + walk 動作。
- render-on-demand：有人移動/動畫時跑 render loop，全體靜止時凍結。
- 部署：web → **Cloudflare Pages**，Go → Fly.io。← 未做（待帳號 secrets；2026-09-18 把 web
  的選型從 Vercel 改成 Cloudflare Pages，理由見下方進度紀錄）
- **CI/CD 同步建立**：lint + typecheck + test + build ← ✅ 已建（`.github/workflows/{web,realtime}.yml`）；
  自動部署待 Cloudflare Pages / Fly.io 帳號。
- **驗收**：兩個瀏覽器視窗看到彼此 3D avatar 平順走動；可旋轉/縮放場景、切第一/三人稱。✅ **通過（2026-09-11）**

#### Phase 0 現況 —— ✅ 完成（骨架部分，2026-09-11）

**已完成並通過檢查（伺服器端 + 建置全綠）**
- Monorepo 腳手架：`pnpm` workspace、根 `package.json`、`.gitignore`、`git init`（main branch）。
- `realtime/`（Go + `coder/websocket`）：一個寫死的 room；15 Hz 權威 snapshot 廣播、
  idle 不廣播（dirty flag）；join/leave；welcome 帶 `id`+`color`+`tickRate`；round-robin 配色。
  檔案：`cmd/server/main.go`、`internal/protocol/protocol.go`、`internal/game/{client,room}.go`。
- Go 測試：`room_test.go`（併發鎖紀律、配色循環）、`integration_test.go`（兩 client 互相看到、
  leave 廣播）。`go test ./...` 綠、`go vet` 綠、`gofmt` 乾淨、`go build` 綠。
  （`-race` 本機缺 cgo 跑不了，交給 CI ubuntu。）
- 實機 smoke：server binary 起得來、`/healthz` ok、Node WebSocket smoke（兩 client 互看）PASS。
- `web/`（Vite + React + TS + **Babylon.js 8**）：
  `engine/`＝`environment.ts`（地板、2 光源+陰影、4 面牆、16 張編號桌 + anchor/rotator 座椅、
  房間邊界）、`avatar.ts`（膠囊+朝向 nose 佔位、可 recolor）、`localPlayer.ts`（WASD/方向鍵
  + 點地板移動、桌子 keep-out + 邊界、yaw 平滑）、`remotePlayers.ts`（snapshot 驅動、指數插值）、
  `cameraRig.ts`（ArcRotate 第三人稱 + UniversalCamera 第一人稱，V 切換）、`mathUtils.ts`(+vitest)、
  `Game.ts`（組裝、render-on-demand 活動視窗、input 節流 ~20/s + 停止補一幀）。
  `net/`＝`types.ts`（對齊 protocol.go）、`socket.ts`（WS client + 重連 backoff）。
  `ui/`＝`Hud.tsx`（連線狀態、線上人數、視角切換、操作提示）、`App.tsx`、`main.tsx`、`styles.css`。
  `pnpm typecheck / lint / test(5 pass) / build` 全綠。
- 過程中修掉一個 bug：`ServeWS` 的 welcome/snapshot 順序競態（welcome 現在在加入 room 前先入佇列）。

**瀏覽器實測驗收 —— ✅ 通過（2026-09-11）**：兩分頁互相看得到、各自移動平順、旋轉/縮放/切視角都正常。
- 2026-09-10 首次實測踩到一個 bug：「兩個 avatar 互相看得到」失敗，只顯示一個。
  **原因**：本地 avatar spawn 在 `(0,0,6)`，但 client 只在「移動時」才送座標，
  所以 server 對閒置玩家一律記成 `(0,0,0)`，別的分頁就把你畫在世界原點、疊在一起。
  **已修**（`fb4c29a`）：(a) client 收到 `welcome` 後立刻送一次 `input` 把 spawn 座標上報；
  (b) server `newClient` 預設 `Z=spawnZ(6)` 對齊 client；(c) DEV 下 `welcome/snapshot/leave`
  印 console 方便回報。2026-09-11 重測確認修好。

**仍未完成（不擋 Phase 1 開工，找空檔補）**
1. 部署（Cloudflare Pages / Fly.io）未做——需帳號與 secrets。
2. 已知：前端 bundle 6.1 MB / gz 1.35 MB（Babylon barrel import）→ 之後改 deep import 或
   `manualChunks`（§七 bundle budget，Phase 2–3）。CI 目前只「報告」大小不擋。

**已完成（2026-09-10 補）**
- initial commit `03c192f`（35 檔，build artifact 已 gitignore）。
- `.gitattributes`：`* text=auto eol=lf` + 常見二進位副檔名，消除 Windows CRLF 警告、CI 一致。
- 根 `README.md`：需求版本、`pnpm install` → 兩終端啟動、環境變數表（`ADDR` / `TICK_RATE`
  / `VITE_REALTIME_URL`）、開發指令、結構、Roadmap 摘要。
- `.github/workflows/web.yml`：PR + main，`web/**` 與 lockfile 觸發；pnpm/action-setup +
  setup-node 20（pnpm cache）→ `pnpm install --frozen-lockfile` → typecheck → lint → test →
  build → bundle size **報告**（寫入 step summary，尚非硬 budget）。
- `.github/workflows/realtime.yml`：PR + main，`realtime/**` 觸發；setup-go 1.21（go.sum cache）
  → gofmt 檢查 → `go vet` → golangci-lint → `go test -race` → `go build`。
  Postgres/migrate、docker→GHCR、fly deploy 以註解留待 Phase 1+。

### Phase 1 — Proximity 媒體 + 互動 MVP（約 3–4 週）—— ✅ 程式碼全部完成
- 接 LiveKit Cloud；Go 新增 `POST /token`（依 user + roomId 簽 token）。← ✅ 已完成
- 進 room 自動加入 LiveKit room、發佈麥克風/鏡頭。← ✅ 全部完成（見下方 2026-09-17 補二）
- **對話區**：場景放 box 觸發體；進入顯示提示；同 zone/半徑內才 subscribe，音量隨距離。
  ← ✅ zone 偵測完成；音量隨距離用**簡化版**完成（全員 auto-subscribe + 依距離調
  `<audio>` volume，非真正選擇性 subscribe，見下）。
- 視訊以 billboard 貼圖平面顯示在 avatar 上方；螢幕分享貼牆上螢幕 mesh。← ✅ billboard 完成；
  螢幕分享**改貼同一塊 billboard**（尚無牆上螢幕 mesh 可貼，見下方 2026-09-17 補二說明）。
- 點椅子坐下：吸附 seat 錨點 + sit 動作。← ✅ 吸附+朝向已完成；sit **動作**待有骨架 avatar 才有意義。
- 房間文字聊天（走同一條 WS，寫入 Postgres）。← ✅ 全部完成，見下方「Phase 1 現況（Postgres）」。
- 麥克風/鏡頭開關、裝置選擇、Headphones Mode。← ✅ 全部完成（見下方 2026-09-17 補二）。
- **驗收**：兩人進同一對話區 → 出現視訊、音量隨距離；走出 zone → 斷開；坐下有動作；
  LiveKit dashboard 看得到 participant/track。← **完全沒機會用瀏覽器實測，Phase 1 唯一剩下的事**。

#### Phase 1 現況（2026-09-11）—— 不需帳號的切片先做完

**已完成並通過檢查**
- 協定擴充（`protocol.go` / `web/src/net/types.ts` 同步）：`ClientMsg`/`PlayerState` 加
  `zoneId`、`seatId`；新增 `chat`（client→server）與 `chat`（server→client，含 `name`/`body`/`ts`）。
- **對話區偵測**：`environment.ts` 每張桌子產生一個 `ZoneMarker`（半徑 1.8m，桌距夠開不重疊）；
  `Game.frame()` 每幀算所在 zone，變化時透過 `onZone` 通知 UI（HUD 顯示「🗨️ 桌 N 對話區」徽章）
  並強制立即送一次 `input`（不等節流）。zoneId 現在只用來顯示 + 之後接 LiveKit 的訂閱分組依據。
- **坐下**：`environment.ts` 每桌回傳兩個 `SeatMarker`（白椅 anchor / 黑椅 rotator，各自朝向桌心的
  yaw）。點椅子 mesh → `LocalPlayer.walkToSeat()` 走過去（跟點地板一樣的 click-to-move，而非瞬移）、
  抵達後 `finishSit()` 才吸附位置+朝向、鎖死移動輸入；再點同一張椅子或點地板 → `standUp()`。
  走位時該桌自己的 keep-out 半徑會暫時解除（座位本來就在 keep-out 範圍內，否則永遠走不到）。
  `RemotePlayers.occupiedSeats()` 擋掉「坐已被佔的椅子」。座位沒有動畫（Phase 0/1 用膠囊佔位；
  sit 動作要等 Ready Player Me/Mixamo 骨架進來才有意義，見 PLAN §一.A）。
- **房間文字聊天**：`realtime` 新增 `chat` 訊息類型，走既有 WS、繞過 tick 立即廣播（跟 `leave` 一樣）；
  純記憶體、無持久化（`clampBody` 限 500 字元）。前端 `ui/Chat.tsx`（訊息列表 + 輸入框，自己的
  訊息靠右標色）掛在 `App.tsx`，`isTypingTarget` 守門避免打字誤觸 WASD。
- Go 新增測試：`TestChatIsBroadcastToAll`、`TestInputRelaysZoneAndSeat`（連同既有 4 個，共 6 個全過）。
- 全綠：web `typecheck`/`lint`/`vitest(5)`/`build`；realtime `gofmt`/`vet`/`build`/`test`（6 個）。

#### Phase 1 現況（2026-09-14 補）—— LiveKit token 端點

**已完成**
- `realtime/internal/livekit`：
  - `Config`/`ConfigFromEnv()` 讀 `LIVEKIT_URL`/`LIVEKIT_API_KEY`/`LIVEKIT_API_SECRET`
    （`main.go` 用 `godotenv` 先載入 `realtime/.env`，真環境變數優先；三個沒設齊就跳過，
    伺服器仍正常起、只是 `/token` 不註冊）。
  - `MintToken()`：自己組 LiveKit 文件記載的 JWT（`iss`/`sub`/`nbf`/`exp` + `video: {roomJoin, room}`
    + `name`），用 `golang-jwt/jwt/v5` HS256 簽。**特意不依賴 `github.com/livekit/protocol`**——
    那是完整 server SDK，會多拉 40+ 個間接依賴（pion/webrtc、redis、nats、prometheus、grpc…）
    且把 go.mod 逼到 `go 1.26`（本機工具鏈 1.21.4，`go mod tidy` 直接失敗，只好整個 revert 重來）。
    只簽一個 join token不需要這些。
  - `TokenHandler`：`POST /token`，body `{identity, name}` → 回 `{token, url, room}`；
    `room` 目前寫死 `"cafe"`（跟 WS 那個寫死房間對應）；dev 開放 CORS（跟 WS 的
    `InsecureSkipVerify` 一樣是 Phase 0/1 暫時作法，部署前要收緊）。
  - `realtime/.env.example`（committed，範本）；`realtime/.env`（gitignore，使用者本機自己填）。
  - 6 個新測試（mint token 往返解碼驗證 claims、`ConfigFromEnv` 開關、handler 200/400/405）全過。

**尚未完成（2026-09-14 當時）**
1. 前端 LiveKit 整合。← ✅ 完成，見下一則「Phase 1 現況（前端 LiveKit）」
2. **Postgres**：聊天記錄持久化目前只在記憶體，重啟就消失。← ✅ 完成，見下方
   「Phase 1 現況（2026-09-17）—— Postgres 聊天持久化」
3. 部署（Cloudflare Pages / Fly.io）——同 Phase 0，待帳號；**LiveKit 的 secrets 之後要放
   Fly secrets**，不能跟著 `.env` 進版控（本來就沒進，這裡再提醒一次）。

#### Phase 1 現況（2026-09-14 補二）—— 前端 LiveKit

**已完成**
- `web/src/media/livekit.ts`：`Media` 類別包 `livekit-client` 的 `Room`。
  - 連線：`connect(url, token)`；監聽 `ConnectionStateChanged` 回報 `MediaStatus`
    （`idle|connecting|connected|disconnected|unavailable|error`）。
  - 播放：`TrackSubscribed`（audio）→ `track.attach()` 建一個隱藏 `<audio>` 塞進
    `document.body`；`TrackUnsubscribed`/`ParticipantDisconnected` → 移除。
  - **proximity 音量（簡化版）**：不做 LiveKit 真正的選擇性 subscribe（那需要
    `autoSubscribe:false` + 手動 `track.setSubscribed()`，複雜度高很多）——房間本來就小
    （≤15 人），乾脆全員 auto-subscribe，`updateProximity()` 每幀依每個 remote 的
    avatar 距離（`RemotePlayers.positions()` 新增）線性調整該 participant `<audio>`
    的 `volume`（3m 內全音量、10m 外靜音）。之後真的要省頻寬再換成真選擇性 subscribe。
  - 麥克風：`setMicEnabled()`；**預設關**，避免一進頁面就跳瀏覽器權限請求，
    使用者按 HUD 🎤 按鈕才觸發（`Game.toggleMic()`，未連線時是 no-op）。
- `web/src/net/tokenClient.ts`：`fetchLiveKitToken()` 把 WS url 換算成 realtime 伺服器的
  http origin、POST `/token`；把「伺服器沒設 LiveKit（404）」和「其他錯誤」分開回報
  （`unavailable` vs `error`），不用 throw。
- `Game.ts`：收到 `welcome`（=已知道自己的 WS player id）後立刻 `connectMedia(id)`——
  **LiveKit identity 直接沿用 WS player id**，這樣 LiveKit participant 才能對得回 avatar。
  `frame()` 內每幀呼叫 `media.updateProximity()`。
- `Hud.tsx`：語音狀態燈（沿用連線燈樣式）+ 🎤/🔇 切換鈕（`mediaStatus !== "connected"` 時停用）。
- 依賴：`pnpm add livekit-client`（2.22.3）。
- 全綠：web `typecheck`/`lint`/`vitest(5)`/`build`。

**尚未完成 / 已知限制**
1. **完全沒機會用瀏覽器實測**——`/token` 的 CORS、identity 對應、`RoomEvent` 是否如預期觸發、
   LiveKit Cloud dashboard 看不看得到 participant，都要下次使用者實測才知道。
2. proximity 音量是簡化版（見上），不是真的選擇性 subscribe，頻寬會隨人數变多而變高——
   ≤15 人的 Phase 1 MVP 先接受，多人再優化（PLAN §五「頻寬 O(N²)」難點）。
3. 視訊 billboard、螢幕分享、裝置選擇、Headphones Mode 都還沒做。
4. Postgres ← ✅ 完成，見下一則。部署——同上一則。

#### Phase 1 現況（2026-09-17）—— Postgres 聊天持久化

**已完成**
- `realtime/internal/store`（`pgx/v5` 直連，不用 sqlc）：
  - `Open`/`Close`：連線 + ping 驗證。
  - `Migrate`：純 `CREATE TABLE IF NOT EXISTS chat_messages (...)` + 索引，
    不是 golang-migrate/atlas——目前只有一張表，還不值得上完整 migration 工具
    （PLAN §七當初的計畫；架構複雜起來再換）。
  - `SaveChatMessage` / `RecentChatMessages(roomID, limit)`：後者直接回傳
    `[]protocol.ServerMsg`（已經是 `{t:"chat",...}` 的形狀），這樣 `store` 不用
    import `game` 就能滿足 `game.ChatStore`介面（介面定義在 `game`，`store`
    結構性滿足它）。
  - **`pgx/v5` 最新版要求 go1.25**，跟這週稍早 LiveKit SDK 那次同一個坑
    （本機工具鏈 1.21.4）——這次學乖了，直接**釘住 `v5.6.0`**（相容 go1.21），
    沒有整包 revert 重來。
- `internal/game`：
  - `ChatStore` 介面（`SaveChatMessage` + `RecentChatMessages`）；`Room.store`
    欄位可以是 nil（預設，行為跟以前一樣——純記憶體、broadcast 照常），
    `SetChatStore()` 在 `main.go` 啟動時視 `DATABASE_URL` 決定要不要接上。
  - `broadcastChat`：先存檔（失敗只記 log，**不擋廣播**——DB 打嗝不該讓聊天壞掉）
    再廣播。
  - 新加入的 client：`welcome` 之後、加入 room 之前，重播最近 50 筆歷史
    （`chatHistoryLimit`）。**順手修掉一個潛在死結**：`ServeWS` 原本是先把
    welcome 塞進 channel 才啟動 `writePump`，只有 1 則訊息時沒事；現在歷史
    可能有 50 則，channel buffer 只有 16，若還是「先塞再啟動」會在還沒人讀取
    時把 goroutine 卡死。改成**先啟動 `writePump`**（此時 channel 還沒有其他
    goroutine 摸得到，順序仍安全），welcome/歷史邊送邊讓它同步消化。
- `main.go`：`DATABASE_URL` 環境變數；沒設 → log 說明、聊天照常只是純記憶體；
  設了但連不上/migrate 失敗 → log 錯誤、照樣停用持久化繼續開機（不會讓伺服器
  開不起來）；成功 → log `chat persistence enabled (Postgres)`。
- `infra/docker-compose.yml`：本機 Postgres 16（`postgres`/`engchatroom`/
  `engchatroom`）；README 補使用步驟。
- 測試：
  - `internal/game` 新增 4 個（用假的 `ChatStore` 記憶體實作，不需要真 DB）：
    存檔成功會被記到、存檔失敗不擋廣播、新加入的人收到歷史、`RoomID` 常數
    跟 `livekit.RoomName` 手動保持一致（都是 `"cafe"`，註解互相提醒）。
  - `internal/store` 新增 `TestStoreRoundTrip`：真的接 Postgres 測
    Migrate/Save/Recent（含 limit、跨房間不串資料），**沒設
    `DATABASE_URL_TEST`（或 `DATABASE_URL`）就乾淨 skip**，不會讓沒裝 DB 的
    人測試失敗。
  - `.github/workflows/realtime.yml` 加 Postgres service container +
    `DATABASE_URL_TEST`，讓這個整合測試在 CI 上真的執行（不再只是 skip）。
- 全綠（本機能驗的部分）：`gofmt`/`vet`/`build`；`internal/game` 全部測試
  （含新 4 個）、`internal/store` 的測試乾淨 skip（本機 Docker Desktop 卡在
  啟動，沒有等到它跑起來，見下）。

**尚未驗證**
1. ~~本機沒真的接過 Postgres~~ ← ✅ push 後用 `gh run watch` + 撈 log 確認：
   CI 的 Postgres service container 真的起來、`DATABASE_URL_TEST` 有設進環境、
   `internal/store` 那個 package 跑了 ~1s（不是 skip 的瞬間結束）——`TestStoreRoundTrip`
   在雲端真的對真的 Postgres 跑過且過了。
2. ~~使用者自己電腦方便時驗證本機也接得上~~ ← ✅ Docker Desktop 後來自己起來了，
   當場 `docker compose -f infra/docker-compose.yml up -d`（第一次跑要拉 postgres:16-alpine
   image）+ `DATABASE_URL_TEST=postgres://engchatroom:engchatroom@localhost:5432/...`
   本機真的跑了一次 `TestStoreRoundTrip`，`PASS (1.48s)`。本機 + CI 都驗證過了，
   Postgres 聊天持久化這塊可以視為完整收工。`docker compose down` 收掉測試用的容器。
3. 語音的完整驗收清單（HUD 已連線、dashboard 2 participant、麥克風、音量隨距離）
   還沒跑，使用者這台電腦暫時不能測麥克風，找方便的時候再補。

#### Phase 1 現況（2026-09-17 補二）—— 視訊、螢幕分享、裝置選擇、Headphones Mode

使用者要求「先完成 Phase 1」；語音驗收仍卡在使用者電腦不能測麥克風，所以先把 Phase 1
清單裡剩下**都是寫程式碼、不需要現在就能測麥克風**的四項做完——跟前端 LiveKit 音訊那次一樣，
全部**沒機會用瀏覽器實測**，靠 typecheck/lint/test/build 全綠做能做到的驗證。

**已完成**
- `media/livekit.ts`：
  - 視訊：`TrackSubscribed`/`TrackUnsubscribed` 現在也處理 `Track.Kind.Video`，用
    `publication.source` 分辨 camera vs screen_share；透過 `onVideoTrack`/
    `onVideoTrackRemoved` 回呼把 `<video>` 元素交給呼叫者（不放進 DOM，只當材質來源）。
  - `setCameraEnabled()`/`setScreenShareEnabled()`：跟 `setMicEnabled()` 同款式，失敗走
    `onCameraError`/`onScreenShareError`（例如使用者在螢幕分享選擇視窗按取消）。
  - 監聽 `LocalTrackUnpublished`：使用者用瀏覽器原生「停止共用」列結束分享時（不是透過我們的
    按鈕），也會同步把 `screenShareEnabled` 撥回 false 並觸發 `onScreenShareStopped`，
    HUD 按鈕狀態才不會卡住。
  - 裝置：`listInputDevices(kind)` 包 `navigator.mediaDevices.enumerateDevices()`；
    `setAudioInputDevice()`/`setVideoInputDevice()` 呼叫 LiveKit `Room.switchActiveDevice()`。
  - Headphones Mode：`setHeadphonesMode()` 一個布林開關，`updateProximity()` 開啟時無視距離
    把所有人的 `<audio>.volume` 打成 0；不需要 LiveKit 已連線就能切（純播放端邏輯）。
- `engine/remotePlayers.ts`：新增視訊 billboard——`Mesh.BILLBOARDMODE_ALL` 的平面
  （永遠面向鏡頭），掛在對方 avatar 上方（`AVATAR_HEIGHT + 0.35`），材質用 `disableLighting`
  + `emissiveTexture`（不受場景光照影響，畫面穩定不會忽暗忽亮）。**螢幕分享跟鏡頭共用同一塊
  billboard**（螢幕分享優先顯示）——目前 Cafe 場景還是 Phase 0 的佔位方塊，沒有牆面螢幕
  mesh 可以貼，等 Phase 2 真的場景素材進來、有牆面錨點了再改成貼牆上；`VideoTexture`
  綁定來源 `<video>` 元素是建構時決定，換來源用 dispose 舊的、建新的（不能原地替換）。
- `Game.ts`：`toggleCamera()`/`toggleScreenShare()`/`toggleHeadphones()`（前兩個跟
  `toggleMic()` 一樣、LiveKit 未連線時是 no-op；耳機模式不設限制）；
  `listAudioInputs()`/`listVideoInputs()`/`setAudioInputDevice()`/`setVideoInputDevice()`
  轉發給 `Media`；把 `Media` 的視訊回呼接到 `RemotePlayers.attachVideo()`/`detachVideo()`。
- `ui/DeviceMenu.tsx`（新元件）：⚙️ 按鈕開合的小面板，開啟時才去列裝置（`enumerateDevices()`
  在還沒要過權限前裝置名稱是空的，屬瀏覽器隱私限制，不是 bug）；兩個 `<select>` 選好直接呼叫
  `Game` 的 device setter。
- `Hud.tsx`：新增 📷 鏡頭 / 🖥️ 螢幕分享 / 🎧 耳機模式三個按鈕，跟既有 🎤 麥克風按鈕同排
  （`hud__topRight` 加 `flex-wrap` 免得窄螢幕擠爆一行）；按鈕樣式共用類別從 `.hud__mic`
  改名 `.hud__btn`（原本只給麥克風用，現在四顆共用，名字要對得上）。
- 全綠：web `typecheck`/`lint`/`vitest(5)`/`build`（bundle 大小沒有新增依賴，跟上次持平）。

**已知限制 / 尚未驗證**
1. **完全沒機會用瀏覽器實測**——四項全部都是這樣，包含視訊 billboard 位置/大小合不合理、
   螢幕分享選擇視窗跳不跳得出來、裝置選單的 `<select>` 樣式在真瀏覽器好不好用、Headphones
   Mode 切了音量真的變 0 嗎。下次找到能測麥克風/鏡頭的環境時，跟語音驗收清單一起測。
2. 螢幕分享貼在 avatar 上方而非牆上螢幕 mesh（見上），等 Phase 2 場景素材進來再改。
3. Headphones Mode 只影響「聽」，不影響「說」（麥克風照樣送出）——這是照 PLAN 原文
   「Headphones Mode（靜音全部）」的字面意思做的，如果之後想要「靜音全部」也包含自己的麥克風，
   要另外討論語意。

至此 **Phase 1 除了語音瀏覽器驗收，程式碼全部完成**。

### Phase 2 — 產品化 + 語言交換模式 + 初階 AI
- Auth（Clerk/Supabase）含 guest；邀請連結落地頁。
- Avatar 自訂（Ready Player Me 整合）。
- ~~多房間 + Reception/中庭 + 側邊欄（Spaces/Channels/Guests、房間人數）、org/space/room 路由。~~
  **2026-09-21 決定暫不做**：使用者說「就這一間房間，空間增大一點就好，目前不需要多房間」——
  改成把 Cafe 放大（22×16 → 28×20），Reception/側邊欄/org-space-room 路由整包延後，需要時再議。
- ~~navmesh 尋路（`RecastJSPlugin`）取代簡易移動~~ ← ✅ **2026-10-01 完成**，改用 `recast-navigation`
  而非 `RecastJSPlugin`（見「Phase 2 現況」）。攝影機遇牆淡出 ← ✅ 2026-12-22 完成（見下方 2026-12-22 續）。
- 牆面嵌入：圖片 / 網頁 / YouTube / 白板（tldraw 或 Excalidraw）/ 計時器 widget。
- 狀態（In a meeting / Focus time…）、emote / 舉手。← ✅ **程式碼完成（2026-09-23）**，見下方
  「Phase 2 現況」。
- **語言交換活動模式**：座位 anchor/rotator（白/黑）角色、輪次計時器 + 到點換桌提示、TOPIC 卡輪播、
  Host 控制台（開始 / 下一輪 / 加時 / 結束）。← ✅ **程式碼完成（2026-09-21）**，見下方
  「Phase 2 現況」；牆上實體 TIMER 看板與瀏覽器實測未做。
- **AI（見 §八）**：AI Host（hybrid：字幕/聊天室台詞 + 換位提示）、固定規則講解員 NPC（文字）、
  使用者召喚的文字 AI 對話夥伴（含上限規則與離場邏輯）、AI 話題卡生成、對話後回饋報告。

#### Phase 2 現況（2026-09-21）—— 語言交換活動模式

使用者確認從這個開始（多房間已砍，見上）。這是產品核心：主持人開一場 N 輪的活動，每輪有計時器和
一個話題，**每輪結束坐黑椅（rotator）的人自動換到下一桌**（16 → 1 環繞），白椅（anchor）不動。

**已完成**
- `realtime/internal/event`（新）：`Session` **純狀態機**——不讀時鐘、不開 goroutine，每個方法
  收 `now`；Room 既有的 tick 驅動 `Tick()`，測試用假時間快轉（不用真的等 15 分鐘）。
  Idle → Running → Finished（停留 30 秒讓晚進場的人也看到結語）→ Idle。
  `Start`（1–16 輪、每輪 10–3600 秒；話題比輪數少會循環，沒給就用內建 10 個）/ `Next` /
  `Extend`（移動截止時間，不改名義每輪長度）/ `End`。**不知道座位/桌子**：誰移去哪由
  client 從輪次數字推導。
- `protocol`：`SessionState`、`ServerMsg.Now`（server 時間，client 用來修正時鐘偏差）、
  主持人指令欄位、`hostResult`。
- `game`：`Room` 持有 `Session`，tick 時輪次變化就廣播；**每個新加入的 client 都會收到目前狀態**
  （連 idle 也送，清掉重連前殘留的舊狀態）。`handleHost`：用共用金鑰 `HOST_KEY` 授權
  （常數時間比對；**沒設就完全停用**，公開部署的安全預設——目前沒帳號可以掛「主持人」角色）；
  同一條連線猜錯 5 次就擋（門檻性質，不是真正的 rate limit，重連即重置）；先回覆
  `hostResult` 再廣播新狀態。
- 前端：`engine/rotation.ts`（純函式：`nextTable` 環繞、`rotationTarget`（黑椅 → 下一桌黑椅，
  白椅/沒坐 → null）、`remainingMs` 用 server 時間差修正倒數、`formatClock`）；
  `Game.onRoundAdvanced`：**只有「進行中的活動輪次往前走」才會觸發提示**，剛加入/重連到同一輪
  不會被打擾；缺了好幾輪（斷線）建議的桌號會一次跳好幾桌。**2026-09-22 改成純提示、不自動移動**
  （見下方同日補充）——只算出建議桌號交給 UI 顯示，實際要不要換由玩家自己點椅子。
  UI：`SessionPanel`（第 N/M 輪 + 倒數 + 話題卡，剩 30 秒變橘色，結束時顯示結語）、
  `RoundNotice`（換輪大橫幅：黑椅的人會看到「可以移到桌 N」的建議）、`HostConsole`（右下角 🎓，
  金鑰存自己瀏覽器 localStorage、開始表單 / 活動中的下一輪·+1·+5 分鐘·結束）。
- 順手：`.env.example` 加 `HOST_KEY`，README 補主持人使用說明。

**驗證**
- Go：`event` 15 個測試（假時間）+ `game` 8 個真 WebSocket 整合測試（廣播給所有人、
  next/extend/end、金鑰錯誤/停用/猜錯上限、指令錯誤、晚進場者）。
- 前端：`rotation` 16 個 vitest 測試（環繞、多桌跳、時鐘偏差、進位）。
- **真實 process 煙霧測試**（單元測試用假時間，沒走過真的 tick 迴圈，所以另外跑）：編譯 server、
  兩條 WebSocket、10 秒 × 2 輪——第 2 輪在 11.3s（開始後 ~10s）由 server 自己換，倒數重新給滿
  10000ms，21.4s 結束，兩邊都收到。
- 過程中抓到並修掉的 bug：`resetLocked` 寫成 `*s = Session{}` 會連持有中的 mutex 一起覆寫，
  之後 deferred `Unlock` 會 panic——測試前就看出來了，改成逐欄位重設。

**尚未做 / 已知限制**
1. ~~完全沒用瀏覽器實測前端~~ ← ✅ 使用者測過：`HOST_KEY` + 30 秒×3 輪 + 兩分頁各坐黑椅，
   換輪、橫幅、倒數、話題卡都正常。回饋見下方 2026-09-22 補充。
2. ~~牆上的實體 TIMER 看板沒做~~ ← ✅ **2026-09-29 完成**：`engine/timerBoard.ts`，見下方
   「Phase 2 現況（2026-09-29）」。
3. ~~「提示 vs 自動走過去」目前固定是自動走~~ ← ✅ **2026-09-22 改掉**：使用者實測後回饋不該強制
   移動，已改成純提示（見同日補充）。PLAN §八.1 原文本來就是「到點**提示**換桌」，是先前實作
   時自己多做了「自動走」，這次改回符合原文。
4. 沒有對「一直沒人坐白椅／黑椅」的桌子做特別處理（白椅的人不動、黑椅照轉，本來就跟對面
   有沒有人無關，符合 PLAN 的規則）。

#### Phase 2 現況（2026-09-22 補）—— 換桌從「自動走」改成「純提示」

使用者實測回報：自動幫人移到下一桌不對，應該讓參加者自己決定要不要換、什麼時候換。
`Game.onRoundAdvanced` 移除 `standUp()`+`walkToSeat()` 的強制移動，只保留算出建議桌號給
`RoundNotice` 顯示（文字改成「想認識新夥伴？可以移到桌 N（自行決定）」）；`rotation.ts` 的
`rotationTarget` 純函式不變，只是呼叫端不再拿它的結果去移動玩家，改拿去顯示建議。
README 同步更新用語。前端 typecheck/lint/vitest 全綠（`rotation.test.ts` 本來就沒測「有沒有移動」，
只測純函式邏輯，這次不用改）。
5. 主持人身分是共用金鑰，等 Auth 進來後才會改成真的角色。

#### Phase 2 現況（2026-09-23）—— 狀態 / Emote / 舉手

使用者選這項當 Phase 2 下一個切入點（三選一：狀態/emote／navmesh／牆上 TIMER 看板，選了最小的）。

**已完成**
- `protocol`：狀態常數 `StatusPresent`(="")/`StatusMeeting`/`StatusLunch`/`StatusFocus`、
  emote 常數 `EmoteWave`/`EmoteClap`/`EmoteHeart`/`EmoteLaugh`。**狀態/舉手走既有的 `input`
  訊息**（跟 `zoneId`/`seatId` 同一套模式：持續狀態，`PlayerState` 帶著、隨 snapshot 廣播，
  `omitempty`）；**emote 是獨立的一次性訊息**（跟 `chat` 同一套模式：`Room.broadcastCtl`
  立即發、不等 tick、不進 `PlayerState`——它是「發生過一次」不是「持續狀態」）。
- `game`：`clampStatus`（不合法值一律當 `present`，容忍前後端型別暫時不同步）、
  `clampEmote`（不合法直接丟棄不廣播）。6 個新測試（純函式 2 個 + WebSocket 整合 4 個：
  狀態/舉手隨 snapshot 送達、不合法狀態確實變回 present、emote 廣播給所有人、不合法 emote
  真的沒被廣播——用「送一個壞的再送一個好的，確認收到的是好的」間接驗證，不用等一段
  「確認沒收到」的逾時）。
- 前端 `engine/remotePlayers.ts`：狀態徽章 + emote 特效都是**畫在 `DynamicTexture` 上的
  emoji，貼在一塊永遠面向鏡頭的小平面**（佔位 avatar 沒有臉/骨架，做不了真的表情/動作，
  等真的 rigged avatar 進來才有意義，同 sit 動作那個已知限制）。舉手優先權比狀態圖示高
  （比較緊急）；「有空聊天」（預設值）不顯示圖示，避免大家頭上都掛著徽章很吵。emote 特效
  往上飄 0.5 公尺、2 秒內淡出，之後自己 dispose 掉（plane + texture 都要手動清，不能只靠
  `node.dispose()` 遞迴，跟 video billboard 那次一樣的坑）。`update()` 從「地圖是空的就直接
  return false」改成「remote 插值 + emote 動畫都要算」，因為本地玩家自己發的 emote 用
  `spawnEmoteAt(position, emote)`（不掛在任何 remote 節點上，因為那是「自己」的特效，
  `RemotePlayers` 本來就不追蹤自己）。
- `Game.ts`：`setStatus()`/`toggleRaisedHand()` 改本地狀態、`forceSend=true` 讓下一次
  `sendInput()` 立刻帶新值出去（不用等節流）；`sendEmote()` **樂觀本地先播放**（不等 server
  echo 回來才顯示自己的動畫）＋送出訊息；`onEmote` 收到別人的 emote 才呼叫
  `remotes.spawnEmote()`（比對 `selfId` 排除自己，因為自己已經樂觀播過了）。
- UI：`ui/StatusBar.tsx`（畫面下方中間，狀態下拉 + 4 個 emote 按鈕 + 舉手切換），不需要
  LiveKit 已連線就能用（跟 Headphones Mode 一樣是純本地/WS 邏輯，不依賴媒體連線）。
- README 補使用說明。
- 全綠：web `typecheck`/`lint`/`vitest(21)`/`build`；realtime `gofmt`/`vet`/`build`/`test`。

**已知限制**
1. **已瀏覽器實測通過**（2026-09-23，雙分頁）：狀態徽章、emote 特效互相可見。修過
   emoji 字型 fallback（見上）；貼圖大小/位置是否好看、多個徽章疊在一起會不會太擠、
   emote 飄浮動畫節奏，實測時沒特別回報問題，暫不追加調整。
2. 底部工具列（狀態/emote）跟左下角聊天框、右下角主持面板在窄螢幕（手機寬度）可能會擠在一起，
   沒有特別做防重疊，維持這個專案目前「先求功能對、外觀之後再調」的一貫做法。
3. 狀態/emote 都只是圖示，不是真的動作動畫（見上）。

#### Phase 2 現況（2026-09-29）—— 牆上實體 TIMER 看板

使用者在 navmesh／牆上 TIMER 看板兩選一中選了風險較低、不用新依賴的後者。第一版（單一看板同時
畫輪數+倒數+話題）做完後有兩輪使用者實測回饋，記錄如下。

**第一版 bug（瀏覽器實測抓到）**：看板文字左右鏡像＋上下顛倒。原因是 Babylon `CreatePlane`
預設「貼圖方向正常的那一面」法線朝 -Z，剛好背對房間、朝向牆壁，玩家在房間內看到的其實是背面
（鏡像）。修法：`plane.rotation.y = Math.PI` 把正常那面轉向房間。

**第一版設計回饋（使用者澄清需求）**：
1. 「計時器應該就是計時器，不要還同時呈現題目，停止狀態只要呈現 00:00」——原本一塊板子塞
   輪數+倒數+話題三種資訊，使用者要求拆開。
2. 「TOPIC 應該有三個，各別可以呈現在不同的黑板上」——原設計只顯示「這一輪」的話題，使用者要的
   是主持人設定的**前三個話題固定展示**（像教室掛三塊話題黑板，不隨輪次變動；這其實比較貼近
   PLAN §一.A 原始截圖盤點就寫的「TOPIC 1/2/3」場景資產，只是先前實作時做成了跟著輪次轉的
   單一話題）。
3. 排列順序：黑板1(TOPIC1)、黑板2(TOPIC2)、黑板3(TOPIC3)、黑板4(計時器)，由左到右。

**第二版已完成**（取代第一版，`engine/timerBoard.ts` 整個改名重寫成 `engine/sessionBoards.ts`）：
- **Protocol 新增欄位**：`SessionState.Topics []string`（Go）/`topics?: string[]`（TS），送
  「主持人設定的前 3 個話題（未展開輪次循環前的原始清單）」，跟原本 `Topic`（這一輪的話題，
  隨輪次轉）是兩個獨立欄位、各自服務不同的畫面（`Topics`→牆上黑板固定展示，`Topic`→HUD
  `SessionPanel` 跟著輪次跳）。`event.Session` 新增 `baseTopics` 欄位存「展開成 `rounds` 長度
  前」的原始清單（`Start()` 時跟 `topics` 一起存），`snapshotLocked()` 用新的 `firstN()` helper
  取前 3 個放進 `Topics`；`resetLocked()` 一併清空。沒有動到既有的 `topics`/`Topic` 輪轉邏輯，
  純加欄位，舊測試不用改。
- **前端 `sessionBoards.ts`**：`SessionBoards` class 一次管理 4 塊板子，沿北牆等距排開
  （x = -10.5/-3.5/3.5/10.5，間距 7m，順序符合需求的 1/2/3/計時器）：
  - `TopicBoard`（×3）：固定畫「TOPIC {n}」標題 + 該話題文字（`session.topics?.[i]`），文字太長
    用簡單貪婪演算法自動換行（最多 3 行）；沒設定話題時顯示「（尚未設定）」佔位，不隨輪次改變。
  - `ClockBoard`（×1）：**只畫大字時鐘**，沒有輪數、沒有話題；`session?.active` 為 false（閒置、
    輪次間、活動已結束）一律顯示 `00:00`。
  - 兩者共用 `makeBoardPlane`/`paintBoard` helper（跟徽章同配方：unlit + `backFaceCulling=false`
    + `DynamicTexture` emissive），也都繼承第一版修好的 `rotation.y = Math.PI` 鏡像修正。貼圖
    尺寸依各自平面的寬高比精算過（TOPIC 3.2:1.5、TIMER 2.4:1.5），避免文字被拉伸變形。
  - `Game.ts` 只是把 `TimerBoard` 換成 `SessionBoards`，呼叫方式不變（`update(session,
    clockOffsetMs, nowMs)` 每幀呼叫，`session.active` 時繼續靠 `bump()` 撐著 render-on-demand
    視窗讓時鐘看得到在跳）。
- 全綠：web `typecheck`/`lint`/`vitest(21，沒新增測試)`/`build`；realtime `gofmt`/`vet`/`build`/
  `test`（沿用既有測試，沒有針對新欄位加測試——`Topics` 只是把已經在算的 `baseTopics` 多存一份
  進回傳的 struct，邏輯風險低於畫布排版本身）。

**已知限制**
1. **第二版完全沒用瀏覽器實測**——四塊板子的間距/大小、換行演算法排版好不好看，都要實測才知道。
2. 三個話題板固定顯示「主持人設定的前三個」，如果主持人設定的話題超過 3 個，第 4 個以後的話題
   永遠不會出現在牆上（只會在 HUD 的 `SessionPanel` 跟著輪次出現）——這是使用者選的方案
   （相對「跟著輪次動態換」更簡單），之後如果覺得不夠用再改。
3. 沒有像真的螢幕/黑板一樣的邊框、粉筆架 mesh，就是四塊貼牆的平面，跟房間其他家具一樣是
   佔位品質。

#### Phase 2 現況（2026-09-30）—— 第三版：縮圖 + 燈箱 + 窄邊牆

使用者測過第二版後又回饋三點：(1) 黑板應該是「縮圖」，點擊才彈出放大燈箱顯示文章+4~5個問題；
(2) 四塊板子想換到房間窄邊的牆；(3)（間接問題）縮圖/燈箱的「文章」「問題」內容從哪來——問清楚後
使用者選**混合**：預設題庫我先寫好完整內容，主持人也能自己補充。

**已完成**：
- **內容模型（Go）**：新增 `protocol.TopicCard{ Title, Article, Questions []string }` 取代原本
  `SessionState.Topics []string`（`Topic` 欄位不變，仍是這一輪的短句，現在等於
  `card.Title`）。`event.DefaultTopics` 從 10 個純字串改寫成 10 張完整卡片（我authored的英文
  文章 + 每張 4 個追問），同時身兼「預設題庫」角色。
- **混合輸入（Go, `event.parseTopicLine`）**：主持人開活動的話題欄位維持原本「一行一個」的
  textarea（沒有改成複雜表單）——每一行：
  - 純文字且**大小寫不分完全比對到預設題庫的 Title** → 直接套用該預設的文章+問題。
  - 純文字但沒比對到 → 當純自訂標題，文章/問題留空（燈箱只顯示標題）。
  - 含 `|`（半形直線）→ 當作主持人自己塞的完整內容：`標題 | 文章 | 問題 | 問題…`
    （最多留 5 個問題）。這個 escape hatch 讓「主持人也能自己補充」成立，不用大改 UI。
  - `cleanTopics` 的單行長度上限從 100 提高到 `maxTopicLineRunes=800`（要放得下一整行
    標題+文章+5個問題），拆開後才對 Title/Article/每個 Question 分別套 100/400/150 runes 的
    上限——`TestCleanTopics` 因為常數改名跟著更新，另外新增 3 個測試涵蓋
    `parseTopicLine` 的三種情況（比對預設／純自訂／`|` 富內容）。
  - `firstN` 改寫成泛型（`func firstN[T any](s []T, n int) []T`），因為現在要切的是
    `[]protocol.TopicCard` 不是 `[]string`。
- **前端縮圖（`sessionBoards.ts`）**：`TopicBoard` 不再畫完整話題文字，改畫「TOPIC {n}」標題 +
  換行後的短標題 + 「🔍 點擊查看」提示；平面設 `isPickable = true` 並給固定名字
  `topicBoard0/1/2`，`SessionBoards.topicIndexForMesh(name)` 讓 `Game.ts` 能把 pointer pick
  的結果映射回是第幾塊板子。`ClockBoard` 維持不變（純時鐘、`isPickable` 保持 false，沒有點擊
  意義）。
- **窄邊牆**：四塊板子從北牆（長邊，28m）搬到**西牆**（`wallW`，窄邊，20m）；沿 Z 軸等距排列
  （間距 4.5m），平面旋轉從 `rotation.y = Math.PI` 改成 `-Math.PI / 2`（west 牆法線朝 +X，跟
  north 牆朝 +Z 需要的旋轉角度不同——因為西牆在推導上跟北牆一樣是「牆在座標軸負向端、房間在
  正向端」，用同一套換算邏輯反推出來，細節見 `sessionBoards.ts` 頂部註解）。
- **點擊互動（`Game.ts`）**：`onPointer` 的 `POINTERPICK` 分支新增話題板命中判斷，判斷順序放在
  seat/floor 判斷**之前**（命中就直接 `return`，不會再誤判成點地板/點椅子）；新增
  `GameOptions.onTopicBoardClick?: (card) => void`。
- **燈箱 UI**：新檔 `ui/TopicLightbox.tsx`——深色遮罩 + 置中卡片，顯示標題/文章/問題清單（點擊
  遮罩或 Esc 關閉，點卡片本身不關閉）；沒有文章/問題時顯示「主持人還沒有為這個話題提供更多
  內容」。`App.tsx` 接上 `topicCard` state + `onTopicBoardClick`。`HostConsole.tsx` 的話題欄位
  說明文字更新，提示三種輸入方式。
- 全綠：web `typecheck`/`lint`/`vitest(21，沒新增測試——lightbox 是純展示元件，跟其他 UI
  overlay 一樣沒有寫測試的先例)`/`build`；realtime `gofmt`/`vet`/`build`/`test`（含 3 個新增的
  `parseTopicLine` 測試）。

**已知限制**
1. **完全沒用瀏覽器實測**——縮圖排版、點擊判定準不準（尤其是跟椅子/地板的 pointer pick
   有沒有互相干擾）、燈箱在窄螢幕上好不好用，都要實測才知道。
2. 預設題庫只有 10 張卡片，比對方式是**完全比對**（大小寫不分）——host 打的話題只要跟預設的
   英文句子有一個字不一樣（少個標點、多個空格之類）就會比對失敗、退化成純標題無文章。之後如果
   常常誤判，可以考慮改成模糊比對或下拉選單選預設題目。
3. `|` 富內容語法沒有輸入驗證/預覽——host 打錯分隔符號的位置（例如忘記留問題)不會有任何錯誤
   提示，就是安靜地少一截內容，只能等燈箱打開才發現。
4. 縮圖跟燈箱都還是純文字排版，沒有插圖/圖示（跟房間其他家具一樣的佔位品質）。

#### Phase 2 現況（2026-10-01）—— navmesh 尋路

Phase 2 清單裡最後一個未動工的項目。原計畫寫的是 Babylon 內建 `RecastJSPlugin`，但動工前先查證發現
`RecastJSPlugin` 預期用 `<script>` 標籤載入一個全域 `Recast()` 函式，這種模式跟 Vite 的 ESM 打包
方式不搭；查到現在的標準做法是直接用 `recast-navigation`（純 npm 套件，`await init()` 即可，
WASM 用 ESM import，社群已不再維護舊的 `recast-detour` 寫法），所以改用這個，**沒有用 Babylon
自己的 `RecastJSPlugin` 包裝層**。

**已完成**：
- 新增依賴 `recast-navigation`（實際裝到 `^0.43.1`），`vite.config.ts` 加
  `optimizeDeps: { exclude: ["recast-navigation"] }`（官方文件要求，WASM 套件不給 esbuild
  預先打包）。
- 新檔 `engine/navmesh.ts`：故意不從渲染中的 Babylon mesh 抽頂點資料來烘焙 navmesh（會牽扯
  world matrix、三角形纏繞方向等更多沒辦法用肉眼驗證的坑），改成**純用遊戲已知資料（房間邊界
  + 每張桌子的 keep-out 圓）合成一塊網格地板**：固定網格解析度（0.5m），桌子範圍內的格子直接
  不產生三角形，等於地板本身就有洞——不依賴 Recast 自己的高度/坡度過濾機制去「猜」哪裡該排除，
  由程式碼保證桌子底下一定沒有可走的三角形。`buildNavMesh()` 把這塊地板丟給
  `generateSoloNavMesh()`，`walkableRadius`/`walkableHeight`/`walkableClimb` 這幾個參數要注意
  **單位是體素（voxel）不是公尺**，要用 `cs`/`ch`（Recast 的體素尺寸）換算（已查證
  `@recast-navigation/core` 的 `recast.d.ts` 原始碼確認這點，不是用猜的）。
- **真的烘焙+查詢測試**（`navmesh.test.ts`，4 個測試）：不是 mock，是在 vitest（Node 環境）裡
  真的呼叫 `init()` + `generateSoloNavMesh()` + `NavMeshQuery.computePath()`，用跟遊戲裡一樣的
  房間邊界+16張桌子座標，驗證(a) 地板幾何格式正確、(b) 桌子格子真的被排除、(c) 開放地板上兩點
  能算出直線路徑、(d) **故意選一條會直接穿過桌子的起訖點，驗證真的會繞路**（path 長度 > 2，
  代表算出中繼點）。這是這個專案目前唯一一個完全繞過瀏覽器、直接在自動化測試裡驗證「這個功能
  實際運作」的案例——三角形纏繞方向（recast 要求逆時針，Babylon 是左手座標系，兩者手性不同，
  原本擔心弄反會很難查）如果弄反，理論上地板法線全部朝下，`generateSoloNavMesh` 應該會直接回報
  失敗或烘焙出空地圖，而不是「看起來對但其實微妙地錯」——測試確實一次就過，等於間接驗證了纏繞
  方向是對的。
- `engine/localPlayer.ts`：原本的單點 `target` 改成 `path: Vector3[]` waypoint 佇列，
  `setMoveTarget`/`walkToSeat` 合併成一個 `setPath(points, seat?)`；`update()` 走到一個
  waypoint 就接著處理下一個（同一幀接力，不會每個轉角頓一下）。既有的 `resolveCollisions`
  圓形 keep-out push-out 完全沒動——WASD 鍵盤移動不走 navmesh（navmesh 只接管點地板/點椅子的
  click-to-move），所以還是需要這層保底；navmesh 算出的路徑本來就已經避開桌子，所以兩套機制
  疊加不會打架。
- `engine/Game.ts`：建構時非同步烘焙 navmesh（`buildEnvironment()` 拿到的 `env.tables` 直接
  丟進去），**烘焙完成前點地板一樣能走**——`moveTo()` helper 裡 `this.navMesh?.findPath(...) ??
  [{x,z}]`，navmesh 還沒就緒或烘焙失敗都會退化成原本的直線走法，不會讓 click-to-move 整個失效。
  點椅子（`trySit`）也改走同一個 `moveTo()`。
- 全綠：web `typecheck`/`lint`/`vitest(25，新增 4 個)`/`build`（確認 Vite **production build
  真的能把這個 WASM 依賴打包進去**，生出一個獨立的 700KB 左右的 chunk，這是文件裡原本點名要先
  確認的風險）；另外手動啟動一次 `vite dev`（不同埠，確認沒跟使用者原本開著的 dev server
  衝突），確認 dev server 本身能乾淨啟動不報錯。

**已知限制 / 仍待瀏覽器驗證**
1. **自動化測試只覆蓋到 Node 環境裡的 WASM 載入+烘焙+查詢邏輯本身**，真正在瀏覽器分頁裡透過
   Vite 的 dev server／production bundle 載入這個 WASM chunk 會不會有問題（例如 CORS、MIME
   type、`optimizeDeps.exclude` 在 dev 模式下實際生效的行為），完全沒驗證過——這是目前唯一
   還沒被自動化測試覆蓋到的風險。
2. 走路的「觀感」完全沒試過：繞過桌子的路線順不順、會不會卡在桌子之間的窄縫（目前桌子間走道
   淨空約 1.6m，agent 半徑 0.32m+erosion margin，理論上夠走，但沒有肉眼確認過）、轉角會不會因為
   「同一幀接力到下一個 waypoint」而顯得生硬。
3. `generateSoloNavMesh` 的烘焙參數（`cs`/`ch`=0.2、各種 walkable 參數）全部是查官方預設值+手算
   voxel 轉換，沒有為這個場景的實際大小調過——如果走起來感覺怪，這些是第一個該檢查的地方。
4. 合成地板網格解析度固定 0.5m，桌子的圓形 keep-out 用方格近似，實際排除的形狀不是正圓（會比
   實際圓形稍大一點點，偏安全的方向，但也代表走道可能比看起來的窄一點點）。
5. **2026-10-01 補**：新加的兩張沙發也已經餵給 navmesh 當障礙物（`environment.ts` 的
   `Environment.sofas`，`Game.ts` 烘焙時跟 `tables` 一起傳進去），沙發footprint 用圓形近似
   （半寬+0.3 margin），同樣沒瀏覽器驗證過繞不繞得順。

#### Phase 2 現況（2026-10-01）—— 截圖比對後的六項功能：椅子造型/沙發/廣播區/連結嵌入/大看板

使用者丟了一張實際 SpotVirtual 類產品「輕鬆聊英文咖啡」的截圖，要求列出「截圖 vs 我們現在」的
差異清單。整個差異清單很長（牆面裝飾、側邊欄、底部工具列圖示等都列了），使用者明確只挑了 6 項
要做，其餘的說「不用管」。

**已完成**：
1. **椅子造型**（純視覺，`environment.ts` 的 `createChair()`）：從單一方塊改成「座墊
   （扁平方塊）+ 椅背（直立方塊）」兩塊組成，椅背位置用跟椅子朝向 `yaw` 連動的公式算
   （`-sin(yaw)*0.21, -cos(yaw)*0.21` 偏移，背對面向方向），跟之前算西牆/南牆看板旋轉角度
   用的「前進向量 = (sin yaw, 0, cos yaw)」是同一套換算。兩塊都用同一個 mesh name
   （`seat{id}`），點哪一塊都能命中同一張椅子。
2. **北牆兩張三人沙發**（`environment.ts`）：完全重用既有的 seat/click-to-sit 機制——新增
   `SeatMarker.role` 的第三種值 `"sofa"`（id 格式 `sofa{n}-{i}`，不符合 `rotation.ts`
   `parseSeatId` 預期的「數字+單一字母」格式，**自動**被語言交換的換位機制排除，完全不用額外
   判斷）。三人座位間距 0.8m，全部落在既有的 3m 全音量距離內，所以「坐在一起能聊天」不需要
   任何新的 zone/音訊機制——這點直接用現有的純距離音量邏輯白嫖。沙發 footprint 也餵給 navmesh
   當障礙物（見上「已知限制」第 5 點）。
3. **廣播區**（南牆大看板前方的紫色地板圓盤，`environment.ts` 的 `BROADCAST_ZONE`）：
   `media/livekit.ts` 的 `Media.updateProximity()` 新增 `broadcasters?: ReadonlySet<string>`
   參數，命中的人一律滿音量（**同時覆蓋距離衰減跟 Headphones Mode**——站在廣播區發言就是要
   讓全場聽到，連開了耳機模式的人都聽得到，這點是刻意的設計決定，没有另外做成可選）。
   `Game.ts` 每幀算出目前有哪些 remote 站在區域內（純座標距離比對，不依賴已經同步的
   `zoneId` 欄位，因為那個欄位目前只拿來給 HUD 標籤用，語意不適合硬塞「broadcast」進去）；
   本地玩家自己站進區域會在 HUD 顯示「📢 正在廣播給全場」（新 `onBroadcastZone` callback，
   跟既有的 `onZone` 分開，沒有共用同一組狀態，避免語意混在一起）。
4. **TOPIC 連結嵌入**（Go `protocol.TopicCard.EmbedURL` + `event.parseTopicLine`）：主持人在
   `|` 分隔的自訂話題裡，任何一段打 `http://`／`https://` 開頭的網址會被當成嵌入連結（第一個
   命中的算數，位置不拘），不算進問題清單；`TopicLightbox.tsx` 遇到 `embedUrl` 就渲染一個
   `<iframe>`，YouTube 的網址（`youtube.com/watch?v=`、`youtu.be/`）會自動轉成 `/embed/`
   格式方便顯示——**但大部分非 YouTube 網站會因為自己的 `X-Frame-Options`/CSP 設定拒絕被嵌入，
   這是瀏覽器本身的安全限制，不是我們能繞過的**，PLAN.md 原本就記錄過「WebGL 貼圖塞不了活的
   iframe」，這次等於是確認「就算放到 2D 燈箱（不是 3D 貼圖），能不能嵌入還是要看對方網站是否
   允許」。
5. **主持人可控的南牆大看板**（`SessionState.FeaturedTopic`，1-based，0=無）：新的 host 動作
   `"feature"`（`event.Session.FeatureTopic(index)`），驗證範圍 0-3，**不綁定輪次狀態**——
   活動進行中或剛結束都能切換，因為這是「展示選擇」不是「輪次指令」，跟 next/extend/end 那組
   命令的語意不同。`sessionBoards.ts` 新增 `FeaturedBoard` class，掛在南牆（`rotation.y=0`，
   南牆剛好是 Babylon `CreatePlane` 預設方向就對的那面牆，不用額外翻轉——跟西牆
   `rotation.y=-π/2`、北牆（第一版看板）`rotation.y=π` 用的是同一套「前進向量」反推公式，
   这次剛好算出不用轉），顯示完整文章+最多 2 個問題+連結提示，點擊一樣開燈箱。
6. **小黑板+大看板都能點擊開燈箱**：`Game.ts` 的 pointer-pick 判斷新增
   `isFeaturedBoardMesh()` 分支，命中大看板時查 `session.featuredTopic` 對應的卡片，跟原本
   TOPIC 1/2/3 的判斷並列（互不干擾，mesh name 不會撞）。
- 新增 6 個 Go 測試（`TestParseTopicLineRichDelimitedWithEmbedURL`、
  `TestFeatureTopicValidatesRange`、`TestFeatureTopicReflectedInSnapshot`、
  `TestHostFeatureTopicBroadcasts` 等）。全綠：web `typecheck`/`lint`/`vitest(25)`/`build`；
  realtime `gofmt`/`vet`/`build`/`test`。

**已知限制 / 仍待瀏覽器驗證**
1. **完全沒用瀏覽器實測**——椅子造型好不好看、沙發坐下的視覺效果、廣播區進出時機/HUD 提示
   會不會太突兀、南牆大看板的版面排版（標題+文章+問題+提示全部塞進一塊 816×504 的貼圖，
   有沒有擠在一起或超出邊界）、iframe 嵌入實際能不能顯示（尤其 YouTube 以外的連結），全部
   都要實測才知道。
2. 廣播區「覆蓋耳機模式」是我自己依照「廣播給全場」字面意思做的判斷，使用者沒有明確說要不要
   蓋過耳機模式——如果實測後覺得耳機模式應該優先（使用者主動選擇不聽任何人），這裡要改。
3. 連結嵌入目前沒有輸入驗證——host 打了格式錯誤的網址，燈箱就是安靜地顯示一個空白/錯誤的
   iframe，沒有任何錯誤提示。
4. 大看板的文章/問題顯示用固定座標排版（不是像 lightbox 那樣動態排列），如果話題的文章或
   問題特別長，有超出貼圖邊界、跟底部提示文字重疊的風險，沒有實測過各種長度的內容。

### Phase 3 — 擴增 + 進階 AI + 打磨
- Interest management（grid / octree，只送附近實體）；Redis/NATS pub/sub、多實例、依 room sharding。
- 效能：instancing / LOD / 貼圖 atlas；同時播放的視訊平面上限、離畫面暫停；glb 壓縮調校。
- 多區 LiveKit、simulcast 調校、TURN fallback 驗證。
- in-app 場景編輯器（擺家具、定義 zone / seat / embed 錨點）。
- 行動版（PWA 或 React Native）。
- 觀測性：Prometheus、Sentry、Go headless bot 負載測試（模擬 N 個 avatar）。
- **AI 升語音（LiveKit Agents）**：AI Host TTS 全房廣播、召喚夥伴語音對話、固定 NPC 語音；
  即時字幕/翻譯、程度分級配對；之後發音評分、課後單字卡、「只講英文」助理。

---

## 四、專案結構（建議）

```
engChatRoom/
  web/                     # Vite + React + TS + Babylon.js
    src/engine/            # Babylon 場景、攝影機、角色控制、navmesh、視訊貼圖
    src/net/               # WebSocket client、狀態 store（Zustand）
    src/media/             # livekit-client 封裝、proximity 訂閱邏輯
    src/ui/                # React overlay：側欄、聊天、工具列、視訊格
  realtime/                # Go
    cmd/server/
    internal/room/         # 每 room 一個 manager、tick、transform 廣播、zone 判定
    internal/livekit/      # token 簽發（LiveKit Go SDK）
    internal/event/        # 語言交換輪次配對
    internal/ai/           # Anthropic SDK：話題卡、配對、回饋報告、單字卡（非即時）
    internal/store/        # Postgres（sqlc 產生）
  ai-agent/                # Python 或 Node：LiveKit Agents worker（語音 AI 夥伴、即時字幕）
  assets/                  # Blender 原始檔、匯出的 glb、Mixamo 動作
  scenes/                  # 各 room 的 scene 定義 json（seats/zones/embeds）
  infra/                   # docker-compose（Postgres/Redis）、部署設定
  .github/workflows/       # CI/CD pipeline（web / realtime / ai-agent / assets）
  docs/                    # 本計畫（PLAN.md）等文件
```

---

## 五、需要留意的難點

| 難點 | 對策 |
|---|---|
| 3D 載入時間 | glb 用 Draco/meshopt 壓縮、貼圖 KTX2；場景切塊漸進載入；共用材質 |
| render-on-demand 與動畫衝突 | 有 avatar 在移動/播動作時才跑 render loop，idle 全體時凍結 |
| navmesh / 碰撞 | `recast-navigation`（自合成地板幾何）產 navmesh，2026-10-01 完成；碰撞仍是簡單的圓形 keep-out push-out，不是完整物理 |
| 攝影機被牆擋住 | 攝影機碰撞回收，或射線命中的牆面材質轉半透明 |
| 視訊貼圖效能 | 同時顯示的 video 平面設上限、離畫面/離太遠暫停解碼；遠處只收音訊 |
| 頻寬 O(N²) | LiveKit 選擇性訂閱 + simulcast + 每 room 人數上限（MVP ~15） |
| WebSocket 多實例擴縮 | MVP 單實例；之後 Redis/NATS + 依 room 一致性雜湊路由、sticky |
| NAT 穿透 / TURN | 用 LiveKit Cloud（已含）；自架才需 coturn |
| 座位 / 對話區錨定 | scene 定義裡預先標好 seat 的 position/rotation、zone 的 box |
| 成本（LiveKit 依分鐘計費） | 房間閒置自動關閉、預設只開麥不開鏡頭、遠處不收 video |

---

## 六、端對端驗證方式

1. `docker compose up`（起 Postgres）。
2. `cd realtime && go run ./cmd/server`。
3. `cd web && pnpm dev`。
4. 開兩個瀏覽器視窗、各自登入（其中一個用訪客連結），操控 avatar：
   - 旋轉/縮放場景、切第一/三人稱正常。
   - 兩人走進同一對話區 → 互相出現視訊、音量隨距離變化；走出 → 斷開。
   - 點椅子能坐下並播 sit 動作。
   - 房間聊天雙向即時，重整後歷史仍在（已入 Postgres）。
   - 螢幕分享出現在牆上螢幕 mesh。
5. LiveKit Cloud dashboard 確認 room / participant / track 狀態。
6. （Phase 2）Host 控制台設定 4 輪 session：計時到點 → TIMER 更新、TOPIC 卡切換、AI Host 台詞
   （字幕 + 聊天室）出現並說「黑椅的人換到下一桌」、結束時致謝；主辦人可按加時/跳下一輪。
7. （Phase 2）走近規則講解員 NPC → 依管理者維護的規則清單回答；管理者後台停用一條規則後不再被提及。
8. （Phase 2）坐下後按「呼叫 AI 夥伴」→ 隨機 persona 的 AI 坐到對面開始文字對話；
   說「bye」或走去別桌後 1–2 分鐘 → AI 消失並釋放座位；場上 AI 數達座位半數時按鈕禁用。
9. （Phase 3）上述 NPC / Host 皆改語音：headless bot 模擬 20–50 個 avatar，觀察 Go CPU 與前端 FPS。

---

## 七、CI/CD 與 DevOps

Monorepo（pnpm workspace + Go module + 一個 Python/Node 的 ai-agent），用 **GitHub Actions**。

### Pipeline
| Pipeline | 觸發 | 步驟 |
|---|---|---|
| **web** | PR + main | pnpm install（cache）→ `tsc --noEmit` → `eslint` → `vitest` → `vite build` + bundle size budget（Babylon + assets 容易肥）→ PR 部署 Cloudflare Pages preview URL → main 部署 production |
| **realtime (Go)** | PR + main | `go vet` → `golangci-lint` → `go test -race ./...` → 用 service container 起 Postgres 跑 migration（`golang-migrate`/`atlas`）驗證 up/down → `docker build` 推 GHCR → main `flyctl deploy`（staging → promote） |
| **ai-agent** | PR + main | lint + 單元測試（mock LLM/STT/TTS）→ build image → 部署 worker |
| **assets** | 改到 `assets/` | `gltf-transform` 驗證 + Draco/meshopt 壓縮 + KTX2 轉檔 → 以 content hash 命名上傳 R2/S3 |
| **nightly** | 排程 | Go headless bot 對 staging 打 N 個 avatar 負載測試，報 P95 tick 延遲 / 前端 FPS |

### 共用
- Renovate/Dependabot 更新依賴；PR 需綠燈才能 merge。
- Secrets 放 GitHub Actions secrets + Fly secrets：LiveKit key、DB URL、Anthropic API key、Auth key。
- Sentry release + source map 上傳（web 與 Go 都接）。
- 每個 PR 可選 ephemeral 環境（Neon DB branch + 一個 realtime 實例），合併/關閉即銷毀。
- **分階段**：Phase 0 先做 web/realtime 的 lint+test+build+deploy；e2e（Playwright 兩 context 測 proximity）、
  assets pipeline、負載測試、ephemeral env 留到 Phase 2–3。

---

## 八、AI 功能

**模型可替換**（2026-12-16）：對話腦是 `internal/ai.Brain` 介面，prompt 在 `internal/ai/prompt.go`
跟廠商無關；用 `AI_BRAIN` 環境變數切換。目前有 `echo`（預設、不接模型）與 `ollama`（免費本機模型，
開發期使用）；之後可加 Gemini（有免費額度）與 Claude（Anthropic 官方 Go SDK `anthropic-sdk-go`，
`ai-agent/` 端用 Python/Node SDK）。
Claude 模型策略（正式給真人用時）：即時、高頻、範圍窄的任務用 **Claude Haiku 5.5**（`claude-haiku-5-5`）；
一般對話與台詞用 **Claude Sonnet 5.5**（`claude-sonnet-5-5`）；高品質推理（詳細回饋報告）用
**Claude Opus 5.5**（`claude-opus-5-5`）；非即時批次走 Message Batches（半價）。
共用原則：涉及使用者語音/逐字稿的操作（錄音、轉錄、回饋）一律先取得**明確同意**；
prompt 穩定前綴放最前做 caching；房間無人或 NPC 閒置時不跑模型。
NPC 的世界 presence（座位、位置、avatar、動作）由 Go 當 **server-side entity** 管理，
對話腦由 `ai-agent` 管，兩者用 `npcId` 綁定。文字對話先做，語音（STT→LLM→TTS，以 participant
加入 LiveKit room）在 Phase 3 疊加。

### 8.1 AI Host（人設定 + AI 主持）—— Phase 2

**流程**：主辦人在 Host 控制台設定一場 session（例：09:00–10:00，4 輪，每輪 15 分），
每輪填 TOPIC 或按「AI 產生」；也可即時 **暫停 / 跳下一輪 / 加時 / 手動廣播 / 提前結束**。

**資料模型**
- `sessions(id, room_id, start_at, end_at, round_count, round_minutes, host_mode)` — host_mode: `ai`|`human`|`hybrid`
- `session_rounds(session_id, idx, topic_title, topic_prompt, starts_at, ends_at, source)` — source: `manual`|`ai`

**執行**
- Go `realtime/internal/event` = 排程時鐘：到輪次邊界 → 廣播 WS 事件（更新牆上 **TIMER** widget、
  切換 **TOPIC 卡**）+ 送 control message 觸發 AI Host 發話。
- AI Host 台詞由 `ai-agent` 的 host agent 產生（Sonnet 5）：依「目前/下一 TOPIC、剩餘時間、換位指示」
  產一段簡短英文；Phase 2 顯示為**橫幅字幕 + 進聊天室**，Phase 3 加 TTS 發布 audio track 全房廣播。
- 台詞模板：開場歡迎 → 每輪轉場（含「**請坐黑色座位的朋友移到下一桌**」）→ 剩 2 分鐘提醒 → 結束致謝。

**換座位邏輯**
- `scenes.seats` 每個 seat 標 `role`：`anchor`（白椅，不動）/ `rotator`（黑椅，時間到要換）+ `table` 編號。
- 每輪轉場後：`rotator` 從桌 N → 桌 N+1（16→1 環繞）。可設定「只提示」或「提示 + 系統自動把該人座位移過去」。
- 參與者不一定坐白椅（可能只有黑椅有人、對面白椅空）——換位規則只作用在「坐在黑椅上的人」，與對面有沒有人無關。

### 8.2 使用者召喚的 AI 對話夥伴 —— Phase 2 文字 / Phase 3 語音

- **觸發**：bottom toolbar 「呼叫 AI 夥伴」按鈕；**任何座位顏色都能召喚**，不自動生成。
- **生成**：隨機 persona（性別、國籍、興趣、名字）+ 一個 3D avatar，坐到**該參與者對面的座位**
  （對面無座位就坐鄰近空位），面向該參與者。
- **對話**（開發期 Ollama 本機模型；正式 Sonnet 5.5 / Haiku 5.5，Phase 3 接語音）：system prompt 帶 persona + 依對方估計程度調整
  （CEFR 目標、句子簡短、多問開放式問題、溫和糾錯、只講英文、不長篇獨白、把話語權交還）+ 目前 TOPIC 當上下文。
- **離場條件**：
  - 參與者說結束（bye / see you / gotta go / 「結束了」…，用**意圖判斷**不只比對關鍵字）→ AI 道別後標記待離場。
  - 參與者離開座位或走去別桌 → AI 等 **1–2 分鐘**，期間無人接續對話 → avatar 淡出、釋放座位、
    （語音階段）LiveKit participant 離開。
- **上限規則**：全場 AI 夥伴數 ≤ 座位總數的一半，且 **真人數 ≥ AI 夥伴數**；達上限時「呼叫」按鈕禁用並提示。
- **成本**：文字用 Sonnet 5.5（很短的回話可 Haiku 5.5），開發測試用免費的 Ollama；語音階段只有對方在同 zone 且正在說話時才跑 STT/LLM/TTS。

### 8.3 固定不動的 NPC（規則講解員 / 導覽）—— Phase 2

- 場景放 1+ 個固定 NPC（例：Reception 門口的「規則講解員」），走近即觸發對話（文字氣泡；Phase 3 語音）。
- 回答「這裡要做什麼、規則是什麼、流程怎麼跑」。**知識僅來自管理者維護的規則表**，不自由發揮。
- `rules(id, scope_id, kind, ord, title, body, lang, active)` — 管理者後台可**新增 / 編輯 / 停用 / 排序**；
  可多語（給初學者）。NPC system prompt 直接帶入 active 規則清單（量大再改 RAG）。
- 管理者也可設定 NPC 的位置、persona、開場白。
- 模型：Haiku 4.5（範圍窄、要便宜快）。

### 8.4 其他 AI 功能（Phase 2–3+）

| 功能 | 說明 | 技術落點 | 模型 | 階段 |
|---|---|---|---|---|
| AI 話題卡生成 | 依程度/興趣生成 TOPIC 卡 | `realtime/internal/ai` | Haiku 4.5 / Sonnet 5 | P2 |
| 對話後回饋報告 | 文法、用詞、可改進句型的結構化回饋 | 錄音 egress → 逐字稿 → LLM 產 JSON（`output_config.format`） | Opus 5 | P2 |
| 即時字幕 / 翻譯 | avatar 上方英文字幕，初學者可開中譯 | LiveKit transcription / STT stream → 前端疊字幕 | 翻譯 Haiku 4.5 | P3 |
| 程度分級配對 | AI 口說 placement → 估 CEFR → 依等級/興趣配編號桌 | `ai-agent` 短對話 + `internal/event` 配對 | Sonnet 5 | P3 |
| 「只講英文」規則助理 | STT 語言偵測，長時間非英文 → 柔性私訊提醒 | STT language ID + 輕量 LLM | Haiku 4.5 | P3+ |
| 發音評分 | 單句發音準確度 | Azure Pronunciation Assessment 或 Whisper + 音素對齊 | 非 LLM | P3+ |
| 課後單字卡 | 從逐字稿抽學員卡住的字 → 間隔複習牌組 | `internal/ai`（Batch API）→ Postgres | Haiku 4.5 | P3+ |

---

## 參考來源
- [Why We Use Babylon.js Instead Of Three.js in 2022 — Spot 官方部落格](https://www.spotvirtual.com/blog/why-we-use-babylonjs-instead-of-threejs-in-2022)
- [Spot.xyz: 3D Virtual Headquarters — Babylon.js 論壇](https://forum.babylonjs.com/t/spot-xyz-3d-virtual-headquarters/20558)
- [Spot | Virtual workspace for humans and AI agents](https://www.spotvirtual.com/)
- [LiveKit（開源 WebRTC SFU / Cloud）](https://livekit.io/)
- [LiveKit Agents（語音 AI 框架）](https://docs.livekit.io/agents/)
- [Babylon.js 文件](https://doc.babylonjs.com/)
- [Anthropic Claude API 文件](https://docs.claude.com/)
