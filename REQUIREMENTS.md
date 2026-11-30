# Hermes-Overlay 要求同驗收清單（v0.3.0）

> 狀態：**Devon 於 2026-10-21 核准。** 本檔係驗收依據。同 `SPEC.md` 衝突時以本檔為準。`SPEC.md` 只做實作細節。
> 整理日期：2026-10-21。整合自：Devon 歷來要求（記憶）、repo `SPEC.md`／`AGENTS.md`／`README.md`（branch `cursor/v20-art-director-fixes-ddc6`，head `d8fd9b0`）、PR #3 內文、`DESIGN-REVIEW*.md`、`DESIGN-SPEC.md`、`ORB-REVERT-SPEC.md`、`SUBORB-SPEC.md`、`screens-v84/ad`、`screens-v85/ad`、`laptop-b919b7f/CLICKTHROUGH-DIAG.md`。
> 本檔講「要乜」同「點樣先算過」。實作細節（WAAPI、input shape、`device_query` 等）留喺 repo `SPEC.md`。

## 0. 點睇

**狀態圖例**：✅ 過｜❌ 唔過｜⚠️ 部分／有條件｜❓ 未驗｜— 唔適用
狀態欄格式：`f8cb046 / b919b7f`。括號註明喺邊度驗：(Win) 手提 LAPTOP-DEVON，(盒) Linux box。
已知：f8cb046 喺 Windows 穿透正常；b919b7f 喺 Windows **完全撳唔到後面**，而且啟動時改咗 4 個 bot 嘅 session。

**驗收原則**：只認可觀察到嘅行為。讀 exstyle、log、DOM 屬性、單元測試，只可以做輔助證據，**唔可以當通過**。

**共用測試工具**
- **T-WIN-CLICK（Windows 真點擊）**：overlay 後面擺一個會即時顯示收到點擊嘅視窗（例如 Notepad 加一個會記低點擊座標嘅測試頁或 app），喺預先定好嘅點做真滑鼠點擊（Devon 手撳，或者測試程式用 `SendInput` 模擬真硬件輸入）。點：(a) 冇嘢嘅空位 ×5；(b) 光球正中，冇撳 Ctrl ×各 1；(c) 已打開面板旁邊嘅空位 ×3；(d) 收合後原本面板位置 ×3；(e) 計劃視窗旁邊空位 ×2。**後面視窗收到嘅點擊數 = 應該收到嘅數先算過。**
- **T-WIN-HOVER**：後面放瀏覽器頁，有 hover 效果；游標掃過 overlay 透明位，hover 效果要出。
- **T-BOX-REC**：box 由 source build（`npx tauri build --no-bundle`），獨立 keyring，30fps 錄影，逐幀量度。
- **T-REF**：同一部機、同一張桌布，build f8cb046 做光球外觀參考。

---

## 工具批准（R-AP）

Devon 每個工具都人手批。Overlay **唔可以**開啟 `approvals.unattended_mode: approve`，畫面、設定、註解都唔好建議開啟。

**R-AP-01** 傳送走 `POST /v1/runs` 之後訂閱 events；舊 gateway 呢條 404 先至用 `POST /p/{profile}/api/sessions/{id}/chat/stream`。兩邊嘅 `approval.request` 都即刻出一張卡。卡有小標題「要你批准」，並顯示 `description` 同 gateway 已經遮罩嘅 `command`。只有兩個掣：「批准（一次）」（body `choice` = `once`，主掣，實色藍）同「拒絕」（`deny`，次掣）。小標題至少 11px。等緊批准時狀態係「等緊批准」，唔係「思考中…」；批完如果嗰輪仲忙，先返「思考中…」。撳一次之後兩個掣停用。`approval.responded`、`approval.settled` 或者 POST 成功之後顯示「已批准」或「已拒絕」。HTTP 409 顯示「呢個批准已經過時」。唔自動重試，唔自動批准，唔送 `session`、`always`、`all` 或 `resolve_all`。事件有 `execution_generation` 先加落 body（authority 要 `{request_id, execution_generation, choice}` 三個 key 齊；冇呢個欄位就維持兩個 key）。
- 來源：Devon（2026-10-26，Hermes gateway 0.22.5）。`approval.request` 喺 `gateway/platforms/api_server.py`；回覆係 `POST /p/{profile}/v1/runs/{run_id}/approval`，body `{"choice","request_id"}`，用同一個 profile prefix 同 api_server Bearer。`run_id` 亦出現喺同一條串流嘅 `run.started`。
- 驗收（盒）：模擬 `approval.request` 出卡；POST 路徑包含 profile prefix、`run_id`，body 有對應 `request_id` 同 `once` 或 `deny`。409 只顯示「呢個批准已經過時」，而且只 POST 一次。
- 狀態：❓ / ✅(盒，單元測試)；Win 未再驗。

**R-AP-02** 面板規則不變：預設實色、可以撳（R-CT-04）；Ctrl 揸住就穿透（R-CT-05）。面板收埋時如果有批准等緊，嗰粒 bot 光球出一個小標記。標記喺 44px 光球裡面，`pointer-events: none`，唔擴大命中區，光球預設仍然穿透（R-CT-02）。
- 來源：Devon（2026-10-26）。
- 驗收（盒）：面板未開時 `has-approval` 先出現；打開面板之後標記收起；命中區仍然係光球本身。
- 狀態：❓ / ✅(盒，單元測試)；Win 未再驗。

**R-AP-03** `execute_code` 喺 api_server session 唔會出 `approval.request`（gateway 早已拒絕）。串流或工具結果如果係 BLOCKED `execute_code`，顯示「呢個 bot 想行 Python（execute_code），經 Overlay 唔允許，叫佢改用 terminal 指令」，唔顯示原始錯誤。同一句只出一次：工具氣泡同 bot 氣泡唔好各出一次。
- 來源：Devon（2026-10-26，gateway 0.22.5）。
- 驗收（盒）：含 `execute_code` 同 `BLOCKED` 嘅工具結果只剩嗰句。
- 狀態：❓ / ✅(盒，單元測試)；Win 未再驗。

**R-AP-04** 非 debug log 唔記錄 Bearer，亦唔記錄 command 原文。debug log 維持 opt-in（要 `HERMES_OVERLAY_DEBUG_LOG`）。批准路徑唔寫 config.json。
- 來源：Devon（2026-10-26）；R-SS-02。
- 驗收（盒）：`submit_approval`／`respond_approval` 冇 `println`、`eprintln`、`config::save`，錯誤 body 唔留低。
- 狀態：❓ / ✅(盒，單元測試)；Win 未再驗。

**R-AP-05** 面板收埋期間如果已經有一張未批嘅卡，再開面板要把卡捲到睇到（貼底）。唔好恢復收埋前嘅 scroll，令張卡留喺輸入框下面。
- 來源：Devon 盒測（2026-10-26，AP-a）。卡大約低 94px，撳「批准」嘅位置打中輸入框。
- 驗收（盒）：收埋時有 pending approval，再開之後張卡喺對話底、輸入框上面。之後用戶自己捲上唔好被拉返底。
- 狀態：❓ / ❓。

**R-AP-06** Hermes `clarify`（問用戶）出卡，同批准卡一齊。小標題「要你答」。9119／TUI 一批可以有 1–5 條問題（同一個 server request、唔同 `qid`）：每一條各自一張卡，全部保留到答完；唔可以因為新一張卡就刪走同一批入面未答嘅。答完用 `clarify.lock` 逐條鎖；最後一條鎖完先至完結嗰批。有選擇時第一個標「推薦」，送出嘅係選項原文，唔係「推薦」兩個字；另外一定有「其他（自己打）」自由文字，送出嗰句原文。冇選擇就係自由文字，空嘅「送出」停用。「跳過」送 `answer: ""`。多選送 JSON array 字串。已答要喺卡上留低答案原文（「已答：…」），唔可以只寫「已答」就當冇咗。等緊澄清卡時，composer 打字當自由文字答第一張未答嘅卡，唔好改走 steer／排隊以致訊息喺 catch-up 消失。`stale_generation`（HTTP 409）顯示「呢條問題已經過時」並收起。`clarify.settled` 或 `already_resolved` 收卡。冇 `timeout_s` 就倒數 600 秒；到時顯示「時間到，個 bot 會自己繼續」，唔自動代答。等緊答時狀態係「等你答」；批卡優先於澄清卡。SSE 斷咗或者再開面板，用 `GET /v1/runs/{id}` 嘅 `pending_controls` 補卡，並且同批准卡一樣貼底。面板收埋時澄清卡共用光球 `has-approval` 標記。多選撳「送出」先讀當下勾選。卡上自己打嘅文字格（冇選擇嘅自由文字，或者「其他（自己打）」）跟 Hermes Desktop（`submit-shortcut.ts`）：Ctrl／Cmd+Enter 送出嗰格嘅原文，等同撳嗰格旁邊嘅「送出」；淨係 Enter 換行；Shift＋、Alt＋Ctrl+Enter 唔送；中文輸入法選字嗰下（`isComposing`／keyCode 229）唔送；空格、重複鍵、送緊嘅卡撳 Ctrl+Enter 唔送。嗰格嘅「送出」掣 tooltip 寫「Ctrl+Enter 送出」。Enter 唔可以被 composer 嘅視窗層 Enter 截走去送 composer。Devon（2026-11-16 13:49 London）：「跟 Hermes Desktop：Ctrl+Enter 先送」。批卡同澄清卡一齊等，狀態係「等緊批准」。補卡之後澄清係「等你答」，有批卡就仍然係「等緊批准」。過時卡收起之後留喺收起，唔再貼返對話底。events 斷線用退避重連，預算大約 60 秒，並且先 GET run 先至顯示連線錯誤；run 仲在或者有未答嘅卡就繼續跟到完結。歷史載入（`applyOpened`）同歷史重新整理之後，如果仲有未答嘅 clarify 或 approval notice，而 Hermes 0.22.5 嘅 live session（`session.active_list` 對到呢個 stored session，`session.events.since` 嘅 `open_requests`）仲有對應請求，就要記低 `runId`，用 `load_run_controls` 嘅 `pending_controls` 補一張可以答嘅卡（要你答／要你批准），取代「呢度答唔到」嗰句。開聊天唔可以冷啟動 `session.resume`。補唔到（冇 live run，或者請求已經冇）就封成歷史 notice（`unrecoverable`），留低問題，樣式跟 Hermes Desktop：turn 完而且冇 live request 時，未答 clarify 收成工具列（唔再係「等緊你答」卡，唔寫「打字唔會當答案送出」）。封咗嘅卡，或者恢復返回 `gone`，composer 打字當普通新訊息送出，唔顯示「呢句送唔到做答案。」，唔好擋 Send。有 live 可答澄清卡，composer 打字仍然答第一張未答嘅卡。
- 來源：Devon（2026-10-26，對過 NousResearch hermes-agent v0.22.5 `56b6a31`）。`session_api_turn.py` 嘅 chat sink 只轉發 `approval.request`，`clarify.request` 會掉。澄清只出現喺 `POST /v1/runs` 然後 `GET /v1/runs/{id}/events`（`id:` 係 seq，事件名喺 JSON `event`，唔係 SSE `event:`）。回覆係 `POST /v1/runs/{id}/clarify`，body 剛好 `{request_id, execution_generation, answer}`。`stale_generation` 係 409，唔係 200 嘅 status。`clarify.settled` 只有 `prompt_id` 同 `execution_generation`。`pending_controls` 只喺 admission `started` 先出現。events 斷線唔會停 run；新一次傳送頂走舊 reader 先會對嗰個 run `POST /stop`。用戶自己撳停止仍然只停一次。寫入門檻仍然係 `api_server`／`bot_room`，`permission_denied` 照舊只可以睇。Devon（2026-11-13）：「你可以看看 Hermes Desktop 怎樣做嗎, 人家不會有事, 你就不應該有事」。Desktop 證據（NousResearch/hermes-agent `bf0203a794a07aac3ff764972ab9087baa4e4f4e`，v0.22.5，`apps/desktop`）：`apps/desktop/src/components/assistant-ui/clarify/index.tsx:66-67` 喺 message 唔再 running 而且冇 parked request 時交 `ToolFallback`（done 標題 `Asked a question`，`apps/desktop/src/i18n/en.ts:4649`；測試 `clarify-tool.test.tsx:146-154`）；`apps/desktop/src/app/chat/composer/hooks/use-composer-submit.ts:306-345` 同 `store/clarify.ts:199-200,263-277` 只對 `$clarifyRequests` 入面嘅 live 卡走 `clarify.lock`，否則 `dispatchSubmit` → `prompt.submit`（`apps/desktop/src/app/session/hooks/use-prompt-actions/submit.ts:1159`；live 答案測試 `use-composer-submit.test.tsx:659-679`）；`tui_gateway/methods_prompt.py:1283-1285` 同 `gateway/session_clarify_lock.py:35-37` stale `clarify.lock` 回 `{status: expired}`；`gateway/session_authority.py:959-962` 同 `:999-1001` 喺 generation 唔再 running 時 `clarify.respond` 係 `stale_generation`（HTTP 409，`gateway/platforms/api_server_authority_runs.py:22-32,124-125`）；`gateway/session_pending_controls.py:70-71` prompt 已經冇就 `already_resolved`；`prompt.submit`（`gateway/session_controls.py:690-697`、`gateway/session_authority.py:636-654`）唔睇歷史 clarify，直接 admit。
- 驗收（盒）：mock gateway 覆蓋單選、多選、自由文字、跳過、過時、settled、逾時、SSE 重連同 `pending_controls` 恢復。自由文字格同「其他」格：Ctrl／Cmd+Enter 送出原文；淨係 Enter 換行唔送；Shift／Alt+Ctrl+Enter、輸入法 Enter 唔送；空格、重複鍵、送緊嘅卡唔送。Devon（2026-11-16 13:43 London）：「clarify 自己輸入的那裡, 我按 enter 沒反應」。一批三條問題要同時出三張卡，答第一張唔刪第二、第三；「其他」同 composer 自由文字答完卡上見到答案原文。唔自動批准、唔自動代答。歷史 notice 配到 live run 嘅 `open_requests` 就變可答卡；冇 run 就封成歷史 notice。打字有 live 可答澄清就走 `answerClarify`，唔走 steer／排隊。封咗嘅卡或者恢復 `gone` 就當普通新訊息送出，唔顯示「呢句送唔到做答案。」。
- 狀態：❓ / ✅(單元測試)；Win 未再驗。

---

## 停止同忙碌發送（R-ST）

**R-ST-01** 「停止」打 `POST /p/{profile}/v1/runs/{run_id}/stop`，冇 body（Hermes 0.22.5 `api_server.py:89`，handler `api_server_runs.py:1453`）。`run_id` 係最新一條 `run.started` 嘅 admission request id。排隊輪完結之後再開嘅慢回覆，停止打去嗰條仲活躍嘅 id，唔好打去已經完結嘅排隊 id。呢下唔切斷 SSE：繼續聽直到串流 `run.cancelled` 或者結束。串流確認取消，先顯示「已停止」。HTTP 409 `run_not_active` 唔當停止成功：改打而家嘅活躍 id，或者再對一次；忙碌狀態保持真實，畫面唔好變「閒置」或者「已停止」而伺服器嗰輪仲行。舊 run 嘅 `done`／`status` 唔可以清走新 run 嘅忙碌。其他失敗只顯示「停止未送到。」，唔顯示原始錯誤，唔記錄金鑰或者 body。409 之後再 GET 嗰條 run；全部目標都已經完結先清忙碌（失敗顯示「回覆失敗」，否則「閒置」），唔顯示「已停止」。仲有一條未完結就保持忙碌。reader 見到停止時如果 run 已經完結，就當正常結束，唔好再報取消，避免「已停止」閃一閃先至「閒置」。
- 來源：Devon（2026-10-26，Hermes gateway 0.22.5）。真用：mt-orch 撳停止之後本地只係唔再聽，gateway 嗰輪仲行。盒測 v114：慢回覆 → 排隊 → 新慢回覆 → 停止，409 打去已完結嘅排隊 `run_id`，畫面變閒置。
- 驗收（盒）：mock gateway 見到 `POST /p/mt-coder/v1/runs/{活躍 run_id}/stop`、冇 body；已完結 id 嘅 409 之後會打去活躍 id；409 本身唔顯示「已停止」；使用者停止唔會設 reader abort。
- 狀態：❓ / ✅(盒，單元測試)；Win 未再驗。

**R-ST-02** 忙碌時送出嘅字，先 `POST /p/{profile}/v1/runs/{run_id}/steer`，body 只有 `{"input":"..."}`（`api_server.py:87`，handler `api_server_runs.py:1398`；`message`／`text` gateway 都收，overlay 只送 `input`）。成功就只保留用戶氣泡（同 Hermes Desktop 一樣：`session.redirect`／composer mid-turn 插一句真實 user message，唔加 system／commentary 標籤例如「已加入呢一輪」），唔開第二條串流。409（`run_not_accepting_steer` 或 `steer_not_accepted`）就改送平常嗰條傳送（`POST /v1/runs`，舊 gateway 冇呢條先至 `POST /api/sessions/{id}/chat/stream`）。Gateway 會排隊，唔會打斷手上嗰輪（`busy_input_mode: interrupt` 只適用 Telegram／Discord）。對話顯示「排隊中，等佢講完就會行」。有句排住喺度，狀態行顯示「排隊中」。`sendActive` 唔可以靜默返回。Steer 或排隊之後，後續串流繼續寫入原本嗰個 live bot 氣泡，唔好喺呢句兩邊各開一個氣泡。嗰輪完結（live 清走）之後先開下一輪嘅新氣泡。Chat HTTP 409 只有忙碌或者租約衝突（`session_active_turn`、`queue_full`、`admission_started`、`busy`，或者 code 含 `lease`）先顯示「個 bot 仲忙，呢句未送出。」。已關閉或者分叉嘅 409 見 R-SS-09。
- 來源：Devon（2026-10-26；2026-11-06 要求唔要「已加入呢一輪」，跟 Hermes Desktop）。真用：訊息排咗 admission seq 8，約一分鐘後先答，畫面冇排隊狀態。Desktop 證據：`apps/desktop/src/app/session/hooks/use-prompt-actions/index.ts` redirectPrompt「record it once as a real user message … rather than a system note」；composer busy 文字走 steer／redirect，transcript 只有 user bubble。
- 驗收（盒）：steer 路徑同 body 只有 `input`；成功 steer 對話有用戶氣泡、**冇**「已加入呢一輪」commentary；409 變排隊句「排隊中，等佢講完就會行」；忙碌發送唔再係直接 `return`。
- 狀態：❓ / ✅(盒，單元測試)；Win 未再驗。

**R-ST-04** Bot 回覆進行中，可以轉去同一個 Bot 嘅另一個 session，亦可以打開另一個 Bot。手上嗰輪繼續喺伺服器行，唔好切斷 SSE，唔好打 `/stop`。原 session 嘅回覆繼續收，返去先顯示。光球保持忙碌。唔好出「停咗先至轉對話」呢類冇下一步嘅提示。真正停止之後，忙碌清除，轉對話即刻可以。
- 來源：Devon（2026-10-26，筆電 build 6e1f09d）。面板轉 session 時被「呢個 Bot 仲喺度回覆，停咗先至轉對話。」擋住。
- 驗收（盒）：mock gateway 喺串流未完時讀到另一個 session 嘅訊息，串流仍然交到回覆，而且冇 `/stop`。轉走之後直播字寫入原 session，而家個畫面唔變；返去見到嗰句。光球喺忙碌時仍然係思考狀態。
- 狀態：❓ / ❓。

**R-ST-03** 本地停止或者面板再開之後，要再讀呢個 session 嘅訊息，把未顯示嘅回覆補上。排隊嗰輪嘅回覆唔可以因為當時冇聽住就唔見。呢條唔寫 config.json。
- 來源：Devon（2026-10-26）。本地停止令 overlay 唔再聽，seq 8 嘅回覆後來先寫入 session。
- 驗收（盒）：已載入嘅面板再開會補讀；`watchReply` 喺忙碌時仍會合併未見訊息；補讀唔把忙碌中嘅狀態強制改做閒置，除非補到一條完成嘅回覆而且冇直播氣泡。
- 狀態：❓ / ✅(盒，單元測試)；Win 未再驗。

**R-ST-05** 送出之後，如果呢句排緊隊等另一部機（手機、Desktop，經 9119 `hermes serve`）喺同一個對話行緊嘅一輪，面板狀態行顯示「手機嗰邊行緊，排緊隊」，一開始串流（第一個事件：字、工具、批准、澄清，或者結束）就清走，變返「思考中…」。唔好擋住、取消或者重送呢句；停止掣同 R-ST-01 一樣。唔加對話行，唔寫 config.json。
1. 點樣知：Hermes 0.22.5 `POST /v1/runs` 照樣 202；另一個 process 揸住 turn lease 時（`agent/turn_facade_lease.py` `_on_wait`，嗰句「Another Hermes process is using this session」只印喺 gateway console，唔入 `/v1/runs` 串流），`GET /v1/runs/{id}` 係 `running`、事件串流只有 keepalive，而且我哋嗰句未寫入對話；最新一條 user 訊息係另一部機嘅。Overlay 喺 202 之後約 2.5 秒、之後每 3 秒，未有任何串流事件就讀 `GET /v1/runs/{id}` 同 `GET /api/sessions/{id}/messages?order=latest&limit=6`：狀態係 `running`／`started` 而且最新 user 訊息唔係我哋送嘅字，就顯示；最新 user 訊息變返我哋嗰句（已開始），或者有串流事件，就清走並停止讀。
2. 唔係呢種情況就唔顯示：我哋自己上一句仲行緊（overlay 自己排隊，R-ST-02，送出時 `queue`），或者 gateway 話 `queued`（同一條 8642 FIFO，例如另一個 API client），或者讀唔到。旁問（`/btw`）唔讀。主面板同子光球都適用。
- 來源：Devon（2026-11-02，揀 plan-9119 §6 A）。盒 x7（0.22.5 tag，gateway 18642 + `serve --isolated` 19119）：9119 長回覆行緊時 8642 送出，等咗約 170 秒先開始，期間 `running`、只有 keepalive、尾行係 9119 嗰句；8642 自己排隊時 `GET` 係 `queued`。
- 驗收（盒）：mock 同真 0.22.5 嘅次序一樣：另一部機嘅一輪行緊時送出，約 3 秒內狀態行變「手機嗰邊行緊，排緊隊」，冇關閉橫額、輸入同停止掣照常；佢講完、我哋嗰句開始串流，狀態變返「思考中…」，回覆喺同一個氣泡，最後「閒置」。自己上一句未講完再送：仲係「排隊中」，唔出手機句。普通送出（冇其他人）：唔出手機句。
- 狀態：❓ / ✅(盒，單元測試)；Win 未驗。

---

## 1. 穿透同 Ctrl 規則（R-CT）

**R-CT-01** overlay 除咗按 Ctrl 規則可以互動嘅光球／面板之外，**絕對唔可以擋住後面程式嘅點擊、hover 同滾動**。光球同面板嘅命中區可以伸出矩形外最多 12px（`HIT_MARGIN_PX`，`interaction.rs`）。再外嘅點一定要穿透。頁腳量度跌出殼外時，命中區只包住殼，唔好拉成成版高。
- 來源：Devon（多次；2026-10-21「根本按不到後面任何東西」）；SPEC §1、§2 開首。
- 驗收（Windows，必做）：T-WIN-CLICK 全部點數到；T-WIN-HOVER 有反應；喺後面程式捲動得到。啟動後 0.5s、30s、5 分鐘各做一次（因為 e3db750 起啟動後 0.2s 已經食點擊）。
- 驗收（盒）：同一套點用 xev／測試窗收到點擊。
- 狀態：✅(Win) / ❌(Win，全部食咗)。盒：f8 ✅ / b919 ✅（盒測驗唔到呢個 Windows bug）。

**R-CT-02** 光球（Bot、設定、看板、排程）預設穿透：唔收 click、hover、右撳。「預設半透明（靜止透明度，預設 18%，可設 5–60%）」已取代，見 R-OB-05。按住修飾鍵時，游標下面（或 12px 內）嗰粒光球嘅命中永遠贏過蓋住佢嘅面板，Ctrl+click 要去到嗰粒光球。
- 來源：Devon Ctrl 規則；SPEC §1.1。外觀半透明由 R-OB-05 取代（Devon 2026-10-22）。
- 驗收（兩邊）：唔撳 Ctrl 喺光球正中左撳、右撳、hover → 後面視窗收到，光球唔變、唔開 menu、唔出名稱標籤。
- 狀態：✅(Win) / ❌(Win，因 R-CT-01)。

**R-CT-03** 揸住 Ctrl 嗰陣，只有游標下面（或 12px 內）嗰粒光球可以撳。名稱標籤只喺 Ctrl+hover 先出，放手即消失。開咗「永遠顯示員工名」之後，名稱跟 R-OB-06，唔再等 Ctrl 先出。「其他光球維持半透明、放手即刻返半透明」已取代，見 R-OB-05：游標唔近就實色；行近先淡；Ctrl 揸住而且游標喺淡出範圍內嗰粒返實色。
- 來源：Devon；SPEC §1.2–1.3。外觀由 R-OB-05 取代（Devon 2026-10-22）。
- 驗收（兩邊）：Ctrl+撳光球 → 開該面板；Ctrl 唔放，撳隔籬空位 → 後面收到；放 Ctrl 後再撳光球 → 後面收到。按 Ctrl 後 ≥10ms 先撳，16 次要 16 次中（0ms 競賽另計，見衝突 C-12）。
- 狀態：❓(Win) / ❓(Win)。盒：b919 ⚠️ 14/16、15/16（失敗全部係 0ms 競賽，≥10ms 24/24）。

**R-CT-04** 面板（Bot 面板、設定、看板、排程、貼住嘅計劃視窗）預設**實色、可以撳、可以操作**；游標行近唔會令佢變淡。「實色」係預設；用戶揀咗「面板平時透明度」就跟 R-CT-11，可以撳、可以操作唔變（2026-10-30）。
- 來源：Devon Ctrl 規則；SPEC §1.6。
- 驗收（兩邊）：唔撳 Ctrl，游標剛到就撳輸入列／關閉／計劃 ✕，第一下就生效；hover 過面板，透明度量度唔變。
- 狀態：❓ / ❓(Win)。盒 b919：輸入列、關閉 ✅；計劃掣 ❌（見 R-PL-05）。

**R-CT-05** 揸住 Ctrl 嗰陣，所有面板（連關閉掣同計劃視窗）變透明而且穿透；放手一幀內返實色、可操作。透明度係 `interaction.min_opacity`（存嘅係「幾實」，預設 0.25，範圍 0.05–0.60）；設定表單用「數字愈大愈透」顯示佢（見 R-CT-12）。揸住時永遠唔會實過平時（取 `min(min_opacity, 面板平時不透明度)`）。「放手返實色」即係返去 R-CT-11 嘅平時透明度（預設實色）。貼住面板嘅計劃視窗，包括已經搬出殼外嘅（`plan-hit-host`），揸住 Ctrl 時同主面板一齊變到同一個透明度，放手一齊返平時透明度。舊句「已經搬出殼外嘅計劃同今日一樣唔跟 Ctrl 變，只跟 R-CT-11 平時透明度」**已取代**（Devon 2026-11-02 21:21 倫敦：計劃實色但撳落去穿透，睇落似 bug）。
- 來源：Devon Ctrl 規則；SPEC §1.7；Devon 2026-11-02 21:21（計劃跟面板一齊淡）。
- 驗收（兩邊）：Ctrl 揸住，喺面板內文、關閉掣、計劃 ✕ 撳 → 後面視窗收到，面板冇反應；計劃視窗同主面板畫成同一個透明度（debug log `plan-look down=1 held=1 … hosted=1 opacity=` 等於 `min(min_opacity, 平時)`）；放手後 1 幀內實色（30fps 錄影，冇中間格、冇閃），冇揸 Ctrl 撳計劃仍然係 overlay 收。
- 狀態：❓ / ❓(Win)。盒 b919 ✅（0 個 pointer event）。

**R-CT-06** 喺其他程式或者 overlay 輸入框撳 Ctrl+C／Ctrl+V，光球同面板嘅透明度同穿透**完全唔變、唔閃**，包括 C／V 放咗、Ctrl 仲揸住嗰段。
- 來源：Devon；SPEC §1.9。
- 驗收（Windows 必做＋盒）：喺 Notepad 做 20 次複製貼上，錄 30fps，overlay 範圍冇任何像素變化；期間撳後面視窗照收到。
- 狀態：❓ / ❓。

**R-CT-07** 單獨揸 Ctrl，到畫面進入互動狀態，Windows 總延遲中位數 ≤100ms（app 自己嗰段 ≤22ms）。
- 來源：Devon；美術監督 PR3c（v79）；SPEC §1.9。
- 驗收（Windows）：高速錄影或者鍵盤事件時間戳對畫面，量 20 次，中位數 ≤100ms。
- 狀態：❓ / ❓。盒：e3db750 app 段 ≤22ms ✅；總延遲 82.8ms（盒，v79）。

**R-CT-08** 已聚焦嘅輸入框唔會因為撳／放 Ctrl 而失焦；放 Ctrl 後打嘅第一個字入到輸入框。Ctrl+Enter **唔送出**。Bot 面板同子光球面板嘅輸入框係多行 `textarea`，跟 Hermes Desktop composer：Enter 送出；Shift+Enter 換行（唔送）；中文輸入法選字嗰下 Enter（`isComposing`／keyCode 229）唔送；輸入框跟內容長高，最高 150px（Desktop `--composer-input-max-height: 9.375rem`），再多就喺框入面捲。斜線選單開住時 Enter／Tab 照舊揀指令（Shift+Enter 唔揀，換行）；Shift+Tab 照舊轉撰寫模式；有 live 澄清卡時送出照舊當答案（R-AP-06）；焦點唔喺輸入框時，視窗層 Enter 後備照舊送出，Shift+Enter 就喺輸入框加一行。送出之後輸入框縮返一行。
- 來源：SPEC §1.6–1.7。Devon（2026-11-16 18:12 London）：「為什麼我不能在訊息輸入下一行」，決定「跟 Desktop」。Desktop 證據（NousResearch/hermes-agent `bf0203a794a07aac3ff764972ab9087baa4e4f4e`）：`apps/desktop/src/app/chat/composer/index.tsx:672-683`（composing 時 Enter 唔送）、`:703-705`（keyCode 229 唔送）、`:986-987`（`Enter && !shiftKey` 先 `preventDefault` 送出，Shift+Enter 落返原生換行）、`:1166`（`max-h-(--composer-input-max-height)`、`overflow-y-auto`、`whitespace-pre-wrap`）；`apps/desktop/src/styles.css:550-551`（最矮 1.625rem、最高 9.375rem）。Desktop 嘅 Ctrl+Enter 喺忙緊時排隊（`index.tsx:967-984`），overlay 保留 R-CT-08 嘅 Ctrl+Enter 唔送，冇跟。
- 驗收（兩邊）：Enter 送 10/10；Ctrl+Enter 送 0/6。Shift+Enter 換行唔送；輸入法 Enter 唔送；打到超過 150px 出捲軸；子光球面板一樣。單元：`proximity.test.js`「R-CT-08 …」。Windows CI：撳 Bot 面板輸入框，打 `a`、Shift+Enter、`b`，debug log `composer-fit` 見 `lines=2`，而且冇送出。
- 狀態：❓ / ✅(盒)。

