import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { logQuietRefreshFailure, openHistory, schedulePlanFileCatchUp } from "./history-open.js";
import { composeBubble, composeModeLabel, composeModeWire, composeSkipsBusyQueue, dismissPlan, focusPlan, latestPlan, latestTurnPlan, looksLikePlan, nextComposeMode, notePlans, offeredComposeModes, planBodyLead, planChipText, planDemoMarkdown, planFileCaughtUp, planForPanel, planNeedsFileCatchUp, plansIn, planTask, planTextHash, planTitle, planView, rememberPlan } from "./plan.js";
import { gatewayDown } from "./reconnect.js";
import { continueLiveTurn, finishLiveBubble } from "./sessions.js";

const PLAN_PATH_WIN = String.raw`C:\Users\freez\Desktop\MetaTrader Workbench\.hermes\plans\2026-11-11_013841-runtime-gate-status.md`;

/** A bot row that carries a same-turn write_file plan (hermes.rs attach_plan). */
function filed(text, content, path = ".hermes/plans/2026-11-17_170300-ship.md") {
  return { role: "bot", text, plan: { path, content } };
}

/** A loaded thread that has already painted once (history recorded). */
function loadedThread(messages, sessionId = "s1") {
  const thread = { messages, loaded: true, sessionId };
  notePlans(thread);
  return thread;
}

test("plan titles and the /plan task still parse", () => {
  const body = planDemoMarkdown("整理設定");
  assert.equal(planTitle(body), "整理設定 Implementation Plan");
  assert.equal(planBodyLead(body, "計劃"), body);
  assert.equal(planBodyLead(body, planTitle(body)), body);
  assert.equal(planBodyLead("正文", "v25 replace test"), "# v25 replace test\n\n正文");
  assert.equal(planTitle("收到，我再諗。"), "計劃");
  assert.equal(planTask("/plan 整理設定"), "整理設定");
  assert.equal(planTask("/planet"), null);
  assert.equal(planTask("hello"), null);
});

test("R-PL-01 (Devon 2026-11-17): chat text alone is never a plan", () => {
  const goal = "# 筆記\n\n**Goal:** 對齊面板\n\n- 第一步\n- 第二步";
  const implementation = "# Ship Implementation Plan\n\n- a\n- b";
  const fenced = ["```markdown", "# 整理設定 Implementation Plan", "", "**Goal:** 對齊面板", "```"].join("\n");
  const planFence = ["```plan", "# 只得標題", "", "下一步", "```"].join("\n");
  const pathHeading = "# 已寫\n\n`.hermes/plans/2026-10-15_120000-setup.md`";
  const pathLong = `${"先在原路徑重建 worktree，分支用現有的 hermes/mt5-ea-wrappers。".repeat(5)}\n${PLAN_PATH_WIN}`;
  assert.ok(pathLong.length >= 200);
  const slashReply = "呢份計劃會先改設定畫面，再核對每個 profile 嘅圓球顏色、光暈同預覽面板。";
  for (const text of [goal, implementation, fenced, planFence, pathHeading, pathLong, planDemoMarkdown("舊")]) {
    assert.deepEqual(plansIn([{ role: "user", text: "幫手睇睇" }, { role: "bot", text }]), [], text.slice(0, 30));
  }
  // A /plan turn followed by a long reply is not a plan without the file either.
  assert.deepEqual(plansIn([{ role: "user", text: "/plan 新", command: "plan" }, { role: "bot", text: slashReply }]), []);
  assert.equal(latestPlan([{ role: "user", text: "hi" }, { role: "bot", text: goal }]), null);
  // No 「計劃檔內容唔在對話紀錄裡面。」 summary any more: a path-only summary opens nothing.
  const found = plansIn([{ role: "user", text: "寫計劃", command: "plan" }, { role: "bot", text: `詳細計劃已寫好。\n\n${PLAN_PATH_WIN}` }]);
  assert.deepEqual(found, []);
});

test("only a same-turn write_file plan with content is a plan", () => {
  const file = "# Runtime Gate Status\n\n**Goal:** 補回缺失的 health 檔。\n";
  const messages = [
    { role: "user", text: "寫計劃", command: "plan" },
    { role: "tool-run", text: "用咗 1 個工具 · write_file" },
    filed("詳細計劃已寫好。", file, PLAN_PATH_WIN),
  ];
  const found = plansIn(messages);
  assert.equal(found.length, 1);
  assert.equal(found[0].fromFile, true);
  assert.equal(found[0].markdown, file);
  assert.equal(found[0].title, "Runtime Gate Status");
  assert.equal(found[0].index, 2);
  // Empty content, a non-plan path, or a live bubble do not count.
  assert.deepEqual(plansIn([filed("x", "")]), []);
  assert.deepEqual(plansIn([filed("x", "# A", "notes/a.md")]), []);
  assert.deepEqual(plansIn([{ ...filed("x", "# A"), live: true }]), []);
  assert.equal(latestTurnPlan(messages).key, found[0].key);
  assert.equal(latestTurnPlan([...messages, { role: "user", text: "多謝" }, { role: "bot", text: "# 唔係計劃\n\n**Goal:** x" }]), null);
});

test("an ordinary structured reply in a loaded session does not open the plan window", () => {
  const thread = loadedThread([{ role: "user", text: "hi" }, { role: "bot", text: "ok" }]);
  thread.messages.push({ role: "user", text: "整理吓" });
  thread.messages.push({ role: "bot", text: "# 筆記\n\n**Goal:** 對齊面板\n\n```markdown\n# 內文\n```\n\n.hermes/plans/x.md" });
  assert.equal(notePlans(thread), false);
  assert.equal(planForPanel(thread), null);
});

test("a new same-turn write_file plan in the latest turn opens; history does not", () => {
  const old = filed("舊計劃已寫好。", "# 舊計劃\n\n- a");
  const thread = loadedThread([{ role: "user", text: "/plan 舊", command: "plan" }, old]);
  // History (first load, restart, reopen) records the plan but leaves it shut.
  assert.equal(planForPanel(thread), null);
  thread.messages.push({ role: "user", text: "/plan 新", command: "plan" });
  thread.messages.push(filed("新計劃已寫好。", "# 新計劃\n\n- b", ".hermes/plans/new.md"));
  assert.equal(notePlans(thread), true);
  assert.equal(planForPanel(thread).title, "新計劃");
  assert.equal(notePlans(thread), false);
});

test("an older plan never reopens on a later ordinary turn", () => {
  const thread = loadedThread([{ role: "user", text: "hi" }]);
  thread.messages.push({ role: "user", text: "/plan 舊", command: "plan" });
  thread.messages.push(filed("寫好。", "# 舊計劃"));
  notePlans(thread);
  assert.equal(planForPanel(thread).title, "舊計劃");
  dismissPlan(thread);
  assert.equal(planForPanel(thread), null);
  thread.messages.push({ role: "user", text: "多謝" });
  thread.messages.push({ role: "bot", text: "# 好\n\n**Goal:** 收工" });
  assert.equal(notePlans(thread), false);
  assert.equal(planForPanel(thread), null);
  // A history reread with the same rows changes nothing either.
  thread.messages = thread.messages.map((row) => ({ ...row }));
  assert.equal(notePlans(thread), false);
  assert.equal(planForPanel(thread), null);
  // 睇計劃 is the only way back.
  const [plan] = plansIn(thread.messages);
  focusPlan(thread, plan.key);
  assert.equal(planForPanel(thread).key, plan.key);
});

test("an older plan does not open on a session switch, and dismiss is per session", () => {
  const thread = loadedThread([{ role: "user", text: "hi" }], "a");
  thread.messages.push({ role: "user", text: "/plan A", command: "plan" });
  thread.messages.push(filed("寫好。", "# 計劃 A"));
  notePlans(thread);
  assert.equal(planForPanel(thread).title, "計劃 A");
  dismissPlan(thread);
  assert.equal(planView(thread).dismissed, planView(thread).seen.values().next().value);
  // Switch to session b, whose history already has a plan in its latest turn.
  thread.sessionId = "b";
  thread.messages = [{ role: "user", text: "/plan B", command: "plan" }, filed("寫好。", "# 計劃 B", ".hermes/plans/b.md")];
  assert.equal(notePlans(thread), false);
  assert.equal(planForPanel(thread), null);
  const [planB] = plansIn(thread.messages);
  focusPlan(thread, planB.key);
  assert.equal(planForPanel(thread).title, "計劃 B");
  // Back to a: still dismissed there, and b's open plan did not leak.
  thread.sessionId = "a";
  thread.messages = [{ role: "user", text: "/plan A", command: "plan" }, filed("寫好。", "# 計劃 A")];
  notePlans(thread);
  assert.equal(planForPanel(thread), null);
  thread.sessionId = "b";
  thread.messages = [{ role: "user", text: "/plan B", command: "plan" }, filed("寫好。", "# 計劃 B", ".hermes/plans/b.md")];
  assert.equal(planForPanel(thread).title, "計劃 B");
});

test("a fresh thread hands its plan state to its first session id", () => {
  const thread = loadedThread([], "");
  thread.messages.push({ role: "user", text: "/plan 新", command: "plan" });
  thread.sessionId = "created";
  thread.messages.push(filed("寫好。", "# 新"));
  assert.equal(notePlans(thread), true);
  assert.equal(planForPanel(thread).title, "新");
  assert.equal(thread.planViews.has(""), false);
});

test("nothing opens before the session loads, and the cache never shows another session's plan", () => {
  const thread = { messages: [{ role: "user", text: "/plan", command: "plan" }, filed("寫好。", "# 計劃")], loaded: false, sessionId: "s1" };
  assert.equal(notePlans(thread), false);
  assert.equal(planForPanel(thread), null);
  thread.loaded = true;
  notePlans(thread);
  const [plan] = plansIn(thread.messages);
  focusPlan(thread, plan.key);
  const cached = rememberPlan(thread);
  assert.equal(cached.key, plan.key);
  assert.equal(cached.sessionId, "s1");
  // Before a reload the cache can paint for the same session only.
  thread.loaded = false;
  thread.messages = [];
  assert.equal(planForPanel(thread).key, plan.key);
  thread.sessionId = "s2";
  assert.equal(planForPanel(thread), null);
  thread.sessionId = "s1";
  dismissPlan(thread);
  assert.equal(planForPanel(thread), null);
  // A loaded session with no open plan clears the cache.
  thread.loaded = true;
  assert.equal(rememberPlan(thread), null);
  assert.equal(thread.planCache, null);
});

test("睇計劃 clears a dismiss so the same plan shows again", () => {
  const thread = loadedThread([{ role: "user", text: "/plan", command: "plan" }, filed("寫好。", planDemoMarkdown("再開"))]);
  const [plan] = plansIn(thread.messages);
  assert.equal(planForPanel(thread), null);
  focusPlan(thread, plan.key);
  assert.equal(planForPanel(thread).key, plan.key);
  dismissPlan(thread);
  assert.equal(planForPanel(thread), null);
  assert.equal(notePlans(thread), false);
  assert.equal(planForPanel(thread), null);
  focusPlan(thread, plan.key);
  assert.equal(planForPanel(thread).key, plan.key);
});

test("the sub-orb tail badge still uses the text check, which never opens a plan", () => {
  assert.equal(looksLikePlan(planDemoMarkdown("x")), true);
  assert.equal(looksLikePlan("收到，我再諗。"), false);
  const plan = plansIn([{ role: "bot", text: planDemoMarkdown("x") }]);
  assert.deepEqual(plan, []);
});

test("compose modes prefix plan and btw, and leave slash commands alone", () => {
  const both = { plan: true, btw: true };
  assert.equal(nextComposeMode("", both), "plan");
  assert.equal(nextComposeMode("plan", both), "btw");
  assert.equal(nextComposeMode("btw", both), "");
  assert.equal(nextComposeMode("plan", { plan: true, btw: false }), "");
  assert.equal(nextComposeMode("", { plan: false, btw: true }), "btw");
  assert.equal(nextComposeMode("btw", { plan: false, btw: true }), "");
  assert.equal(nextComposeMode("plan", { plan: false, btw: false }), "");
  assert.equal(nextComposeMode("debug", both), "plan");
  assert.equal(nextComposeMode("yolo", both), "plan");
  assert.equal(composeModeLabel(""), "一般");
  assert.equal(composeModeLabel("plan"), "Plan");
  assert.equal(composeModeLabel("btw"), "旁問");
  assert.equal(composeModeWire("整理設定", ""), "整理設定");
  assert.equal(composeModeWire("整理設定", "plan"), "/plan 整理設定");
  assert.equal(composeModeWire("  整理設定  ", "plan"), "/plan 整理設定");
  assert.equal(composeModeWire("/plan 已有", "plan"), "/plan 已有");
  assert.equal(composeModeWire("/Plan 已有", "plan"), "/Plan 已有");
  assert.equal(composeModeWire("順便問", "btw"), "/btw 順便問");
  assert.equal(composeModeWire("/btw 已有", "btw"), "/btw 已有");
  assert.equal(composeModeWire("/renew 舊題", "btw"), "/renew 舊題");
  assert.equal(composeModeWire("/renew", "plan"), "/renew");
  assert.equal(composeModeWire("/renew 舊題", "plan"), "/renew 舊題");
  assert.equal(composeModeWire("/stop", "plan"), "/stop");
  assert.equal(composeModeWire("/title 新名", "btw"), "/title 新名");
  assert.equal(composeModeWire("/", "plan"), "/");
  assert.equal(composeModeWire("整理設定", "debug"), "整理設定");
  assert.equal(composeModeWire("整理設定", "yolo"), "整理設定");
  assert.equal(composeSkipsBusyQueue("/btw 順便問"), true);
  assert.equal(composeSkipsBusyQueue("/BTW 順便問"), true);
  assert.equal(composeSkipsBusyQueue("/plan 整理設定"), false);
  assert.equal(composeSkipsBusyQueue("/stop"), false);
  assert.equal(composeSkipsBusyQueue("順便問"), false);
  assert.deepEqual(composeBubble("/plan 整理設定"), { text: "整理設定", command: "plan" });
  assert.deepEqual(composeBubble("/btw 順便問"), { text: "順便問", command: "btw" });
  assert.deepEqual(composeBubble("整理設定"), { text: "整理設定", command: "" });
  assert.equal(planChipText("plan"), "Plan");
  assert.equal(planChipText("btw"), "旁問");
  assert.equal(planChipText("stop"), "stop");
  const listed = [
    { name: "/plan", enabled: true, aliases: [] },
    { name: "/stop", enabled: true, aliases: [] },
  ];
  assert.deepEqual(offeredComposeModes(listed, true), { plan: true, btw: false });
  assert.deepEqual(offeredComposeModes([{ name: "/plan", enabled: false, aliases: [] }], true), { plan: false, btw: false });
  assert.deepEqual(offeredComposeModes([], false), { plan: true, btw: true });
  assert.deepEqual(offeredComposeModes([{ name: "ask", enabled: true, aliases: ["/btw"] }], true), { plan: false, btw: true });
});

test("a streamed plan followed by clarify is a plan before the run ends", () => {
  const plan = [
    "# 計劃",
    "",
    "檔案：`.hermes\\plans\\2026-10-27_125416-wrapper.md`",
    "",
    "x".repeat(220),
  ].join("\n");
  const messages = [{ role: "user", text: "寫計劃", command: "plan" }, { role: "bot", text: plan, live: true, plan: { path: ".hermes/plans/2026-10-27_125416-wrapper.md", content: plan } }];
  assert.equal(plansIn(messages).length, 0);
  const finished = finishLiveBubble(messages);
  assert.equal(finished.live, false);
  assert.equal(plansIn(messages).length, 1);
  messages.push({ role: "clarify", question: "邊個？" });
  const next = continueLiveTurn(messages);
  assert.equal(next.created, true);
  next.message.text = "澄清之後先至講";
  assert.equal(messages.map((message) => message.role).join(","), "user,bot,clarify,bot");
  assert.ok(messages.findIndex((message) => message.role === "clarify") < messages.findIndex((message) => message.text === "澄清之後先至講"));
  assert.equal(plansIn(messages).length, 1);
  assert.equal(plansIn(messages)[0].markdown.includes("澄清之後"), false);
  assert.equal(plansIn(messages)[0].fromFile, true);
  const main = readFileSync(new URL("./main.js", import.meta.url), "utf8");
  const clarify = main.slice(main.indexOf('payload.type === "clarify.request"'), main.indexOf('payload.type === "clarify.settled"'));
  const approval = main.slice(main.indexOf('payload.type === "approval.request"'), main.indexOf('payload.type === "approval.responded"'));
  const tool = main.slice(main.indexOf("function noteTool"), main.indexOf("function handleHermes"));
  assert.ok(clarify.indexOf("endLiveTurn(id)") >= 0 && clarify.indexOf("endLiveTurn(id)") < clarify.indexOf("appendMessage(id, card)"));
  assert.ok(approval.indexOf("endLiveTurn(id)") >= 0 && approval.indexOf("endLiveTurn(id)") < approval.indexOf("appendMessage(id, card)"));
  assert.ok(tool.indexOf("endLiveTurn(id)") >= 0 && tool.indexOf("endLiveTurn(id)") < tool.indexOf("absorbToolEvent"));
  const sync = main.slice(main.indexOf("function syncChatInPlace"), main.indexOf("function mountChat"));
  assert.match(sync, /restBubble\(node\)/);
  assert.match(sync, /restBubble\(created\)/);
  const done = main.slice(main.indexOf('payload.type === "done"'), main.indexOf('payload.type === "error"'));
  assert.match(done, /renderChat\(id\)/);
  assert.match(done, /armPlanFileCatchUp\(id\)/);
  assert.doesNotMatch(done, /replaceChildren|mountChat/);
});