**R-CT-09** 讀唔到全域游標／修飾鍵（純 Wayland）時，overlay 保持可撳，唔入穿透。
- 來源：SPEC §1.11。驗收（盒，Wayland session）：光球同面板直接撳得。狀態：❓ / ❓。

**R-CT-10** 冷啟動視窗鋪滿所在螢幕；第一眼光球已經喺最終位置；啟動只出光球，唔自動開面板；工作列同系統匣仲喺度。**（工作列部分已被 R-SY-11 取代，Devon 2026-11-18；系統匣照舊。）**
- 來源：SPEC §1.12、§2.6。
- 驗收（兩邊）：啟動錄影第一個可見幀光球已經喺最終位置；冇 1280×800 置中窗；R-CT-01 喺啟動後 0.5s 已經過。
- 狀態：❓ / ⚠️（盒過；Windows 穿透唔過，懷疑同隱藏啟動有關，見 C-08）。

**R-CT-11** 面板平時透明度（Devon 2026-10-30）。冇揸 Ctrl 時，所有打開嘅面板（Bot 面板、子光球面闆、設定、看板、排程，同搬出殼外嘅計劃）用同一個透明度。值係 config.json `interaction.panel_rest_transparency`，0 = 實色，數字愈大愈透，範圍 0–0.80。預設 0，即係同今日一樣實色；值係 0 時唔寫出呢個鍵，舊檔冇呢個鍵照樣載入、唔改檔；只有用戶喺設定撳「儲存」先寫檔。上限 80%：面板最少 20% 不透明，字仲睇得到。檔案入面超出範圍嘅值夾返去 0–0.80；唔係數字當 0。只改畫面：命中、焦點、可以撳同穿透全部唔變（R-CT-01、R-CT-04）；冇揸 Ctrl 撳面板照樣收到。揸住 Ctrl 跟 R-CT-05。關閉掣、訊息預覽膠囊、通知仍然實色。
- 驗收（盒）：0% 時面板 computed opacity 1；40% 時 0.6；80% 時 0.2；Ctrl 揸住係 `min(min_opacity, 平時)`；冇 Ctrl 撳面板 → overlay 收到、後面冇收到；Ctrl 揸住撳面板 → 後面收到。舊檔啟動後 config.json 位元組唔變。
- 狀態：❓ / ❓（單元測試 + 盒）。

**R-CT-12** 設定入面三個透明度欄用同一個讀法：「透明度（%），數字愈大愈透」，0 = 實色（Devon 2026-10-30：佢將「透明度」讀成數字大 = 更透）。三個欄：「光球平時透明度（%），數字愈大愈透」0–80（R-OB-07）；「面板平時透明度（%），數字愈大愈透」0–80（R-CT-11）；「揸住 Ctrl 時面板透明度（%），數字愈大愈透」40–95（即係 `100 − min_opacity×100`，檔案仍然存 `min_opacity`，唔改鍵、唔搬資料；Devon 而家嘅 0.6 顯示做 40）。舊字「按住修飾鍵時面板透明度（%），亦係光球平時嘅透明度」**已取代**：光球平時自 R-OB-05 起係實色，佢寫錯咗。下面加一句提示：0 係實色；平時最多 80%；游標行近光球會再淡（最少 70% 透）；揸住 Ctrl 返實色可以撳。儲存保留 `fade_enabled`、`fade_distance`（R-OB-05），表單冇嗰兩個新欄（舊前端）就保留檔案原本嘅值。
- 狀態：❓ / ❓（單元測試 + 盒）。

**R-CT-13** Overlay 視窗本身唔可以俾用戶拉大、拉細或者拉走（Devon 2026-11-30 13:34 London：對話面板拖到主螢幕最右，再拉最右邊緣向左，成個 Overlay HWND 由 `0,0,1920,1080` 縮到 `0,0,1873,1080`，`IsZoomed=False`，`GWL_STYLE` `0x14CF0000` 有 `WS_THICKFRAME`、冇 `WS_MAXIMIZE`；面板左緣留喺 1376，縮嘅係視窗唔係面板）。只可以拉面板（R-PN-09），包括面板貼住螢幕邊。Windows：`tauri.windows.conf.json` `resizable` 係 `false`，`maximized: true`、`visible: true` 維持，所以冷啟動仍然鋪滿，唔會停喺置中 1280×800（R-CT-10）。`cover_windows_monitor` 清 `WS_MAXIMIZE` 同 `WS_THICKFRAME`，再用 `SetWindowPos` 鋪滿所在螢幕（`SWP_SHOWWINDOW`）。subclass 喺 `WM_STYLECHANGING` 的 `GWL_STYLE` 清走 `WS_THICKFRAME`，喺 `WM_WINDOWPOSCHANGING` 把外框鎖返嗰個螢幕；視窗最小化或者原點係 -32000 哨兵時唔郁框架（R-SY-11）。如果外框仍然細過螢幕（唔止大約 1280×800），`recover_startup_size` 要叫 `place_overlay`。穿透仍然只係 tao `set_ignore_cursor_events`（R-CT-01）：唔好手寫 exstyle，亦唔好裝 `WM_NCHITTEST`。Linux 的 `resizable` 唔改。
- 來源：Devon 2026-11-30；SPEC §1.12。根因：tao 0.37.2 對無裝飾、`RESIZABLE`、未最大化嘅視窗喺 `WM_NCHITTEST` 把外緣當 sizing frame；`cover_windows_monitor` 清走 `WS_MAXIMIZE` 之後個視窗就係呢個狀態。`recover_startup_size` 之前只對大約 1280×800 叫 `place_overlay`，所以 1873×1080 留低。
- 驗收（單元）：`style_allows_user_resize(0x14CF0000)`；清走 `WS_THICKFRAME` 之後唔再算可拉；1873×1080 對 1920×1080 喺 Windows 要鋪返、Linux 唔好因此鋪；1280×800 兩邊都鋪；已鋪滿唔鋪；最小化哨兵同 `SWP_NOSIZE|SWP_NOMOVE` 唔改外框；`tauri.windows.conf.json` `resizable: false`，`tauri.conf.json` `resizable: true`。
- 驗收（Windows CI）：`windows-clickthrough.ps1` 仍然過（穿透、面板拉大）。
- 驗收（手提）：面板拖到螢幕最右，拉最右邊緣向左，Overlay 視窗外框維持鋪滿嗰個螢幕，面板自己縮；空白邊仍然穿透。今次未喺真機試。
- 狀態：❓ / ❓（單元）。

---

## 2. 面板開關同動畫（R-PN）

**R-PN-01** 每粒光球只開／關自己個面板；開 A 唔會收 B、設定、看板或排程；幾個面板可以同時開，各自獨立。撳已開嘅光球就攞嗰塊去最前。同時開嘅面板唔可以矮過可用下限（一般 240px；排程欄用自己嘅 140px）。畫面放唔晒就重疊邊緣堆疊，唔好壓成一條線，而且每塊都要完整留喺畫面入面。內容高出卡片就喺面板裡面捲，殼同關閉掣留喺可見卡片入面。Esc 關一層：圓球選單、session 下拉、slash 先收；否則關焦點所在嘅面板（輸入框唔會自己食咗呢下），冇焦點就關最上面（z 最高）嗰塊。
- 來源：Devon；SPEC §2.1–2.3。
- 驗收（兩邊）：順序開 3 個 bot ＋看板＋排程，全部仲開住；逐個關，其他唔郁。
- 狀態：❓ / ❓。

**R-PN-02** 面板由**自己嗰粒光球**展開同收返：光球位置 = 面板標題球位置，光球唔飛、唔平移；向螢幕中間展開；四條邊各自按 SPEC §2.4 擺 header（底緣 header 喺底，上緣喺頂）。
- 來源：Devon（「光球位置 = 面板標題球位置」）；ORB-REVERT §3；美術監督 PR3c。
- 驗收（盒＋Windows 目測）：四邊各錄一次，逐幀光球中心位移 ≤1px；展開方向啱。
- 狀態：❓ / ✅(盒，v79 起)。

**R-PN-03** 面板可以拖（拖標題列）；拖嘅只係面板，唔係成個 OS 視窗；計劃視窗跟住一齊拖；收返嗰陣光球返原本邊緣位置。放開之後面板留喺嗰個位置，只鉗入畫面。設定卡左邊緣放喺畫面左約 300px 內，不得再向右跳（約 636px，即卡片寬減光球直徑：錨點過咗畫面中線就翻邊）。
- 來源：Devon；SPEC §1.10、§6.8。
- 驗收（兩邊）：拖到螢幕中間，游標拖出原矩形都完成；收合後光球喺原邊緣錨點。
- 狀態：❓ / ❓。

**R-PN-04** 打開：光球→膠囊 200ms，膠囊→面板 480ms `cubic-bezier(.2,.8,.2,1)`，中間唔停；冇 spring、冇 overshoot；外框同角標由第一幀跟住長。
- 來源：美術監督 PR3b §5–6；SPEC §2.7。
- 驗收（盒 T-BOX-REC）：膠囊停頓 0 格；面板段約 14 格；冇空框格、冇內容閃。
- 狀態：❓ / ✅(盒)。

**R-PN-05** 收合時間（美術監督）：上緣面板 300ms `cubic-bezier(.4,0,1,1)`，內容先 80ms 淡出；有計劃時計劃先收 200ms，計劃收到 160ms 主面板開始收；總長 ≤500ms。後備方案 (b)：維持 382ms、面板喺計劃 +100ms 開始。冇計劃嘅邊：可見收合 300–333ms。
- 來源：美術監督 PR3c 應改 #2、v82 改 300ms；SPEC §2.9。
- 驗收（盒 T-BOX-REC，每邊 ≥3 次）：由第一個像素變化到只剩光球嘅時間；冇重複格、冇倒退、冇白閃。
- 狀態：❓ / ✅(盒，上緣連計劃 400–467ms)。⚠️ 下／右 400／433ms 要分開有冇計劃再量。

**R-PN-06** 收合最後幾幀，內容唔可以伸出面板邊（≤1px）。
- 來源：美術監督（v83 發現 7–12px）。驗收（盒）：最後 9 格 1:1 量度 ≤1px。狀態：❓ / ✅(盒)。

**R-PN-07** 上緣同下緣面板同時開，可見外緣之間淨空 ≥12px（計埋角標同計劃視窗）。淨空要縮短面板先做到、又會跌穿高度下限時，改為重疊，唔可以再壓扁。
- 來源：美術監督 PR3、PR3b；SPEC §2.7。驗收（盒）：1:1 截圖量。狀態：❓ / ❓。

**R-PN-08** 冇閒置循環動畫；`prefers-reduced-motion` 只做淡入淡出。減少動畫（或者收合長度係 0）時面板即刻收返光球，但收起狀態一樣要寫：殼即刻變返 `data-state=orb`，子光球扇即刻由收埋返出嚟、返入命中區（2026-11-16 Windows CI：之前即時收合冇寫，殼一直係 panel，釘住嘅子光球關咗母面板之後永遠唔再出）。
- 來源：DESIGN-SPEC §4–5；SPEC §2.10。驗收（盒）：全部收合閒置 10s，`document.getAnimations()` 入面 infinite 嘅數量 = 0，錄影 AE=0。狀態：❓ / ❓。


**R-PN-10** 重啟後自動重開（Devon 2026-11-17 17:24 London：「重啟後自動重開」）。overlay 關咗（結束、重啟、更新或者當機）之前開住嘅對話面板，下次開返 app 會自己重開：主光球 bot 面板同子光球 session 面板都計，開嘅次序照舊（最後開嗰個喺最前）。主面板開返當時睇緊嗰個 session：你揀過嘅 session 經 config.json 本身嘅 session 記錄（`session_id`／`session_explicit`）返嚟，冇揀過就係 Bot Chat；子光球面板 id 本身已經寫明 session。大小用返已經記住嘅 `panel_sizes`（R-PN-09）；光球位置用返 `orb_positions`（R-OB-08）。**面板自己嘅位置都要返原位**（Devon 2026-11-18 20:36：「查原因修到開返原位」）：每個開住嘅面板（主 bot 同子光球）嘅框左上角 `x`／`y`（CSS px）連埋 `open_panels` 一齊寫入（兩個都有先算，冇或者只有一個或者超過 ±20000 就當冇，舊檔照舊）；重開嗰個面板時用呢個位置，唔用預設嘅跟光球疊步位置，所以兩個子光球面板原本一左一右，重開之後仍然一左一右、唔會疊埋喺中間。位置會跟螢幕夾返入畫面（解像度細咗都唔會出界），用過一次就當面板被拖過（`dragged`），之後跟拖過嘅面板一樣唔再被預設佈局拉返。面板移動、拖動或者佈局改變都會重寫（同一個 400ms 去抖，位置冇變就唔寫）。debug log：`panel-restore-pos id= saved= at=`。根因（2026-11-18，手提 69f1c03 重啟實測）：舊版 `open_panels` 只記 id，面板位置由「第一個開住嘅子光球嘅 disc home + 36px 步」現算，完全唔記得上次位置。開住嘅清單由 app 自己經 `set_open_panels` 寫入 config.json `open_panels`（`[{"id","session","explicit","x","y"}]`（`x`／`y` 可冇），次序由舊到新，最多 24 個），只改呢個鍵：唔改釘選（`suborb_pins`）、唔改 bot 嘅 session 記錄；冇面板開住就冇呢個鍵（舊檔逐個位元組不變）；「儲存」設定保留佢。看板、排程、設定唔係對話面板，唔記。重開時：bot 已經唔喺名單（刪咗或者隱藏咗）就跳過；你揀過嘅 session 已經冇咗（開返變咗 Bot Chat）就跳過嗰個面板；子光球 session 唔喺清單就問伺服器一次（`fetch_pinned_session`，唯讀），冇咗或者已封存就跳過；等清單最多 20 秒。重開行返普通打開路（位置除外，見上）（同撳光球一樣），所以穿透、命中框、光球避開（R-OB-08）照舊；一個一個開，中間隔一下；開之前等啟動排版定咗（約 1.2 秒），子光球要等佢粒碟喺軌道上有位（唔係收埋嘅 +N 徽章、冇殼喺預演或者變形中，最多等 6 秒），因為面板由嗰個位瀑布排出嚟（2026-11-17 CI：太早開會開喺 0,0，蓋住光球同空白位）。計劃視窗唔會因為重開而彈出：重開載入嘅歷史只當已睇（R-PL-01），之前開住嘅計劃都唔自己再開，要撳「睇計劃」。重開跑完之前唔寫 `open_panels`，所以啟動途中唔會將清單清空。debug log：`panel-restore saved= open= skip=<id>:<原因>`、`open-panels-saved ids=`。

**R-PN-11** 撳設定「儲存」唔可以收埋開住嘅面板（Devon 2026-11-20：「照你咁改，今晚裝」；手提 15:47 London 實測：儲存令開住嘅子光球對話面板關閉、config `open_panels` 被寫成 `[]`、計劃窗變孤兒）。(1) 只改外觀／行為（text_size、ui_language、show_bot_names、show_tool_detail、interaction）：即時生效，唔重連、唔拆面板、唔重置 thread。(2) 改咗連線設定（Dashboard URL、token、Kanban URL、bot 名單）先重連，重連要保留仍然存在嘅 bot 嘅開住面板（主面板同子光球）、位置、綁住佢哋嘅計劃窗、未送出嘅輸入文字同附件；已經唔存在嘅 bot 嘅面板（同佢嘅計劃窗）先可以關。(3) 儲存期間唔會寫 `open_panels`，儲存完按真實開住清單先寫，所以唔會因為儲存而被寫成 `[]`。（`useHermes` 預設仍然係全部重置，只有儲存路徑傳 `keepPanels`；其他 `connectHermes` 呼叫者係啟動，冇面板。）(4) 子光球碟仔嘅位置（扇形位同拖放位 `orb_positions`）喺儲存／重連之後不變；冇父光球可以錨定嗰陣（重建中途）唔好將碟仔擺去 (8,8) 後備位，亦唔好畫去嗰度嘅連線（Devon 2026-11-20 16:00：「還有左邊那條線」：舊流程儲存後喺左上角 (17,17) 出現灰碟同一條紫線拉落 S）。重啟、釘選重開、或者開合動畫旗標卡住（動畫未完、`animationend` 冇到）都一樣：唔好擺去螢幕角或者任何未擺位嘅點；應該休息嘅子光球要清走殘留動畫旗標，擺返正確扇位或者拖放位。
- 來源：Devon 2026-11-17；SPEC §2.6、§2.11。
- 驗收（Windows CI）：開住假 bot `field` 面板同假子光球 `suborb:field:side-task` 面板，`open_panels` 有齊兩個；強制結束 overlay 再開，兩個面板自己返嚟（命中框有 `panel:field` 同 `panel:suborb:field:side-task`），計劃視窗冇自己開，空白位仍然穿透。驗收（筆電）：真 Hermes 揀咗舊 session 嘅面板重啟後係同一個 session；刪咗嗰個 session 再重啟，面板唔開。
- 狀態：❓ / ❓。
---

## 3. 計劃視窗（R-PL）

**R-PN-09** 面板可以拉大／拉細（Devon 2026-11-09：「或者你給我拉大框框也好啊」）。打開咗嘅對話面板、看板、設定，離光球嗰兩條邊（光球喺左就右邊，喺右就左邊；標題喺頂就底邊，喺底就頂邊）同嗰個角可以拖：邊係 10px 窄條（豎邊由標題列以下一直去到自由角，橫邊成闊），角係 12px，有常顯斜紋角標；滑鼠停喺邊會現 2px 藍線。（2026-11-10 Devon：「並沒有看到雙箭咀」：Windows 嘅面板命中冇外邊距，6px 窄條係穿透前最後 7.5 個實體 px，改闊；把手一定喺殼框入面，z-index 高過 HUD 角。計劃窗開住、`is-morphing` 未清走時把手仍然顯示同可以拖，debug log 要有 `resize-at`。）光球唔郁（標題球係錨點），只係個框向外長或者縮。下限：對話 320×240、看板 480×320、設定 420×320；上限係螢幕工作區（減工作列）。放手之後經 app 自己嘅 `set_panel_size` 寫入 config.json `panel_sizes`（以 profile／`kanban`／`settings` 做鍵，`{"w","h"}` CSS px），只改呢個鍵；冇改過就冇呢個鍵（舊檔逐個位元組不變）。雙擊把手還原設計大小，並移除嗰個鍵（全部還原就移除成個 `panel_sizes`）。「儲存」設定保留 `panel_sizes`。拖緊嗰陣個殼發全畫面命中框（同拖標題列一樣），放手後命中框就係新框；揸住 Ctrl 時把手同面板一樣穿透。（2026-11-16 Devon：「到而家都未可以拉大個框」：拉細得、拉大唔得。原因：計劃接縫、開框公佈後嘅靜音、收起或者動畫凍住命中區時，拖把手嗰下嘅全畫面命中框冇送出，滑鼠一出舊框 Windows 就穿透，拖幾 px 就斷。）拉大同拉細兩個方向都一定要真係改到大小，包括計劃窗開住、面板仲喺開場或者計劃接縫未完、命中區凍住嘅時候：第一下移動就要送全畫面命中框，唔理命中區凍唔凍；放手時如果仲凍住，就用新大小（連計劃窗）重新公佈個框，令拉大咗嗰忽一放手就撳得到。Windows 再加一層保險：喺面板（冇揸 Ctrl）撳落嘅掣，一直揸住都唔可以變穿透，放手先按游標位置計。拖標題列（R-PN-03）用同一條路。Windows CI 要真係揸住自由角向外拖 150px，計劃窗開住同冇開各一次，驗證面板大咗、`panel_sizes` 寫咗、喺新增嗰忽撳一下唔會穿透去後面，之後雙擊還原。開住嘅計劃視窗跟住新框；計劃視窗自己嘅闊度見 R-PL-09（`panel_sizes._plan`，同一條第一下移動命中路）。子光球 session 面板都可以拉（2026-11-16 Devon：「你有確認子球框能拉嗎」；之前呢條寫住子光球面板唔可以拉，冇把手）：同對話面板一樣嘅把手、下限同上限，同一條拖拉同命中區路（包括計劃窗開住同命中區凍住），所有子光球面板共用一個大小，記入 `panel_sizes` 嘅 `_suborb` 鍵（子光球 id `suborb:<profile>:<session>` 有 `:`，唔係合法鍵，而且 session 一路換會堆埋一大堆鍵）；瀑布排（R-SO-09）用嗰個大小嚟排同每格 36px 錯開；拉到工作區邊（例如底邊）冇位時，瀑布排會將成塊面板推返入工作區，所以嗰陣定點角可以移（debug log `panel-resized … box=` 記低排好之後嘅框，CI 用佢驗證命中區）；雙擊還原移除 `_suborb`。+N 籌碼冇面板，唔使把手。Windows CI 用一粒釘住嘅假子光球（假 session `side-task`）做同樣嘅 150px 拉大測試，計劃窗開住同冇開都做。排程欄（跟內容高度）唔可以拉。（2026-11-30：面板貼住螢幕邊再拉嗰條邊，拉嘅係面板自己，唔係成個 Overlay 視窗；視窗外框見 R-CT-13。）
- 驗收（單元）：`resize.test.js`、`config.rs`「panel_sizes_*」。盒：`/workspace/hermes-test/linux-demo/scale/run-scale.mjs`（拉大後命中框 = 新框、儲存一次、雙擊還原、重開用返儲存大小）。手提：真 Windows 穿透、125% 縮放、拖到工作列邊。
- 狀態：❓ / ✅(盒)。