test("the composer mode chip cycles, and a side question skips the busy queue", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
  const main = readFileSync(new URL("./main.js", import.meta.url), "utf8");
  const rust = readFileSync(new URL("../src-tauri/src/config.rs", import.meta.url), "utf8");
  const lib = readFileSync(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8");
  assert.match(html, /data-role="compose-mode"[^>]*>一般</);
  assert.doesNotMatch(html, /Debug|\/yolo|\/debug/);
  assert.match(css, /\.compose-mode-chip\[aria-pressed="true"\][^}]*background:\s*var\(--bot-10\)/);
  assert.match(css, /\.compose-mode-chip\[aria-pressed="true"\][^}]*#0000f2/);
  assert.match(css, /\.composer\.is-compose-mode textarea[^}]*#0000f2/);
  const keys = main.slice(main.indexOf('input?.addEventListener("keydown"'), main.indexOf("async function loadSoul"));
  const shift = keys.indexOf('event.shiftKey && (event.key === "Tab" || event.code === "Tab")');
  const slashTab = keys.indexOf('event.key === "Tab" || (event.key === "Enter" && !event.shiftKey');
  assert.ok(shift >= 0 && shift < slashTab);
  assert.match(keys, /cycleComposeMode\(id\)/);
  const send = main.slice(main.indexOf("async function sendActive"), main.indexOf("async function continueApiSession"));
  const wireAt = send.indexOf("composeModeWire");
  const resolveAt = send.indexOf("resolveClient");
  const busyAt = send.indexOf("sendWhileBusy");
  assert.ok(wireAt >= 0 && wireAt < resolveAt && resolveAt < busyAt);
  assert.match(send, /action\?\.command !== "stop" && !composeSkipsBusyQueue\(text\)/);
  assert.match(send, /invoke\("send_chat", \{ profile: sentId, text \}\)/);
  const busy = main.slice(main.indexOf("async function sendWhileBusy"), main.indexOf("async function stopActive"));
  assert.doesNotMatch(busy, /composeModeWire/);
  assert.match(busy, /steer_run", \{ profile: id, runId: thread\.runId, text \}/);
  assert.match(busy, /send_chat", \{ profile: id, text, queue: true \}/);
  const bubble = main.slice(main.indexOf("function paintUserBubble"), main.indexOf("function paintBotBubble"));
  assert.match(bubble, /planChipText\(message\.command\)/);
  const present = main.slice(main.indexOf("function presentMessage"), main.indexOf("function presentTranscript"));
  assert.match(present, /composeBubble\(m\.text\)/);
  assert.ok(present.indexOf("skillInvocationText(m.text)") < present.indexOf("composeBubble(m.text)"));
  assert.match(main, /payload\.type === "user\.shown"/);
  assert.match(main, /applySkillBubble\(message, payload\.text\)/);
  assert.equal(main.split("set_compose_mode").length - 1, 1);
  assert.doesNotMatch(main, /set_plan_mode|\/yolo|composeMode === "debug"/);
  const store = rust.slice(rust.indexOf("pub fn store_compose_mode"), rust.indexOf("pub fn fill_empty_details"));
  assert.match(store, /compose_mode/);
  assert.doesNotMatch(store, /config::save\(|"yolo"|"debug"/);
  assert.match(lib, /set_compose_mode/);
  assert.match(lib, /bot\.compose_mode\.clone\(\)/);
  assert.doesNotMatch(lib, /set_plan_mode/);
});


test("write_file plan content is preferred over a chat summary that mentions the path", () => {
  const file = "# Runtime Gate Status\n\n**Goal:** 補回缺失的 health 檔，再跑 live 閘。\n";
  const summary = ["詳細計劃已寫好，呢輪沒有再跑回測。", "", PLAN_PATH_WIN].join("\n");
  const messages = [
    { role: "user", text: "寫計劃", command: "plan" },
    { role: "tool-run", text: "用咗 1 個工具 · write_file" },
    { role: "bot", text: summary, plan: { path: PLAN_PATH_WIN, content: file } },
  ];
  const found = plansIn(messages);
  assert.equal(found.length, 1);
  assert.equal(found[0].markdown, file);
  assert.equal(planNeedsFileCatchUp(messages), false);
});

test("a /plan turn without the file body asks for a catch-up and opens only once it lands", () => {
  const summary = ["詳細計劃已寫好。", "", PLAN_PATH_WIN].join("\n");
  const local = [{ role: "user", text: "寫計劃", command: "plan" }, { role: "bot", text: summary }];
  assert.deepEqual(plansIn(local), []);
  assert.equal(planNeedsFileCatchUp(local), true);
  assert.equal(planNeedsFileCatchUp([{ role: "user", text: "整理", command: "plan" }, { role: "bot", text: planDemoMarkdown("x") }]), true);
  const thread = loadedThread([{ role: "user", text: "hi" }]);
  thread.messages.push(...local);
  assert.equal(notePlans(thread), false);
  assert.equal(planForPanel(thread), null);
  const landed = [thread.messages[0], local[0], { ...local[1], plan: { path: PLAN_PATH_WIN, content: "# Runtime Gate Status" } }];
  assert.equal(planFileCaughtUp(thread.messages, landed), true);
  thread.messages = landed;
  assert.equal(notePlans(thread), true);
  assert.equal(planForPanel(thread).title, "Runtime Gate Status");
});

test("an older file plan does not skip catch-up for a later summary-only turn", () => {
  const path = String.raw`C:\Users\freez\Desktop\MetaTrader Workbench\.hermes\plans\2026-11-11_013841-runtime-gate-status.md`;
  const nextPath = String.raw`C:\Users\freez\Desktop\MetaTrader Workbench\.hermes\plans\2026-11-13_202000-next-gate.md`;
  const file = "# Runtime Gate Status\n\n**Goal:** 補回缺失的 health 檔，再跑 live 閘。\n";
  const nextFile = "# Next Gate\n\n**Goal:** 下一輪先至寫入檔案。\n";
  const olderSummary = ["詳細計劃已寫好。", "", path].join("\n");
  const newerSummary = ["第二份計劃已寫好，檔案正文未在呢輪串流。", "", nextPath].join("\n");
  const messages = [
    { role: "user", text: "寫計劃", command: "plan" },
    { role: "bot", text: olderSummary, plan: { path, content: file } },
    { role: "user", text: "再寫", command: "plan" },
    { role: "bot", text: newerSummary },
  ];
  assert.equal(plansIn(messages).length, 1);
  assert.equal(plansIn(messages)[0].index, 1);
  assert.equal(planNeedsFileCatchUp(messages), true);
  const landed = [
    messages[0],
    messages[1],
    messages[2],
    { role: "bot", text: newerSummary, plan: { path: nextPath, content: nextFile } },
  ];
  assert.equal(planFileCaughtUp(messages, landed), true);
  assert.equal(planFileCaughtUp(messages, messages), false);
  assert.equal(planNeedsFileCatchUp([
    ...messages.slice(0, 2),
    { role: "user", text: "唔使計劃" },
    { role: "bot", text: "好。" },
  ]), false);
});

test("turn-end plan catch-up for a sub-orb id calls open_suborb and not open_bot", async () => {
  const path = String.raw`C:\Users\freez\Desktop\MetaTrader Workbench\.hermes\plans\2026-11-13_202000-next-gate.md`;
  const file = "# Next Gate\n\n**Goal:** 下一輪先至寫入檔案。\n";
  const summary = ["第二份計劃已寫好，檔案正文未在呢輪串流。", "", path].join("\n");
  const id = "suborb:mt-orch:sid-9";
  const messages = [
    { role: "user", text: "寫計劃", command: "plan" },
    { role: "bot", text: "# Runtime Gate Status\n\n**Goal:** 舊檔。\n", plan: { path: ".hermes/plans/old.md", content: "# Old\n\n**Goal:** 舊。\n" } },
    { role: "user", text: "再寫", command: "plan" },
    { role: "bot", text: summary },
  ];
  const calls = [];
  let job;
  const armed = schedulePlanFileCatchUp({
    id,
    messages: () => messages,
    sessionId: () => "sid-9",
    busy: () => false,
    enabled: () => true,
    schedule(fn) { job = fn(); },
    reload: (panelId) => openHistory(async (command, args) => {
      calls.push({ command, args });
      return {
        session_id: args.sessionId,
        session_explicit: false,
        messages: [
          { role: "user", text: "再寫" },
          { role: "assistant", text: summary, plan: { path, content: file } },
        ],
      };
    }, panelId, { quiet: true }),
  });
  assert.equal(armed, true);
  await job;
  assert.deepEqual(calls, [{
    command: "open_suborb",
    args: { profile: "mt-orch", sessionId: "sid-9" },
  }]);
  assert.equal(calls.some((call) => call.command === "open_bot"), false);

  const profileCalls = [];
  await openHistory(async (command, args) => {
    profileCalls.push({ command, args });
    return { messages: [] };
  }, "mt-orch", { quiet: true });
  assert.deepEqual(profileCalls, [{ command: "open_bot", args: { profile: "mt-orch", quiet: true } }]);

  const skipped = [];
  const filed = messages.slice();
  filed[filed.length - 1] = { role: "bot", text: summary, plan: { path, content: file } };
  const again = schedulePlanFileCatchUp({
    id,
    messages: () => filed,
    sessionId: () => "sid-9",
    busy: () => false,
    enabled: () => true,
    schedule(fn) { fn(); },
    reload: () => { skipped.push("reload"); },
  });
  assert.equal(again, false);
  assert.deepEqual(skipped, []);

  const main = readFileSync(new URL("./main.js", import.meta.url), "utf8");
  const load = main.slice(main.indexOf("async function loadBotHistory"), main.indexOf("function paintSessionSelect"));
  const quiet = main.slice(main.indexOf("async function refreshBotQuiet"), main.indexOf("function kickGateway"));
  const arm = main.slice(main.indexOf("function armPlanFileCatchUp"), main.indexOf("function botChatRefusal"));
  assert.match(load, /openHistory\(invoke, id, \{ quiet \}\)/);
  assert.doesNotMatch(load, /invoke\("open_bot"/);
  assert.match(quiet, /noteQuietRefreshError\(id, err\)/);
  assert.match(arm, /schedulePlanFileCatchUp\(/);
  assert.match(arm, /refreshBotQuiet\(panelId\)/);
});

test("a failed quiet refresh is logged instead of dropped", () => {
  const debugged = [];
  const warned = [];
  const failure = logQuietRefreshFailure("suborb:mt-orch:sid-9", "名單冇 profile「suborb:mt-orch:sid-9」", {
    debug(event, detail) { debugged.push(`${event} ${detail}`); },
    warn(line) { warned.push(line); },
    gatewayDown,
  });
  assert.equal(failure.event, "refresh-quiet-error");
  assert.match(failure.detail, /名單冇 profile「suborb:mt-orch:sid-9」/);
  assert.deepEqual(debugged, [`refresh-quiet-error ${failure.detail}`]);
  assert.deepEqual(warned, [`refresh-quiet-error ${failure.detail}`]);

  const gatewayWarned = [];
  logQuietRefreshFailure("mt-orch", "hermes gateway timeout", {
    debug() {},
    warn(line) { gatewayWarned.push(line); },
    gatewayDown,
  });
  assert.deepEqual(gatewayWarned, []);
});

test("a later edit with the same opening changes the plan key", () => {
  const prefix = `# Same Title Implementation Plan\n\n${"x".repeat(50)}`;
  const first = `${prefix}ALPHA-TAIL`;
  const second = `${prefix}BRAVO-TAIL`;
  assert.equal(first.length, second.length);
  assert.equal(first.slice(0, 80), second.slice(0, 80));
  const left = plansIn([filed("寫好。", first)])[0];
  const right = plansIn([filed("寫好。", second)])[0];
  assert.notEqual(left.key, right.key);
  assert.equal(left.key.endsWith(planTextHash(first)), true);
  assert.equal(right.key.endsWith(planTextHash(second)), true);
});

test("Shift+Tab mode is per panel: a sub-orb keeps its own mode and never flips siblings", async () => {
  const { panelComposeModes } = await import("./plan.js");
  const modes = panelComposeModes();
  // Both sub-orbs start from the bot's stored mode.
  assert.equal(modes.of("suborb:sa:a", ""), "");
  assert.equal(modes.of("suborb:sa:b", ""), "");
  // The Bot Chat panel moves to Plan later: open sub-orbs keep what they had.
  assert.equal(modes.of("suborb:sa:a", "plan"), "");
  assert.equal(modes.of("suborb:sa:b", "plan"), "");
  // A new sub-orb opened after that starts from the new bot mode.
  assert.equal(modes.of("suborb:sa:c", "plan"), "plan");
  // Changing one sub-orb leaves the others alone.
  modes.set("suborb:sa:a", "btw");
  assert.equal(modes.of("suborb:sa:a", ""), "btw");
  assert.equal(modes.of("suborb:sa:b", ""), "");
  assert.equal(modes.of("suborb:sa:c", ""), "plan");
  modes.set("suborb:sa:b", "debug");
  assert.equal(modes.of("suborb:sa:b", ""), "");
  assert.equal(modes.has("suborb:sa:z"), false);
});

test("sub-orb Shift+Tab and chip cycle only that panel and write no config", () => {
  const main = readFileSync(new URL("./main.js", import.meta.url), "utf8");
  const wire = main.slice(main.indexOf("function wireSuborbPanel"), main.indexOf("installNewSessionButton(panel, id);", main.indexOf("function wireSuborbPanel")));
  assert.doesNotMatch(wire, /cycleComposeMode\(profile\)/);
  assert.match(wire, /event\.shiftKey && \(event\.key === "Tab" \|\| event\.code === "Tab"\)[\s\S]*?cycleComposeMode\(id\)/);
  assert.match(wire, /suborbComposeModes\.of\(id, initialSuborbMode\(id\)\)/);
  const cycle = main.slice(main.indexOf("async function cycleComposeMode"), main.indexOf("function composeUserMessage"));
  const subBranch = cycle.slice(cycle.indexOf("if (isSuborbId(id))"), cycle.indexOf("const bot = state.bots.find"));
  assert.ok(subBranch.length > 0);
  assert.doesNotMatch(subBranch, /set_compose_mode|bot\.composeMode/);
  assert.match(subBranch, /invoke\("set_suborb_mode", \{\s*profile: sub\.profile,\s*sessionId: sub\.sessionId,\s*mode: suborbModeWire\(next\),\s*live,/);
  assert.match(subBranch, /suborbComposeModes\.set\(id, next\)/);
  const of = main.slice(main.indexOf("function composeModeOf"), main.indexOf("const composeCatalogLoads"));
  assert.match(of, /isSuborbId\(id\) \? suborbComposeModes\.of\(id, initialSuborbMode\(id\)\) : stored/);
  const initial = main.slice(main.indexOf("function initialSuborbMode"), main.indexOf("function composeModeOf"));
  assert.match(initial, /savedSuborbMode\(state\.suborbModesSaved, sub\.profile, sub\.sessionId\)/);
  assert.match(initial, /saved \?\? storedComposeMode\(id\)/);
  assert.equal((main.match(/state\.suborbModesSaved = settings\?\.suborb_modes \|\| \{\};/g) || []).length, 2);
  const paintSubs = main.slice(main.indexOf("function paintSuborbComposeModes"), main.indexOf("function openSuborbShells"));
  assert.match(paintSubs, /composeModeOf\(shell\.dataset\.botId\)/);
});

test("R-SO-09 saved sub-orb modes: valid pairs only, 一般 is kept, missing falls back", async () => {
  const { savedSuborbMode, suborbModeWire, SUBORB_MODE_CAP } = await import("./plan.js");
  const saved = { planner: [["task-a", "plan"], ["task-b", "general"], ["task-c", "debug"], "x", ["dup", "plan"], ["dup", "btw"]] };
  assert.equal(savedSuborbMode(saved, "planner", "task-a"), "plan");
  assert.equal(savedSuborbMode(saved, "planner", "task-b"), "");
  assert.equal(savedSuborbMode(saved, "planner", "task-c"), null);
  assert.equal(savedSuborbMode(saved, "planner", "dup"), "btw");
  assert.equal(savedSuborbMode(saved, "planner", "gone"), null);
  assert.equal(savedSuborbMode(saved, "coder", "task-a"), null);
  assert.equal(savedSuborbMode(null, "planner", "task-a"), null);
  assert.equal(savedSuborbMode({ planner: "nope" }, "planner", "task-a"), null);
  assert.equal(suborbModeWire(""), "general");
  assert.equal(suborbModeWire("plan"), "plan");
  assert.equal(suborbModeWire("btw"), "btw");
  assert.equal(suborbModeWire("debug"), "general");
  const rust = readFileSync(new URL("../src-tauri/src/config.rs", import.meta.url), "utf8");
  assert.match(rust, new RegExp(`pub const SUBORB_MODE_CAP: usize = ${SUBORB_MODE_CAP};`));
});

test("R-SO-09 Rust: set_suborb_mode is registered, allowed, and save_settings keeps suborb_modes", () => {
  const lib = readFileSync(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8");
  const perms = readFileSync(new URL("../src-tauri/permissions/hermes.toml", import.meta.url), "utf8");
  const caps = readFileSync(new URL("../src-tauri/capabilities/default.json", import.meta.url), "utf8");
  assert.match(lib, /async fn set_suborb_mode\(/);
  assert.match(lib, /config::store_suborb_mode\(&path, profile\.trim\(\), session_id\.trim\(\), mode\.trim\(\), &live\)/);
  assert.match(lib, /generate_handler!\[[\s\S]*\bset_suborb_mode,/);
  assert.match(lib, /suborb_modes: previous\.suborb_modes\.clone\(\),/);
  assert.match(lib, /suborb_modes: cfg\.suborb_modes\.clone\(\),/);
  assert.match(perms, /identifier = "allow-set-suborb-mode"[\s\S]*?commands\.allow = \["set_suborb_mode"\]/);
  assert.match(caps, /"allow-set-suborb-mode"/);
});

import { applyLivePlanCarry, applyPlanPatch, beginLivePlanRead, historyPlanRecord, isReadablePlanPath, latestPlanPath, livePlanCarry, livePlanReadCurrent, livePlanRecord, planRefFor, planRefBase, plantLivePlan, reconstructPlan, storeLivePlan, syncOpenPlanPatches, turnBotForPlan } from "./plan.js";

const WIN_PLAN = String.raw`C:\Users\freez\Desktop\MetaTrader Workbench\.hermes\plans\2026-11-20_282713-compile-spec-reconcile.md`;

test("R-PL-10 any bot message that names a plan .md gets a chip target (text, patch ref, write_file)", () => {
  assert.equal(planRefBase(WIN_PLAN), "2026-11-20_282713-compile-spec-reconcile");
  assert.equal(planRefFor({ role: "bot", text: `先停。 ${WIN_PLAN} 再決定` }).base, "2026-11-20_282713-compile-spec-reconcile");
  assert.equal(planRefFor({ role: "bot", text: "計劃已改", plan_refs: [".hermes/plans/x.md"] }).path, ".hermes/plans/x.md");
  assert.equal(planRefFor({ role: "bot", text: "", plan: { path: "/w/.hermes/plans/y.md", content: "# Y" } }).base, "y");
  assert.equal(planRefFor({ role: "bot", text: "notes.md only" }), null);
  assert.equal(planRefFor({ role: "bot", text: WIN_PLAN, live: true }), null);
  assert.equal(planRefFor({ role: "user", text: WIN_PLAN }), null);
});

test("R-PL-10 only an absolute .hermes/plans/<file>.md may be read from the server", () => {
  assert.equal(isReadablePlanPath(WIN_PLAN), true);
  assert.equal(isReadablePlanPath("C:\\Users\\freez\\Desktop\\MetaTrader Workbench\\.hermes\\plans\\2026-11-20_202713-compile-spec-reconcile.md"), true);
  assert.equal(isReadablePlanPath("/home/w/.hermes/plans/demo.md"), true);
  for (const bad of [
    "C:\\Users\\freez\\.hermes\\plans\\..\\config.yaml",
    "C:\\Users\\freez\\.hermes\\plans\\x.txt",
    "C:\\Users\\freez\\notes\\x.md",
    "C:\\Users\\freez\\.hermes\\plans\\sub\\x.md",
    "\\\\server\\share\\.hermes\\plans\\x.md",
    "file:///C:/a/.hermes/plans/x.md",
    ".hermes/plans/x.md",
    "",
    "/a/.hermes/plans/.md",
  ]) assert.equal(isReadablePlanPath(bad), false, bad);
});

test("R-PL-10 patches apply by OLD/NEW in order; a patch that does not match is counted", () => {
  assert.deepEqual(applyPlanPatch("a b c", { old: "b", new: "X" }), { text: "a X c", ok: true });
  assert.equal(applyPlanPatch("a b c", { old: "zz", new: "X" }).ok, false);
  assert.equal(applyPlanPatch("a b c", { old: "", new: "X" }).ok, false);
  assert.equal(applyPlanPatch("a b", { old: "b", new: "" }).text, "a ");
  const msgs = [
    { role: "bot", text: "寫", plan: { path: WIN_PLAN, content: "# P\nalpha beta" } },
    { role: "bot", text: "改", plan_patches: [{ path: WIN_PLAN, old: "alpha", new: "ALPHA" }, { path: WIN_PLAN, old: "nope", new: "x" }] },
    { role: "bot", text: "再改", plan_patches: [{ path: WIN_PLAN.replace(/\\/g, "/"), old: "beta", new: "BETA" }, { path: "/w/.hermes/plans/other.md", old: "#", new: "!" }] },
  ];
  const built = reconstructPlan(msgs, planRefBase(WIN_PLAN));
  assert.equal(built.text, "# P\nALPHA BETA");
  assert.equal(built.applied, 2);
  assert.equal(built.failed, 1);
  // a later write_file starts over
  const again = reconstructPlan([...msgs, { role: "bot", text: "重寫", plan: { path: WIN_PLAN, content: "# Q" } }], planRefBase(WIN_PLAN));
  assert.deepEqual([again.text, again.applied, again.failed], ["# Q", 0, 0]);
  assert.equal(reconstructPlan([{ role: "bot", text: "x", plan_patches: [{ path: WIN_PLAN, old: "a", new: "b" }] }], planRefBase(WIN_PLAN)).text, null);
});

test("R-PL-10 source order: live read, else rebuild with labels, else the notice", () => {
  const ref = planRefFor({ role: "bot", text: `看 ${WIN_PLAN}` });
  const base = [
    { role: "bot", text: "寫", plan: { path: WIN_PLAN, content: "# P\nalpha" } },
    { role: "bot", text: "改", plan_patches: [{ path: WIN_PLAN, old: "alpha", new: "beta" }] },
  ];
  const history = historyPlanRecord(base, ref);
  assert.equal(history.markdown, "# P\nbeta");
  assert.equal(history.note, "來源：對話紀錄重組");
  assert.equal(history.key, `ref:${ref.base}`);
  const partial = historyPlanRecord([base[0], { role: "bot", text: "改", plan_patches: [{ path: WIN_PLAN, old: "zzz", new: "y" }] }], ref);
  assert.match(partial.note, /部分修改未套用/);
  assert.equal(historyPlanRecord([base[0]], ref).note, "來源：對話紀錄");
  const live = livePlanRecord(history, "# P\nlive text");
  assert.equal(live.markdown, "# P\nlive text");
  assert.equal(live.note, "來源：即時讀檔");
  assert.equal(live.key, history.key);
  const none = historyPlanRecord([{ role: "bot", text: `看 ${WIN_PLAN}` }], ref);
  assert.match(none.markdown, /計劃檔內容唔在對話紀錄裡面。/);
  assert.equal(none.note, "");
});

test("R-PL-10 a mid-run write_file fills 睇計劃 before history, and a missing path is logged", () => {
  const path = String.raw`C:\Users\freez\Desktop\MetaTrader Workbench\.hermes\plans\2026-12-01_011100-mt4-mt5-backtest.md`;
  const content = "# MT4 / MT5 backtest\n\n**Goal:** 跑返個閘。\n";
  const event = {
    phase: "completed",
    name: "write_file",
    tool_id: "call_w",
    preview: "plans/backtest.md",
    plan: { path, content },
    plan_refs: [path],
  };
  const carry = livePlanCarry(event);
  const mentioned = [
    { role: "user", text: "/plan backtest", command: "plan" },
    { role: "bot", text: `寫好。 ${path}` },
    { role: "clarify", question: "邊個？" },
  ];
  const ref = planRefFor(mentioned[1]);
  assert.match(historyPlanRecord(mentioned, ref).markdown, /計劃檔內容唔在對話紀錄裡面/);
  assert.equal(latestPlanPath(mentioned, ref.base), "");
  const planted = plantLivePlan(mentioned, carry, null);
  assert.equal(planted.attached, true);
  assert.equal(planted.pending, null);
  const shown = historyPlanRecord(mentioned, ref);
  assert.equal(shown.markdown, content);
  assert.equal(shown.note, "來源：對話紀錄");
  assert.equal(latestPlanPath(mentioned, ref.base), path);
  const patched = livePlanCarry({
    phase: "completed",
    name: "patch",
    tool_id: "call_ok",
    plan_refs: [path],
    plan_patch: { id: "call_ok", path, old: "閘", new: "gate" },
  });
  plantLivePlan(mentioned, patched, null);
  assert.equal(historyPlanRecord(mentioned, ref).markdown, "# MT4 / MT5 backtest\n\n**Goal:** 跑返個gate。\n");
  plantLivePlan(mentioned, patched, null);
  assert.equal(mentioned[1].plan_patches.length, 1, "the same tool id is not applied twice");

  const waiting = [{ role: "user", text: "go" }, { role: "bot", text: "舊", plan: { path: "/w/.hermes/plans/other.md", content: "# old" } }, { role: "user", text: "再" }];
  const stashed = plantLivePlan(waiting, carry, null);
  assert.equal(stashed.attached, false, "a previous turn's bot does not take this write");
  assert.equal(waiting[1].plan.content, "# old");
  waiting.push({ role: "bot", text: `睇 ${path}`, live: true });
  assert.equal(turnBotForPlan(waiting), null);
  waiting[3].live = false;
  applyLivePlanCarry(waiting[3], stashed.pending);
  assert.equal(historyPlanRecord(waiting, planRefFor(waiting[3])).markdown, content);
  assert.equal(latestPlanPath(waiting, planRefBase(path)), path);

  assert.equal(livePlanCarry({ name: "terminal", tool_id: "t", plan: { path: "/tmp/notes.txt", content: "nope" }, plan_refs: ["/tmp/notes.txt"] }), null);
  assert.equal(livePlanCarry({ name: "write_file", plan_patch: { path, old: "", new: "x" } }), null);

  const main = readFileSync(new URL("./main.js", import.meta.url), "utf8");
  const tool = main.slice(main.indexOf("function noteTool"), main.indexOf("function handleHermes"));
  assert.ok(tool.indexOf("endLiveTurn(id)") < tool.indexOf("plantToolPlan(id, payload)"));
  assert.ok(tool.indexOf("plantToolPlan(id, payload)") < tool.indexOf("absorbToolEvent"));
  assert.match(main, /debugLog\("plan-read-skip", `bot=\$\{id\} reason=no-path`\)/);
  assert.match(main, /function releasePendingPlan/);
  const client = readFileSync(new URL("../src-tauri/src/client/mod.rs", import.meta.url), "utf8");
  const read = client.slice(client.indexOf("pub async fn read_plan_text"), client.indexOf("pub async fn ensure_bot_chat"));
  assert.doesNotMatch(read, /profile=/);
});

test("R-PL-10 the live path is the newest readable full path from tool calls", () => {
  const base = planRefBase(WIN_PLAN);
  const msgs = [
    { role: "bot", text: "a", plan: { path: "C:\\old\\.hermes\\plans\\2026-11-20_202713-compile-spec-reconcile.md", content: "# x" } },
    { role: "bot", text: "b", plan_refs: [".hermes/plans/2026-11-20_202713-compile-spec-reconcile.md"], plan_patches: [{ path: WIN_PLAN, old: "x", new: "y" }] },
  ];
  assert.equal(latestPlanPath(msgs, base), WIN_PLAN);
  assert.equal(latestPlanPath([{ role: "bot", text: "t", plan_refs: [".hermes/plans/z.md"] }], "z"), "");
});

test("R-PL-10 wiring: both chip painters use planRefFor and openPlanRef", () => {
  const main = readFileSync(new URL("./main.js", import.meta.url), "utf8");
  assert.equal((main.match(/openPlanRef\(id, /g) || []).length, 3);
  assert.match(main, /presented\.plan_refs = m\.plan_refs\.map\(String\)/);
  assert.match(main, /presented\.plan_patches = m\.plan_patches\.map/);
  assert.match(main, /invoke\("read_plan_file", \{ profile: gatewayProfile\(id\), path \}\)/);
  assert.match(main, /focus\.note \? `> \$\{focus\.note\}/);
});

test("HO-FEAT-001 an open plan shows a later patch of the same file and keeps one entry", () => {
  const path = WIN_PLAN;
  const original = "# Compile\n\nalpha beta\n";
  const thread = loadedThread([{ role: "user", text: "hi" }, { role: "bot", text: "ok" }]);
  thread.messages.push({ role: "user", text: "/plan", command: "plan" });
  const bot = { role: "bot", text: "寫好", plan: { path, content: original } };
  thread.messages.push(bot);
  assert.equal(notePlans(thread), true);
  const focus = planView(thread).focus;
  assert.equal(planForPanel(thread).markdown, original);
  const rows = {
    tool: { role: "tool-run", text: "用咗 1 個工具 · write_file" },
    clarify: { role: "clarify", promptId: "c1", question: "邊個？", status: "pending" },
    approval: { role: "approval", requestId: "a1", command: "echo hi", status: "pending" },
  };
  thread.messages.push(rows.tool, rows.clarify, rows.approval);
  const beforeRows = structuredClone(thread.messages.slice(-3));

  const carry = livePlanCarry({
    phase: "completed",
    name: "patch",
    tool_id: "call_p1",
    plan_refs: [path],
    plan_patch: { id: "call_p1", path, old: "alpha", new: "ALPHA" },
  });
  plantLivePlan(thread.messages, carry, null);
  const patched = planForPanel(thread);
  assert.equal(patched.markdown, "# Compile\n\nALPHA beta\n");
  assert.equal(patched.key, focus);
  assert.equal(planView(thread).focus, focus);
  assert.equal(plansIn(thread.messages).length, 1);
  assert.equal(thread.planViews.size, 1);

  const again = livePlanCarry({
    phase: "completed",
    name: "patch",
    tool_id: "call_p2",
    plan_refs: [path],
    plan_patch: { id: "call_p2", path, old: "beta", new: "BETA" },
  });
  plantLivePlan(thread.messages, again, null);
  assert.equal(planForPanel(thread).markdown, "# Compile\n\nALPHA BETA\n");
  assert.equal(planForPanel(thread).key, focus);
  assert.equal(plansIn(thread.messages).length, 1);
  plantLivePlan(thread.messages, again, null);
  assert.equal(bot.plan_patches.length, 2);

  thread.messages.push({ role: "user", text: "再改" });
  thread.messages.push({ role: "bot", text: "改咗" });
  const later = livePlanCarry({
    phase: "completed",
    name: "patch",
    tool_id: "call_later",
    plan_refs: [path],
    plan_patch: { id: "call_later", path, old: "ALPHA", new: "ALPHA2" },
  });
  plantLivePlan(thread.messages, later, null);
  assert.equal(notePlans(thread), false);
  assert.equal(planForPanel(thread).markdown, "# Compile\n\nALPHA2 BETA\n");
  assert.equal(planView(thread).focus, focus);
  assert.deepEqual(thread.messages.slice(4, 7), beforeRows);

  const other = String.raw`C:\w\.hermes\plans\other.md`;
  const foreign = livePlanCarry({
    phase: "completed",
    name: "patch",
    tool_id: "call_x",
    plan_refs: [other],
    plan_patch: { id: "call_x", path: other, old: "ALPHA2", new: "nope" },
  });
  plantLivePlan(thread.messages, foreign, null);
  assert.equal(planForPanel(thread).markdown, "# Compile\n\nALPHA2 BETA\n");
  assert.equal(planView(thread).focus, focus);
});

test("HO-FEAT-001 a stale 睇計劃 snapshot follows a later patch without a second entry", () => {
  const path = WIN_PLAN;
  const original = "# Compile\n\nalpha\n";
  const thread = loadedThread([
    { role: "user", text: "/plan", command: "plan" },
    { role: "bot", text: "寫好", plan: { path, content: original } },
  ]);
  assert.equal(planForPanel(thread), null);
  const ref = planRefFor({ role: "bot", text: path });
  const snap = historyPlanRecord(thread.messages, ref);
  thread.refPlans = new Map([[snap.key, snap]]);
  focusPlan(thread, snap.key);
  assert.equal(planForPanel(thread).markdown, original);
  const carry = livePlanCarry({
    phase: "completed",
    name: "patch",
    tool_id: "call_p",
    plan_refs: [path],
    plan_patch: { id: "call_p", path, old: "alpha", new: "ALPHA" },
  });
  plantLivePlan(thread.messages, carry, null);
  const shown = planForPanel(thread);
  assert.equal(shown.markdown, "# Compile\n\nALPHA\n");
  assert.equal(shown.key, snap.key);
  assert.equal(thread.refPlans.size, 1);
  assert.equal([...thread.refPlans.keys()][0], snap.key);
});

test("HO-FEAT-001 a patch does not open a closed plan; write_file still does", () => {
  const path = WIN_PLAN;
  const thread = loadedThread([
    { role: "user", text: "/plan", command: "plan" },
    { role: "bot", text: "寫好", plan: { path, content: "# Compile\n\nalpha\n" } },
  ]);
  assert.equal(planView(thread).focus, "");
  const carry = livePlanCarry({
    phase: "completed",
    name: "patch",
    tool_id: "call_p",
    plan_refs: [path],
    plan_patch: { id: "call_p", path, old: "alpha", new: "ALPHA" },
  });
  plantLivePlan(thread.messages, carry, null);
  assert.equal(notePlans(thread), false);
  assert.equal(planForPanel(thread), null);
  dismissPlan(thread);
  assert.equal(planForPanel(thread), null);

  thread.messages.push({ role: "user", text: "新" });
  thread.messages.push(filed("新計劃已寫好。", "# 新計劃\n\n- b", ".hermes/plans/new.md"));
  assert.equal(notePlans(thread), true);
  assert.equal(planForPanel(thread).title, "新計劃");
  assert.equal(planForPanel(thread).markdown, "# 新計劃\n\n- b");
  assert.equal(plansIn(thread.messages).length, 2);
  assert.equal(planView(thread).focus, plansIn(thread.messages)[1].key);
});

test("HO-FEAT-001 a patch still waiting for a bot row updates the open plan once", () => {
  const path = WIN_PLAN;
  const original = "# Compile\n\nalpha\n";
  const thread = loadedThread([{ role: "user", text: "hi" }, { role: "bot", text: "ok" }]);
  thread.messages.push({ role: "user", text: "/plan", command: "plan" });
  thread.messages.push({ role: "bot", text: "寫好", plan: { path, content: original } });
  assert.equal(notePlans(thread), true);
  const focus = planView(thread).focus;
  const carry = livePlanCarry({
    phase: "completed",
    name: "patch",
    tool_id: "call_wait",
    plan_refs: [path],
    plan_patch: { id: "call_wait", path, old: "alpha", new: "ALPHA" },
  });
  const waiting = plantLivePlan([{ role: "user", text: "再" }], carry, null);
  assert.equal(waiting.attached, false);
  thread.pendingPlanCarry = waiting.pending;
  assert.equal(planForPanel(thread).markdown, "# Compile\n\nALPHA\n");
  assert.equal(planForPanel(thread).key, focus);
  plantLivePlan(thread.messages, carry, null);
  thread.pendingPlanCarry = waiting.pending;
  const once = planForPanel(thread);
  assert.equal(once.markdown, "# Compile\n\nALPHA\n");
  assert.doesNotMatch(once.note || "", /部分修改未套用/);
  assert.equal(planView(thread).focus, focus);
});

test("HO-FEAT-001 a fresh file read wins until a newer patch, and a stale read is dropped", () => {
  const path = WIN_PLAN;
  const base = planRefBase(path);
  const thread = loadedThread([{ role: "user", text: "hi" }, { role: "bot", text: "ok" }]);
  thread.messages.push({ role: "user", text: "/plan", command: "plan" });
  thread.messages.push({ role: "bot", text: "寫好", plan: { path, content: "# Compile\n\nalpha\n" } });
  assert.equal(notePlans(thread), true);
  const focus = planView(thread).focus;
  const first = livePlanCarry({
    phase: "completed",
    name: "patch",
    tool_id: "call_p1",
    plan_refs: [path],
    plan_patch: { id: "call_p1", path, old: "alpha", new: "ALPHA" },
  });
  plantLivePlan(thread.messages, first, null);
  const started = beginLivePlanRead(thread, base);
  assert.equal(livePlanReadCurrent(thread, started.generation, base, started.seenPatches), true);
  const otherKey = "ref:other-file";
  thread.refPlans = new Map([[otherKey, { key: otherKey, markdown: "# Other", path: String.raw`C:\w\.hermes\plans\other.md` }]]);
  const stored = storeLivePlan(thread, focus, path, "# Compile\n\nFROM DISK\n");
  assert.equal(stored.key, focus);
  assert.equal(thread.refPlans.size, 1);
  assert.equal(thread.refPlans.has(focus), false);
  assert.equal(planForPanel(thread).markdown, "# Compile\n\nFROM DISK\n");
  assert.equal(planForPanel(thread).note, "來源：即時讀檔");
  assert.equal(planForPanel(thread).key, focus);
  const second = livePlanCarry({
    phase: "completed",
    name: "patch",
    tool_id: "call_p2",
    plan_refs: [path],
    plan_patch: { id: "call_p2", path, old: "ALPHA", new: "ALPHA2" },
  });
  plantLivePlan(thread.messages, second, null);
  assert.equal(livePlanReadCurrent(thread, started.generation, base, started.seenPatches), false);
  assert.equal(planForPanel(thread).markdown, "# Compile\n\nALPHA2\n");
  assert.equal(planForPanel(thread).key, focus);
  assert.equal(thread.refPlans.size, 1);
});

test("HO-FEAT-001 sync rereads the open file only, under the same focus key", () => {
  const path = WIN_PLAN;
  const thread = loadedThread([{ role: "user", text: "hi" }, { role: "bot", text: "ok" }]);
  thread.messages.push({ role: "user", text: "/plan", command: "plan" });
  thread.messages.push({ role: "bot", text: "寫好", plan: { path, content: "# Compile\n\nalpha\n" } });
  const carry = livePlanCarry({
    phase: "completed",
    name: "patch",
    tool_id: "call_p",
    plan_refs: [path],
    plan_patch: { id: "call_p", path, old: "alpha", new: "ALPHA" },
  });
  assert.equal(syncOpenPlanPatches(thread, carry), null);
  assert.equal(notePlans(thread), true);
  plantLivePlan(thread.messages, carry, null);
  const follow = syncOpenPlanPatches(thread, carry);
  assert.equal(follow.reread, true);
  assert.equal(follow.history.key, planView(thread).focus);
  assert.equal(follow.ref.base, planRefBase(path));
  const write = livePlanCarry({
    name: "write_file",
    tool_id: "call_w",
    plan: { path, content: "# Compile\n\nalpha\n" },
    plan_refs: [path],
  });
  assert.equal(syncOpenPlanPatches(thread, write), null);
  assert.equal(planForPanel(thread).markdown, "# Compile\n\nALPHA\n");
  const missed = livePlanCarry({
    phase: "completed",
    name: "patch",
    tool_id: "call_miss",
    plan_refs: [path],
    plan_patch: { id: "call_miss", path, old: "missing", new: "x" },
  });
  plantLivePlan(thread.messages, missed, null);
  const missedShown = planForPanel(thread);
  assert.equal(missedShown.markdown, "# Compile\n\nALPHA\n");
  assert.match(missedShown.note, /部分修改未套用/);
  assert.equal(missedShown.key, planView(thread).focus);
  dismissPlan(thread);
  assert.equal(syncOpenPlanPatches(thread, carry), null);
  assert.equal(planForPanel(thread), null);
});

test("HO-FEAT-001 a patch that does not match keeps the same entry and says so", () => {
  const path = WIN_PLAN;
  const thread = loadedThread([{ role: "user", text: "hi" }, { role: "bot", text: "ok" }]);
  thread.messages.push({ role: "user", text: "/plan", command: "plan" });
  thread.messages.push({ role: "bot", text: "寫好", plan: { path, content: "# Compile\n\nalpha\n" } });
  assert.equal(notePlans(thread), true);
  const focus = planView(thread).focus;
  const missed = livePlanCarry({
    phase: "completed",
    name: "patch",
    tool_id: "call_miss",
    plan_refs: [path],
    plan_patch: { id: "call_miss", path, old: "missing", new: "x" },
  });
  plantLivePlan(thread.messages, missed, null);
  const shown = planForPanel(thread);
  assert.equal(shown.markdown, "# Compile\n\nalpha\n");
  assert.match(shown.note, /部分修改未套用/);
  assert.equal(shown.key, focus);
  assert.equal(plansIn(thread.messages).length, 1);
});

function openPlanThread(content) {
  const path = WIN_PLAN;
  const thread = loadedThread([{ role: "user", text: "hi" }, { role: "bot", text: "ok" }]);
  thread.messages.push({ role: "user", text: "/plan", command: "plan" });
  thread.messages.push({ role: "bot", text: "寫好", plan: { path, content } });
  assert.equal(notePlans(thread), true);
  return { thread, path, focus: planView(thread).focus };
}

test("HO-FEAT-001 a patch that is the first action of a turn shows the file when the read succeeds", () => {
  const { thread, path, focus } = openPlanThread("# P\nalpha\n");
  thread.messages.push({ role: "user", text: "再改" });
  const carry = livePlanCarry({
    tool_id: "call_first",
    plan_refs: [path],
    plan_patch: { id: "call_first", path, old: "alpha", new: "BETA" },
  });
  const waiting = plantLivePlan([{ role: "user", text: "再改" }], carry, null);
  assert.equal(waiting.attached, false);
  thread.pendingPlanCarry = waiting.pending;
  const file = "# P\nBETA\n";
  storeLivePlan(thread, focus, path, file);
  const shown = planForPanel(thread);
  assert.equal(shown.markdown, file);
  assert.equal(shown.note, "來源：即時讀檔");
  assert.equal(shown.key, focus);
  assert.equal(plansIn(thread.messages).length, 1);
  assert.equal(syncOpenPlanPatches(thread, carry)?.reread, true);
});

test("HO-FEAT-001 replace_all shows the file when the read succeeds", () => {
  const { thread, path, focus } = openPlanThread("# P\nalpha\nalpha\n");
  thread.messages.push({ role: "user", text: "全部換" });
  const carry = livePlanCarry({
    tool_id: "call_all",
    plan_refs: [path],
    plan_patch: { id: "call_all", path, old: "alpha", new: "BETA", replace_all: true },
  });
  const waiting = plantLivePlan([{ role: "user", text: "全部換" }], carry, null);
  thread.pendingPlanCarry = waiting.pending;
  const file = "# P\nBETA\nBETA\n";
  storeLivePlan(thread, focus, path, file);
  const shown = planForPanel(thread);
  assert.equal(shown.markdown, file);
  assert.equal(shown.note, "來源：即時讀檔");
  assert.equal(shown.key, focus);
  assert.equal(plansIn(thread.messages).length, 1);
});

test("HO-FEAT-001 a fuzzy-matched edit shows the file when the read succeeds", () => {
  const { thread, path, focus } = openPlanThread("# P\nalpha\n");
  thread.messages.push({ role: "user", text: "模糊" });
  const carry = livePlanCarry({
    tool_id: "call_fuzzy",
    plan_refs: [path],
    plan_patch: { id: "call_fuzzy", path, old: "alpha ", new: "BETA" },
  });
  const waiting = plantLivePlan([{ role: "user", text: "模糊" }], carry, null);
  thread.pendingPlanCarry = waiting.pending;
  const local = planForPanel(thread);
  assert.match(local.note || "", /部分修改未套用/);
  const file = "# P\nBETA\n";
  storeLivePlan(thread, focus, path, file);
  const shown = planForPanel(thread);
  assert.equal(shown.markdown, file);
  assert.equal(shown.note, "來源：即時讀檔");
  assert.equal(shown.key, focus);
  assert.doesNotMatch(shown.note, /部分修改未套用/);
});

test("HO-FEAT-001 a V4A patch that names the plan file rereads it and shows the file", () => {
  const { thread, path, focus } = openPlanThread("# P\nalpha\n");
  const other = "C:\\w\\src\\other.js";
  const carry = livePlanCarry({
    tool_id: "call_v4a",
    plan_refs: [other, path],
  });
  const follow = syncOpenPlanPatches(thread, carry);
  assert.equal(follow?.reread, true);
  assert.equal(follow.ref.base, planRefBase(path));
  assert.equal(follow.history.key, focus);
  const file = "# P\nBETA\n";
  storeLivePlan(thread, focus, path, file);
  const shown = planForPanel(thread);
  assert.equal(shown.markdown, file);
  assert.equal(shown.note, "來源：即時讀檔");
  assert.equal(shown.key, focus);
  assert.equal(plansIn(thread.messages).length, 1);
  assert.equal(planView(thread).focus, focus);
});

test("HO-FEAT-001 wiring: patch refresh stays behind tool collapse and off clarify and approval", () => {
  const main = readFileSync(new URL("./main.js", import.meta.url), "utf8");
  const note = main.slice(main.indexOf("function noteTool"), main.indexOf("function handleHermes"));
  assert.ok(note.indexOf("absorbToolEvent") < note.indexOf("syncOpenPlanPatches"));
  assert.ok(note.indexOf("plantToolPlan(id, payload)") < note.indexOf("syncOpenPlanPatches"));
  assert.match(note, /messages === thread\.messages \? syncOpenPlanPatches\(thread, livePlanCarry\(payload\)\)/);
  assert.match(note, /loadLivePlan\(id, thread, follow\.ref, follow\.history\)/);
  const clarify = main.slice(main.indexOf('payload.type === "clarify.request"'), main.indexOf('payload.type === "clarify.settled"'));
  assert.doesNotMatch(clarify, /syncOpenPlanPatches|planLive|loadLivePlan/);
  const approval = main.slice(main.indexOf('payload.type === "approval.request"'), main.indexOf('payload.type === "approval.responded"'));
  assert.doesNotMatch(approval, /syncOpenPlanPatches|planLive|loadLivePlan/);
  const read = main.slice(main.indexOf("async function loadLivePlan"), main.indexOf("function syncChatInPlace"));
  assert.match(read, /beginLivePlanRead\(thread, ref\.base\)/);
  assert.match(read, /livePlanReadCurrent\(thread, read\.generation, ref\.base, read\.seenPatches, read\.coveredIds\)/);
  assert.match(read, /storeLivePlan\(thread, view\.focus, path, text, read\.coveredIds\)/);
  assert.match(main, /node\.querySelector\("\.plan-chip"\)\) return/);
});

test("R-PL-10 the live read is one GET of /api/fs/read-text and nothing is written", () => {
  const client = readFileSync(new URL("../src-tauri/src/client/mod.rs", import.meta.url), "utf8");
  const fn = client.slice(client.indexOf("pub async fn read_plan_text"), client.indexOf("pub async fn ensure_bot_chat"));
  assert.match(fn, /Method::GET, &url_path/);
  assert.match(fn, /is_readable_plan_path\(path\)/);
  assert.match(fn, /rest::FS_READ_TEXT/);
  assert.doesNotMatch(fn, /POST|PUT|DELETE|write-text/);
  const lib = readFileSync(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8");
  assert.match(lib, /async fn read_plan_file/);
  const toml = readFileSync(new URL("../src-tauri/permissions/hermes.toml", import.meta.url), "utf8");
  assert.match(toml, /allow-read-plan-file/);
});