**R-PL-01** 只有 bot 真係出咗計劃，先喺該 bot 面板**右邊**貼一個計劃視窗（右邊放唔落就貼左；兩邊都放唔落就鉗入畫面，成個計劃要留喺螢幕入面）；串流緊嘅氣泡唔算計劃；新計劃到就換成最新嗰份。`.hermes/plans/*.md` 同 `.hermes\plans\*.md` 都算路徑；`.hermes` 前面嘅反斜線被吃掉（`Workbench.hermes\plans\`）仍然算。**只有**同一輪 bot 用 `write_file` 寫入 `.hermes/plans/*.md` 而且有正文，先算計劃（Devon 2026-11-17 17:03 London「plan 框可以不要再在普通對話時也彈出」→「照建議修」）。對話文字一律唔算：標題加 `**Goal:**`、路徑加標題、路徑加 200 字、Implementation Plan 加標題、` ```markdown `／` ```plan ` 代碼塊、`/plan` 之後至少 40 字嘅回覆、只提到路徑嘅摘要，全部唔開計劃視窗。標題跟計劃檔嘅 `#` 標題；冇標題就用檔名，去掉日期前綴同 `.md`（`2026-10-26_210008-mt5-wrapper-next.md` → `mt5-wrapper-next`），再冇就「計劃」。計劃正文用嗰次 tool call 嘅 `content`（或 `file_content`），唔好用對話摘要；自動打開只限新到、喺最新一輪嘅計劃檔：舊計劃（歷史已經有、之前一輪）喺之後普通對話、重開面板、轉 session、重啟都唔會自己彈出，只可以撳「睇計劃」；✕、睇過邊份同開緊邊份逐個 session 分開記（主光球轉 session 唔會互相影響），歷史未載入前唔可以閃出上一個 session 嘅計劃；「睇計劃」仍然掛喺呢輪最後一句回覆；session 歷史帶出嚟嘅正文唔好用 8000 字截斷，上限 512 KB。串流事件若冇 arguments，回合結束要再讀一次歷史。呢次回讀包埋子光球面闆，要走 `open_suborb`（唔好用 `open_bot`，因為名單冇 profile「suborb:…」），而且只睇最新一輪：之前任何一輪已經有計劃檔，都唔取消之後新一輪未有檔案正文嘅回讀。回讀失敗要寫入記錄，唔好靜靜吞咗。回讀唔改輸入文字、捲動位置、黃點已讀（R-SO-07）、釘選，同埋每塊子光球自己嘅撰寫模式（R-SO-09）。回讀之後先有檔案正文，先至打開；歷史一直冇檔案正文（例如已壓縮），就唔開，亦冇「睇計劃」（之前嘅「計劃檔內容唔在對話紀錄裡面。」已經拎走）。對話氣泡同計劃預覽要原樣顯示 Windows 路徑嘅反斜線。落定嗰一幀就要畫到計劃外緣（邊線、1px 環、角），唔好等下一幀先補一條 1–3px 線。落定嗰幀同時把計劃放上 hit host；之後唔好再清 `translateZ(0)`，亦唔好再寫一次已經空咗嘅 `left`／`right`。重開都要沿住同一條揭示揭開：計劃返入 shell 之後清走 hosted 嘅 `left`／`right`，唔好停喺面板下面大約十格先一次過彈出。落定嗰幀把計劃 opacity 定做 1，之後唔好用揭示 clip 蓋過已經落定嘅外緣。落定之後，包括重開，唔好再讀 computed clip，亦唔好用未取整嘅揭示 clip 寫多次。1px 外緣畫喺計劃正文同一個合成層（`.plan-fit` 嘅 inset 線同 `translateZ(0)`），由揭示第 0 幀開始跟住視窗一齊揭開，唔好等下一幀先補邊。R-PL-04 曲線唔改。 （2026-11-20：「睇計劃」讀檔只係一次唯讀 GET（R-PL-10），唔寫伺服器，亦唔影響自動打開規則。）
- 來源：Devon；SPEC §6.6–6.7。2026-11-13 20:20 London：子光球計劃檔回讀同「只睇最新一輪」一齊改 spec。2026-10-26 手提：mt-orch 把整份計劃貼成普通回覆，路徑係 `C:\Users\freez\Desktop\MetaTrader Workbench\.hermes\plans\2026-10-26_210008-mt5-wrapper-next.md`，畫面未開計劃窗。驗收（盒＋Windows）：冇計劃嘅 session 唔出；送 `/plan` → 出；第二份取代第一份。上面嗰條 Windows 路徑（連吃掉 `\.` 嗰種）喺長文入面會開計劃窗，短句提到路徑唔會。狀態：❓ / ❓。

**R-PL-09** 計劃視窗可以拉闊（Devon 2026-11-17 17:03 London：「plan 框可以拉大嗎」→「加拉闊邊，一齊做」）。計劃視窗外緣（離接縫嗰邊：貼右就右邊，貼左就左邊；搬咗入 hit host 都一樣）有一條 10px 拉闊把手，由標題列以下去到底，滑鼠變左右箭咀。只改闊度：高度一直跟對話面板或者子光球面板，兩塊仍然黏埋（R-PL-08）。闊度下限約 240px，上限係嗰邊淨低嘅工作區，唔會因為拉闊轉去另一邊。放手經 `set_panel_size` 寫入 config.json `panel_sizes._plan`（同 `_suborb` 一樣係共用鍵，`h` 存做同 `w` 一樣），主光球同所有子光球嘅計劃共用一個闊度，下次打開用返；雙擊把手還原 `min(420px, 42vw)` 並移除 `_plan`。拖拉同 R-PN-09 拉大面板同一條命中路：第一下移動就送全畫面命中框（命中區凍唔凍都送），放手用新闊度（連面板）重新公佈；Windows 喺面板（連計劃）撳落就接住到放手。揸住 Ctrl 時把手穿透（R-CT-05）。計劃 280ms 揭示（R-PL-04）同收回期間唔接拖拉，曲線唔改。Windows CI 要真係揸住計劃外緣拖：先拉窄 120px，再向外拉闊 100px，驗證闊咗、`panel_sizes._plan` 寫咗、面板命中框包住闊咗嘅計劃、喺新增嗰忽撳一下唔會穿透，之後雙擊還原。 （2026-11-20 Devon：「計劃我拉不到大小」：真機計劃窗用動畫開咗之後，`is-seam-grow` 一直留喺度，CSS 當佢仲喺長緊，把手 `pointer-events:none`，拖唔到；CI 過咗係因為冇動畫嗰條路會清走嗰個 class。把手而家只喺接縫未到 "grown" 先停用，到咗 "grown"（`data-resize-ready="1"`）就可以拖，左邊（計劃喺左）同右邊都要真係改到闊度同寫 `_plan`。）

**R-PL-10** 「睇計劃」掣出喺任何提到 `.hermes/plans/*.md` 嘅 bot 訊息（Devon 2026-11-20 16:56：「應該他顯示有 .md 就可以看計劃」；原因：Devon 見到嘅尾段回合只有 patch ×3 同 clarify，冇 write_file，舊規則（淨係 write_file 先有掣）令掣只留喺對話更上面。）包括：write_file、同一輪對嗰條路徑嘅其他工具（patch、read_file 等；後端將路徑放入訊息 `plan_refs`），或者 bot 文字入面出現嗰條路徑。掣打開嗰個計劃檔嘅最新已知內容（對話紀錄入面最後一次 write_file）；紀錄入面冇內容就開計劃窗，顯示「計劃檔內容唔在對話紀錄裡面。」同路徑，唔可以崩潰或者空白。自動打開規則不變：淨係最新一輪嘅 write_file（有內容）自動開（R-PL-01，2026-11-17）；patch／文字提及永遠唔會自動開。唔加任何伺服器寫入，亦冇新增檔案讀取。 （2026-11-20 18:29 Devon：「照改，直接讀 .md，讀唔到就套 patch」：Devon 見到面板同 bot 講嘅計劃唔同，因為 12:28 write_file 之後有 14 次 patch，面板淨係顯示 write_file 版本。）內容來源次序：(1) 即時讀檔：用最新一次工具呼叫（write_file、patch、read_file）嘅伺服器完整路徑，經只讀 Tauri 指令 `read_plan_file` 向 9119 `GET /api/fs/read-text?path=`（用現有登入，唔記錄 token）攞 `text`；`truncated` 或 `binary` 當失敗。(2) 讀唔到（401／404／413／離線／逾時）就用對話紀錄重組：最後一次 write_file 內容，再按次序套用之後同一路徑嘅 patch（OLD/NEW 字串替換，結果寫失敗嘅 patch 唔套用）；有 patch 套唔上就喺頂部註明「部分修改未套用」。(3) 只有 write_file 就顯示 write_file 內容。(4) 咩都冇就顯示「計劃檔內容唔在對話紀錄裡面。」同路徑。面板頂部有細字來源標籤：「來源：即時讀檔」／「來源：對話紀錄重組」／「來源：對話紀錄」。路徑限制：Rust 同前端都只接受絕對 `.hermes/plans/<單一檔>.md`（分隔符統一，拒絕 `..`、UNC、`file:`、控制字元、非 .md、子目錄），其他一律拒絕。面板先即時顯示對話紀錄版本，讀檔成功後換成即時版本。
- 狀態：❓ / ❓(Win)。2026-11-17 加，未喺手提試。

**R-PL-02** 有「關閉計劃視窗」掣（✕，無障礙名稱「關閉計劃視窗」）；關咗之後對話入面「睇計劃」可以再開。撳 ✕ 同一回合就要喺命中區抽走計劃矩形，唔使收埋面板再打開。睇計劃清走 dismiss 並重新畫出計劃，唔使重開 app。
- 來源：Devon；SPEC §6.7。驗收（兩邊）：撳 ✕ 一下就關；撳「睇計劃」再開。狀態：❓ / ❌(盒，掣撳唔中)。

**R-PL-03** 計劃 header 固定寫「計劃」；計劃名放喺內文第一行。
- 來源：Devon／美術監督 PR3c 應改 #3。驗收（盒）：四邊截圖 header 都係「計劃」。狀態：❓ / ✅(盒，6904645 起)。

**R-PL-04** 計劃揭示曲線固定 280ms `cubic-bezier(.3,.6,.2,1)`，**唔准改**。盒測閘：第一幀 ≤45%，約 100ms ≤80%，約 200ms ≥90%，≥4 格有變化，冇停格。
- 來源：Devon 約束；美術監督 PR3c；SPEC §6.8。驗收（盒，冷開＋暖開各 ≥3 次）。狀態：❓ / ✅(盒，7/7/7 格，第一幀 7.6–27.4%)。 2026-10-30 補充：揭示由 `plan-anim-start` 計，無論每格間隔係 16–50ms、或者第一格間隔偏短，都要喺 280ms ±25ms（實際時間）之內完。WebKitGTK 上面，畫面更新嘅 pump 要行得耐過揭示時鐘，唔好中途停格（patch-anim 0001–0003）。曲線本身唔變。

**R-PL-05** 計劃視窗內嘅「預覽」／「原文」／✕ 唔撳 Ctrl 時第一下就撳得中。
- 來源：Devon；SPEC §1.6、§6.8。驗收（兩邊）：每個掣各撳 3 次，畫面有對應變化。狀態：❓ / ❌(盒，點擊落到 BODY)。3437ddd ❌（計劃變空白）；d8fd9b0 ❓。

**R-PL-06** 計劃視窗開住期間**永遠唔可以變空白**；收合第一幀唔可以「彈返」出嚟。
- 來源：Devon；v85 發現（3437ddd 揭示完 2–3 幀變白紙）。驗收（盒）：開完之後 6s 內每幀都有計劃內容；收合第一幀變化 ≤ 正常一幀。狀態：❓ / ✅(盒)；3437ddd ❌。

**R-PL-07** 計劃開住時，計劃視窗旁邊嘅空位仍然穿透。
- 來源：R-CT-01 延伸；v85 發現闊咗嘅空白位食點擊。驗收（兩邊）：T-WIN-CLICK (e)。狀態：❓ / ❓。

**R-PL-08** 接縫：主面板同計劃之間只有一條 1px 線，冇粗 T 字、冇縫；計劃有 16px 格紋。
- 來源：美術監督 PR3b §2a、PR3c。驗收（盒）：1:1 截圖。狀態：❓ / ✅(盒)。

**R-PL-11** 計劃預覽嘅行內 code 同對話氣泡同一款晶片（Devon 2026-11-30 15:56 London：「唔係大小啊」；同一段 `MQL4_AutoCompile`／`MQL5_AutoCompile` 喺對話有格，喺計劃預覽係幼字）。預覽同對話用同一份 Markdown，反引號係 `<code>`。`.plan-body :not(pre) > code` 用對話 `.bubble.bot code` 嗰套：`font: 400 var(--fs-meta)/1.4 var(--font-mono)`（IBM Plex Mono）、`padding: 0 4px`、`background: var(--bot-5)`、`border: 1px solid var(--bot-20)`、`border-radius: var(--r-xs)`、字色 `#14142b`。換行保持 R-MD-12：`display: inline`（唔好返 inline-flex）、`white-space: pre-wrap`、`overflow-wrap: anywhere`、`box-decoration-break: clone`，長路徑先斷得開。圍欄 `pre` 仍然黑底白字（R-MD-04），唔好套晶片。「原文」（`.plan-source`）係原始 Markdown，已經係 12px mono 坐喺自己嘅白底，唔套晶片。
- 驗收（單元）：`plan-resize.test.js`「R-PL-11 …」。狀態：❓ / ❓(Win)。

---

## 4. 光球外觀（R-OB）

**R-OB-01** 光球外觀要同 Devon 鍾意嗰版一樣：參考 build 係 **f8cb046**（Devon 2026-10-21 確認）。要改外觀，一定要美術監督**同** Devon 都批准。開合一次之後，閒置光球（包括看板同設定）要同未開過一樣。v104（美術監督同 Devon）：閒置圓形光球冇邊、冇圈、冇 `box-shadow` 環；顏色只來自 34px 光暈。狀態環（排程進度、運行、失敗、完成）先可以畫圈。看板菱形保留 1px `#616191` 邊。
- 來源：Devon（2026-10-21「上一次的版本比較好看」；同日確認參考 build = f8cb046，C-02）；ORB-REVERT-SPEC。
- 驗收（盒 T-REF，淺色＋深色桌布）：每粒閒置光球 r0–48px 同 f8cb046 逐像素比較，r0–24 平均差 ≤2、r24–48 平均差 0；glyph 色一樣。Windows 手提目測並排截圖。
- 狀態：✅（參考）/ ⚠️(盒：bot 光球 ≈ 一樣，1px 邊緣淡少少藍；排程光球差 48 級 ❌)。3437ddd：全部平均差 ≤2 ✅。

**R-OB-02** 每粒光球用該 Hermes bot 自己嘅顏色：太陽式光暈，近白核心帶少少 bot 色；bot 色由 Hermes profile 讀（`profile.yaml` 嘅 `ui_meta.hermes-bots.color` 優先，dashboard／health 次之）。
- 來源：Devon；SPEC §6.1–6.5。
- 驗收（兩邊）：改一個 profile 嘅顏色後重新同步，光球跟住變；`hsl(326 68% 58%)` 變 `#dd4b9e`。
- 狀態：❓ / ✅(盒，glyph 色同 f8 一樣)。

**R-OB-03** 頭部光暈（`.morph-glow`）：光球收埋時 0；面板打開做標題球時 96px、alpha .12，延遲 320ms 再 160ms 淡入，收合 80ms 淡出；冇 transform transition。
- 來源：美術監督 ORB-REVERT §1。驗收（盒）：閒置截圖光暈位置差 0；打開錄影量時間。狀態：❓ / ❓（v80 起有截圖，未逐項量時間）。

**R-OB-04** 光球核心只得近白眩光，冇實色粗藍圈；思考圈係 1px `--bot-60` 弧，等候時唔轉，思考中先轉。
- 來源：美術監督 v20（DESIGN-REVIEW）；SPEC §10.5–10.6。驗收（盒）：1:1 截圖；思考完弧即刻消失。狀態：❓ / ❓。

**R-OB-05** 光球近距淡出。游標唔近、又冇揸 Ctrl 時，光球實色、完全睇到。游標進入該粒光球嘅命中圓再加 `ORB_PROXIMITY_PX`（72px，光暈／命中半徑加一個 60–80px 以內嘅邊）時，只有嗰粒（或同樣近嘅幾粒）用 160ms `cubic-bezier(.2,.8,.2,1)` 淡到靜止透明度（預設 25%，上限 30%）。游標離開就用同一段淡返實色。（2026-10-30：「實色」改為「平時透明度」，預設仍然係實色，見 R-OB-07；近距目標係 `min(近距地板, 平時)`，所以近距永遠唔會實過平時；地板上限 30% 唔變。）淡出由腳本逐幀寫殼嘅 inline opacity（160ms `cubic-bezier(.2,.8,.2,1)`），`transition: none`，唔靠 CSS transition 播完。第一格用而家嘅 computed opacity 做起點，之後每一格向目標行，唔好停喺 `from`=1.00。近距輪詢喺目標改變之後繼續送約 168ms，視窗未聚焦、rAF 停咗都推到時鐘；到埗之後同一目標唔再寫 style，亦唔重設起點。`--hit-opacity` 唔可以同時驅動光球，亦唔好用 `opacity: 1 !important` 釘實光球。殼保持 `will-change: opacity`。transitionend 唔改 class 或者其他 style。每一幀 computed opacity 向目標單調，包括最後一格。透明度跟全域輪詢嘅游標距離同 Ctrl，另加一個例外：打開嘅面板或者計劃（包括收合未完、`data-state` 仍然係 panel）蓋住光球嘅 44px 光碟再加 34px 光暈時，嗰粒用同一段 160ms 淡到 0，DOM `pointer-events: none`；hit rect 照發，Ctrl+click 仍然開到被蓋住嘅光球（R-CT-02）；收合完、面板唔再係 panel，先淡返。光球位置唔郁。名稱片跟住淡，蓋實就收埋。其餘情況唔跟鍵盤事件或者焦點；游標遠一定係平時透明度（預設 1，R-OB-07）。Esc 關最後一塊面板之後放開 overlay 嘅鍵盤焦點。如果仲有面板開住，Linux 要把鍵盤焦點留喺或交返個 webview，下一吓 Esc 先收得到；Windows 呢步仍然係 no-op，唔好為咗呢步改 Windows 穿透。儲存設定要保留已有嘅 `fade_enabled` 同 `fade_distance`。設定表單冇呢兩個欄，唔好寫死 `fade_enabled: false`。穿透唔變：預設穿透，只有揸住 Ctrl 而且游標喺 12px 命中邊內先可以撳（R-CT-*）。Ctrl 揸住而且游標喺 72px 淡出範圍內，嗰粒用同一段 160ms 返實色；可以撳仍然只係 12px 命中邊，而且命中圓對齊可見光碟（底部 footer slack 唔好拉高 orb 嘅 hit，令圓心跌低）。Ctrl+C／Ctrl+V 唔閃（R-CT-06），就算 overlay 仲有焦點都唔好把遠方光球留喺 0.18。面板唔變：預設實色可撳，Ctrl 揸住先透明同穿透。穿透視窗要靠全域游標輪詢（Windows `GetCursorPos`、Linux `XQueryPointer`，經 `device_query`），唔好靠 DOM mouse。`prefers-reduced-motion` 縮到 1ms。冇閒置循環動畫（R-PN-08）。2026-10-22 早段「約 180ms、淡出 150–200ms」**已取代**（v92 盒：180ms linear 加輪詢，6/21 次過唔到 250ms 內 ≤30%）。5dac6e2 嘅 250ms 目標 21/21 已過，但 15/84 次尾段仍有一格反向。2da217e 將反向減到 11/84。e301d99 改用腳本逐幀之後光球完全唔淡（21/21 近距樣本仍係 1）：輪詢每個目標只送一次，時鐘冇再推。改返由 compositor 嘅 CSS transition 播去 inline 目標，而且唔再同時寫 `--hit-opacity`。ae88559 一次 inline 目標加 CSS transition 令淡出 21/21 恢復，但尾段反向返到 29/125：完結嗰格畫咗中間值或舊值。CSS transition 完結會補一格，所以改返腳本逐幀，輪詢喺淡出期間持續送樣，到埗就停寫。
- 來源：Devon 2026-10-08 原規則；2026-10-22 恢復（整合 REQUIREMENTS.md 時漏咗）。見 C-16。取代 R-CT-02／R-CT-03 嘅「預設半透明」。
- 驗收（兩邊）：游標遠時光球實色；進入 72px 後 250ms 內透明度 ≤30%；離開返實色；Ctrl 揸住近光球時實色而且 12px 內可撳；Ctrl 放開，喺淡出範圍內撳仍然穿透；Ctrl+C／V 冇閃。
- 狀態：❓ / ✅(盒，2026-10-30 喺 0a17a08：平時透明度 0 同 0.4，113 次轉變 0 格反向；留做回歸檢查)。

**R-OB-06** 設定有開關「永遠顯示員工名」，預設關。關住時光球同而家一樣。值係 config.json 嘅 `show_bot_names`；關住唔寫出呢個欄。只有 Devon 撥個開關先寫檔。啟動、重連、靜態名單同步（R-SY-09）唔好為咗呢個值改 config.json。
開咗之後，每粒光球（Bot、設定、看板、排程，同之後嘅子光球）喺畫面中心嗰一側顯示 `display_name`，離開光碟邊 10px，同光球垂直置中。嗰側撞到面板、其他名、或者連線膠囊，先試對面同上下。長名按名稱片 96px 闊度截斷加省略號，「Hermes 主機」留全名，tooltip 同 aria-label 保留全名。名稱片高 18px、左右 padding 6px、圓角 2px；字 Barlow Condensed 12px/18px `#14142b`；底 `rgba(248,248,252,.82)`；1px `rgb(var(--bot-rgb) / .2)` 邊。中文唔好大階或者加字距。字唔可以用淺色 bot 色（黃 `#f2f200`、青 `#00f2f2`），對住淺色底至少 4.5:1。淺色 bot 嘅 glyph 用深色 `--bot-ink`（黃 `#f2f200` 係 `#6b6b00`，青 `#00f2f2` 係 `#006b6b`；白底對比低過 3:1 嘅其他色，包括 `#edff45`、`#79f200`、`#f27900`、`#ff8442`，用加深咗嘅同色墨），光暈保持純 bot 色。標籤屬於嗰粒光球：跟 R-OB-05 一齊淡，被面板蓋住就收埋，預設穿透，只有揸住 Ctrl 先可以撳同喺近距返實色（R-CT-01、R-CT-03）。冇揸 Ctrl 時命中區維持光碟加原本 12px，唔好因為標籤變大。標籤唔好疊住面板，標籤之間亦唔好重疊。撥開關只寫 `show_bot_names` 呢一個鍵；舊檔冇 `kanban_base_url` 就唔好順便寫出空字串，亦唔好把其他鍵按字母重排。設定撳「儲存」同樣只寫用戶改過、或者檔案已經有嘅鍵：舊檔冇 `kanban_base_url` 而且仍然留空，就唔好寫出 `"kanban_base_url": ""`；用戶填咗網址就寫入；個鍵已經喺檔案入面就照寫。名稱片嘅底片跟字嘅闊度，置中仍然對齊光球中心。
- 來源：Devon 2026-10-24，排喺 R-SY-09 之後。
- 驗收：開關持久而且冇改過唔寫檔；標籤有渲染同截斷；冇 Ctrl 時命中矩形不變；字同底片對比 ≥4.5，唔係淺色 bot 色。儲存唔會為咗仍然留空、而且舊檔冇有嘅 `kanban_base_url` 新增個鍵。
- 狀態：❓ / ❓。


**R-OB-07** 光球平時透明度（Devon 2026-10-30）。游標唔近、冇揸 Ctrl 時，所有光球（Bot、設定、看板、排程、子光球同「+N」）用同一個平時透明度。值係 config.json `interaction.orb_rest_transparency`，0 = 實色，數字愈大愈透，範圍 0–0.80；預設 0，即係同今日一樣實色。值係 0 唔寫出呢個鍵；舊檔冇呢個鍵照樣載入、唔改檔；只有用戶喺設定撳「儲存」先寫檔。上限 80%：光碟最少 20% 不透明，仲搵得到。超出範圍夾返 0–0.80；唔係數字當 0。同其他規則：近距淡出（R-OB-05）目標 = `min(近距地板, 平時)`，主光球地板 `min(min_opacity, 0.30)`，子光球地板 0.18（R-SO-08），所以行近只會更淡，唔會變實；揸住 Ctrl 而且喺 72px 內嗰粒返實色 1，等你知邊粒撳得；被面板蓋住仍然淡到 0（R-AD-02）。運行緊嘅排程光球（`is-cron-live`）同今日一樣保持實色，因為佢係狀態訊號。名稱片跟光球同一個透明度。命中、穿透、Ctrl+click 全部唔變（R-CT-01–03）。子光球淡出時間仍然係 R-PL-04 嗰條 280ms `cubic-bezier(.3,.6,.2,1)`；主光球 160ms 唔變。
- 驗收（盒）：0% 時遠距光球 computed opacity 1；40% 時 0.6；80% 時 0.2；行近主光球 ≤ 平時同 ≤0.30；行近子光球 `min(0.18, 平時)`；Ctrl 揸住近距 1；冇 Ctrl 撳光球 → 後面收到；Ctrl+撳開面板。
- 狀態：❓ / ❓（單元測試 + 盒）。

**R-OB-08** 光球可以隨意擺位，被框遮住就閃開（Devon 2026-11-10：「是時候把球都可以隨意移動了, 我就說了要跟 Rainmeter 的效果」「而被框碰到時, 球應該自動偏移到框外, 而不是消失, 直到原本位置沒框」）。
1. **拖**：主光球（Bot、看板、排程、設定）揸住修飾鍵拖，同 Ctrl+撳一樣要喺按下嗰刻已經揸住（R-CT）；冇揸就照舊穿透，唔會拖。移動 5px 先算拖，之前放手照舊係 Ctrl+撳打開；拖過嘅放手唔會打開面板。拖緊嗰陣個殼發全畫面命中框（同拖標題列一樣），光球中心跟游標，夾喺工作區入面（螢幕減工作列，光碟邊離邊 4px，底邊離工作區 12px）。子光球同樣可以拖（Devon 2026-11-13 17:37 London：「子光球位置也可被移動, 但有幼線連著, 讓用戶得知是哪個 profile 的 session」，取代 2026-11-10「子光球跟主光球個扇，唔可以自己拖」）：按下嗰刻已經揸住修飾鍵，移動 5px 先算拖，之前放手照舊係 Ctrl+撳打開；拖過嘅放手唔會打開面板。拖緊發全畫面命中框，中心跟游標，夾喺同一個工作區（光碟邊離邊 4px，底邊離工作區 12px）。冇揸修飾鍵就照舊穿透。每粒可見子光球畫一條幼線去佢嘅 profile 主光球，平時都見得到，唔使揸 Ctrl；拖主光球、拖子光球、或者主光球閃開面板嗰陣，線嘅兩頭跟住兩粒球。線係一條實色 1px，用嗰粒主光球嘅 bot 色、透明度 0.6，唔好再畫外鞘加芯。起點係主光球光碟邊再出 2px（半徑 + 2），終點係子光球圓邊再出 1px（半徑 + 1），唔好插入圓心或者字。層次喺所有光球下面。拖緊嗰條變 1px 虛線 4/3、透明度 0.8；放手用 150ms 返實色 0.6。長過 160px 嘅線中段淡到 0.35，兩頭仍然 0.6。放手之後如果兩粒子光球光碟邊距少過 8px，只把剛放手嗰粒推到 8px，其他已放低或者釘住嘅位置唔郁。座標對齊幼線層自己嘅邊框：減走層嘅原點，再按層嘅 user space 同實際像素嘅比例縮放。視窗唔喺螢幕 (0,0)、DPI 係 100%、125% 或 150%、拉窗、DPI 改變、光球移動、拖緊、閃開、或者「所有光球返原位」之後，都要重算，線先至貼住光碟外嗰兩頭。幼線 `pointer-events: none`，唔入命中區。線色跟主光球，淺色同深色牆紙都用同一條 0.6。未拖過嘅子光球繼續跟扇（R-SO-02、R-SO-08）。主光球個面板打開時，拖過嘅子光球留喺放手嘅位，幼線仍然連住（Devon 2026-11-13 18:10 London 確認）。幼線只連住一粒睇得到、而且停喺位上面嘅子光球：開合動畫未完（`is-morphing`、`is-collapsing`、`opening=panel`）、中心出咗畫面或者離螢幕邊少過自己個半徑（包括螢幕角 (0,0)）、仲係未擺位嘅預設點（包括 (8,8) 後備位，同未擺過嘅殼預設中心）、或者成粒已經淡到睇唔見，都唔畫線（Devon 2026-11-25：重啟後一條青線由主光球拉去畫面左上角，子光球碟唔見）。
2. **記住**：放手經 app 自己嘅 `set_orb_position` 寫入 config.json `orb_positions`（以光球 id 做鍵，`{"x","y"}` 係光球中心 CSS px）。子光球嘅鍵係穩定 id `suborb:<profile>:<session id>`。只改呢個鍵；冇拖過就冇呢個鍵（舊檔逐個位元組不變）。重開用返記住嘅位，夾返入而家嘅工作區。「儲存」設定保留 `orb_positions`，包括子光球嘅鍵。
3. **返原位**（Devon 2026-11-10 15:33／15:34：「唔需要虛線圈, 我就是要到處拖」）：放手就留喺放手嗰點，就算貼住原本位置都唔會吸返去；冇虛線圈、冇雙擊還原。唯一返原位嘅方法係設定頁「所有光球返原位」（EN：Reset all orb positions，旁邊提示「揸住 Ctrl 拖光球可以擺去任何位置。」），掣用設定頁 `icon-btn`，冇光球拖過（`orb_positions` 冇嘢、亦冇未寫完嘅拖動）就 disabled（變灰）。撳落去：所有拖過嘅光球用第 4 點同一段 220ms 滑返設計位置（原位而家俾面板蓋住就照第 4 點閃開），然後經 app 自己嘅 `reset_orb_positions` 移除成個 `orb_positions` 鍵，其他鍵逐個位元組不變；本身冇呢個鍵就唔寫檔。子光球嘅拖位一併清走，未再拖過就返扇（Devon 2026-11-13）。
4. **閃開**：打開嘅面板或者計劃蓋住光球原位（同 R-OB-05 同一個 44px 光碟加 34px 光暈）時，光球用 220ms `cubic-bezier(.2,.8,.2,1)` 移去最近、喺所有面板外面（光暈外再留 6px）、喺工作區入面、離其他光球光碟最少 12px 嘅位，唔再淡到 0。原位唔再被蓋（面板拖走、收起）就用同一段返原位。已經閃開嘅光球，新位唔係近好多（40px）就唔跳。真係搵唔到位先照舊淡到 0（R-OB-05 後備）。只郁 CSS `translate`，morph 嘅 `transform`、clip 唔郁；移動中每幀發命中框，蓋住判斷用目的地，所以滑出嚟途中唔會淡走。面板由光球而家嘅位打開，標題球就係嗰點（R-PN-03 照舊）。子光球同樣閃開，覆蓋判斷同主光球一樣：44px 光碟加 34px 光暈（Devon 2026-11-13 18:10 London）。子光球仍然唔畫光暈（R-SO-02），呢個 34px 只用於閃開。同一段 220ms、同一個工作區同 12px 間距。未拖過嘅原位係而家嘅扇位；拖過嘅原位係放手嗰點。面板走咗就返去個原位。
5. **閃開要停得低**（2026-11-16 Devon 14:31 London：「我畫面的光球在跳, 為什麼」；14:36 批准修）：同一組面板（位置大細冇變）之下，閃開一定要一兩輪就停，之後唔再郁；唔可以兩個位之間來回跳。原因：mt-orch 原位 (486,986) 俾釘住嘅子光球面板蓋住，主光球閃去 (608,986)，但佢自己個扇嘅子光球「提」（未拖過，跟住主光球，喺主光球右上 40px）被當成障礙，主光球於是跳去 (608,928)；個扇跟上嚟又擋住新位，主光球又跳返 (608,986)，每約 0.5 秒一次無限循環。規則：
   - 主光球自己個扇入面未拖過嘅子光球（跟扇嗰啲）唔算主光球嘅障礙，因為佢哋嘅原位係由主光球而家嘅位計出嚟。拖過嘅子光球（有 `orb_positions`）、其他 profile 嘅子光球同其他主光球照舊係障礙。
   - 光碟之間 12px 間距用子光球實際畫出嚟嘅大小（`suborbSizePx`，44px 主光球即約 19.8px）；覆蓋判斷照舊係 44px 光碟加 34px 光暈（主光球同子光球一樣）。
   - 保險：同一組面板之下，一粒光球喺 2 秒內第三次要返去同一個位，就停喺而家個位唔再郁，直至面板郁、開或者收（debug log `orb-dodge-hold`）。
- 取代：R-OB-05、R-AD-02「光球位置唔郁」只係冇位閃嗰陣先適用。
- 驗收（單元）：`orbdrag.test.js`；`orbdodge-settle.test.js`（手提重播：原位 486,986、面板 x127–545 底 947、扇 +40,−13、工作區 1920×1032，舊做法 986↔928 來回跳，新做法第一輪就停喺 608,986 之後唔郁；隨機 200 組面板加三粒主光球連扇，三輪內停而且停咗唔再郁；拖過嘅子光球仍然擋；保險 2 秒三次返同一位就停）；`config.rs`「orb_positions_*」、`clear_orb_positions_*`。盒：`/workspace/hermes-test/orb-drag/run-orb.mjs`（拖、重開保留、由新位打開、面板蓋住閃開、拖走／收起返原位、移動中命中框跟住、冇修飾鍵唔拖、Ctrl 拖、放喺原位旁邊照留、拖兩粒再撳「所有光球返原位」兩粒返原位而且鍵冇咗、掣 disabled／enabled，中英兩版）。手提：真 Windows 揸 Ctrl 拖（拖出原命中圈之後仍然收到移動）、放開 Ctrl 中途、125% 縮放、拖到工作列邊。
- 狀態：❓ / ✅(盒)。
**R-AD-01** v104 閒置光球。`.bot-btn::before` 光暈：`inset: calc(-1 * var(--orb-glow-radius))`，`--orb-glow-radius: 34px`，`radial-gradient(circle, rgb(var(--bot-rgb) / .55) 0%, rgb(var(--bot-rgb) / .22) 42%, transparent 72%)`，opacity `.85`；hover opacity `1` 同 `scale(1.08)`。`.orb-core` 係近白眩光，`box-shadow: none`。`--bot-size: 44px`。glyph `500 18px/1`，`color: var(--bot-ink, var(--bot))`，`text-shadow: 0 0 4px #fff`。黃 `#f2f200` 嘅 `--bot-ink` 係 `#6b6b00`，青 `#00f2f2` 係 `#006b6b`。其餘喺白底對比低過 3:1 嘅 bot 色（包括 `#edff45`、`#79f200`、`#f27900`、`#ff8442`）用同一條對比規則加深成自己嘅墨，墨對白至少 4.5:1。光暈保持純 bot 色。閒置圓形光球唔畫邊。打開面板嘅 `.morph-glow` 維持 96px、alpha `.12`。Orb 狀態嘅殼 clip 每邊闊 34px（`round 999px`），殼同 `.morph-orb` 都係 `overflow: visible`。殼背景同 `.morph-fill` 喺閒置 orb 透明。命中矩形仍然係 44px 光碟，唔包括光暈。
- 驗收：要睇渲染像素，唔可以只對 computed style。閒置光球嘅光暈要畫出 44px 光碟之外（光碟邊再外仍然有 bot 色），光碟冇實白貼紙，亦冇 1px 色環。閒置光球冇 `.morph-fill::after` 圈洗。黃 `#f2f200`、青 `#00f2f2` glyph 用上面兩隻墨；`#edff45` 嘅 glyph 唔可以係原色。打開之後再收合（關閉掣、Esc、再撳另一粒光球，以及重複開關）要返到同打開之前一樣嘅閒置渲染：殼 clip 每邊闊 34px、`round 999px`，殼同 `.morph-orb` `overflow: visible`，殼背景同 `.morph-fill` 透明，`.bot-btn::before` 光暈恢復，冇留低 `is-morphing`、`is-collapsing`、`is-orb-docked`，亦冇 fill:forwards 鎖住嘅 44px clip。命中矩形仍然係 44px 光碟，光暈穿透。

**R-AD-02** 被打開面板或者計劃蓋住嘅光球（44px 光碟加 34px 光暈相交）用 R-OB-05 同一段 160ms 淡到 0。殼同 `.morph-orb` 都係 `pointer-events: none`。hit rect 照發，而且仍然係 44px 光碟，Ctrl+click 仍然開到嗰粒（R-CT-02）。殼離開 orb 狀態要清 `data-orb-covered`。收合完先返。位置唔郁。
- 驗收：面板開住時，光暈撞到面板嘅光球 opacity 去 0，hit 清單仍然有佢，而且係 44×44；收合完淡返。打開之後個面板冇 `data-orb-covered="1"`。

**R-AD-03** 看板空狀態同登入。Header 係 `KANBAN /` 加 profile 名；profile 用 JetBrains Mono 11px `#616191`（有呢個字體先用，否則跟 `--font-mono`）。登入塊上下左右置中：標題 22px，一行 13px 說明（`#14142b` 70%），實心 `#0000f2` 掣，白字，高 32px，padding `0 16px`，圓角 2px，掣上面 16px。「要登入 Kanban」留喺標題。「連唔到 Kanban。」同其他空狀態顯示期間，`#kanban-board` 收起，句子喺面板置中。面板尺寸唔改。
- 驗收：登入畫面見到「要登入 Kanban」同實心登入掣；看板面板仍然係 `min(960px, 80vw)` × `min(80vh, 760px)`。「連唔到 Kanban。」嘅中心貼近面板中心。

**R-AD-04** 設定面板密度（頁尾結束／儲存唔改）。說明最少 12px／1.5，`#14142b` 70%。欄位標籤 12px Barlow Condensed `#0000f2`。輸入 13px。標籤同行距 12px，組距 20px，legend 上面 24px。剔選係 14×14，包括每個 profile 嘅「顯示」，1px `rgba(0,0,242,.4)` 邊，圓角 2px；剔中填 `#0000f2` 加白 1.5px 剔。`.bot-row` 唔好再寫 16px。顏色格 20×20，圓角 2px，1px `rgba(20,20,43,.2)` 邊。「永遠顯示員工名」字唔改。
- 驗收：設定面板用上述字級同自訂剔選；頁尾掣維持原樣。profile「顯示」剔選係 14×14。

**R-AD-05** Windows 工作區。視窗仍然蓋滿成個螢幕。邊位光球放喺 work area 入面。頂、左、右嘅 `--edge-pad` 由工作區邊度起計。底邊光球中心係 `workArea.bottom - 12 - orb/2`：光暈可以蓋過工作列，44px 光碟唔可以。`fit_overlay` 交 `inset_top/right/bottom/left`（CSS px）。Windows 用 `Monitor::work_area()`（WorkingArea），唔再加底邊下限；一般工作列已經至少 48px，所以 y 唔變。Linux 另外讀 GDK `gdk_monitor_get_workarea`，同 X11 `_NET_WORKAREA`、`_NET_WM_STRUT`、`_NET_WM_STRUT_PARTIAL`；幾個讀數用 inset 最大嗰組。Linux 有效底邊 inset 係 `max(reportedBottom, 48)`：plank 唔留位、工作區報全螢幕、底邊讀數係 0，都仍然留 48px。頂、左、右維持讀數，頂邊 t=0.21 唔郁。Windows 點擊穿透探測嘅頂邊 t=0.21 唔改。探測腳本用 WorkingArea 同 Bounds 嘅差做同一組 inset；設定光球 y 係 `frameTop + frameH - 12 - orb/2`，看板、排程跟住工作區；頂邊 field 公式維持 `$w * 0.08 + $w * 0.84 * 0.21` 同 `pad + orb/2`。視窗同空白點仍然用成個 Bounds。
- 驗收：底邊 inset 48px 時，底邊光球 y 係 `height - inset - 12 - orb/2`；頂邊 t=0.21 嘅 y 仍然係 `pad + orb/2`。X11 底邊 strut 56px、scale 1 得出 bottom inset 56。Linux 讀到全螢幕（bottom 0）時有效底邊係 48，光碟底至少喺 `screenBottom - 48 - 12`。頂、左、右唔因呢個下限而郁。Windows 探測 y 跟 WorkingArea，唔加 48px 下限。

**R-AD-06** 金鑰橫額同連線膠囊。預設仍然 top 96px。呢個 home 都要避開每粒光球同佢 34px 光暈，再加 12px；冇面板開住、光暈擋到 home，就改放喺光暈外（頂邊看板光暈會將橫額同膠囊放到 y ≥ 132）。只係底邊面板開住、又冇碰到 home，唔好因為個面板搬走。撞到打開嘅面板就放喺面板外 12px、畫面中心嗰一側；放唔落先試其餘邊，再退到 header 行。唔好疊住光球或者佢 34px 光暈。金鑰橫額圓角 2px。膠囊仍然係唯一 999px 圓角。底係 `rgba(248,248,252,.92)`，字 `#14142b` 12px/1.4 Noto Sans HK，唔好用文字透明度。連結部分 `#0000f2` 加底線，其餘句子保持 `#14142b`。邊 1px `rgb(0 0 242 / .35)`。padding `6px 12px`。字同連結對住橫額底 `#f8f8fc` 至少 7:1。
- 驗收：`keyBannerSlot` 預設 gap 12；光暈擋住中心側時改去另一邊。閒置橫額同膠囊唔疊住看板光暈。`#conn-banner[data-sticky="keys"]` 圓角 2px。`.conn-banner.ok, .conn-banner.info` 圓角 999px。`.conn-banner` 用上面嘅底、字、邊、padding。底線只喺包住「設定」嘅 `.banner-link`（`#0000f2`）。`.banner-action` 同 `.banner-copy` 都係 `text-decoration: none`。

**R-AD-07** （2026-11-03：Bot 列冇「專用位址」同「API 金鑰」格，冇 `.key-missing`，見 R-AR-06。）設定。Kanban server 只得欄位標籤，唔好再加一個 legend。說明放喺個標籤下面，12px/1.5 `#616191`。「Bot 名單」唔加項目符號，用 Barlow Condensed 12px `#0000f2`，上面 24px。設定開住時金鑰橫額保持收起，`keyPromptBots` 唔清空。未有金鑰嘅 profile 喺金鑰欄下面顯示 12px `#e5484d` 提示「未有 API 金鑰」。Bot 列同 token 欄嘅提示（「詳情（可留空）」、「專用位址（可留空）」、「可留空」）係 `placeholder`，`::placeholder` 色 `#616191`，唔好寫入 value。實驗 legend「實驗：由 dashboard 匯入名單」唔加項目符號，用 Barlow Condensed 12px `#0000f2`，fieldset 上面 24px。
- 驗收：設定 HTML 冇 `<legend>Kanban server</legend>`。`.kanban-server-hint` 係 12px/1.5 `#616191`。`.settings-panel .roster-head` margin-top 24px，`.roster-head h3::before` 係 `content: none`。`rowFromBot` 喺有 profile 而 `has_key` 係 false 時加 `.key-missing`。`.settings-panel .bot-row input::placeholder` 同 `.settings-panel .field input::placeholder` 係 `#616191`。token 欄標籤冇「可留空」，input 嘅 placeholder 係「可留空」。`.settings-panel .experimental legend::before` 係 `content: none`。`.settings-panel legend` 係 12px Barlow Condensed `#0000f2`，`.settings-panel fieldset` margin-top 24px。

**R-AD-08** 設定頁尾（美術監督 72cba45 審查第 1 點，2026-11-03，擋合併）。光球喺上面、頁尾喺下面（`data-header="bottom"`）時，「Hermes／置頂／關閉」頁尾係自己一條 bar：`position: sticky; bottom: 0`，底色 `#f8f8fc`，上邊 1px `rgb(0 0 242 / .2)`。內容區 `.settings-scroll` 係唯一捲動區（`overflow: auto`），`#settings-form` 唔捲（`overflow: hidden`），所以 sticky 唔會跟內容走（取代「`.settings-head` 一定 `position: static`」嗰句測試；嗰次出事係因為 form 自己捲）。「結束／測試已儲存連線／儲存」一行喺內容區最底，下面留最少 16px（`.settings-scroll::after`）先到頁尾上邊線。四級字（R-LK-01）× 繁／EN（R-LK-02）八個組合都唔可以疊住或者切開頁尾。面板尺寸同命中區唔變（R-CT）。
- 根因：72cba45 頁尾係 `position: static` 冇邊線，內容區最尾嗰行掣直接貼住頁尾頂（盒量度：掣底 = 頁尾頂 = 976px，0px 距離）；特大字加英文時內容最長，捲到底就睇落似疊住同切開頁尾。
- 驗收（單元）：`styles.test.js`「R-AD-08 …」。盒：八個組合捲到底量度掣底同頁尾頂嘅距離 ≥ 16px，全頁截圖。
- 狀態：❓ / ✅(盒，ad-72cba45)。

**R-AD-09** 「永遠顯示員工名」「顯示工具細節」兩行（美術監督 72cba45 審查第 2 點，2026-11-03）。剔選格用 R-AD-04 嗰款 14×14 自訂格（`appearance: none`，1px `rgba(0,0,242,.4)` 邊，圓角 2px）。字係正文：13px、行高 1.5、`#14142b`（唔係藍色欄位標籤）；格同字隔 8px。同上面段落隔 16px，兩行之間 8px。文字大小（R-LK-01）由 13px 起計。Bot 列嘅「顯示」唔改（仍然係 `.show-toggle`）。兩行用 `.settings-toggle`。
- 根因：唔係語言切換換走咗 markup（盒上 EN 下 `outerHTML` 同 zh-HK 一樣，`appearance` 仍然係 `none`，14px，藍邊）；美術監督見到嘅「原生格」其實係 R-AD-04 嗰款自訂格，只係 1px 淺藍邊喺 JPEG 似原生。真正問題：呢兩行由 9a9e68a（10-15）起一直用 `.show-toggle` 12px/1 藍字、冇 margin，從來冇定過「13px #14142b、8px／16px」嘅規格（git 歷史同本檔都冇），74d1a7f（R-LK-01）再將佢放大到 15.6px（特大），所以睇落「16px 藍字、黐住上面段落」。
- 驗收（單元）：`styles.test.js`「R-AD-09 …」。盒：計算樣式（13px × scale、`#14142b`、行高 1.5、兩行相隔 8px、同段落 16px）八個組合截圖。
- 狀態：❓ / ✅(盒，ad-72cba45)。

**R-AD-10** 設定捲軸（美術監督 72cba45 第二輪審查第 2 點，2026-11-03）。`.settings-scroll` 嘅捲軸唔可以貼住「儲存／SAVE」右邊（之前 thumb x≈667，掣右邊 671）。捲動區伸入 `#settings-form` 右邊 16px padding 入面 12px（`margin-right: -12px`），自己留 `padding-right: 18px`，加 `scrollbar-gutter: stable`：WebKitGTK 嘅 overlay thumb 畫喺 padding 上面、離捲動區右邊大約 6px，所以 thumb 同「儲存」右邊仍然相距 12px；WebView2 嘅傳統捲軸喺 18px padding 外面；捲軸出唔出現內容闊度都唔變；唔會出咗卡邊。面板尺寸同命中區唔變（R-CT）。
- 驗收（單元）：`styles.test.js`「R-AD-10 …」。盒：量 thumb 左邊同「儲存」右邊相距 ≥ 12px（特大＋EN、標準＋繁），截圖 B11-xl-en、B10-m-zh。
- 狀態：❓ / ✅(盒，ad-72cba45 r2)。

---

## 5. 排程（cron）光球（R-CR）

**R-CR-01** 排程光球只做狀態顯示（只供查看，開關留喺 Hermes），喺右緣約 38% 高；右撳唔可以隱藏。
- 來源：Devon；SPEC §12.1、§12.6。驗收：面板寫「只供查看。開關留喺 Hermes。」；冇開關掣。狀態：❓ / ❓。

**R-CR-02** 閒置樣子同 f8cb046 **一模一樣**（同 R-OB-01 一樣量度）；下次運行時間只喺 Ctrl+hover 先出。
- 來源：Devon；ORB-REVERT §2。狀態：✅（參考）/ ❌(盒，差 48 級)。3437ddd ✅。

**R-CR-03** 狀態效果只喺有狀態嗰陣先出：
- 進行中：2px 進度環（`--p`）；運行中陰影 `0 0 10px 2px rgba(0,0,242,.25)`；
- 未知進度：90° 弧，2.4s 一圈，停咗即刻冇；
- 完成：一次 400ms ripple；
- 失敗：靜止 `#e5484d` 環，**全強度**（唔乘閒置透明度），核心同閒置一樣；下一次運行開始或成功就收。
- 來源：美術監督 ORB-REVERT §2、v83；Devon。
- 驗收（盒，用真 Hermes 臨時 cron job，淺色＋深色桌布）：五個狀態各一張 1:1；失敗環對背景對比 ≥1.9:1（v84 水平），完成 ripple 第一幀同閒置明顯唔同。
- 狀態：❓ / ✅(盒，五個狀態都出；但閒置本身唔啱)。3437ddd：失敗環太淡（1.18:1）❌、ripple 睇唔到 ❌。d8fd9b0 聲稱修好，❓。

**R-CR-04** 排程面板：按 bot 分組，每個顯示中嘅 profile 都列出（冇工作就寫「未有排程」）；資料來自 `GET {root}/api/jobs?include_disabled=true`，404 先試 `/api/crons`；唔虛構工作；時間 24 小時 `HH:MM`。
- 來源：SPEC §12.4–12.7；REPORT-v24。驗收（盒，真 Hermes）：同 `hermes` CLI 列出嘅工作對得上。狀態：❓ / ❓。

**R-CR-05** 排程面板標出邊個工作失敗（Devon 2026-11-04：個環一直紅，但面板睇唔到係邊個）。`jobFailed()` 係真嘅工作：狀態點變 `#e5484d` 實心紅點，卡邊淡紅；排程下面加一行「上次失敗」＋ `last_error`，壓成一行（空白收埋），太長就 `…` 截斷，滑鼠停留出全文 tooltip；冇 `last_error` 就淨係寫「上次失敗」。有失敗工作嘅 bot 組標題後面加紅點同「N 個上次失敗」；**唔重新排序**（組同工作次序照 R-CR-04）。停用（paused）工作照計失敗，同 R-CR-03 一樣，冇改。
- 來源：Devon；cron-red-ring 調查（2026-11-04）。驗收（單元）：`cron.test.js`「R-CR-05 draft …」、「panel: failed dot …」。盒：淺色主題面板截圖，一個失敗＋一個停用失敗工作，量截斷同 tooltip。
- 狀態：❓ / ✅(盒，fan-suborbs r3 cron-panel.png)。

---

## 6. 看板（R-KB）

**R-KB-01** 看板有自己一粒光球（上緣正中，菱形），開出即時看板；欄序 triage、todo、ready、running、blocked、done，唔顯示 archived；拖卡改狀態寫返 Hermes。R-KB-05 把欄序擴成 triage、todo、scheduled、ready、running、blocked、review、done。Kanban dispatcher 自動開嘅對話（session `source`／`created_source` 係 `kanban`）唔會自動出子光球；要睇就喺該 bot 嘅 session 選單人手拎出，釘選照舊重開（R-SO-01、R-SO-06、R-SO-10）。看板卡唔加「開對話」掣。
- 來源：Devon；SPEC §8。驗收（盒）：拖卡後 `hermes kanban list` 顯示新狀態。狀態：❓ / ❓。

**R-KB-02** 看板有變（新增、改狀態）而且面板未開，光球展開膠囊通知約 5 秒（「新增：標題」／「標題 → 狀態」／「看板有更新」）；第一次快照唔通知；面板開住唔通知。
- 來源：Devon；SPEC §8.4。驗收（盒）：用 CLI 加一張卡，5–10s 內出膠囊。狀態：❓ / ❓。

**R-KB-03** 未裝 overlay-slash kanban 時顯示「未裝 overlay-slash kanban，看板唔會出現。」，唔可以出假任務。
- 來源：SPEC §8.2。狀態：❓ / ❓。

**R-KB-04** gateway 對看板路徑回 404（overlay-slash kanban route 唔喺呢部 Hermes）時，顯示「呢部 Hermes 未有看板。伺服器冇提供看板功能。」，字色 `#14142b`，靜態、冇動畫。唔好再寫「（404）」，以免全形括號自己跳一行。呢個係功能未提供，唔當逾時，唔進入 R-SY-08 嘅無限重試。
- 來源：Devon（2026-10-22 手提：看板 endpoint 404）。驗收（單元＋盒）：404 回應之後看板停留喺上面嗰句，`gatewayDown` 係 false；真正連唔到或者逾時仍然行 R-SY-08。
- 狀態：❓ / ❓。

**R-KB-05** 看板讀 Devon 部機嘅 `hermes serve`（埠 9119，`/api/plugins/kanban`），唔係 gateway 8642。8642 嘅 `/api/jobs` 係排程；看板路徑 404 係預期。讀只用 GET：`/api/plugins/kanban/board`、`/api/plugins/kanban/boards` 同 `/api/plugins/kanban/tasks/{id}`。冇傳 `board` 就係伺服器嘅 current board，唔好寫死 `default`（見 R-KB-06）。欄序 triage、todo、scheduled、ready、running、blocked、review、done。撳卡片開詳情（標題、內文、負責人、狀態、優先、latest_summary、留言）。拖卡見 R-KB-07：而家都係打 9119（`PATCH`）。「拖卡仍然走原來嘅 overlay PATCH（R-KB-01）」**已取代**（todo 37，2026-11-02）。唔好對 9119 嘅看板路徑發 POST。

設定有 Kanban server 位址。留空就用 gateway 嘅 host 加埠 9119。登入由 Devon 自己填：優先系統瀏覽器 PKCE（`GET /auth/native/authorize`、`POST /auth/native/token`、`POST /auth/native/refresh`）；帳號密碼一齊填就用 `POST /auth/password-login`（`provider: basic`）攞 session cookie。鑰匙圈已經有 `kanban-access-token` 同 `kanban-refresh-token`（Windows 目標名係 `kanban-access-token.com.freezemusic.hermes-overlay` 同 `kanban-refresh-token.com.freezemusic.hermes-overlay`）時，access 過期或者看板 GET 回任何 401，都用該 refresh token POST `/auth/native/refresh`（JSON 只得 `refresh_token`）。成功就把新 access 同新 refresh 寫返同一對鑰匙圈帳戶，然後同一個 GET 再試一次。Refresh 回 401 或 403 先顯示「要登入 Kanban」；同一條已拒嘅 refresh token 唔好每個輪詢再 POST。Refresh 連唔到或者逾時保持「連唔到 Kanban。」，token 留喺鑰匙圈。帳號、密碼、cookie、access、refresh 只放呢個程式自己嘅鑰匙圈（`com.freezemusic.hermes-overlay` 嘅 kanban 帳戶），唔寫 log、唔寫 config.json、唔讀寫 `dashboard-session-token`、`profile:*`，亦唔用其他程式嘅鑰匙圈。系統瀏覽器登入唔可以經 `cmd /C start` 開網址：cmd.exe 會喺第一個 `&` 切斷 authorize 網址，瀏覽器收唔到 `code_challenge`，伺服器回 400，登入等到逾時。要用 opener 將成條網址交俾系統。loopback 回呼要等到 `/cb` 帶住 `code`（或者 `error`）先完；瀏覽器嘅 preconnect 空連線同 `/favicon.ico` 唔可以令登入失敗。

401 顯示平靜「要登入 Kanban」加登入掣，唔當錯誤、唔當未有看板、唔進入 R-SY-08。錯咗嘅已存密碼同樣係呢句，唔好顯示 API_SERVER_KEY 嘅 401 字，而且要清走看板上面嘅舊卡。錯密碼唔好每 5 秒再 POST `/auth/password-login`；記住呢組帳號密碼已經被拒，直至 Devon 改咗鑰匙圈入面嘅帳號或密碼先再試一次。真正 404 先用 R-KB-04。9119 連唔到、逾時、或者條閒置連線被 `hermes serve` 關掉（大約 5 秒），都只顯示喺看板，唔好觸發 R-SY-08，亦唔好出 gateway 嗰粒「連唔到 Hermes」膠囊。HTTP pool 嘅 idle timeout 係 2 秒，短過 5 秒，避免重用已經被伺服器關掉嘅 socket。

- 來源：Devon（2026-10-22，Hermes 0.22.2，`http://10.10.24.33:9119`）。8cf5af4 盒：錯密碼出 API_SERVER_KEY 401 而且每 5 秒再登入；needsLogin 留低舊卡；閒置 socket 閃「連唔到 Hermes」並觸發重連。2026-10-30 盒（gated `hermes serve`，basic）：Linux 上 PKCE、bearer 讀板／卡／profiles、access 過期 refresh 全部過；Windows 用 `cmd /C start` 開 authorize 網址會喺 `&` 切斷，瀏覽器登入行唔到。
- 驗收（單元，假 9119）：過期 access 加 refresh token，board GET 401 之後只 POST 一次 `/auth/native/refresh`，寫低新 access 同新 refresh，再 GET 一次就有欄同卡片；refresh 401 先係「要登入 Kanban」，第二次讀唔再 POST 該 refresh token，回應亦唔包含 token 字；密碼登入儲 cookie；錯密碼係登入狀態而且第二次讀唔再 POST 密碼；404 仍然係 R-KB-04；閂咗嘅埠係連線錯誤，看板文案唔含 Hermes gateway；登入狀態唔當 404。金鑰唔入 config.json。`get_kanban_board` 同 `get_kanban_task` 喺 secrets 有變時寫返鑰匙圈，而且唔 log token。authorize 網址唔經 cmd.exe（`open_system_browser` 用 `tauri_plugin_opener::open_url`）；loopback 先收一條空連線同 `/favicon.ico`，再收 `/cb?code=…&state=…`，仍然攞到正確 code 同 state。
- 狀態：❓ / ❓。

**R-KB-06** 看板唔再寫死 `board=default`。未有人手揀過嘅板時，`GET /api/plugins/kanban/board` 唔帶 `board` 參數，伺服器回 current board（Devon 部 Hermes 0.22.5 係 `mt4`；`default` 同 `deskrpg` 可以係空）。另外 `GET /api/plugins/kanban/boards`，用佢嘅 `current` 填 header 嘅細揀板器。清單入面伺服器 current 嗰項標「（目前）」，例如 `mt4（目前）`。`.kanban-board-pick` 用 `appearance: none` 同 overlay 箭咀，唔好用原生灰盒同黑箭。Linux WebKitGTK 打開嘅清單仍然係原生 GTK menu：`option` 樣式改唔到個 popup，自製 listbox 會掂命中區（R-CT），所以開住嘅清單保持原生。收起嗰陣嘅揀板器繼續用 overlay 樣式。只有用戶親手揀過先記住：記憶體即時用，並用 splice 寫 `kanban_board` 入 config.json。跟 current、開面板、輪詢、quiet roster 都唔寫呢個鍵；舊檔冇 `kanban_board` 就保持逐個位元組不變。DONE 欄用原有欄頭樣式，預設收起，欄頭有 chevron 同張數，表示撳開先展開卡片。archived 繼續隱藏，唔好傳 `include_archived`。呢啲讀全部 GET，唔好對 9119 看板路徑 POST。空狀態、登入、「連唔到 Kanban。」同 R-AD-03 嘅置中版面唔改。揀板同輪詢如果有重疊嘅讀，舊嘅或者已中止嘅結果要丟棄，唔好蓋過較新嘅 200，亦唔好因此顯示「連唔到 Kanban。」。

- 來源：Devon（2026-10-26，Hermes 0.22.5，`http://10.10.24.33:9119`，85 張卡全部喺 current board `mt4`：72 done、4 todo、3 triage、6 archived；`default` 同 `deskrpg` 係空）。
- 驗收（單元，假 9119）：空 slug 嘅 board URL 冇 `?board=`，亦唔含 `default`；唔帶 query 回 `mt4` 嘅卡，`?board=default` 同 `?board=deskrpg` 係空板；`/boards` 嘅 `current` 係 `mt4`；archived 唔出現；done 欄在；`columnCollapsed("done", false)` 係收起，收起欄頭有 `▸` 同張數。`boardOptionLabel("mt4", "mt4")` 係 `mt4（目前）`。`.kanban-board-pick` 有 `appearance: none`。`store_kanban_board` 未呼叫、或者 slug 係空，config.json 位元組不變；揀咗 `mt4` 先多 `kanban_board`。`get_kanban_board` 唔寫呢個鍵。
- 狀態：❓ / ❓。

**R-KB-07** 拖卡改狀態打 Hermes Dashboard（9119）嘅看板 plugin：`PATCH /api/plugins/kanban/tasks/{id}`，帶 `?board=<畫面上嗰塊板>`（未揀過、伺服器回 `board: null` 就唔帶，跟 current board），body `{"status": …}`。拖去 done 要加 `result` 同 `summary`「Moved to done from overlay」，因為 0.22.5 冇證據會 400「completion blocked: … has no result or summary evidence」（舊 gateway proxy 用同一句）。`running` 由伺服器拒（400）。經 `HermesClient::patch_kanban_task`，用同對話一樣嘅 Dashboard 登入（401 續期一次），唔用每個 bot 嘅 API 金鑰，唔再打 8642 嘅 `/v1/overlay/kanban/tasks/{id}`。伺服器拒絕（400／404／409）就將張卡放返原位，顯示伺服器嘅 `detail`（例如「看板拒絕呢次移動：status transition to 'review' not valid from current state」）。看板讀取（board、boards、卡片）同登入（PKCE、密碼、refresh）亦都喺 `HermesClient`（`client/kanban.rs`），路徑喺 `client/endpoints.rs`（R-AR-01／02）。
- 來源：todo 37（Devon 2026-11-02 准通宵做）。盒（0.22.5 `serve --isolated`，19119，basic 登入）：`PATCH` ready→blocked→ready→todo→triage 200；done 冇 result 400、有 result 200；`running` 400；壞 board 404；冇呢張卡 404；todo→review 409。見 kanban-9119/RESULTS.md。
- 驗收（單元）：`a_card_move_patches_the_dashboard_plugin_on_the_board_shown`（`PATCH /api/plugins/kanban/tasks/t_1?board=mt4`、Bearer、done 帶 result；409 嘅 detail 原文顯示；冇 `/v1/overlay`）；`the_client_reads_the_board_and_keeps_a_refreshed_login`；`patch_body_sends_done_evidence_and_an_integer_priority`。CI：`kanban-on-dashboard`（假 dashboard log 有 `GET /api/plugins/kanban/board`，8642 冇 `/v1/overlay/kanban`）。盒：overlay 拖卡之後 `GET /api/plugins/kanban/tasks/{id}` 見到新狀態。
- 狀態：見 kanban-9119/RESULTS.md；Win 未驗。

**R-KB-08** 八欄（R-KB-05）喺預設 960px 看板面板入面全部睇得到，唔使橫捲：欄最窄 `--kanban-col-min` 112px（8 × 112 = 896px ≤ 面板 padding 入面嘅 928px），闊啲就平均分（`1fr`）。欄頭 24px 顯示字，最長嘅 SCHEDULED 都唔出欄；名太長用省略號，唔好出界。卡片 margin 6px、padding 8px，負責人同優先次序放唔落一行就摺行，唔好凸出卡邊。面板窄過 928px（細螢幕）先喺看板入面橫捲，`overflow: auto` 保留。 看板向下捲時欄頭（`.kanban-col-head`）`position: sticky; top: 0`，用近實色底（`rgb(247 248 248 / .96)`），卡喺下面滑過唔透出嚟；鈴清單（z-index 6）仍然喺欄頭上面（Devon t228u，淨 CSS）。
- 來源：Devon 手提 637a7a1 看樣（2026-11-03，1920×1080）：REVIEW 切咗一半、DONE 睇唔到，要拉底部橫捲軸先見到。原因：140px 最窄值係六欄時代（2026-10-15）定，R-KB-05 加咗 scheduled 同 review 之後 8 × 140 = 1120px，大過 928px。
- 驗收（單元）：`styles.test.js`「all eight kanban columns fit the 960px panel」：8 × `--kanban-col-min` ≤ 960 − 2 × 16；`.kanban` 仲有 `overflow: auto`；冇 `minmax(140px`。盒（1920×1080）：`scrollWidth == clientWidth`（928），八個欄頭全部喺面板入面。
- 狀態：✅ 盒 / ❓ Win。

**R-KB-09** 看板通知鈴（Devon 2026-11-03，YouTube 式）。之前每次輪詢只得一句 `kanbanChangeLine`，膠囊會蓋走上一句，未讀只係一個 `state.kanban.unread` 布林值，所以事件會被蓋或者唔見。而家：
1. 每次真正有變就記事件：每張新增卡一條、每張改咗狀態嘅卡一條（時間、卡 id、標題、由邊個狀態去邊個狀態）；冇新增或移動但板有變，就一條「看板有更新」。只放記憶體，最多 50 條，最新排頭，**唔寫 config.json**。第一次快照、登入／未有看板狀態、轉去另一塊板都唔記。
2. 看板光球用細數字章（`.kanban-count`，1–9，之後「9+」）取代淨係一粒點。數字章 `position: absolute`、`pointer-events: none`，命中區仍然係 `.morph-orb` 嘅 44px 光碟（R-CT），唔會因為數字章變大。
3. 看板面板標題列「關閉」左邊有一粒 24px 鈴圖示掣（`#btn-kanban-bell`），tooltip／`aria-label`「看板通知」（有未讀時「看板通知（N 個未讀）」，掣角有同款細數字）。撳開一張清單（相對時間「啱啱」（**已取代**，見 R-KB-15：「1 分鐘內」）／「N 分鐘前」，一個鐘以上用 HH:MM；標題；狀態變化「todo → ready」／「新增 → triage」，**已取代**，見 R-KB-10：而家寫「TODO → READY」／「NEW → TRIAGE」）。打開清單即刻全部當已讀，清走光球同鈴嘅數字；未喺清單見過嘅條目今次仍然用粗體。撳一條就開嗰張卡嘅詳情（同撳卡一樣）；「看板有更新」冇卡，唔撳得。冇事件顯示「未有看板通知」。再撳鈴、Esc（最先收）或者關看板都會收起清單。
4. 5 秒膠囊（R-KB-02）照舊，用返同一句 `kanbanChangeLine`。
5. 未讀一定清（Devon t228u）：打開看板面板（撳光球、Ctrl+撳、撳緊膠囊、面板已開或者開緊時再撳＝raise）或者打開鈴清單，都即刻清走未讀旗、全部事件數字、光球嘅點／數字章同 `.orb-ping` 圈（`clearKanbanUnread`，直接改光球 class，唔等 `renderBots`）。面板開住、開緊（`data-opening="panel"`／`data-intent="open"`）或者鈴清單開住時到嘅變化（`kanbanSeen`）唔會設未讀、唔 ping，事件一入就當已讀；`backgroundBlocked` 時押後嘅 commit 記住到嗰陣係咪睇緊（`kanbanPendingSeen`），關咗面板先 flush 都唔會再亮點。收緊（`is-collapsing`）就當已經唔睇。`.orb-ping` 播完（`animationend`）自己移走。
   - 根因：(a) `openKanban` 只係將 `state.kanban.unread` 設 false，光球嘅 `has-unread` class 要等 `renderBots` 重畫，而 `renderBots` 喺開面板動畫期間（`reason=morph`）同 `backgroundBlocked` 時一定押後，所以點最少留多 0.3–1 秒；盒上 18 次 Ctrl+撳開有 1 次押後嘅重畫一直冇落地，面板開住 8 秒點都仲喺度。(b) `toggleKanban` 嘅 raise 分支（面板已開／開緊）完全唔清未讀。(c) 鈴版本開面板唔清數字（上面第 2 點舊字）。(d) 押後嘅 commit 只睇 flush 嗰刻 `kanbanOpen`，開咗面板時到、關咗先 flush 嘅變化會當未讀。(e) `pingOrb` 加嘅 `.orb-ping` 冇人移走。
- 來源：Devon t227u、t228u（2026-11-03）。
- 驗收（單元）：`kanban-bell.test.js`（每卡一條、generic 一條、首快照／登入／未有看板／轉板唔記、50 上限最新排頭、已讀、9+、時間格式、唔寫 config、鈴掣 24px 有 tooltip、數字章唔影響命中、Esc 先收清單；`kanbanSeen` 真值表、`clearKanbanUnread` 即刻清 class／數字／ping、open／raise／鈴三條路都經 `clearKanbanUnread`、面板關住有變先亮、開住／開緊唔亮、押後 commit 記住 seen、ping 自己移走、欄頭 sticky）。盒：真 Hermes 0.22.5 看板加卡同拖卡之後，光球數字、鈴清單、撳一條開詳情、清單打開後數字清走、空清單。
- 狀態：❓ / ✅(盒，next-637a7a1)。

**R-KB-10** 鈴清單樣式（美術監督 72cba45 審查第 3 點，2026-11-03）。補充 R-KB-09 第 3 點：
1. 清單頂有 32px 標題行（`.kanban-bell-head`）：左「看板通知」（Barlow Condensed 12px `#0000f2`），右「全部已讀」文字掣（12px `#0000f2`，冇框；冇未讀時 disabled，`#616191`）。撳「全部已讀」全部當已讀、清單唔收、清走數字（經 `clearKanbanUnread`）。
2. 未讀行左邊 2px `#0000f2` 色條，卡名 600；已讀行冇色條（透明 2px 邊，唔會跳位），卡名 400 `#616191`。「未讀」＝今次打開清單之前未喺清單見過（`bellFresh`）；清單開住時新到嘅都當未讀；收清單之後全部當見過。72cba45 全部粗體係因為嗰次每一條都未見過，又冇已讀樣式對比。
3. 清單喺鈴下面 6px（main.js 按鈴嘅位置設 `top`／`right`），最高 360px（原本 420px，所以命中區唔會大過以前，R-CT）。標題行唔捲；下面 `.kanban-bell-rows` 自己捲，底 padding 12px，下面仲有嘢先加 16px 底部漸隱遮罩（`has-more`）（**已取代**，見 R-KB-14：而家 48px，兩層遮罩）。
4. 狀態變化用欄頭嘅寫法：「NEW → TRIAGE」、「TODO → READY」（大楷英文，同欄頭一樣），唔再「新增 → triage」咁中英混。卡名同狀態行係 Hermes 資料，唔譯（`NO_TRANSLATE`）。
5. 英文：「全部已讀」Mark all read、「啱啱」Just now（**已取代**，見 R-KB-15：「1 分鐘內」Under 1 min）、「N 分鐘前」N min ago、「看板通知（N 個未讀）」Kanban notifications (N unread)、「卡片」Card。帶數字嘅句用 `EN_PATTERNS`：成句由頭到尾對中先換（regex 兩頭錨定），仍然係 R-LK-02 嘅「成句先換」。
- 來源：美術監督 72cba45 審查（2026-11-03）。
- 驗收（單元）：`kanban-bell.test.js`「R-KB-10 …」三項（欄名、今次未讀、全部已讀；DOM 標題行同已讀／未讀行；CSS 32px、12px、色條、字重、360px、12px 底、6px；漸隱改喺 R-KB-14 測）；`look.test.js`「R-KB-10 bell strings …」。盒：清單有未讀同已讀混合、捲動時底部漸隱、全部已讀之後全部變 400，截圖（繁、EN）。
- 狀態：❓ / ✅(盒，ad-72cba45)。

**R-KB-11** 卡片上嘅細格（美術監督 72cba45 審查第 4 點，2026-11-03）。嗰格係 Hermes 卡嘅優先度（`priority`，Hermes 0.22.5 `kanban_db` 係 `INTEGER DEFAULT 0`，數字愈大 dispatcher 愈早攞；Hermes dashboard 自己都係大過 0 先顯示 `P{n}`）。0 或者空就唔顯示。有數就顯示 12px 線條圖示（旗）加數字，tooltip／`aria-label`「優先度 N：數字愈大，Hermes 愈早派」（EN：Priority N. Higher numbers are picked up first.）。舊式文字優先度（low／high）照顯示文字。詳情頁嘅「負責人 · 狀態 · 優先度」行都唔再顯示 0。卡片唔自動翻譯（`NO_TRANSLATE`），所以 tooltip 喺 main.js 按而家語言翻譯，轉語言時重畫一次板（拖緊或者開住詳情就唔重畫）。唔係留言數：`comment_count` 冇顯示喺卡上。
- 根因：Hermes 回傳 `"priority": 0`（數字），Rust `json_string` 將數字變成字串 `"0"`，`kanbanCard` 見到非空字串就出格，所以每張卡都有個「0」。呢格原本係為咗 `low`／`high` 呢類文字優先度設計（測試同示範資料都係文字）。
- 驗收（單元）：`kanban-bell.test.js`「R-KB-11 …」（0／空唔出、2 有圖示、數字、tooltip、EN tooltip、詳情唔出 0）。盒：有優先度同冇優先度嘅卡截圖。
- 狀態：❓ / ✅(盒，ad-72cba45)。

**R-KB-12** 看板光球數字章（美術監督 72cba45 審查第 5 點，2026-11-03）。補充 R-KB-09 第 2 點：大細同位置唔改（藍底白字 16px）。加 1.5px `#fff` 外圈（`box-shadow: 0 0 0 1.5px #fff`，唔係 border，所以個盒唔變大），喺淺色牆紙同光暈上都分得開。1–9 係 16px 圓；「9+」用 pill（`.is-wide`，最闊 22px，圓角 8px）。仍然 `position: absolute`、`pointer-events: none`，命中區仍然係 44px 光碟（R-CT），唔量數字章。
- 驗收（單元）：`kanban-bell.test.js`「R-KB-12 …」。盒：淺色牆紙上 3 同 9+ 嘅截圖；量度命中矩形同改之前一樣。
- 狀態：❓ / ✅(盒，ad-72cba45)。

**R-KB-13** 卡詳情（美術監督 72cba45 審查第 7 點，次要）。標題左邊有同板上張卡一樣嘅 2px 色條（`--owner`，負責人顏色；冇對應 bot 就 `#616191`）。「返回」掣同標題之間 12px（掣 `display: block`，唔受行高影響）。
- 驗收（單元）：`kanban-bell.test.js`「R-KB-13 …」。盒：量度「返回」底同標題頂相距 12px，截圖。
- 狀態：❓ / ✅(盒，ad-72cba45)。

**R-KB-14** 鈴清單底部漸隱（美術監督 72cba45 第二輪審查第 1 點，2026-11-03，擋合併）。補充 R-KB-10 第 3 點：`.kanban-bell-rows` 下面仲有行先有 `has-more`，底部 48px（大約一行）由實漸變透明；捲到底（`scrollTop + clientHeight ≥ scrollHeight − 1`）即刻拎走 `has-more`，最尾一行唔會淡。遮罩係兩層：漸隱層蓋住除咗右邊 12px 嘅位，右邊 12px（捲軸 6px 加 4px padding）用實色層保持唔淡，所以捲軸唔會一齊淡走。`-webkit-mask-*` 同冇前綴嘅 `mask-*` 兩套都寫（WebKitGTK 同 WebView2／Chromium）。清單捲軸同設定一樣 6px（`::-webkit-scrollbar`、`scrollbar-width: thin`）。
- 根因：唔係少咗前綴。72cba45／ad-fixes 已經兩套都有，盒上計算樣式兩個都係 `linear-gradient(rgb(0,0,0) calc(100% - 16px), rgba(0,0,0,0))`，WebKitGTK 都有畫（盒上逐點比較：底 16px 有遮同冇遮相差最多 220 灰階；換成 0→100% 嘅遮罩成張清單明顯淡落）。問題係 16px 太短：一行 47px，字只得大約 7–9px 高，16px 漸隱區通常落喺兩行中間嘅空白，最多切到下一行字頂，所以睇落似硬切。之前「捲動中」截圖同「混合」一模一樣，係因為嗰次得 5 行，全部擺得落 360px（`has-more` 係 false），`scrollTop = 40` 冇效果，捲唔郁。
- 驗收（單元）：`kanban-bell.test.js`「R-KB-14 …」。盒：50 行，頂（有漸隱）、中間（有漸隱、scrollTop 喺中間）、到底（冇漸隱）三張截圖，逐點量底部 48px。
- 狀態：❓ / ✅(盒，ad-72cba45 r2)。

**R-KB-15** 鈴清單時間欄（美術監督 72cba45 第二輪審查第 3 點，2026-11-03）。時間欄（`time.kanban-bell-time`）只會顯示時間，而且一定有數字：一分鐘內「1 分鐘內」（EN：Under 1 min，取代 R-KB-09／R-KB-10 嘅「啱啱」／Just now）、一個鐘內「N 分鐘前」、再耐就 HH:MM（本地）；冇可用時間戳就留空，唔會放卡名、bot、負責人或者其他字。`kanbanEventTime` 只收數字（或者全數字字串）時間戳。時間欄用正文字體（`--font-body`，有 Noto Sans HK）12px、數字等寬（`tabular-nums`），唔再用 mono。
- 根因：唔係 mock bot 名，亦唔係時間字串壞咗。DOM 入面係「啱啱」（U+5571 U+5571，`kanbanEventTime` 一分鐘內嘅字）。時間欄用 `--font-mono`（IBM Plex Mono），冇中文字，所以退去 CJK 後備字 11px；「啱」（口＋山＋石）筆畫密，縮到 11px 睇落似「啫」。盒上試過改用正文字體 12px，仍然似「啫」，所以改字：一分鐘內用「1 分鐘內」，時間欄永遠有數字。
- 驗收（單元）：`kanban-bell.test.js`「R-KB-15 …」（輸出只會中 `KANBAN_EVENT_TIME_RE`；非時間戳留空；main.js 時間欄只由 `kanbanEventTime` 填；CSS 正文字體）。盒：放大截圖。
- 狀態：❓ / ✅(盒，ad-72cba45 r2)。

---

## 7. Session（R-SS）

> 2026-10-21 Devon 裁決（C-01）：本節取代 repo `SPEC.md` §5.2、§5.5、§5.7，同埋同本節撞嘅 §5.4、§5.6。
> 2026-10-21 曾經寫「啟動唔跟已儲存 session id，一律開標題 Bot Chat」。2026-10-22 手提一度改成「config 或者 explicit 已經有嘅 session 要保留」。**已取代**（Devon 2026-10-22，SESSIONS-desktop）：主面板預設等於 Hermes Desktop 喺嗰個 profile 開嘅 Bot Chat。只有人手 explicit 先可以蓋過。見下面 R-SS-01／02／04。

**R-SS-01** 每個 bot 嘅**主光球面板**預設開 Hermes Desktop 喺嗰個 profile 開嘅 Bot Chat。Desktop 嘅 Bot Chat 係標題剛好係 `Bot Chat` 嗰一條（通常 `hidden=1`；title 唯一索引保證只有一條）。Gateway 嘅精確標題查已經返回最新嘅延續 child；客戶端唔沿 `parent_session_id` 行，因為一般 session 清單預設唔包含 children。`source`（`tui`／`api_server`／`desktop`）同訊息數都唔計。空嘅 Bot Chat 都有效。清單要搵到隱藏嘅 Bot Chat：用精確標題查，包含 hidden 同 archived。

次序：
1. Devon 人手揀過、而且 explicit 旗仲喺、嗰條 id 仍然喺清單（例如 mt-orch `20261015_011713_2242f9`）就用嗰條。
2. 否則用 Desktop 嘅 Bot Chat，就算 config.json 記住另一條而且唔係 explicit。例如 ff-daily config 係 `20261013_180130_88f994`，都要開 `api_1792573589_0c14ed12`。
3. 永遠唔自動轉去最新 session，亦唔新建 session。冇 Bot Chat 時，先至可以留喺一條仍然存在、而且唔係「標題已清、archived、hidden」嘅舊列。
4. 啟動、打開或關閉面板、同 gateway 重連之後，config.json 位元組保持不變。喺記憶解析，唔好把過時嘅 sessionId 寫返檔。explicit 旗唔可以自動清走。anchor 唔跟最新訊息時間改寫。只有設定畫面改動，或者人手揀 session，先可以寫檔。

`POST /api/sessions/{id}/chat` 寫入唔係 `api_server`／`bot_room` 嘅 session 會 `permission_denied`。邊條開邊條仍然跟上面次序，`source` 唔影響揀邊條。只讀提示同發送失敗嘅說法見 R-SS-08。「只有 `tui` 時輸入同傳送停用」**已取代**（R-SS-08）。啟動同打開都**唔新建** session。「永遠唔開 0 訊息 `api_` 重複」**已取代**：mt-coder、mt-tester、mt-reviewer 嘅 `api_1792573589_*` 而家就係 Desktop 嘅 Bot Chat。

- 來源：Devon（2026-10-22，SESSIONS-desktop）。Desktop：`CANONICAL_CHAT_TITLE`、`hidden=1`、`idx_sessions_title_unique`。標題查已經係最新 child。清單係 `GET /api/sessions?limit=200&title=Bot%20Chat&include_hidden=true&include_archived=true`，再同一般清單合併；兩條請求都不加 `include_children`。
- 驗收（兩邊）：forex-forest 開 `20261001_013827_25b1eb`（tui，可以傳：經 Hermes 0.22.5 嘅 Bot Chat 入口；只有清單得一條 `Bot Chat` 先算）。ff-daily 開 `api_1792573589_0c14ed12`（config 係 `20261013_180130_88f994`，唔係 explicit，唔寫返檔）。mt-orch 開 explicit `20261015_011713_2242f9`，旗保留。mt-coder 開 `api_1792573589_f1c99a3b`。mt-tester 開 `api_1792573589_257658b2`。mt-reviewer 開 `api_1792573589_b1b8ccc5`。單元測試覆蓋：過時 archived config id、非 explicit 而且唔等於 Bot Chat 嘅 config id、explicit 贏、壓縮譜系、空 Bot Chat。gateway 返嚟之後 config 位元組同重連之前一樣。輸入同傳送停用見 R-SS-08。
- 狀態：❓ / ❌(Win，11a150e：0 次建立，但開錯 session 同改寫 config）。單元測試已鎖呢條 Desktop 規則；手提未再驗。

**R-SS-02** 自動路徑**唔改** config.json：啟動、打開或關閉面板、cron 更新 `last_active`、有新 session、gateway 重連，位元組都保持不變，包括 session id、explicit 旗、anchor。畫面喺記憶跟 R-SS-01 解析，所以一條非 explicit 嘅舊 id 可以顯示 Desktop 嘅 Bot Chat，但唔寫返檔。explicit 唔會被清走。手動 picker（R-SS-04）先可以改 id 同寫上 explicit；anchor 數字唔跟最新訊息時間改寫。「只有 config 未有 id 先寫入一次」**已取代**（v92 打開面板改寫 anchor）。
- 來源：Devon（2026-10-22）。11a150e 喺 gateway 返嚟時改咗 ff-daily、mt-coder、mt-tester、mt-orch 嘅 session id，清走 mt-orch 嘅 explicit，又改咗 anchor。
- 驗收（**Windows 必做**＋盒）：Devon 手提上，ff-daily、mt-orch、forex-forest 啟動後、等 60s、逐個開關面板、gateway 重連、再重啟一次，session id、explicit、anchor 同開波之前一樣。盒：單元測試 `stored_pin_after_resolve` 喺已有 id 時返回唔寫。
- 狀態：❓ / ❌(Win，11a150e 改寫 config)。盒未再驗。

**R-SS-03** 啟動時同打開面板時**唔可以新建任何 session**（零次 `POST /api/sessions`）。
- 來源：Devon（2026-10-21）；6904645 段。
- 驗收（兩邊）：開 debug log 或者喺 gateway 記錄請求，啟動＋打開全部面板，`POST /api/sessions` = 0 次；前後 `GET /api/sessions` 數目一樣。
- 狀態：❓ / ✅(盒)；Win ❓。11a150e 手提亦係 0 次建立。

**R-SS-04** 面板內嘅 session picker 保留，可以手動揀任何 session（Bot Chat 釘頂）；轉 session 即刻重畫（≤1 幀；要等 fetch 時 ≤333ms）。手動揀先寫 explicit。下一次打開主光球面板停喺呢個 explicit session。冇 explicit 就開 Desktop 嘅 Bot Chat（R-SS-01）。
- 來源：Devon；SPEC §5.3；2026-10-22 手提（mt-orch 的 explicit `20261015_011713_2242f9` 要留低）。驗收（兩邊）：揀另一條 → 即刻顯示，config 寫上 explicit；關咗再開 → 同一條，旗仲喺。
- 狀態：❓ / ⚠️(盒：重畫 67ms／333ms ✅；「再開留喺 explicit」未驗)。

**R-SS-05** 面板開住 Bot Chat 時，新訊息（包括 cron 輸出）即時加入對話；光球收埋時出預覽膠囊（24 小時 `HH:MM`，約 5s）。收埋嘅子光球同一條，只見膠囊形（R-SO-12）。
- 來源：SPEC §5.8、§7。狀態：❓ / ❓。

**R-SS-06** 就算 Hermes Desktop 冇開，都要收到 Hermes 主動發出嘅訊息。**（未解決）**
- 來源：Devon。驗收（Windows）：閂 Hermes Desktop，觸發一個會主動發訊息嘅 cron，overlay 喺 ≤10s 內出膠囊。狀態：❓ / ❓。

**R-SS-07** Bot Chat 以外嘅 session，每條用一粒 sub-orb 代表；主光球唔會用嚟顯示呢啲 session。細則見 R-SO-06 至 R-SO-09。Kanban 同 cron 自動建立嘅列唔自動出子光球（R-SO-06）。啟動、打開主光球、重連都唔會因為子光球而改主光球嘅 Bot Chat 綁定，亦唔會 `POST /api/sessions`。
- 來源：Devon（2026-10-21；2026-10-29 收窄做任務 session、釘選同已讀收起）。狀態：❓ / ❓（單元測試）。

**R-SS-08** 主面板開住嘅 session，如果 metadata `source` 唔係 `api_server` 或者 `bot_room`（包括 `oneshot`、`cli`、`tui`、`desktop`、空 source），輸入停用，並顯示「呢個 session 係喺 CLI／Desktop 開嘅，只可以睇，唔可以喺呢度傳嘢。撳下面就可以喺呢個 Bot 嘅 API 對話繼續。」同掣「喺 API 對話繼續」。兩句中間係「。」。`api_server` 同 `bot_room` 可以傳。如果發送仍然收到 `permission_denied`（例如 `RuntimeStoreError('permission_denied')` 或者 `permission denied`），同一句同同一掣出現，狀態係「只可以睇」，唔出錯誤橫額、失敗氣泡或者原始錯誤，唔重試。呢個拒絕要記喺該 session id，今次開 app 期間歷史重載唔可以清走，拒絕嗰句要繼續睇到；`source` 推斷出嚟嘅只讀仍然有效。撳掣先至做：呢個 profile 已有另一條 `api_server` 或 `bot_room`（唔計而家呢條；未封存嘅 Bot Chat 優先）就轉去嗰條；冇先至 `POST /api/sessions`，`source` 係 `api_server`，標題 `Overlay`。啟動、打開、同發送都唔好自己建立。Bot Chat 揀邊條（R-SS-01）、config.json 位元組（R-SS-02）、啟動同打開唔 `POST /api/sessions`（R-SS-03）都保持不變。Session 選單要分得開同一標題嘅列：已封存加「（已封存）」；唔可以傳嘅 source 加「（Desktop／只可以睇）」呢類短後綴；標題已經以 `(CLI)` 呢類字尾結束就只加「（只可以睇）」，唔好再寫一次來源；可以傳嘅 `api_server`／`bot_room` 唔加。後端要把 `source` 同 `archived` 傳去前端（SS-08-c）。撳繼續掣要跳過每一條已經拒絕過嘅 session；可寫嘅都拒絕過先至建立 `Overlay`（SS-08-d）。被拒絕嘅打字標「未送出」，歷史重載都留低（SS-08-e）。 例外（2026-10-30，Devon OK）：主光球嘅 Desktop Bot Chat，即係清單入面唯一一條叫 `Bot Chat` 嘅列，source 係 `local`／`cli`／`tui`／`gui`／`desktop`／`oneshot`／`tool`／`acp` 都可以傳，因為 Hermes 0.22.5 嘅 Bot Chat 入口收呢種。伺服器答 `bot_chat_unbound` 就顯示「呢個 Bot Chat 未喺新版 Hermes 開過，伺服器未肯收。喺 Hermes Desktop 開一次呢個 Bot 嘅 Bot Chat，之後就可以喺度傳。」，答 `bot_chat_not_local` 就顯示「伺服器話呢個 Bot Chat 唔係本機對話，唔肯收。要喺擁有佢嘅 Hermes Desktop 開一次。」；打咗嘅字標「未送出」，唔鎖做只可以睇，唔自動重試。Bot Chat 入口只會一次過畀成段回覆：顯示「思考中…」，之後成段出；冇即時字就讀一次對話紀錄，唔可以停喺空白。`api_server` 嘅 Bot Chat 照舊可以傳；伺服器會改名嗰個問題由 Hermes 管家喺伺服器修，overlay 唔加攔截。其他 session 照上面規則。

**SS-08-b** `permission_denied` 嘅只讀鎖跟 session id 留喺今次 app 運行，歷史重載唔好用 `source` 推斷嘅 `read_only` 清走。拒絕句同「只可以睇」保持可見。

**SS-08-c** Session 選單要收到每條 session 嘅 `source` 同 `archived`。後端 `SessionChoice` 要帶呢兩個欄位，前端先至出到「（Desktop／只可以睇）」「（已封存）」呢類後綴，繼續掣先至分到可寫 source。

**SS-08-d** 撳「喺 API 對話繼續」要跳過今次 app 運行入面每一條已經 `permission_denied` 嘅 session id。可寫嘅都拒絕過，先至建立一條標題 `Overlay`、`source` 係 `api_server` 嘅 session。建立只限呢一下，啟動、打開、發送都唔建立。

**SS-08-e** 被拒絕嘅打字留喺對話，標「未送出」，方便抄去 API 對話。發送 HTTP 錯誤同 stream `run.failed` 兩種 `permission_denied` 都要標。標記要喺拒絕嗰下同重新打開面板都睇到，唔好等到轉 session。歷史重載唔好清走呢句。gateway 已經有同一句 user 字就唔再加多一次；嗰句未有標記就要補上，唔好再加一個氣泡。發送 HTTP 500 或者 run 已經冇咗，打字同樣標「未送出」，錯誤留喺句下面，歷史重載都唔好清走。標記要喺發送失敗嗰一下畫出，唔好等轉 session。返到呢個 session，橫額留低錯誤字；橫額冇字就收起。其他 Bot 嘅歷史重載唔好清走而家開住呢個橫額。錯誤橫額跟最前嘅面板：另一個面板仍然開住時，撳返失敗嗰個光球或者面板入面，橫額要返嚟。冇焦點時只跟最前一個面板，唔好當每一個開住嘅面板都係焦點。揸住 Ctrl 撳已經開住嘅面板光球，都要把嗰塊面板提到最前，橫額跟住佢。已開面板要把標題光球發成 `bot:` 命中，Ctrl 揸住時輸入區留低嗰粒；面板本身同關閉掣仍然穿透，透明度同平時一樣。發送未返之前如果對話被重繪，打咗嗰句要留低，失敗先至標未送出。

**SS-08-a** 只讀 session 開住時，鍵盤轉發唔好寫入已停用嘅輸入：`insertComposerKey` 見到 `field.disabled` 就返回。停用輸入要睇得出係停用（Nous `#616191` 嘅暗底同 placeholder），唔好保持白底。停用嘅「傳送」同樣要睇得出係停用（`#616191` 暗底，唔好只係半透明藍掣）。字用 `#3a3a68`，對住暗底至少 4.5:1，而且仍然唔係實色藍掣。只讀／錯誤橫額留喺開住嘅面板入面，而且喺分頁同 session 列下面，唔好蓋住佢哋，亦唔好疊出預設面板右緣。金鑰同 gateway 橫額仍然用 `keyBannerSlot`。
- 來源：Devon 手提真用（Hermes gateway 0.22.5，CLI oneshot `source=oneshot`）。盒測 a76c65d、6a0973e 之後。
- 驗收（盒）：`oneshot`／`desktop`／`tui`／`cli`／空 source 係只讀而且 id 不變；`api_server`／`bot_room` 可寫；explicit desktop `20261015_011713_2242f9` 仍然開嗰條而且只讀；`failure_detail`／`explain` 見到 `RuntimeStoreError('permission_denied')` 只剩嗰句，而且唔出橫額；未撳掣唔建立 session；已有另一條 API Bot Chat 就轉去，冇先至建立標題 `Overlay`；`send_chat` 喺 `status: 404` 之前唔呼叫 `ensure_bot_chat`、`create_session`、`persist_pin`。呢條唔寫 config.json。SS-08-a：停用輸入撳字唔會入去；錯誤橫額嘅左右緣都喺面板入面。
- 狀態：❓ / ✅(盒，單元測試)；Win 未再驗。

**R-SS-09** 人手揀咗一條伺服器已經結束嘅對話（`ended_at` 或者 `end_reason`，例如 `tui_shutdown`）之後，傳送唔好當個 bot 仲忙，亦唔好把狀態寫成「連線錯誤」。Hermes 0.22.5 對呢種 id：`POST /v1/runs` 可以先 202，然後喺 `gateway/session.py` 把過期 route 拆走、開一條冇 parent 嘅新 session（標題可以係 `Continue previous conversation`），回覆因此唔喺原本嗰塊面板；下一句 409 body 係 `{"error":{"code":"admission_conflict"}}`（`gateway/session_api.py` 活 route 唔喺呢條譜系）。Overlay 要： 例外（2026-10-30）：主光球嘅 Desktop Bot Chat（清單唯一一條 `Bot Chat`）有 `ended_at`／`end_reason`（例如 Desktop 閂咗嘅 `tui_shutdown`）唔當已結束，照樣可以傳；Hermes 下一句會自己再開返佢。

1. 送出 HTTP 409 要讀 `error.code`。只有忙碌或者租約衝突（`session_active_turn`、`queue_full`、`admission_started`、`busy`，或者 code 含 `lease`）先顯示「個 bot 仲忙，呢句未送出。」。`admission_conflict` 顯示「呢個對話已經喺伺服器關閉（admission_conflict），回覆唔會出現喺呢度。」，狀態係「對話已關閉」，並有掣「轉去 Bot Chat」。其他 409 顯示「伺服器拒絕咗呢句（code）。」，唔好把原始 JSON 倒入橫額。批准 409（「呢個批准已經過時」）、澄清 409、停止 409（`run_not_active`）、steer 409（`run_not_accepting_steer`／`steer_not_accepted`）保持原句。`permission_denied` 仍然係 R-SS-08 嗰句。
2. 一輪完成之後，如果伺服器報嘅 `session_id`（202 body、事件或者 `GET /v1/runs/{id}`）唔等於送出嗰條，或者送出期間 session 清單剛好多咗一條未結束嘅新 id，就跟過去：面板改顯示嗰條，並且只用手動 explicit 嗰條寫法（`persist_pin`，只動呢個 profile 嘅 session id／explicit／原有 anchor）記住。跟唔到就出通知同「轉去 Bot Chat」，回覆唔可以靜靜消失。選單要即時列出跟去嗰條，唔使閂面板再開。
3. Session 選單把 `ended_at` 或 `end_reason` 有值嘅列標「（已結束）」。揀中之後、以及撳傳送之前，都要講明呢個對話已經喺伺服器關閉，而且唔好把字送入去。例外（2026-11-02）：`end_reason` 係 Hermes 會自己再開返嘅意外結束（`_RECOVERABLE_END_REASONS`，`hermes_state_common.py:190`：`agent_close`、`ws_orphan_reap`、`superseded_by_resume`、`startup_orphan_reap`，例如另一部機嘅 Desktop／TUI 視窗斷線後 20 秒被收走）唔當已結束：冇「（已結束）」、冇關閉橫額、照樣可以傳；Hermes 下一句會喺同一個 id 再開返（`gateway/session.py`、`hermes_state_gateway.py`）。`tui_shutdown`、`cli_close`、`cron_complete` 同其他原因，或者只有 `ended_at` 冇原因，仍然當已結束。Rust（`hermes.rs` `session_closed`）同前端（`sessions.js` `sessionEnded`）用同一張表。掣轉去另一條未結束、可以傳嘅對話：先揀呢個 profile 嘅主 Bot Chat（R-SS-09 例外同 R-SS-08 嘅本機 Bot Chat 例外都算，即係 `tui` 而且 `tui_shutdown` 嘅 Bot Chat 都揀得），冇先至揀其他標題 `Bot Chat` 嘅可傳列，再冇先至揀最近活躍嘅可傳列。主 Bot Chat 喺選單唔加「（隱藏）」「（已結束）」或者「（隱藏／已結束）」（Desktop 嘅 hidden 旗對 Devon 冇意思，而且佢照樣可以傳）；已封存仍然標「（已封存）」。啟動仍然跟 R-SS-01：explicit 而且清單仲有呢條就開佢，唔好因為已結束就清走。
4. 跟去嘅新 session 如果標題係空或者係 gateway 預設 `Continue previous conversation`，跟 renew skill（`freezemusic/hermes-renew-skill`，`skills/renew/scripts/rollover.py`）改名：舊列先 `PATCH /api/sessions/{old}` 把標題改成 `<舊標題>_YYYYMMDDHHMM`（切換當下、本機時鐘，同 renew 預設 `_%Y%m%d%H%M`；個名已經有人用，或者 400 `invalid_title`，就再加秒，只多試一次），然後新列 `PATCH` 成舊標題原字（例如 `MT5 wrapper`），再 `PATCH {"archived": true}` 封存舊列。唔好在標題或選單加「（已閉）」。改名失敗就唔好封存、亦唔好改新列，並把舊標題還原；選單仍然用舊名標新列。`Bot Chat` 只改顯示，唔好 PATCH。新列已經有自己嘅名就留低。config.json 仍然只動 session id／explicit／原有 anchor。
5. Session 選單每次打開（`mousedown`、`focus`，以及已有的 `pointerdown`／方向鍵）都用當時的清單重建選項。選單開住時清單變咗（包括 `visualQuiet` 期間），就地改每一項的標籤，選中的 session 跟 id。focused 的 `<select>` 同 `visualQuiet` 都要寫到選項。

config.json 唔好為呢件事重寫其他 key（看板、顯示名、工具細節）。唔好因此 `POST /api/sessions`。
- 來源：Devon 手提（2026-10-27，SA-CONN-ERROR）。mt-orch explicit `api_1793024902_e96976d4`（`end_reason=tui_shutdown`）第一句 202 寫入 `20261027_200326_8166f64d`，第二句 409 `admission_conflict`。
- 驗收（盒）：開住嗰條已結束嘅 mt-orch 對話，選單見到「（已結束）」；撳傳送未出網路，橫額係關閉嗰句，狀態係「對話已關閉」，有「轉去 Bot Chat」，輸入區嘅字仲喺度。若果 gateway 仍然把一句寫入另一條 session，面板要跟過去而且睇到回覆，選單唔使重開就見到新條，標題係 `MT5 wrapper`。舊條標題係 `MT5 wrapper_YYYYMMDDHHMM`（撞名就再加秒）而且 archived。Gateway 拒絕改名時，選單仍然顯示 `MT5 wrapper`，標題同選單都冇「（已閉）」。選單開住時改名，舊項標籤變成 `MT5 wrapper_YYYYMMDDHHMM`，新項變成 `MT5 wrapper`，選中的 id 留在原項。config 只改咗呢個 profile 嘅 session id。再對住已結束 id 收到 409 `admission_conflict` 時，唔好出現「個 bot 仲忙，呢句未送出。」或者狀態「連線錯誤」。個 bot 真係忙（`session_active_turn` 或者租約）仍然係忙嗰句。批准、停止、steer 嘅 409 字眼不變。
- 來源（2026-11-02，「什麼已結束? 而且不能釘?」）：mt-orch explicit `api_1793297254_e36fa90f`「MT5 wrapper」被 `ws_orphan_reap` 收走（另一部機嘅 Desktop／TUI 斷線），overlay 標「（已結束）」兼唔俾傳；「轉去新對話」揀咗舊嘅 Bingo/Gemini，唔係 Bot Chat；Bot Chat 顯示「（隱藏／已結束）」。盒 e6（Hermes 0.22.5）：`ws_orphan_reap` 列再 `POST /v1/runs` 202，回覆喺同一個 id，`ended_at`／`end_reason` 清走；`tui_shutdown` 列分叉，下一句 409 `admission_conflict`。
- 驗收（盒，2026-11-02 補）：`ws_orphan_reap` 列選單冇「（已結束）」、揀中冇關閉橫額、可以送出；`tui_shutdown` 列仍然係舊行為，「轉去 Bot Chat」去主 Bot Chat（包括 `tui` 隱藏、`tui_shutdown` 嘅 Bot Chat）；主 Bot Chat 選單標籤係「Bot Chat」。
- 狀態：❓ / ❓（單元測試）；Win 未驗。

---

## 8. Profile、設定同 bot 面板（R-PF）

**R-PF-01** 自動發現 Hermes 有提供嘅 profile；新 profile 預設顯示；唔自動產生 API key。
- 來源：Devon；SPEC §4.1–4.3。驗收（盒）：加一個 profile 後重連，出新光球同「未有 API 金鑰」提示。狀態：❓ / ❓。

**R-PF-02** 設定揀邊啲 profile 顯示成光球；Ctrl+右撳光球 →「隱藏呢個 Bot」；喺設定剔返就再出；隱藏唔刪 key。
- 來源：Devon；SPEC §1.4–1.5、§4.4–4.6。驗收（兩邊）。狀態：❓ / ❓。

**R-PF-03** Hermes 連線設定（gateway、dashboard、名單、API key、修飾鍵、置頂、結束）只喺獨立嘅設定光球；bot 面板只改該 bot 嘅顯示名、詳情、`SOUL.md` 同 per-bot 設定，冇 gateway／key 欄。
- 來源：Devon；SPEC §3.1–3.4。驗收：改 `SOUL.md` 後喺磁碟路徑（`$HERMES_HOME` 或 `~/.hermes`，其他 profile `profiles/<id>/SOUL.md`）見到。狀態：❓ / ❓。

**R-PF-04** Bot 面板主畫面：標題、session picker、可捲動訊息列表、釘底輸入列；列表跟住最新訊息，用戶上捲就停。用戶用滾輪或鍵盤向上捲，就算第一步仍然喺底部 80px 內，都即刻鬆開釘底，唔好拉返落去。新開嘅面板如果已經有長歷史，一打開就釘喺底部。
- 來源：SPEC §3.3。狀態：❓ / ❓。

**R-PF-05** 再次發現唔可以覆蓋用戶改過嘅名、詳情、位址、session。
- 來源：SPEC §4.7。驗收：重新發現前後比較 config，用戶改過嘅欄位唔變。狀態：❓ / ❓。

---

## 9. 訊息、Markdown、斜線指令（R-MD）

**R-MD-01** 助手訊息（包括串流中）渲染 Markdown：標題、粗斜體、清單、code、引用、表格、分隔線；未閉合 code fence 仍然係 code block；用戶自己打嘅字維持純文字。
- 來源：Devon；SPEC §9.1–9.2。驗收（盒）：送一段含晒以上元素嘅回覆，串流中截圖同完成後截圖都啱。狀態：❓ / ❓。

**R-MD-02** 連結用系統瀏覽器開，overlay 唔跳頁；HTML、事件屬性、`javascript:` 連結被清走。
- 來源：Devon；SPEC §9.3–9.4。驗收（Windows）：撳連結 → 預設瀏覽器開，overlay 內容唔變。狀態：❓ / ❓。

**R-MD-03** 打 `/` 彈出 overlay-slash 指令選單；↑↓ 揀，Tab 補全；`/new`、`/title`、`/branch`、`/model`、`/stop` 由 overlay 處理；回覆中都送到 `/stop`。
- 來源：Devon；SPEC §9.5–9.7。狀態：❓ / ❓。

**R-MD-04** code block 黑底白字加「複製」掣；空 code block 冇複製掣。
- 來源：美術監督 v20、PR3c；SPEC §10.4。狀態：❓ / ✅(盒)。

**R-MD-05** 新訊息係由光球變出嚟嘅預覽膠囊（唔係獨立 toast），24 小時 `HH:MM`，5s；平時睇得見但穿透，Ctrl+撳先展開成面板。子光球收埋時一樣，而且唔可以露出面板框（R-SO-12）。
- 來源：SPEC §1.8、§7.1–7.3。狀態：❓ / ❓。

**R-MD-06** 每個 Bot 面板嘅對話，預設只顯示用戶訊息、助手文字、批准卡、澄清卡、錯誤，同計劃預覽。連續工具事件（live 嘅開始、進度、完成、失敗，同歷史 `role: tool`）收成一行，例如 `用咗 6 個工具 · browser_exec ×5, search_files`，加一個小 chevron。進行中只顯示而家嗰個工具名（`執行緊 browser_exec…`），同一個 row 更新，唔好每個開始／完成各出一張卡。展開先列出每次呼叫一行（名稱加一行以內嘅 label／參數）。工具結果再撳一次先展開，約 10 行高、等寬、可捲。主流程唔渲染原始工具結果 JSON。每個 run 嘅展開狀態只留喺記憶體。設定有「顯示工具細節」，預設關；打開就展開工具列。串流釘住底部、只讀、同「未送出」保持不變。BLOCKED `execute_code` 仍然只出 R-AP-03 嗰句一次。工具列、批准卡或澄清卡插喺串流中間時，先 flush，再結束而家嗰個 live 氣泡，然後先偵測計劃。之後嘅文字開新氣泡，排喺嗰行下面。次序係工具前文字、工具列或卡、工具後文字；live 同重新載入一樣。計劃正文喺呢個中斷時就計數，唔使等成個 run 完；中斷之後嘅文字唔會併入計劃正文。run 完結同之後嘅對帳只就地更新已有氣泡，唔好整份對話再播一次入場。Steer 或排隊嘅 commentary 仍然唔拆開正在講嘅氣泡。
- 來源：Devon（2026-10-27）。
- 驗收（盒）：連續 5 次 `browser_exec` 加 `search_files` 係一行；進行中第二次開始唔加卡；`search_files` JSON 唔出現喺收起嘅行同第一層展開；第二層先見到結果而且可捲；設定預設關，展開旗唔寫入 config。
- 狀態：❓ / ✅(盒，單元測試)；Win 未再驗。

**R-MD-07** 每個 Bot 面板嘅 composer 旁邊有撰寫模式掣，循環「一般」（預設）、「Plan」、「旁問」。一般照原文送出。Plan 送成 `/plan <原文>`（Hermes 寫 markdown 計劃去 `.hermes/plans/`，唔執行）。旁問送成 `/btw <原文>`（就住而家嘅對話問一句，唔打斷）。唔設 Debug，亦唔會對應 `/yolo` 或批准。已經以 `/` 開頭嘅句子（包括 `/plan`、`/btw`、`/renew`、`/stop`）唔再加前綴。氣泡顯示原文加細標「Plan」或「旁問」。Shift+Tab 同撳掣都循環。唔係一般時，掣同輸入框用強調色（`#0000f2`、`var(--bot-10)`）。Gateway 有指令清單時，清單冇嘅指令就收起嗰個模式。每個 bot 各自記住，只喺用戶切換時寫入嗰個 bot 嘅 `compose_mode`，其他鍵同次序唔郁。Bot Chat 用嗰個 bot 嘅 `compose_mode`。子光球面闆唔共用：Shift+Tab 或者撳掣只轉而家有焦點嗰塊，經 `set_suborb_mode` 存喺 `suborb_modes`（R-SO-09）。冇存過先至跟 bot 嘅 `compose_mode`。Plan 忙緊時 steer／排隊都帶住 `/plan`。旁問忙緊時直接送 `/btw`，唔 steer、唔排隊。
- 來源：Devon（2026-10-27）。
- 驗收（盒）：開一個 bot，掣顯示「一般」。Shift+Tab 去「Plan」，掣同輸入框有強調色。打一句普通話送出，氣泡係原文加「Plan」，請求 body 係 `/plan <原文>`。再送 `/plan 已有` 唔會變成 `/plan /plan`。再循環去「旁問」，送一句，body 係 `/btw <原文>`，氣泡加「旁問」。忙緊時旁問直接送出，唔出現排隊或 steer。送 `/stop` 或 `/renew` 唔加前綴，忙緊時 `/stop` 仍然停止。若伺服器指令清單冇 `/btw`，「旁問」唔出現。重開 overlay，呢個 bot 仍然係上次嘅模式，另一個 bot 係一般。config.json 只係嗰個 bot 多咗 `compose_mode`。返去一般之後嗰個鍵消失，其他鍵唔重寫。
- 狀態：❓ / ❓（單元測試）；Win 未驗。

**R-MD-12** 長 code／引用唔好橫向行出面板（Devon 2026-11-20：「被 quote/code 的內容可以 word wrap 嗎，長到我都看不到」）。助手訊息（主面板同子光球面板）同計劃視窗入面嘅 code block（`white-space: pre-wrap`）、行內 code（普通 inline，唔再係 inline-flex，可以斷行）、引用 blockquote 一律自動換行，用 `overflow-wrap: anywhere`；code block 黑底白字同「複製」掣不變（R-MD-04）。表格仍然自己橫向捲動。計劃預覽行內 code 嘅晶片樣見 R-PL-11，唔好為咗晶片改返 inline-flex。

---

## 9a. 附件（R-AT）

**R-AT-01** Bot 面板同子光球面板嘅輸入框（共用 `bot-panel-template`）可以加附件，跟 Hermes Desktop composer 三個入口：(1) 輸入框左邊「＋」掣，彈出選單「檔案…」「圖片…」「貼上圖片」；(2) 由檔案總管拖檔案落輸入列；(3) 喺輸入框撳 Ctrl+V 貼剪貼簿入面嘅圖。揀檔用 webview 入面隱藏嘅 `<input type="file">`，唔加 Tauri plugin。每個附件喺輸入框上面出一粒 chip（圖片有縮圖），有「×」拎走。Desktop 嘅「資料夾」「URL」同 snippets 唔做。選單開住時喺命中區入面（唔穿透）；Esc 先收選單、唔收面板；焦點喺「＋」、選單或者「×」時 Enter／Space 撳嗰粒掣，唔會送出訊息（R-CT-08 照舊：Enter 送、Shift+Enter 換行、輸入法唔送）。
- 來源：Devon（2026-11-17 10:18 London）：「上載檔案：跟 Desktop 做，＋掣、拖放、貼圖」。Desktop 證據（NousResearch/hermes-agent `bf0203a`）：`apps/desktop/src/app/chat/composer/context-menu.tsx:48-89`（＋選單：Files／Folder／Images／Paste image／URL）、`hooks/use-composer-drop.ts`（OS 拖放）、`index.tsx:563-600` `handlePaste`（貼圖）。
- 驗收（Windows）：兩種面板都試：＋→檔案揀一個 PDF、＋→圖片揀兩張 PNG、拖一個 txt 落輸入列、截圖後 Ctrl+V；四樣都出 chip，「×」拎走得。撳選單外面或者 Esc 收選單，面板仲喺度。單元：`attach.test.js`「R-AT-01 …」。
- 狀態：❓ / ✅(單元)。

**R-AT-02** 送出時先上載，再送訊息，經 overlay 已經連住嘅 `/api/ws`（伺服器喺遠端，筆電路徑佢睇唔到，所以一定送 bytes；唔用 gateway 嘅 `clipboard.paste`）。圖片：`image.attach_bytes {session_id, content_base64, filename}`，伺服器排喺嗰個 live session，下一個 `prompt.submit` 一齊帶去；其他檔案：`file.attach {session_id, name, data_url}`，伺服器回 `ref_text`（`@file:…`）。訊息文字跟 Desktop `buildContextText`：所有 `ref_text` 一行一個，空一行，再接你打嘅字；淨係圖片冇字就送 Desktop 嘅 `What do you see in this image?`。撰寫模式照舊包（Plan → `/plan …`）。主光球用 `send_chat` 一樣嘅對話（explicit → Bot Chat → 冇就開第一條 Bot Chat）；子光球用佢自己條 session。有附件而 bot 忙緊時一定排隊（`queued`），唔 steer 入行緊嗰輪。斜線指令、旁問模式、要你答嘅卡開住時唔送附件，出句話你知點做，字同附件留低。
- 來源：同上。Desktop：`use-prompt-actions/index.ts:113-230` `uploadComposerAttachment`、`submit.ts:288-301` `buildContextText`；伺服器（0.22.5 源碼）：`tui_gateway/methods_prompt.py` `image.attach_bytes`、`file.attach`、`image.detach`，`prompt_turn.py` 由 `attached_images` 攞圖。
- 驗收（Windows，真伺服器）：送一個 PDF 加一句字，伺服器嗰輪見到 `@file:` ref 同檔案；送一張圖冇字，bot 答圖入面有咩。Debug log：`attach-upload`、`attach-staged`、`hc-attach ok`。單元：`attach.test.js`、`client/attach.rs`。
- 狀態：❓ / ✅(單元)。真伺服器未驗。

**R-AT-03** 上限：每個附件最多 10 MB，每次最多 10 個；空檔案唔收。（10 MB 嘅 base64 約 13.4 MB，細過舊版 dashboard 16 MiB 嘅 WebSocket frame；伺服器自己圖片上限 25 MB。）超咗即刻出紅色 chip 寫原因，要撳「×」拎走先送得。Rust `chat_attach` 喺上載之前再檢查一次。
- 驗收：11 個檔、一個 11 MB 檔、一個 0 byte 檔都出紅 chip，送唔到；10 MB 剛好送得。單元：`attach.test.js`「R-AT-03 …」、`client/attach.rs` `r_at_03_…`。
- 狀態：❓ / ✅(單元)。

**R-AT-04** 唔可以甩嘢：上載中輸入框變唯讀、傳送同「＋」停用、chip 寫「上載中…」；讀檔失敗、連線斷、伺服器拒絕（例如 4016 唔支援嘅圖片格式、4018 太大），你打嘅字同所有 chip 都留低，被拒嗰粒變紅 chip 寫伺服器原因，再撳送出會重新上載。中途失敗會用 `image.detach` 拎返已排好嘅圖，唔會下一輪多咗圖。上載成功之後先清 chip 同輸入框；之後送訊息失敗就跟現有「未送出」流程（訊息連 `@file:` ref 留喺氣泡）。拖檔案落面板以外嘅地方唔會令 webview 打開嗰個檔（`dragDropEnabled: false`，加全域 `dragover`／`drop` 攔截）。
- 驗收：斷網送一個附件，字同 chip 都仲喺度；伺服器拒絕某個附件（例如唔支援嘅圖片副檔名，4016）時嗰粒出紅 chip 寫原因。單元：`attach.test.js`「R-AT-04 …」。
- 狀態：❓ / ✅(單元)。

---

## 10. 視覺同對比（R-VS）

**R-VS-01** bot 色只可以用喺光球核心、光暈、頭像圈同 2px 色條。文字、user 氣泡邊、實色掣用 `#0000f2` 或 `#14142b`；淺色 bot 色底上面嘅字用 `#14142b`。所有文字對底對比 ≥4.5:1。光球 glyph 用 bot 色（唔受對比規則限制）。
- 來源：美術監督 PR3c 必改 #1；Devon。
- 驗收（盒，用黃 `#f2f200`／`#edff45` 同青 bot）：量標題、user 氣泡字、「對話」「傳送」掣對比 ≥4.5。
- 狀態：❓ / ✅(盒，8.69／13.46／9.2)。

**R-VS-02** 面板玻璃不透明度 ≥.85（`.88`，WebKitGTK `.92`）；1px `#0000f2` hairline；四角 HUD 角標 8px、1px `rgba(0,0,242,.4)`、喺框外 3px；圓角 ≤3px；中文唔 uppercase、唔加字距；冇 spring。
- 來源：美術監督 v20、PR3、PR3b；SPEC §10。驗收（盒）：1:1 截圖同 computed style。狀態：❓ / ❓。

---

## 10a. 文字大小同介面語言（R-LK）

**R-LK-01** 文字大小（todo 31，Devon 2026-10-28）。設定入面「外觀」有一行「文字大小」，四粒 24px 見方嘅圖示掣（「A」由細到大），tooltip 同 `aria-label`：「細字」0.9×、「標準字」1×（預設）、「大字」1.15×、「特大字」1.3×（tooltip 字**已取代**，見 R-LK-03：而家係「細／標準／大／特大」；倍數唔變）。撳即刻試睇；撳「儲存」先經正常設定儲存（`save_settings`）寫入 config.json 嘅 `text_size`（`s`／`l`／`xl`）；揀返標準就唔寫呢個鍵（舊檔逐個位元組不變）；唔儲存就關設定，返返已儲存嗰個。冇呢個鍵、空值或者唔認得嘅值都當標準。舊前端唔送呢個欄（`None`）就保留檔案原本嘅值。範圍：面板入面嘅字（對話、計劃、看板、排程、設定、批准／澄清卡、session 選單、橫額），經 `<html data-text-size>` 同 `--text-scale`。光球、光球字、光球名、預覽膠囊同面板尺寸唔變，所以命中區同變形唔郁（R-OB-01、R-CT）。標準大小冇 `data-text-size`，所有 px 同今日一樣。
- 驗收（單元）：`look.test.js`（四級、預設、只存非預設、`applyTextSize`、CSS 只喺 `html[data-text-size]` 生效、光球唔跟）；`config.rs` `text_size_and_language_keep_only_non_default_values`、`an_old_file_gains_no_look_keys_and_a_picked_look_round_trips`；`lib.rs` `settings_save_keeps_the_file_look_when_an_older_form_sends_none`。盒：四級截圖，揀咗唔儲存關設定會返原本，儲存之後 config.json 只多 `text_size`。
- 狀態：❓ / ✅(盒，next-637a7a1)。

**R-LK-02** 介面語言（todo 31，Devon 2026-10-28 想要英文、繁中、簡中、日文，之後可能更多）。設定「外觀」有一行「介面語言」，兩粒 24px 圖示掣：「繁」（繁體中文（香港），預設）同「EN」（English），tooltip 係語言全名。同 R-LK-01 一樣：即刻試睇，「儲存」先寫 `ui_language`（`en`；zh-HK 唔寫鍵），唔儲存就關會返原本。程式嘅原文仍然係 zh-HK；英文係 `src/look.js` 一張逐句對照表，只換成句完全一樣嘅介面字（掣、標籤、tooltip、placeholder、狀態），唔會改一句入面嘅一部分。對話、計劃、看板卡片同詳情、session 標題、Bot 名、橫額、`code`／`pre` 永遠唔譯。不過夾喺呢啲範圍入面嘅 Overlay 自己介面（`look.js` 嘅 `UI_IN_DATA`：批准卡、答題卡、工具列「執行緊…／用咗 N 個工具」、歷史提示、`code` 複製掣、「睇計劃」、「未送出」、卡詳情「返回」）照樣成句換；佢哋入面嘅 Hermes 文字（指令、問題、選項、答案、工具名）唔換。帶數字或者帶 Hermes 文字嘅句（「用咗 N 個工具 · …」「已答：…」「推薦 …」「仲有 N 秒」）用 `EN_PATTERNS`，兩頭錨定。設定、看板、排程三粒光球嘅字同名喺英文係「⚙︎ Settings」「▥ Kanban」「◷ Schedule」（zh-HK 照舊「設 設定」「▥ 看板」「時 排程」）。`--demo` 喺英文介面用 `src/demo.js` 嘅英文假內容（Planner、Code Pal、Researcher、Writer、Monitor、Voice Bot、Notebook、Guard，英文看板同排程、英文示範回覆同橫額）；全部係假內容，冇真人名、冇交易資料、冇第三方 logo；示範途中轉語言會重新開過示範。只有揀咗英文先開 MutationObserver，zh-HK 嘅行為同今日完全一樣。`<html lang>` 跟住語言，所以英文用返現成嘅 `:lang(en)` 字距。今次只做 zh-HK 同 English；簡中、日文之後加入同一張表。對照表冇嘅字（長說明、少見錯誤訊息）暫時保持 zh-HK。
- 驗收（單元）：`look.test.js`（換字、data 唔譯、新加嘅字即時換、返 zh-HK 全部還原、app 改過嘅字唔會被蓋、zh-HK 唔開 observer、表入面冇中文值、掣有 tooltip）；`i18n.test.js`（批准卡、答題卡、工具列、複製掣、「返回」喺英文換字而問題／指令／選項／工具名唔換，返 zh-HK `innerHTML` 逐字節一樣；zh-HK 唔改卡片；帶數字句式；英文示範冇中文、冇第三方品牌、同 zh-HK 示範同一批 id；三粒光球字；`index.html` 英文之後淨低「繁」掣同看板揀選器 `aria-label`）。盒：英文設定同對話面板截圖，切返繁中還原；`--demo` 加 `ui_language: "en"` 截圖光球、對話、看板卡詳情。
- 仲係中文（有原因）：橫額（`.conn-banner`，示範橫額除外）、toast、session 選單後綴（「（隱藏）」「（已結束）」「（只可以睇）」）、看板通知內容、Rust 後端錯誤訊息、喺對話入面嘅說明句（Bot Chat 未開、session 已關）；呢啲係 Hermes／伺服器文字或者喺唔譯範圍，之後再做。
- 狀態：❓ / ✅(盒，next-637a7a1)。

**R-LK-03** 文字大小掣（美術監督 72cba45 審查第 6 點，2026-11-03）。四粒 24px 掣嘅「A」由 10／12／15／18px 改做 12／14／16／18px：最細嗰粒讀得到，仍然逐級變大。tooltip 同 `aria-label` 一樣：「細」「標準」「大」「特大」；EN 係 Small、Default、Large、Extra large（`look.js` 對照表）。揀中嗰粒仍然實心 `#0000f2` 白字。繁／EN 掣唔改。
- 驗收（單元）：`look.test.js`「R-LK-03 …」。盒：設定外觀行截圖（繁、EN），hover tooltip。
- 狀態：❓ / ✅(盒，ad-72cba45)。

**R-LK-04** 特細同成個面板一齊縮放（Devon 2026-11-09：「再小一號的字體大小」「大小更改可以同時影響框內物件大小」）。文字大小加多一級「特細」0.8×（EN：Extra small），擺喺「細」之前，掣「A」10px，所以而家五級 10／12／14／16／18px。config.json `text_size` 多一個值 `xs`；`s`／`l`／`xl` 同冇鍵照舊（舊檔意思不變）。**取代 R-LK-01 嘅範圍**：文字大小唔再只係放大縮細字，而係用 `zoom: var(--ui-scale)` 縮放成個打開咗嘅面板內容（字、掣、留白、間距、圖示、工具列、輸入列、標題字），所以特細／細時同一個框睇到更多內容。面板個框、光球（包括標題位嗰粒）、光球字、光球名、預覽膠囊唔縮放，所以殼命中框同變形幾何唔郁（R-OB-01、R-CT）；標題位留俾光球嘅 40px／64px 同底部標題 44px 高按倍數補返，光球唔會疊住標題。面板入面 `--text-scale` 同 `--fs-*` 還原做標準值，唔會縮放兩次。面板外面嘅字（計劃視窗、橫額）照舊用 `--text-scale` 放大縮細字。看板拖卡嘅影子卡（喺 `<body>`）用 transform 跟同一倍數。WebView2（Chromium ≥128 標準化 zoom）嘅 `getBoundingClientRect` 係縮放後螢幕 px，所以發俾 Rust 嘅關閉、slash、面板命中框都準。
- 驗收（單元）：`look.test.js`「R-LK-03/04 …」「R-LK-04 …」、`resize.test.js`「R-LK-04 …」、`config.rs` `normalize_text_size("xs")`。盒：`run-scale.mjs` 每級截圖，命中框 = 殼、`elementFromPoint` 喺關閉掣同輸入框中心打中佢哋。手提：WebView2 真實縮放、125% DPI、Ctrl 穿透。
- 狀態：❓ / ✅(盒)。

## 11. 系統、安全、部署（R-SY）

**R-SY-01** API key 同 token 永遠唔寫入 log、唔印出嚟、唔放 `config.json`（只放系統 keyring）。
- 來源：Devon；SPEC §3.6。驗收：開 debug log 跑一輪，`rg` log 同 config 搵唔到任何 key 片段。狀態：❓ / ❓。

**R-SY-02** debug log 預設關，要設 `HERMES_OVERLAY_DEBUG_LOG` 先寫。
- 來源：Devon。驗收：冇設 env 跑一輪，冇 log 檔產生。狀態：❓ / ✅（PR 內文）。

**R-SY-03** 硬件加速維持預設，唔准改。
- 來源：Devon。驗收：diff 冇改 WebView2／WebKit 加速設定。狀態：✅ / ✅。

**R-SY-04** keyring 讀取唔阻 UI；約 3s 冇回應就顯示錯誤，光球照畫，程式照結束到。
- 來源：SPEC §3.6。狀態：❓ / ❓。

**R-SY-05** 未經 Devon 明確要求，唔建 git tag、唔建 GitHub Release；PR #3 保持 draft；Windows 用 CI artifact `windows-x64-nsis`（未簽名）。
- 來源：Devon；SPEC §11.2–11.3；AGENTS.md。狀態：✅ / ✅。

**R-SY-06** overlay 喺 LAPTOP-DEVON 跑，連遠端 Hermes API（唔假設係 127.0.0.1）。
- 來源：SPEC §11.1。狀態：✅ / ✅。

**R-SY-07** 測試次序：先盒測，全部過咗先交美術監督；**裝手提之前一定要先話俾 Devon 知**。手提上唔閂 Hermes Desktop、唔人手改視窗樣式。
- 來源：Devon。狀態：流程要求（每次記錄）。

**R-SY-08** Hermes gateway 連唔到或者逾時，看板、排程、Bot 名單／profile、同每個 Bot 嘅對話都要自己接返，唔使重開程式、亦唔使人手撳。退避大約 5 秒、10 秒、20 秒，之後封頂 60 秒，每次上下 20%。網路恢復、系統由睡眠醒返、或者打開受影響嘅面板，即刻再試，而且唔好跳級：打開面板觸發嘅即時重試如果失敗，停留喺而家嗰級（例如 20 秒），唔好直接去 60 秒封頂。重試期間看板／光球顯示平靜狀態「連唔到 Hermes，自動重試中…」加下次再試時間，唔顯示原始錯誤；字色 `#14142b`，對比 ≥4.5:1（R-VS-01）。唔可以有閒置循環動畫（R-PN-08）：唔轉圈，靜態狀態加倒數文字就得。恢復之後每個消費者刷新一次並清走錯誤。重試同重連永遠唔建立 session、亦唔離開 Bot Chat（0 次建立，R-SS-01…04）。每個 profile 同時最多一個進行中嘅探測。v92 盒：打開面板失敗之後倒數顯示「49 秒」（+15s），跳過咗 20 秒級。重試膠囊同金鑰橫額用同一個面板外固定槽，bot 面板開住時唔好壓住計劃嘅 Goal: 行。ddd908c 盒：重試膠囊壓住 Goal: 行。
- 來源：Devon（2026-10-22）。
- 驗收：停掉假 gateway，面板出重試狀態；再開 gateway，喺退避窗口加 1 秒內看板同 Bot 自己出現；全程 0 次建立 session。CI／單元測試覆蓋假 gateway 由落到起。重試膠囊經 `placeKeyBanner` 放喺面板外 12px、畫面中心嗰一側，而且唔好疊住光球或者佢 34px 光暈。
- 狀態：❓ / ❓。

**R-SY-09** （2026-11-03：唔再讀 gateway `GET /health` 嘅 `profiles`；Kanban origin 留空係 config 預設 `http://127.0.0.1:9119`，唔再用 gateway host；冇金鑰提示。見 R-AR-06。下面提到嘅 gateway `/health`、「gateway host 埠 9119」同金鑰提示**已取代**。）連住 Hermes 時，大約每 60 秒（上下 20%）靜靜對一次 profile 名單，唔使重開程式。用 `claimProfiles(["roster"])`，同看板、排程、其他 Bot 嘅探測唔重疊。Gateway 落咗就跳過呢一輪，交給 R-SY-08。

遠端機冇本機 `~/.hermes`、gateway `GET /health` 又冇 `profiles` 陣列、亦冇 dashboard session token 時，用 Kanban 同一個 origin（設咗嘅 Kanban 位址，否則 gateway host 埠 9119）打 `GET /api/profiles`。認證係鑰匙圈入面嘅 Kanban native access token，`Authorization: Bearer`（Hermes 0.22.5 gated dashboard middleware 收呢種 bearer；唔係 `X-Hermes-Session-Token`）。GET 回 401 就用同一條 refresh token `POST /auth/native/refresh` 一次，寫返新 access 同新 refresh，然後同一個 GET 再試一次。已拒嘅 refresh 唔好每個輪詢再 POST。呢下對 `/api/profiles` 只可以 GET。已經喺名單入面嘅 `enabled` 唔改。`description`（冇就用 `detail`）抄入名單嘅詳情：新列直接寫，已有列只喺詳情仍然空白時先填，已寫嘅詳情唔改。

新 profile 出光球，然後用現有 `profilesNeedingKeys` 提示 Devon 自己填金鑰。唔自動填金鑰，唔改共用鑰匙圈項目。對 Hermes 只讀，唔建立 session。

config.json 只有名單真係多咗 profile，或者空白詳情抄到 description，先寫。冇變動嘅每一輪，檔案位元組保持一樣。已有 Bot 嘅 sessionId、enabled、顏色、次序、名稱，同已寫嘅詳情都唔改。計時器唔刪走 config.json 入面消失或者隱藏嘅 profile，亦唔因為今次搵唔到就標做不可用（一次讀取失敗唔可以隱藏晒所有人）。2026-10-30（Devon：bot 加或者減都唔使重開）：遠端名單（gateway `/health` 嘅 `profiles`、dashboard 或者 9119 `GET /api/profiles`）真係答咗，而且連續兩次都冇某個 profile，先喺記憶體收起佢嘅光球同未釘子光球；第一次冇咗之後約 5 秒再讀一次確認，所以大約 60–80 秒內消失。淨係本機 `~/.hermes` 唔算遠端名單；讀唔到、或者名單一個現有 profile 都冇，當讀壞，乜都唔收。有自己 base_url 嘅列唔算 gateway profile，唔收。嗰個 Bot 面板、子光球面板開住或者行緊，等佢閂咗先收。收起唔寫 config.json：sessionId、enabled、顏色、次序、名稱、詳情、模式同 `suborb_pins` 全部原封不動；設定名單照列。佢返到名單就即刻再出，用返原本設定，唔再出金鑰提示。

每次同步都要為新 profile 出一次金鑰提示，包括啟動 `connectHermes`、`recoverGateway` 同靜態計時。已經喺名單入面嘅唔再提示。提示用 sticky kind `keys`：第一次載入歷史、`clearConnectionBanner()`、同 4 秒計時都唔好清走。Gateway 膠囊顯示期間記住呢句，膠囊收起之後再出，而且要更新 hit rect。金鑰橫額跟面板：平常點擊打開設定；揸住 Ctrl 就穿透，同其他面板一樣。打開設定先收起橫額，名單留住。儲存之後只留仍然未有金鑰嘅 profile，再出橫額。金鑰橫額預設停喺 top 96px。打開咗嘅面板（主面板同貼住嘅計劃，包括 `.plan-hit-host`）外緣 12px 之內，就改放喺面板外 12px、畫面中心嗰一側；嗰側放唔落先試其餘邊，再退到該面板 header 行入面。唔好逐行內容向下推。橫額唔好壓住計劃步驟、Bot Chat 下拉、看板內容，亦唔好疊住面板、光球或者光球 34px 光暈。

頭四粒光球用經典邊位（一粒喺頂邊 t=0.21；四粒係頂、右、底、左），加 profile 唔好郁呢四粒。第五粒起放入空位：中心距要大過光碟直徑加兩個 72px 淡出半徑，72px 淡出先唔會同時捉到兩粒；新位亦唔好落入打開咗嘅看板面板。6 粒或以上唔好疊到看板、排程、設定光球。`profiles/` 入面以點開頭嘅目錄（例如 `.deleted`）唔算 profile。

- 來源：Devon。8cf5af4 盒：恢復先跑同步，3 個新 profile 有 2 個冇金鑰提示；加光球會重排，6 粒時 researcher 疊住 cron；`.deleted` 被當成 profile。f1ebd03 盒：金鑰提示約 60ms／340ms 就被歷史載入或 gateway 膠囊清走；穩定槽把原有四粒推去角落，新粒相距約 70px 一齊淡，打開看板蓋住預設光球。afb21e2 盒：平常點擊橫額開到設定；Ctrl+click 穿透係面板規則，`interaction.rs` 維持只放行光球同 `pill:`。eafdd1e 盒：計劃打開之後 Goal 行搬入 `.plan-hit-host`，橫額 y 109–142 仍然蓋住 Goal y 110–118。fbcb44c 盒：橫額 y=133 蓋住計劃步驟 1 同 Bot Chat 下拉右緣；已登入看板橫額 top y=794 疊住面板底邊 y=801 約 7px。
- 驗收（單元）：遠端名單連續兩次冇咗先收起，讀唔到或者全部唔見唔收，返嚟即刻出，收起唔寫檔；冇變動嘅一輪 config 位元組一樣；新 profile 出現而且出金鑰提示，包括 `recoverGateway`；`GET /api/profiles` 帶 `Authorization: Bearer`，401 只 `POST /auth/native/refresh` 一次然後再 GET 一次，`/api/profiles` 冇 POST，已有列嘅 `enabled` 保持原值，空白詳情抄 `description`，已有詳情保持原值；提示係 sticky `keys`，`clearConnectionBanner` 保留，`clearGatewayWait` 會再顯示並 `scheduleHitSync`；平常點擊打開設定，Ctrl+click 穿透；打開設定收起橫額但留低 `keyPromptBots`，儲存之後只留未有金鑰嘅 profile；金鑰橫額預設 top 96px，打開面板就放喺外緣外面至少 12px（優先畫面中心嗰側），光暈擋住就換邊，放唔落先用 header 行，唔好壓住計劃步驟、Bot Chat 下拉、看板底邊或者光球光暈；舊 Bot 嘅 sessionId、enabled、顏色、次序保留；同其他探測唔重疊；gateway 落咗唔寫檔；`distributeEdges(4)` 係 `distributeEdges(5)` 同 `distributeEdges(6)` 嘅前綴而且等於經典四邊位；第 5 粒起中心距大於 188 而且唔落入看板面板；點開頭目錄唔出現。
- 狀態：❓ / ❓。

**R-SY-10** 瀏覽器快捷鍵唔准郁到 overlay（Devon 2026-11-18：「為什麼按 F5 會洗了整個 Overlay」→「照建議修」）。F5、Ctrl+F5、Ctrl+R、Ctrl+Shift+R（Mac 嘅 Cmd+R）唔准重新載入頁面（否則所有面板閂晒、未送出嘅字同附件冇咗）；Ctrl+F／F3／Ctrl+G（搜尋）、Ctrl+P（列印）、Ctrl+S、Ctrl+O、Ctrl+U、F7、Alt+←／→、瀏覽器上一頁／下一頁鍵都唔准開瀏覽器介面。打字用嘅掣照舊：Ctrl+C／V／X／Z／Y／A、方向鍵、Home／End、Ctrl+Backspace、Enter／Shift+Enter 全部要正常（R-CT-08 Ctrl+Enter 唔送出亦唔變）。做法兩層：Windows 喺 Rust 啟動時對主視窗 WebView2 做 `ICoreWebView2Settings3::SetAreBrowserAcceleratorKeysEnabled(false)`（Microsoft 文件：呢個設定唔影響編輯快捷鍵）；前端 `src/keyguard.js` 喺 window capture 階段攔同一批掣，作其他平台同後備。
- 來源：Devon；wry 0.57.1 `lib.rs` 註解「This is WebView2's default behavior」同 `webview2/mod.rs` 只喺 `browser_accelerator_keys == false` 先關；Tauri 2.12.5 冇設。SPEC §11.4。
- 驗收：`src/keyguard.test.js`（掣表、Ctrl+V 唔受影響、capture 先於頁面 handler、main.js 有裝、Rust 有呼叫）；Windows 手提真機：開面板同打字，撳 F5、Ctrl+R、Ctrl+Shift+R、Ctrl+F5 面板唔閂、字仲喺度；Ctrl+F／Ctrl+P 冇彈出；Ctrl+C／V／Z／A 照用。debug log 見 `accelerator-keys off`。
- 狀態：✅（單元）／❓（Windows 真機）。

**R-SY-11** Overlay 係永久工具視窗：唔喺工作列出現（hidden icons／系統匣就夠），Alt+Tab 都唔會列出（Devon 2026-11-18：「可以不要在工作列顯示 Overlay 嗎？收起在 hidden icon 就夠」→「收埋工作列，系統匣加『顯示光球』」→ 19:49「改做工具視窗（頂替收埋工作列）」；已知取捨：Alt+Tab 睇唔到，要靠系統匣）。Windows 主視窗 `WS_EX_TOOLWINDOW` 常開、`WS_EX_APPWINDOW` 常閂，包括每一次穿透開關之後：tao 每次切換都會成個 exstyle 重寫（tao 0.37.2 `window_state.rs`），所以裝一個視窗 subclass（`SetWindowSubclass`），喺 `WM_STYLECHANGING`（`GWL_EXSTYLE`）改 `styleNew`，只加／減呢兩個位，LAYERED、TRANSPARENT、TOPMOST 照 tao 要求。啟動時（唔係最小化）hide→改→`SWP_FRAMECHANGED`→`SW_SHOWNA` 一次，令已顯示嘅視窗收返工作列按鈕。`skipTaskbar` 維持 false（唔用）。系統匣圖示照舊，選單次序係「顯示光球」「設定 (Ctrl+Shift+Alt+H)」「結束」。「顯示光球」喺 overlay 被最小化（例如 Win+D）或者隱藏之後帶返：先 `unminimize`／`show`，再行現有安全路徑 `reposition_if_offscreen` 同 `place_overlay`；視窗仍然係最小化嗰陣絕不改框架（R-CT-01 嘅 -32000 最小化哨兵規則不變）。取代 R-CT-10 同 SPEC §1.12「工作列都仲喺」嗰句。全局快捷鍵 Ctrl+Shift+Alt+H、輸入法、焦點行為唔變。
- 來源：Devon；對 Chrome YouTube 短暫睇唔到嘅調查（穿透關咗嗰陣 tao 重寫 exstyle，掉咗 `WS_EX_TRANSPARENT`／`LAYERED`，視窗似「全螢幕不透明置頂」）。呢個視窗樣式本身係咪解到 YouTube 問題**未喺真機驗證**。
- 驗收：單元（`exstyle_is_tool_window`／`overlay_exstyle` 喺 tao 重寫過嘅 style 上保留；選單次序；restore 函數用 unminimize＋守衛路徑）；CI `windows-clickthrough.ps1`：debug log 每次穿透開／關嘅 `exstyle tool=1 app=0` 兩個狀態都有；Windows 手提真機：工作列冇按鈕、系統匣有圖示；Win+D 後撳「顯示光球」光球返嚟並鋪滿螢幕；Ctrl+Shift+Alt+H 照開設定；打字、中文輸入法、焦點照常。
- 狀態：✅（單元）／❓（Windows 真機）。

**R-SY-13** 系統匣右鍵選單加「重啟」，喺「設定」同「結束」之間（Devon 2026-11-20 16:07 London：「加重啟功能」）。係重啟 overlay 行程，唔係重載 webview（F5／重載照舊封住，R-SY-10）：頁面先即時寫 `open_panels`（連 x/y；`panel_sizes` 同子光球位置本身一放手就寫，唔使等），如果有面板仲有未送出嘅文字或附件（重啟會冇晒）就先彈確認，取消就唔重啟；之後 Rust 起新行程再結束舊行程，新行程用同一個 exe 同參數。單一實例安全：每個行程持有一個按 exe 路徑分嘅鎖檔；重啟出嚟嘅新行程最多等舊行程 10 秒釋放鎖，等唔到就自己退出，唔會有兩個 overlay；連撳兩下「重啟」只會重啟一次。重啟後面板照 R-PN-10 喺存低嘅位置重開。工具視窗樣式（R-SY-11）唔變。

**R-SY-12** 任何連結都唔准令 overlay 自己個網頁跳去第頁（Devon 2026-11-18 23:07：「我唔理，聽朝我要見到正常返」。23:03 喺子光球面板撳咗 Bitbucket 連結，成個 overlay 變咗 Bitbucket 全螢幕、光球冇晒，要重啟）。兩層：(1) 前端 `src/linkguard.js` 喺 `document` capture 階段攔所有 `a[href]`／`area[href]` 嘅 click 同中鍵 auxclick（主 bot 對話、子光球對話、計劃內文、工具詳情、卡片、看板、設定一視同仁）：一律 `preventDefault`＋`stopPropagation`，http／https／mailto 經 `openExternal`（系統瀏覽器）開，`#`、相對路徑、`javascript:` 等唔開；其他面板自己嘅 click handler 唔會再開多一次。(2) Rust `navigation_guard`（`on_navigation`）：只准 overlay 自己嘅來源（`tauri://localhost`、`http(s)://tauri.localhost`、dev `localhost:1420`、`ipc.localhost`、`asset.localhost`、`about:blank`、`data:`、`blob:`）；其他 http／https／mailto 連結交系統瀏覽器（`open_system_browser`）並拒絕呢次導航，其餘（`file:`、`javascript:` 等）直接拒絕。Kanban PKCE 登入照舊經 `open_system_browser` 開系統瀏覽器，唔受影響。已知限制：`window.open`／`target=_blank` 要靠第 (1) 層攔；config 建立嘅視窗冇 new-window handler 可掛（要改成程式建視窗先得，風險大）。
- 來源：Devon；EBWebView History 有該 Bitbucket URL；`wireBotPanel` 先有 anchor handler，`wireSuborbPanel` 同計劃內文冇。
- 驗收：`linkguard.test.js`（子光球連結、內文粗體、計劃連結、`target=_blank`、中鍵、右鍵、unsafe／相對／`#`、冇重覆開）；`lib.rs` `navigation_allow_list_*`；真機：喺子光球面板撳連結，Edge 開、overlay 不變。
- 狀態：✅（單元）／❓（Windows 真機）。

---

## 12. 子光球（R-SO）

R-SO-01 至 R-SO-05 係 2026-10-21 草稿。R-SO-06 起係 2026-10-29 嘅驗收細則，同草稿撞嘅地方以新條文為準。R-SO-02 喺 2026-11-04 改寫做扇形（美術監督＋Devon），R-SO-06、R-SO-08 跟住改咗數量同命中圈。PR #3 仍然唔包含呢節嘅實作。

**R-SO-01** Bot Chat 以外嘅 session 每條一粒 sub-orb（Devon 2026-10-21）。每個 Task session 自動出一粒臨時 sub-orb（虛線圈）；Devon 釘選咗先一直留住（實線圈）；未釘選嘅喺完成兼睇完之後 3s 收起。細則見 R-SO-06、R-SO-07。例外（Devon 2026-11-25）：Hermes Kanban 或者 cron 自動建立嘅 session（`source` 或者 `created_source` 係 `kanban`／`cron`，唔分大小寫）永遠唔自動出子光球，被擋住、等緊回覆或者等緊批准都唔出。釘選同人手由 session 選單拎出（R-SO-10）仍然出。唔好喺看板卡加「開對話」掣。
**R-SO-02** 子光球扇形排（美術監督 2026-11-04 提議，第二輪 9/10 接受；Devon 2026-11-04 OK，取代舊「沿主球所在嗰條邊排成一行、最多 5 粒」）。扇形而家係未拖過嘅預設排位（Devon 2026-11-13，R-OB-08）：拖過嘅子光球唔佔扇上嗰格，留喺放手嘅位。
1. **位置**：子光球排喺主光球向工作區中心嗰邊，成一條弧。方向 = 主光球中心指向工作區中心。軌道半徑（主光球中心到子光球中心）= 主光球半徑 + 10px + 子光球半徑；44px 主光球即係 41.9px。幼線由主光球光碟外 2px 接到子光球圓外 1px，唔接到圓心（R-OB-08）。
2. **間距**：相鄰兩粒嘅 24px 命中圈之間最少留 2px。要嘅弧闊過 120° 嘅話，就收窄每格角度，將軌道推出去（5 個位：每格 30°，半徑 50.2px）。
3. **次序**：由弧嘅逆時針一端開始，順時針排。次序同今日一樣：釘選先，然後按建立時間，狀態唔會令佢哋跳位（R-SO-06）。右邊嘅主光球就係由下面排上去，左邊就由上面排落嚟。
4. **數量**：最多 4 粒，第 5 個位係「+N」，Ctrl+撳開該 bot 嘅 session picker。
5. **大小同命中**：直徑係主光球 0.45 倍（最細 14px；44px 主光球即係 19.8px）。命中圈 24px，同圓心，唔會細過光碟。命中區唔好重疊，一點同時喺幾個圈入面就照舊細粒先中（R-SO-08）。
6. **太擠就收埋**：先試弧形唔轉，再試轉 ±15°、±30°。如果每個角度都有一粒會出工作區（留 4px），或者光碟邊離隔籬任何主光球或者功能光球嘅**光碟**少過 12px（光暈可以重疊），就收埋做一粒數字章。數字章放喺弧中間，寫總數。平時只見數字章；揸住 Ctrl 先展開，用離隔籬最遠嗰個角度；放手就收返。收埋咗嘅子光球冇命中、冇名牌。
7. **樣**：子光球冇自己嘅光暈，亦冇字影。只有主光球有光暈，光暈外邊就係子光球開始嘅位置（軌道減子光球半徑：4 個位或以下係 32px，5 個位係 40.3px，平均約主光球直徑 1.6 倍）。光碟係實心玻璃 `rgba(248,248,252,.92)`，加固定陰影 `0 1px 2px rgba(20,20,43,.18)`；外圈係 CSS border 1.5px，用 bot 色（釘咗實線、未釘虛線），WebView2／WebKitGTK 可以捨入做整數 px，唔使改用 SVG。字用 Noto Sans HK 11px `#14142b`。「+N」同太擠嘅數字章用同一款光碟，外圈虛線 `#616191`，字用 Barlow Condensed 600 11px `#14142b`。揸住 Ctrl 時可以見到 1px 軌道弧，bot 色 .35，冇命中。
8. **狀態點**：6px，`#f2f200`，透明度 1（唔跟光碟嘅近距淡出），外圈 1px `#fff`，再加一圈 0.5px `rgba(20,20,43,.35)`，放喺光碟邊 45° 位（右上）。只跟 R-SO-03 嘅角標通道：完成未讀係黃點（`--nous-yellow`），有計劃係 bot 色點，等你答用批准角標，失敗係光碟入面 1.5px `#e5484d` 圈；閒置（冇角標）就冇點。運行中只係轉弧，唔加點。
9. **面板打開時**：主光球個面板開住嗰陣，未拖過嘅子光球會收埋，冇命中、冇名牌，變成面板標題列入面嘅細 tab：16px 圓點加首字，虛線係未釘，實線係已釘，「+N」開 session picker。撳 tab 唔使 Ctrl（面板本身收到點擊），會開嗰粒子光球嘅面板（R-SO-09）。拖過嘅子光球留喺放手嘅位，幼線仍然連住主光球（Devon 2026-11-13 18:10 London 確認，R-OB-08）。
10. **動畫**：只郁 opacity 同 transform，200ms `cubic-bezier(.2,.8,.2,1)`。用喺排位改變、展開、收埋、收入標題列。閒置時冇任何動畫（R-SO-05）。近距淡出照用 R-PL-04 嘅 280ms `cubic-bezier(.3,.6,.2,1)` 同 0.18 地板（R-SO-08）。
11. **照舊唔變**：唔揸 Ctrl 就穿透（R-CT），主光球光暈唔可以被裁切（R-SO-08），顏色用該 bot 自己嘅色，角標一次只出一個。
- 來源：美術監督 2026-11-04（第一輪 5 個偏差接受；第二輪 9/10）；Devon 2026-11-04。
- 驗收（單元）：`suborb-fan.test.js`。盒：四條邊各一張 4 粒加「+N」；太擠收埋做數字章、揸住 Ctrl 展開；揸住 Ctrl 見軌道弧（淺色同深色牆紙）；面板打開變標題列 tab；量度相鄰命中圈最少 2px、命中圈同主光球之間有空位、光碟離隔籬主光球光碟最少 12px；閒置時 `document.getAnimations()` 冇子光球動畫；閒置子光球冇狀態點。Windows 125% 實機截圖未影。
- 狀態：❓ / ✅(盒，fan-suborbs r3)。

**R-SO-03** 兩條狀態通道：活動（閒置圈 .45、思考中 1.2s 弧）同角標（等緊答 > 失敗 > Plan > 未讀，一次只出一個）。面板狀態字同運行弧要對得上（2026-11-16）：伺服器話呢個 session 仲有活躍 run、面板自己又冇忙碌／錯誤／等答狀態，狀態字顯示「行緊…」（英文「Running…」），唔可以寫「閒置」；伺服器話冇，弧停，狀態字「閒置」。光碟本體嘅遠近透明度見 R-SO-08，唔再用 .45 做整粒光球嘅靜止透明度。
**R-SO-04** sub-orb 面板用同一套 Ctrl 規則同同一塊 bot 面板（composer、撰寫模式、工具摺疊、批准／澄清卡、停止、排隊）。Header 係 breadcrumb `BOTNAME / session 標題`，加「釘住」／「取消釘住」。
**R-SO-05** 閒置冇持續動畫；子光球只動 transform、opacity、clip-path。思考弧只喺 running 時先轉。伺服器話個 run 已經唔活躍（`load_run_controls` 回 completed／failed／cancelled／canceled／expired／interrupted／gone）就要收走運行弧：清嗰粒子光球嘅 `busy`／`localBusy`、記低呢條 session 已閒置、尾頁當已 settle、狀態改「閒置」。清單／catch-up 嘅 `busy === false` 要配埋「冇未完結嘅 run」先收：客戶端仲標住 busy 但已經冇 run id，或者歷史通知逾時後再問到個 session 唔忙而且冇 run id。淨係清單 `busy === false`（旗標缺席亦係 false）、尾頁仲等緊回覆、又冇本地 busy、又冇 run id，唔可以一直轉：每個清單 stamp（`message_count` 加 `last_active`）問伺服器一次個 session 有冇活躍 run（`check_session_run`，Hermes `session.active_list`，只讀，唔開 run、唔 resume）。答冇就當已閒置收弧；答有就繼續轉，每 10 秒再問，直到冇；問唔到就保持轉，10 秒後再問。（2026-11-16 Devon 14:39 London：「為什麼一直轉, 但寫閒置」：釘住嘅子光球自己嗰輪完咗、狀態寫「閒置」，但尾頁最後係工具列、清單唔忙、run id 已清，運行弧永遠唔停。）子光球自己嗰輪完結（completed／failed，冇排隊嘅下一輪）要即刻記低已閒置，唔好等下一份清單；完結後 10 秒內嘅 `message_count` 上升當係最後回覆寫入，唔會再開弧。之後 `message_count` 再升（例如手機嗰邊開咗新一輪）就取消呢個已閒置，跟上面規則再問。Hermes 0.22.5 REST 清單嘅 `is_active` 唔係 run 狀態（佢只係「未結束而且 300 秒內有活動」），唔可以當 busy。`busy === true`，或者 run 仲係 running／started／waiting_for_approval，就繼續轉。清單話唔忙但客戶端仲揸住一個 run id，要再問 `load_run_controls`，唔好靠清單旗標自己當閒置。歷史通知倒數到 0 只可以觸發呢次再問（現有清單 poll／catch-up 或 `load_run_controls`），唔好靠計時器清 `busy`。用戶排咗隊、尾句仲係用戶，一旦上面嘅確認話閒置而且冇活躍 run，唔好再因為呢句一直轉。未釘、面板收埋、已讀，就跟 R-SO-07 嘅 3 秒收起。釘住嘅子光球留低，但唔再轉。（2026-11-13）

**R-SO-06** 子光球發現。Devon 一個任務一條 Hermes session。主光球永遠開該 bot 嘅 Desktop Bot Chat（R-SS-01），程式唔會自動把主面板轉去另一條 session，啟動亦唔建立 session。Bot Chat、主光球而家綁住嗰條、已封存、以及標題以 `_YYYYMMDDHHMM` 或 `_YYYYMMDDHHMMSS` 結尾（renew 封存名）嘅列，永遠唔做子光球。第一次伺服器 session 清單係基準：當時已存在、又未釘住、亦唔係今次 overlay 建立嘅列唔出子光球。清單未到之前（包括為咗先畫釘選而用空陣列 reconcile）唔可以鎖呢個基準；鎖咗空基準，之後嗰 100 條會全部變成新子光球。重開本身唔會令一條從未打開、閒置、未釘嘅舊 session 出子光球。之後新出現嘅任務列，或者 `message_count`／`last_active` 相對基準有變嘅列，先自動出一粒未釘住嘅子光球。發現沿用而家嘅平價輪詢：只比較清單上嘅 `message_count` 同 `last_active`；有變先攞該列尾頁（最多 40 行），唔好為子光球加全對話輪詢。頁面準備好之後要再播一次而家嘅清單（唔下載全文），等啟動之後第一條外面開嘅任務唔會被當成基準，釘住嘅子光球亦唔使等下一次清單變化先出現。可見子光球最多 4 粒（R-SO-02）；再多就第 5 個位係「+N」，Ctrl+撳開該 bot 嘅 session picker。啱啱建立或者打開嘅 session 一定佔一粒可見光碟並打開面板；讓位俾最舊嗰粒未釘、未活動嘅子光球入「+N」。4 粒都釘住時仍然顯示新嗰粒。次序係釘選先，然後按建立時間，狀態唔好令佢哋跳位。已封存嘅列（清單標咗封存）要收起未釘同釘住嘅子光球，並從 config 刪走個 pin。未釘嘅列如果之前喺清單出現過而家冇咗，都收起。釘住嘅唔好因為唔喺最近 100 條清單而刪 pin：要先按 id 去 GET，只有伺服器話唔存在或者已封存先至刪（R-SO-11）。第一份清單未到、清單請求失敗、或者啱啱建立而下一份清單未包括，都唔好刪 pin。自動出子光球再加一條（Devon 2026-11-25）：`source` 或者 `created_source` 係 `kanban` 或 `cron`（唔分大小寫；舊伺服器冇 `created_source` 就只睇 `source`）嘅列，唔會因為新 id，或者 `message_count`／`last_active` 相對基準有變，而自動出子光球，即使該列 busy、等緊回覆或者等緊批准。釘選（`pinned`）同人手拎出（`forced`，R-SO-10）仍然出。呢條只喺 `reconcileSuborbs` 計 `wanted` 時用（`wanted = pinned || forced || (!automated && (isNew || moved))`），唔好喺 `eligibleSuborb` 濾走，session 選單先至繼續列到佢哋。唔好用伺服器 `exclude_sources` 藏起呢啲列。Kanban 每次任務行都係新 session id，所以唔加呢條會出好多子光球。
- 來源：Devon（2026-10-29；2026-11-25：Kanban／cron 唔自動出子光球）。
- 驗收（盒）：模擬清單第一次唔出舊任務；新 id 出一粒；封存同 `標題_202610271200` 唔出；`message_count` 冇變就唔再取訊息；多過 4 粒先出「+N」。
- 驗收（單元）：`suborb-auto.test.js`。新 Kanban 列唔自動出；Kanban 列 stamp 有變唔自動出；淨係 `created_source` 係 kanban 唔自動出；等緊答／批准（`pending`）或者 busy 嘅 Kanban 列都唔自動出。cron 同一套。人手 `forced` 出未釘嘅子光球；釘選喺第一份清單同之後 stamp 有變都仲喺。`api_server` 新列仍然自動出。`eligibleSuborb`／`pullOutCandidates` 仍然包含 Kanban／cron 列。Rust：`session_rows_keep_created_source_when_the_server_sends_it`、`session_choice_forwards_created_source_and_omits_it_when_absent`；清單請求冇 `exclude_sources`。
- 狀態：❓ / ❓（單元測試）。

**R-SO-07** 釘選。Ctrl+右撳子光球（穿透規則同主光球，見 R-CT-02）出「釘住」或「取消釘住」。面板 header 同一個掣。只有釘選、取消釘選、該 session 被封存，或者按 id 嘅 GET 話個 session 已經唔存在（R-SO-11），先寫 config.json 頂層 `suborb_pins`（profile → session id 陣列），用 splice，唔改 session id、explicit、anchor 同其他鍵。取消到空就刪走個鍵，檔案返到未釘之前嘅位元組。未釘選嘅子光球，只可以喺面板已經收起、任務完成（唔再思考、唔再等答，而且尾頁已 settle 或 session 已結束）兼 Devon 已讀（面板打開過）之後，再過 3000ms 先收起。3000ms 由收起面板嗰下開始計。面板開住、輸入框有焦點、或者輸入框有字，都唔好收。3 秒到就要再算一次，唔好等下一次清單變化。尾頁最後一行仲係用戶、bot 未答完，子光球保持運行弧。例外（2026-11-13）：伺服器已經話個 session 唔忙、亦冇活躍 run，尾句係用戶都當已 settle，運行弧停；未釘、面板收埋、已讀，就跟上面 3 秒收起。伺服器仍然話忙就繼續轉。釘住嘅留低，即使已讀同完成；閒置時唔再轉。已讀之後再有新 `message_count` 就當未讀，子光球再出。未釘選嘅子光球收起之後先至有新訊息，黃點（`--nous-yellow`）留到用戶再開嗰塊面板。收起、catch-up（包括 R-PL-01 計劃檔回讀）、或者 `message_count` 再加，都唔好自動當已讀（Devon 2026-11-13）。
- 來源：Devon（2026-10-29）。
- 驗收（盒）：釘一次 config 只多 `suborb_pins`；取消釘選之後個鍵消失，session id 不變；面板開住唔好收；收起面板 3 秒後未釘嘅子光球消失，釘住嘅仲喺。
- 狀態：❓ / ❓（單元測試）。

**R-SO-08** 子光球點擊同外觀。預設實色、穿透（平時透明度跟主光球同一個設定，R-OB-07）；游標行近先淡，地板 `min_opacity` 0.18（目標 `min(0.18, 平時)`）；Ctrl 揸住先收到點擊；命中圈 24px，同光碟同圓心（R-SO-02），主光球照舊用自己嘅命中邊。淡出時間係 R-PL-04 嗰條 280ms `cubic-bezier(.3,.6,.2,1)`，唔好改計劃揭示曲線本身。顏色用該 bot 自己嘅色。未釘係虛線圈，釘咗係實線圈。活動：思考／運行中先轉 1.2s 弧；閒置唔轉。角標一次一個：等你答（澄清或批准）> 失敗 > 有計劃 > 完成未讀；閒置冇角標就冇狀態點（R-SO-02 第 8 點）。主面板 dock 或者 undock 之後，未拖過嘅子光球要按而家嘅主光球再排；拖過嘅留喺放手嘅位（R-OB-08）。主光球個面板打開時，拖過嘅子光球留喺放手嘅位，幼線仍然連住（Devon 2026-11-13 18:10 London 確認）。幼線由主光球光碟外 2px 去到子光球圓外 1px，跟幼線層嘅原點同像素比例，DPI 同視窗原點唔影響（R-OB-08）。未讀黃點透明度保持 1。扇形係預設排位。命中區唔好重疊；一個點同時喺多粒光球入面，細粒先中，一樣大就最上面嗰粒先中。收起咗嘅子光球面闆、計劃同描邊唔好畫任何邊，亦唔好裁切或者蓋住主光球嘅光暈（子光球自己冇光暈，R-SO-02）。光暈唔好被殼、clip 或者任何容器邊界切成直線。
- 來源：Devon（2026-10-29）。
- 驗收（盒）：冇 Ctrl 撳子光球，後面收到；Ctrl+撳開該 session 面板；近距目標透明度係 0.18，遠距係平時透明度（預設 1）；主光球淡出仍然係 R-OB-05 嘅 160ms。
- 狀態：❓ / ❓（單元測試）。

**R-SO-09** 子光球面闆。Ctrl+撳子光球開嘅面板同普通 bot 面板一樣可以打字、循環「一般／Plan／旁問」、摺疊工具、出批准卡同澄清卡、停止、steer／排隊。撰寫模式每塊面闆各自記住。喺一塊面闆撳 Shift+Tab 或者撳掣，只會轉嗰一塊，Bot Chat 同其他子光球面闆唔郁。Bot Chat 照舊用嗰個 bot 嘅 `compose_mode`（R-MD-07），切換只寫嗰個鍵。子光球面闆嘅模式經 `set_suborb_mode` 存喺 config.json 頂層 `suborb_modes`（`{profile: [[session_id, mode], …]}`，mode 只可以係 `general`／`plan`／`btw`，一般都會存低），只 splice 呢一個鍵；從來冇轉過子光球模式嘅 config.json 要逐個 byte 一樣。重開 overlay 或者再開嗰個子光球，用返存低嘅模式；冇存就跟 bot 嘅 `compose_mode`。每個 profile 最多存 32 個，超出就刪最舊；寫入時順手刪走已經唔喺 session 清單嘅 session 同已經唔喺名單嘅 profile；讀取時唔合法嘅 profile、session 或模式一律略過，唔會令設定讀唔到。送出打去該 session，唔寫主光球 pin，唔切斷主光球嗰條串流。批准仍然只得「批准（一次）」同「拒絕」，唔自動批准，唔對應 `/yolo`。多過一個子光球面闆要喺工作區入面錯開（唔好伸入工作列），保持完整面板高度（工作區矮過嗰個高度就用工作區高度）。下一步會推出工作區或者壓矮張卡，就返到頂或者轉去左邊再排。開住嘅面板要畫喺光球上面。每塊子光球面闆自己嗰粒收埋咗嘅標題光球唔好蓋住「關閉」。新開嘅子光球面闆要逐塊移 36px，唔好疊喺同一個座標。成串都由第一塊開住嘅子光球面闆嘅位置起計（唔係每塊自己粒光球嘅位置），所以轉欄之後一樣係完整 36px；一邊排完就喺起點另一邊繼續（S23：轉欄後只移約 10px）。Esc 先收起有焦點嘅面板；冇焦點就收起最上面嗰塊，包括仍然開住嘅主面板。已經收起嘅子光球唔好再食呢下。計劃檔回讀跟 R-PL-01：回合結束用 `open_suborb` 再讀呢條 session，只睇最新一輪；唔好因此當已讀，唔改釘選，唔改呢塊嘅撰寫模式，唔改輸入文字同捲動位置。子光球收起時要一齊拆走計劃預覽、面板同 hit，包括搬咗出去嘅 `plan-hit-host`。面闆可以拉大／拉細，所有子光球面闆共用 `panel_sizes._suborb` 一個大小（R-PN-09，2026-11-16）。
- 來源：Devon（2026-10-29）。
- 驗收（盒）：子光球送出嘅 profile 同 session 係該任務；config 嘅 session id 不變；主光球 Bot Chat 嘅串流唔會因為子光球停止而被 abort。
- 狀態：❓ / ❓（單元測試）。

**R-SO-10** 拎舊 session 出嚟做子光球（Devon 2026-10-30；2026-11-02 改做一張合併清單）。主面板嘅 session 揀選器係一張自己畫嘅下拉清單（原生 `<select>` 嘅 option 放唔入掣，所以佢只係留喺背後做值），樣同高度同以前一樣，旁邊仍然有「＋」開新 session；冇另外嘅拎出掣。清單浮喺對話上面、唔出面板外，命中區跟面板；現時嗰條有標記（粗字加左邊藍線）。撳一行或者用 ↑／↓／Home／End 揀再撳 Enter，就同以前揀 session 一樣（`select_session`）；Esc、Tab 或者焦點離開就收起。合資格嘅行喺右邊有一粒細 icon 掣，冇字，tooltip「拎出做子光球」，aria-label「拎出做子光球：標題」（→ 鍵可以移去粒掣）。合資格跟 R-SO-06：唔係 Bot Chat、唔係主光球而家綁住嗰條、未封存、唔係 `_YYYYMMDDHHMM`／`_YYYYMMDDHHMMSS` 結尾嘅 renew 封存列。Kanban 同 cron 自動建立嘅列都係合資格，可以人手拎出做未釘嘅子光球；釘選咗嘅重開要返（R-SO-11）。撳 icon 唔會同時揀嗰行：佢用 R-SO-06「啱啱建立或者打開嘅 session 一定佔一粒可見光碟並打開面板」嗰條路，開一粒未釘嘅子光球同佢嘅面板。主面板留喺 Bot Chat：唔叫 `select_session`，config.json 嘅 `session_id`、explicit、anchor 位元組唔變；唔 POST `/api/sessions`；唔寫 config，除非之後 Devon 自己釘住（R-SO-07）。清單太長就喺 240px 入面捲，每行保持一行高（26px），唔壓扁。喺 session 清單或者斜線選單上面捲滾輪（捲 session 清單或者斜線選單），只捲嗰張清單，唔會捲對話（Devon 2026-11-17）。子光球面板冇呢張清單。
- 來源：Devon 2026-10-30 17:25（倫敦）：而家冇辦法將一條靜咗嘅舊 session 變子光球；揀選器只會切主面板，啟動時已有嘅 session 當基準，永遠唔出光球。
- 驗收（單元＋盒）：清單唔包 Bot Chat／綁住列／封存／renew 名，但包 Kanban／cron 列；撳 Kanban 或 cron 行嘅拎出掣之後出未釘子光球同面板，主面板 session 唔變，冇 `select_session`、冇 POST，config 位元組一樣；釘選咗嘅 Kanban／cron 重開仍然畫出；掣冇字、24px、唔令 header 變高。
- 狀態：❓ / ❓。

**R-SO-11** 釘住嘅子光球重開之後要返嚟（2026-11-13）。`config.json` 仍然有 pin，重開 overlay 之後嗰粒子光球要畫返出嚟，主光球嘅子光球光暈同幼線一併返。最近清單只得 100 條（`GET /api/sessions?limit=100`）。釘選唔喺呢 100 條入面，啟動同每次 reconcile 都要用現有 `HermesClient` 同登入，`GET /api/sessions/{id}?profile=` 逐條補返，加落清單。唔好記錄金鑰、token 或者 Authorization。伺服器回 404，或者嗰行 `archived`，先至取消釘選。網絡、逾時、5xx 或者其他錯誤要留低個 pin，並且按 1s、2s、4s、8s、16s、之後 30s 再試，唔好當佢刪咗。Overlay 自己建立嘅 `api_*` session，要把畫子光球所需嘅 metadata（id、標題、source、started_at、last_active、message_count）寫入 config 頂層 `suborb_created`，只 splice 呢一個鍵，格式要兼容舊檔（冇呢個鍵照樣載入，空就唔寫）。寫入同刪除都唔好改 `suborb_pins` 或者其他鍵。`seed_session_lists` 如果某個 profile 嘅清單失敗，要寫入記錄（profile 同錯誤種類，唔好有 body 或金鑰），並且用同一個 backoff 再試；唔好靜靜 `continue`，亦唔好因此發出一份空清單。黃點留到用戶再開嗰塊面板，唔好因為重開或者呢次回讀而當已讀。補 pin、重試清單，都唔好把第一份伺服器清單入面未釘嘅舊列變成子光球（R-SO-06）。拖過嘅子光球留喺 `orb_positions` 嘅放手位置。幼線仍然永遠見得到：一條 bot 色 1px、0.6，由主光球外 2px 到子光球外 1px（R-OB-08）。
- 來源：Devon（2026-11-13）：mt-orch 釘住 `20261110_221455_d3abe7` 同 `api_1794591121_502fdcfc`，重開之後兩粒都冇畫，主光球冇子光球光暈，但 config 仍然有兩個 pin。
- 驗收（單元）：模擬重開之後，唔喺最近 100 條嘅釘選仍然畫出；`api_*` 嘅 metadata 重開之後仲喺；清單失敗會再試而且唔刪 pin；404 同 archived 先至取消釘選。
- 狀態：❓ / ❓（單元測試）。

**R-SO-12** 收埋嘅子光球收到回覆，要彈同主光球一樣嘅預覽膠囊（Devon 2026-11-26：「子光球都要彈預覽膠囊，修好遮罩就得」）。子光球 session 收埋（唔係 panel）時，回覆、工具進度同完成都走 `showToast`：24 小時 `HH:MM`，約 5 秒（`TOAST_MS`），睇得見但穿透，Ctrl+撳先展開成面板（R-SS-05、R-MD-05）。殼仍然係記住嘅面板大細（`panel_sizes._suborb`），可見形狀只可以係膠囊（320×44，圓角係高度一半）：`clip-path` 跟錨點剪出膠囊，玻璃同 `#0000f2` 細環跟住個形，唔可以係 `none`，亦唔可以露出成塊面板嘅磨砂玻璃同藍邊。`releaseSuborbGlow` 只可以作用喺真係休息緊嘅子光球（`data-state` 係 `orb`，而且唔係開緊、變形緊、收緊）；膠囊、面板、開緊、變形、收合都唔可以拆走 clip。`placeSuborbShell`、`layoutShell`、`renderSuborbs` 再擺位（扇形、reconcile、拖過嘅殼）都要保留或者按新錨點重算膠囊 clip 同環。重複嘅工具 toast 只係重開 5 秒計時，唔好拆遮罩。膠囊收返光球之後要返休息樣：冇殘留細環、冇磨砂；幼線仍然唔連去動畫中、螢幕角、(0,0)、(8,8) 或者未擺位嘅子光球（R-OB-08、R-PN-11）。四邊（上、下、左、右；start／end 錨）同主光球同一條：start 左 padding 52px、字由左讀；end 右 padding 52px、`row-reverse`。層次同主光球膠囊一樣：殼同字都係 z-index 3（`.morph[data-state="pill"]`），高過休息光球（主 1、子 2），低過面板（6），所以隔籬光球唔會蓋住膠囊玻璃。命中係 `pill:` 可見膠囊，唔好因為子光球而改回光碟命中，亦唔好發成塊面板。
- 來源：Devon 2026-11-26。System Architect（mt-orch）回覆時，收埋嘅子光球彈出約 617×978 嘅磨砂玻璃框（記住嘅 `_suborb` 面板），膠囊字只喺左下。
- 驗收（單元）：`suborb-events.test.js`「R-SO-12」。膠囊 clip 唔係 `none`，可見 320×44；`releaseSuborbGlow` 對 pill 係 no-op；`placeSuborbShell`／`layoutShell`／`renderSuborbs` 會保住 clip。休息子光球仍然拆 clip（光暈唔被面板殼裁）。幼線測試仍然跳過 pill、動畫中、角、(0,0)、(8,8)。
- 狀態：❓ / ❓（單元測試）。

**R-NS-01** 每個 bot 面板同子光球面闆有一粒細嘅「＋」圖示掣（24px 見方，同標題列其他控制一樣嘅框同字色），tooltip（`title`）同 `aria-label` 都係「開新 session」。主面板放喺 session 選單隔籬同一行；子光球面闆冇選單，就放喺標題列「釘住」左邊。唔可以用成行闊嘅文字掣，亦唔可以令標題列或者選單嗰行變高。鍵盤 Tab 去到，Enter／Space 撳得；撳咗喺 composer 頂出標題表格（`aria-expanded` 跟住變），焦點去標題輸入。**通則：面板入面嘅控制一律係細圖示掣加 tooltip，唔好用大文字掣。** 撳咗可以打可選標題；留空就用 `<bot 名> 任務 YYYY-MM-DD HH:MM:SS`。同一秒再建立就加 ` (2)`。經 gateway `POST /api/sessions`（`source: api_server`，Hermes 0.22.5 已有呢條，同 session picker 嘅建立路徑一樣）開一條新 session，然後開做未釘住嘅子光球面闆。Devon 可以之後先釘。
- 來源：Devon（2026-10-29）。
- 驗收（盒）：「＋」同 session 選單同一行，標題列高度同改之前一樣；撳掣之後 gateway 收到一次建立；新子光球出現而且未釘；config 冇 `suborb_pins` 呢條，主光球 session id 不變。
- 狀態：❓ / ❓（單元測試）。

**R-NS-02** 開新 session 唔好改主光球嘅 Bot Chat 綁定，唔好把主面板轉去新列。主面板打 `/new`（可帶標題）同撳「開新 session」係同一條路：開一條未釘住嘅子光球並打開佢個面板，唔好再 pin 主光球。Bot Chat 已經結束都要行到 `/new` 同其他 client 指令，唔好先被「已結束」擋住。淨係 `/new`、後面冇標題，撳一次 Enter 就建立。標題同選單唔好顯示 `Continue previous conversation`，亦唔好加「（已閂）」。建立失敗一定出一句錯誤（橫額，同埋發起嗰塊面板嘅一句說明），唔好靜靜失敗，亦唔好寫入金鑰或者 body。
- 來源：Devon（2026-10-29）。
- 驗收（盒）：建立前後主光球 `session_id`／`session_explicit`／`session_anchor` 位元組不變；畫面冇 `Continue previous conversation`，亦冇「（已閂）」。主面板打 `/new 標題` 之後主光球仍然係 Bot Chat，新標題出現喺未釘住嘅子光球。
- 狀態：❓ / ❓（單元測試）。

- 驗收：盒錄影＋Windows 真點擊仍要另做。**本檔 §1–§11 全部項目照樣要過。**
- 狀態：❓ / ❓。

---

## 12a. 架構（R-AR）

**R-AR-01** 所有 Hermes 網絡（REST、WebSocket、登入續期、重連）只可以經 `HermesClient`（`src-tauri/src/client/mod.rs`）。`lib.rs` 同 Tauri 指令只叫 client 嘅有型別方法，唔自己砌 URL、唔直接用 `reqwest` 打 Hermes、唔自己開 WebSocket。
**R-AR-02** 每條路徑、RPC 方法名、伺服器請求名同事件名只寫喺 `client/endpoints.rs` 一個地方。
**R-AR-03** 埠號只喺 config 預設（`config::DEFAULT_DASHBOARD_PORT` = 9119，同 config 預設地址）出現；client 同指令唔可以 hard-code 埠或主機。
**R-AR-04** Overlay 完全唔再打舊 gateway（8642）：對話、看板、拖卡、profile 名單、setup 都唔打，連 `GET /health` 都冇（2026-11-03）。`gateway_legacy.rs` 已刪。`hermes.rs` 剩低嘅舊 8642 HTTP 函數（`/v1/runs`、`/p/<profile>/api/…`、`/health`）全部係 `#[cfg(test)]`，唔會入 build 出嚟嘅程式，只係俾共用 parser 做測試。`client/` 以外嘅程式碼唔發任何網絡請求。舊句「仲要用舊 gateway 嘅嘢只可以放喺 `gateway_legacy.rs`……剩低只有 setup 搵 profile 嘅 `/health` 提示」**已取代**。
**R-AR-05** 示範模式（假 Bot、唔連伺服器）只可以用啟動參數開：`hermes-overlay --demo`，或者環境變數 `HERMES_OVERLAY_DEMO=1`（`true`／`yes`／`on` 都得）。設定冇示範開關，config.json 冇任何值會開示範；舊規則「Gateway 位址留空（或者填 demo）就係示範」**已取代**。冇 config.json 嘅第一次啟動唔再跌入示範：照連 Dashboard，再打開設定出 setup 橫額。示範期間「示範模式（--demo）」橫額一直留住，唔會好似其他 info 橫額咁自己收起。
- 來源：Devon（2026-11-03，「示範模式冇得用 CLI 搞掂咩? 點解要放界面?」「岩」）。
- 驗收：單元 `demo_mode_is_only_the_launch_flag`；盒：`--demo` 開到示範（橫額「示範模式（--demo）」，假 Bot），唔帶參數就係正常 9119。
**R-AR-06** 設定冇「Gateway 位址」、每個 Bot 嘅「專用位址」同「API 金鑰」格。「Kanban server」（`kanban_base_url`）就係對話、看板同名單嘅 Dashboard 地址；留空就用 config 預設 `http://127.0.0.1:9119`（`config::default_dashboard_origin`），唔再由 gateway host 加 9119 推（舊句「預設用 gateway 嘅 host 加埠 9119」**已取代**）。Profile 名只由 9119 經 `HermesClient` 讀：用 Dashboard 登入嘅 `GET /api/profiles`（`native_profiles`：native token 用 Bearer；帳號密碼登入用 session cookie，cookie 過期就用已存密碼重新登入一次），或者已存 dashboard session token（`session_token_profiles`，即係以前嘅 `hermes::list_dashboard_profiles`，已搬入 `client/kanban.rs`），加本機 `~/.hermes`。每個 bot 嘅 API 金鑰唔再讀亦唔再寫；移除 Bot 仍然刪佢舊嘅鑰匙圈項目。舊 config.json 嘅 `gateway_base_url` 同每個 bot 嘅 `base_url` 照讀、唔用、唔報錯，儲存時原樣寫返（冇改嘅儲存位元組一樣）；新檔唔會有呢兩個鍵。R-PF-01 嘅「未有 API 金鑰」提示、R-PF-02／SPEC §4.4–4.6 嘅「隱藏唔刪 key」、R-AD-07 嘅 `.key-missing` 同 R-SY-09 嘅金鑰提示都**已取代**（冇金鑰格）。
- 來源：Devon（2026-11-03，「乜野格???」之後揀拎走兩格同 `/health`）。
- 驗收：單元 `the_app_makes_no_gateway_calls`、`old_gateway_and_bot_address_keys_load_and_save_unchanged`、`origin_is_the_field_or_the_config_default_never_the_gateway`、setup.test.js「settings have no gateway address, per-bot address or API key, and no demo switch」；CI `no-gateway-calls`（windows-clickthrough 嘅 8642 假伺服器一個請求都冇收到）；盒：設定頁冇兩格，正常 9119 登入同對話照行，8642 stand-in 0 請求。
- 一次性搬遷（2026-11-03，Devon 揀）：讀 config 時，如果「Kanban server」（`kanban_base_url`）係空，而舊 `gateway_base_url`（冇就用第一個有值嘅 bot `base_url`）有值又唔係 `demo`，就攞舊 gateway 嘅 scheme 同 host，配 config 預設 dashboard 埠（`DEFAULT_DASHBOARD_PORT`，9119，唔寫死 IP），經正常 config 儲存寫入一次，同時寫標記 `"kanban_base_url_from_gateway": true`。之後永遠唔再搬（欄位已經有值；就算之後清空，標記都擋住）。有值嘅欄位唔會改；舊鍵原樣保留；冇舊 gateway 就保持空（即 `127.0.0.1:9119`）；`--demo` 唔寫 config；冇 config.json 唔會開新檔。例：Devon 部手提 `http://10.10.24.33:8642` → `http://10.10.24.33:9119`。舊句「升級之後要喺 Kanban server 填一次 9119 地址」**已取代**。
- 驗收：`config::dashboard_from_legacy_gateway`／`migrate_legacy_gateway`／`load_and_migrate` 單元測試：手提形狀 → 正好 `http://10.10.24.33:9119`；有值唔郁、檔案位元組唔變；冇舊鍵（或者 `demo`、壞位址）保持空、檔案唔變；行兩次第二次位元組一樣，之後冇改嘅儲存都一樣。
- 來源：Devon（2026-11-02，「你地冇寫 class for network handling 嗎? 你地 hardcode 的嗎?」「點解可以冇 system architect」）。
- 驗收：單元測試 `the_client_module_has_no_gateway_paths`（client 代碼冇 `/v1/runs`、`8642`、`:9119`）同 `the_app_makes_no_gateway_calls`（`client/` 以外冇 `.send()`、`8642`、`/v1/`、`"/health"`，冇 `gateway_legacy.rs`，舊鍵只喺儲存原樣帶過）；review 時新增 Hermes 呼叫要經 client。
- 看板讀取、拖卡、登入（PKCE、密碼、refresh）同用 Kanban 登入讀 profile 清單已經搬入 client（`client/kanban.rs`，todo 37，R-KB-07）。舊句「已知未搬：看板讀取、登入、Dashboard profile 清單仍經 `kanban_server`／`hermes`」**已取代**。
- 2026-11-03：Dashboard session token 嗰條 profile 清單已搬入 client（`HermesClient::session_token_profiles`）；gateway `/health` 提示已刪，`gateway_legacy.rs` 已刪（R-AR-04、R-AR-06）。舊句「仲未搬：……`hermes::list_dashboard_profiles`……仍喺 `hermes.rs`」**已取代**。
- 狀態：✅(盒)；Win 未驗。

## 12b. 連線（R-CL，只行 9119）

**R-CL-01** 所有對話只經 Hermes Dashboard（`hermes serve`，預設埠 9119）：送出、串流、停止、批准、澄清、session 清單同歷史、Bot Chat 監察、新對話、子光球、斜線選單、模型、排程清單。用 REST（`/api/sessions…`、`/api/cron/jobs`、`/api/health`）同 `/api/ws` JSON-RPC。所有網絡經一個 `HermesClient`（`src-tauri/src/client/`）：一個共用 HTTP client、一條 WebSocket、地址、登入續期、斷線重連、按 profile 路由。路徑只寫喺 `client/endpoints.rs`；埠號只喺 config 預設（`config::DEFAULT_DASHBOARD_PORT`）。對話唔再要每個 bot 嘅 API 金鑰，只要 Dashboard 登入；冇金鑰唔出橫額。冇 8642 後備，亦冇任何 8642 呼叫（R-AR-04）。
- 來源：Devon（2026-11-02，「不對, 只行9119」「你地冇寫 class for network handling 嗎」）。
- 驗收（盒）：單元測試 `the_client_module_has_no_gateway_paths`；盒上真 0.22.5 serve（19119，有登入閘）、冇 8642 金鑰：送出、串流、停止、批准、澄清、手機同 overlay 同一對話都行。未登入時狀態行同氣泡寫「要登入 Hermes Dashboard（設定 → 登入）」。
- 狀態：✅(盒)；Win 未驗。

**R-CL-02** 普通送出用 `prompt.submit` 加 `queued: true`，另一部機行緊嗰輪唔會被打斷（Hermes 預設 `busy_input_mode` 係 interrupt）。回應 `queued` 時狀態行顯示「手機嗰邊行緊，排緊隊」（R-ST-05），我哋嗰輪 `message.start` 一到就變返「思考中…」。插話（steer）先至唔加 `queued`。
- 驗收（盒）：手機（第二個 WS client）行緊 40 字慢回覆時 overlay 送出：出排隊句，手機回覆完整（w1…w40），之後我哋嗰句有回覆，最後「閒置」。
- 狀態：✅(盒)。

**R-CL-03** 面板開住嘅對話，如果另一部機開始一輪，回覆即時流入一個臨時氣泡；嗰輪完咗就收走，下一次監察（≤3 秒）畫返伺服器存嘅行。唔加通知、唔寫 config.json。
- 驗收（盒）：手機送出後 15 秒內 overlay 面板見到 w1…；完咗冇重複氣泡。
- 狀態：✅(盒)。

**R-CL-04** 9119 斷咗：狀態行用平常話講「連唔到 Hermes Dashboard，等陣自動再試」，唔提 8642、唔出原始錯誤；自動重連，間隔 1、5、10、20、60 秒；有人要送嘢就即刻再試（最少隔 1 秒）。回覆中途斷線：「同 Hermes 嘅連線斷咗，回覆中斷咗。」。返嚟之後狀態變返「閒置」，可以再送。
- 驗收（盒）：停 serve → 狀態行出上面句；再開 → 閒置，送出有回覆。
- 狀態：見 RESULTS.md。

**R-CL-05** Dashboard 上每個 session（CLI、TUI、手機、Desktop）都可以送，冇「只可以睇」。取代 R-SS-08 嘅只讀同「喺 API 對話繼續」。
- 驗收：單元測試 `r_cl_05_every_source_takes_a_send_on_the_dashboard`；盒上 `tui` 來源嘅對話送出有回覆。
- 狀態：✅(盒，單元測試)。

**R-CL-06** 批准同澄清經同一條 WebSocket：伺服器發 `approval`／`clarify` 請求，overlay 出卡（批准（一次）／拒絕；選項），答案經 WS 返（`clarify.lock`）。`client.capabilities` 要喺 `gateway.ready` 之後先發，否則 0.22.5 唔記錄，請求會被收回。永遠唔自動批准。
- 驗收（盒）：APPROVE-ME → 卡 → 拒絕 → Hermes 記「denied by user」；CLARIFY-ME → 卡 → Banana → 工具結果 `user_response: Banana`。
- 狀態：✅(盒)。

**R-CL-08** 斜線指令唔可以當普通字送。`prompt.submit` 唔識讀斜線（盒 p10：`/plan …`、`/btw …` 原文入咗模型）。旁問 `/btw` 用 `prompt.btw`，答案喺 `btw.complete`，唔寫入對話；Plan `/plan` 同其他指令用 `command.dispatch`（4018 就改用 `slash.exec`）。`send` 類同 `skill` 類（`message` 非空）送出返嚟嘅 `message`（`prompt.submit`，唔再經撰寫模式包一次）。`skill` 同帶 `display` 嘅 `send`，用戶氣泡顯示 `display`；`display` 空就留返原本打嘅字（例如 `/renew …`），唔好把技能正文畫成助手回覆。其他類顯示輸出。插話用 `session.steer`（唔用 `prompt.submit`，否則會打斷嗰輪）。分支用 `session.branch_stored`，參數 `parent_session_id`（0.22.5 `methods_session.py` `_create_session`）；佢唔收 `title`（`extra="forbid"`，送咗會 4000），標題之後用 `session.title`。`/title` 用 `session.title`（live session），封存用 `session.archive`；0.22.5 嘅 `PATCH /api/sessions/{id}` 要 revision fence，冇就 409 `client_upgrade_required`。`/new`、`/reset`、`/title`、`/branch`、`/fork`、`/model`、`/stop` 喺 `complete.slash` 目錄入面標 `kind: client`，由 overlay 自己做（R-SL）。斜線選單完全同名排先，然後係開頭相同、模糊、描述（9119 目錄長，`/model` 唔可以變 `/moa`）。Hermes 喺歷史插入嘅換模型提示（`display_kind: model_switch`，`[System: The active model …`）唔顯示做用戶訊息。
- 驗收（盒）：見 RESULTS（Plan 模型收到 plan-mode 提示；旁問答案出現而且唔入歷史；插話只見用戶氣泡（冇「已加入呢一輪」）而模型收到 out-of-band 訊息；`/branch 名` 開新 session 帶住個名；`/title` 改名喺選單見到；`/model scripted` 顯示「已切換模型」、冇 `[System:` 用戶行）。
- 狀態：見 RESULTS.md。

**R-CL-07** Dashboard 唔會自己開 Bot Chat。一個 profile 完全冇 `Bot Chat` 時，第一次送出開一條（`session.create`，標題 `Bot Chat`），之後一直用佢。啟動同打開都唔開。
- 驗收（盒）：scripted profile 冇 Bot Chat，第一次送出開 `Bot Chat`，面板轉去嗰條。
- 狀態：✅(盒)。Devon（2026-11-02 18:24）：保持，面板跳去新 Bot Chat。

## 13. 回歸規則（Regression rules）

1. **每一個 build**，交美術監督審**之前**、裝 Devon 手提**之前**，都要將本檔 §1–§11 每一項重新驗一次，寫低結果（✅／❌／❓同原因）。有任何 ❌ 就唔交審、唔裝。❓ 要寫明點解驗唔到。
2. 盒驗唔到嘅 Windows 項目（R-CT-01/02/06/07、R-SS-02、R-MD-02 等），**唔可以因為盒過咗就當過**。先話俾 Devon 知，再裝手提做真點擊測試，Windows 過咗先算。
3. 光球外觀（R-OB-01、R-CR-02）每次都要同 f8cb046 並排量度，唔可以淨係睇 r24–48 或淨係目測。
4. 發俾寫 code 嗰邊（cloud agent）嘅修改單，一定要：
   - 寫明「跟 `REQUIREMENTS.md`」；
   - 列出今次要修嘅項目 ID；
   - 列出今次重新驗過嘅項目 ID 同結果；
   - 要求回覆時講明邊啲項目可能受影響、點樣自己驗過；唔准改任何「唔准改」嘅項目（R-PL-04 曲線、R-SY-03 硬件加速、R-SY-05 tag/release）。
5. 新要求或者 Devon／美術監督改咗決定：先改本檔（加 ID、來源、日期），再發修改單。舊項目唔刪，標「已取代」同寫邊項取代。
6. 唔可以聲稱美術監督批准咗佢冇批准嘅嘢；批准要寫低版本同日期。

---

## 14. 衝突同未清楚（要 Devon／美術監督裁決）

- **C-01 Session 規則（✅ 已解決，Devon 2026-10-21；2026-10-22 收窄）**：啟動同打開都唔新建 session；picker 保留；其他 session 做 sub-orb。見 R-SS-01–04、R-SS-07。**本檔取代 repo `SPEC.md` §5.2（冇 Bot Chat 就 POST 新建）、§5.5（非明確揀嘅 id 改跟最新 Bot Chat）、§5.7（送出時 404 就新建）**；§5.4、§5.6「明確選擇記住」同 R-SS-04 撞嘅部分亦以本檔為準。2026-10-21「一律忽略已儲存 id、淨係開標題 Bot Chat」同 2026-10-22 手提「config 或者 explicit 已經有嘅 session 要保留」**已取代**（Devon 2026-10-22，SESSIONS-desktop）：只有人手 explicit 先蓋過；否則開 Desktop 標題剛好係 `Bot Chat` 嗰條（通常 hidden）。標題查已經係最新 child，客戶端唔再沿 `parent_session_id`。見 R-SS-01／02／04。原本推斷 §5.5 係 b919b7f 改咗 4 個 bot 嘅原因，未證實。仲有兩點未講（見 C-15）。
- **C-02 光球參考版本（✅ 已解決，Devon 2026-10-21）**：參考 build 係 **f8cb046**。R-OB-01、R-CR-02 都同 f8cb046 並排量度。
- **C-03 排程失敗狀態「.55 核心」**：交帶嘅 Devon 要求寫「failed idle .55 core」，但 Devon 同時要求閒置同 f8cb046 一模一樣（f8cb046 排程光球閒置係 .18，v84 就係因為 .55 地板唔夾）。現行 SPEC §12.2／d8fd9b0：核心跟閒置（.18），只有紅環係實色。本檔跟後者，要確認。
- **C-04 repo SPEC 自己撞**：§2.8 仲有舊嘅「計劃 240ms `cubic-bezier(.2,.8,.2,1)` scaleX」，§6.8 係 280ms `(.3,.6,.2,1)`；§12.1 寫排程 glyph `#616191` 字重 600，§12.2 寫 glyph `var(--bot)`、冇 `#616191` override。要清走舊條文。
- **C-05 文字墨色**：SPEC §10.2 寫介面墨色 `#000091`、正文 `#1a1a1a`；美術監督 PR3c 寫文字一律 `#0000f2` 或 `#14142b`。要定 `#000091`／`#1a1a1a` 仲用唔用。
- **C-06 收合時間**：PR 內文舊講法「≤360ms」，SPEC §2.9 逐邊釘死（右 300、左 316、下 266、上 300ms，可見 300–333ms），美術監督 PR3c 有計劃 ≤500ms，仲有後備 (b) 382ms。本檔已全部列入 R-PN-05，但後備 (b) 幾時用要美術監督定。
- **C-07 README 過時**：README「游標同穿透」仲寫「預設成個 overlay（包括面板）穿透、游標行近就淡出」，同 Devon 嘅 Ctrl 規則（面板預設實色可撳）相反；外觀段仲寫螢光黃 `#edff45`、面板 76%。建議 README 跟本檔更新（要 Devon 批准先改 repo）。
- **C-08 隱藏啟動**：SPEC §1.12 要求 `visible: false` 隱藏啟動，但 CLICKTHROUGH-DIAG 指出 Windows 穿透壞咗嘅改動正正包括隱藏啟動、`set_decorations(false)`、`show()`＋`set_focus()`、16ms 重寫 exstyle 同 tao 打交（只寫 `WS_EX_TRANSPARENT`，冇 `WS_EX_LAYERED`、冇 `SWP_FRAMECHANGED`）。如果修穿透要改返啟動方式，SPEC §1.12 要跟住改；R-CT-01 優先。
- **C-09 關閉掣例外**：PR 內文舊版話 Ctrl 揸住時關閉掣 36px 內仍然撳得；現行 SPEC §1.7 同 Devon 規則係 Ctrl 揸住時關閉掣都穿透。本檔跟現行。
- **C-10 計劃視窗位置**：Devon 講「貼右邊」；SPEC 加咗「右邊放唔落就貼左」。本檔保留後備，要確認。
- **C-11 HUD 角標顏色**：PR 內文寫「實色藍」，SPEC／美術監督 PR3b 寫 `rgba(0,0,242,.4)`。本檔跟美術監督。
- **C-12 Ctrl 0ms 競賽**：Ctrl 撳落同一刻（0ms）撳光球間中唔中，一直當「已知盒測時序」。Devon 冇講可以接受；要定係咪當唔過。
- **C-13 R-SS-06 主動訊息**：未定點做（Hermes 推送定 overlay 輪詢），亦未有驗收時限，本檔暫定 ≤10s。
- **C-14 本檔同 repo SPEC.md 嘅關係（已定）**：repo 一直有 `SPEC.md`（自稱 Devon 需求嘅單一依據）同 `AGENTS.md`（要求改動前逐條核對），所以唔係「冇 MD」。問題係：SPEC.md 有條文同 Devon 嘅規則撞（例如 C-01 嘅 §5.2／5.5／5.7），而且以前發俾 cloud agent 嘅修改單冇要求逐條重驗。**而家兩份撞就以本檔為準**；SPEC.md 只做實作細節參考。
- **C-15 Session 規則未講清嘅位**：(a) 冇符合條件嘅 Bot Chat（又唔准新建）時，主光球面板應該顯示乜（建議：空狀態「未有 Bot Chat」，唔自動揀其他 session）？(b) 喺 picker 手動揀咗另一條，然後 Bot Chat 有新訊息（例如 cron），面板應唔應該轉返 Bot Chat？本檔暫時當唔轉，只出預覽膠囊（SPEC §5.8）。(c) SUBORB-SPEC 原本只係 Task session 自動出 sub-orb、最多顯示 5 粒加「+N」；Devon 新講法係「其他 session 每條一粒」，要同美術監督對清楚，係咪全部 session 都出。
- **C-16 光球預設透明度（✅ 已解決，Devon 2026-10-22）**：Devon 2026-10-08 嘅規則係游標行近光球先淡出，平時實色。整合本檔時誤寫成「光球預設半透明」（R-CT-02、R-CT-03，同 SPEC §1.1–1.3、README「游標同穿透」嗰兩句）。而家以 R-OB-05 為準：平時實色，72px 內先淡，Ctrl 揸住近光球返實色，穿透範圍仍然係 12px。面板規則唔變。README 呢兩句同一日改，唔再等另外批准。f8cb046 閒置 .18 係游標行近嘅地板，唔再係平時樣。
