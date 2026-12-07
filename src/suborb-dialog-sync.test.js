import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { finishWatchedRows } from "./sessions.js";
import { emptySuborbModel, reconcileSuborbs } from "./suborb.js";

const main = readFileSync(new URL("./main.js", import.meta.url), "utf8");
const suborbSrc = readFileSync(new URL("./suborb.js", import.meta.url), "utf8");
const lib = readFileSync(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8");

const bot = { id: "bot-chat", title: "Bot Chat", message_count: 4, last_active: 10, source: "api_server" };

function sliceFn(source, name, nextName) {
  const start = source.indexOf(name);
  assert.ok(start >= 0, `${name} missing`);
  const end = nextName ? source.indexOf(nextName, start + name.length) : source.length;
  assert.ok(end > start, `${nextName} missing after ${name}`);
  return source.slice(start, end);
}

test("HO-BUG-002 external reply catch-up when an open sub-orb stamp moves", async () => {
  const { suborbDialogCatchUp } = await import("./suborb.js");
  const shown = { message_count: 2, last_active: 5 };
  const wake = {
    id: "pinned-task",
    title: "釘住任務",
    source: "api_server",
    message_count: 4,
    last_active: 12,
  };
  assert.equal(suborbDialogCatchUp({
    open: true,
    loaded: true,
    shown,
    row: wake,
    streaming: false,
  }), "catch-up");
  assert.equal(suborbDialogCatchUp({
    open: true,
    loaded: true,
    shown: { message_count: 4, last_active: 5 },
    row: { ...wake, message_count: 4, last_active: 18 },
    streaming: false,
  }), "catch-up");
  assert.equal(suborbDialogCatchUp({
    open: true,
    loaded: false,
    shown: null,
    row: wake,
    streaming: false,
  }), "loading");
  const load = sliceFn(main, "async function loadSuborb", "async function sendSuborb");
  const stampAt = load.indexOf("rememberSuborbDialogStamp(id, opened)");
  const listAt = load.indexOf("noteSuborbList(");
  assert.ok(stampAt >= 0 && listAt >= 0 && stampAt < listAt);
});

test("HO-BUG-002 same stamp does not read again and a catch-up merge does not duplicate", async () => {
  const { suborbDialogCatchUp } = await import("./suborb.js");
  const row = { id: "pinned-task", source: "api_server", message_count: 4, last_active: 12 };
  const shown = { message_count: 4, last_active: 12 };
  assert.equal(suborbDialogCatchUp({
    open: true,
    loaded: true,
    shown,
    row,
    streaming: false,
  }), "same");
  const clarify = { role: "clarify", promptId: "q1", question: "哪個？", status: "pending", text: "" };
  const approval = { role: "approval", requestId: "a1", description: "跑", command: "ls", status: "pending", text: "" };
  const existing = [
    { role: "user", text: "hi" },
    { role: "bot", text: "hello" },
    clarify,
    approval,
  ];
  const incoming = [
    { role: "user", text: "hi" },
    { role: "bot", text: "hello" },
    { role: "bot", text: "wake reply" },
  ];
  const talk = (rows) => rows.filter((message) => message.role === "user" || message.role === "bot").map((message) => message.text);
  const once = finishWatchedRows(existing, incoming, true);
  assert.deepEqual(talk(once), ["hi", "hello", "wake reply"]);
  assert.equal(once.filter((message) => message.role === "clarify" && message.promptId === "q1").length, 1);
  assert.equal(once.filter((message) => message.role === "approval" && message.requestId === "a1").length, 1);
  const twice = finishWatchedRows(once, incoming, true);
  assert.deepEqual(talk(twice), ["hi", "hello", "wake reply"]);
  assert.equal(twice.filter((message) => message.role === "clarify" && message.promptId === "q1").length, 1);
  assert.equal(twice.filter((message) => message.role === "approval" && message.requestId === "a1").length, 1);
  const sync = sliceFn(main, "function syncOpenSuborbDialogs", "function noteSuborbList");
  assert.match(sync, /catchUpSession\(id, \{ adoptRun: false \}\)/);
  assert.doesNotMatch(sync, /appendMessage\(/);
});

test("HO-BUG-002 a local overlay stream is not interrupted", async () => {
  const { overlayTurnLive, suborbDialogCatchUp } = await import("./suborb.js");
  const row = { id: "pinned-task", source: "api_server", message_count: 6, last_active: 30 };
  const shown = { message_count: 4, last_active: 10 };
  assert.equal(suborbDialogCatchUp({
    open: true,
    loaded: true,
    shown,
    row,
    streaming: true,
  }), "streaming");
  assert.equal(overlayTurnLive({
    runId: "run-local",
    messages: [{ role: "bot", text: "未講完", live: true }],
  }), true);
  assert.equal(overlayTurnLive({
    messages: [{ role: "bot", text: "未講完", live: true }],
  }), true);
  assert.equal(overlayTurnLive({ queued: true, messages: [] }), true);
  assert.equal(overlayTurnLive({ stopping: true, messages: [] }), true);
  assert.equal(overlayTurnLive({
    messages: [{ role: "bot", text: "手機", live: true, remote: true }],
  }), false);
  assert.equal(overlayTurnLive({
    messages: [{ role: "clarify", promptId: "q1", status: "pending" }],
  }), false);
  assert.equal(overlayTurnLive({
    messages: [{ role: "approval", requestId: "a1", status: "pending" }],
  }), false);
  const merge = sliceFn(main, "function mergeCaughtUp", "async function catchUpSession");
  assert.match(merge, /adoptRun === false && isSuborbId\(id\) && \(overlayTurnLive\(thread\) \|\| state\.busy\.has\(id\)\)/);
  assert.match(merge, /if \(changed && panelFor\(id\)\) renderChat\(id\)/);
  assert.match(merge, /queueControlRecovery\(id\)/);
  const sync = sliceFn(main, "function syncOpenSuborbDialogs", "function noteSuborbList");
  assert.match(sync, /if \(decision !== "catch-up"\) continue/);
  assert.match(sync, /overlayTurnLive\(thread\) \|\| state\.busy\.has\(id\)/);
});

test("HO-BUG-002 kanban and cron sessions do not auto-pop", async () => {
  const { suborbDialogCatchUp } = await import("./suborb.js");
  const kanban = {
    id: "k",
    title: "看板任務",
    source: "kanban",
    created_source: "kanban",
    message_count: 8,
    last_active: 20,
    started_at: 3,
  };
  const cron = {
    id: "c",
    title: "排程",
    source: "cron",
    created_source: "cron",
    message_count: 3,
    last_active: 9,
    started_at: 4,
  };
  const shown = { message_count: 1, last_active: 1 };
  assert.equal(suborbDialogCatchUp({
    open: false,
    loaded: true,
    shown,
    row: kanban,
    streaming: false,
  }), "closed");
  assert.equal(suborbDialogCatchUp({
    open: false,
    loaded: true,
    shown,
    row: cron,
    streaming: false,
  }), "closed");
  assert.equal(suborbDialogCatchUp({
    open: true,
    loaded: true,
    shown,
    row: kanban,
    streaming: false,
  }), "catch-up");
  const base = reconcileSuborbs(emptySuborbModel(), {
    sessions: [bot],
    mainId: "bot-chat",
    pinned: [],
    openIds: [],
    lockBaseline: true,
    now: 0,
  });
  const later = reconcileSuborbs(base.model, {
    sessions: [bot, kanban, cron],
    mainId: "bot-chat",
    pinned: [],
    openIds: [],
    lockBaseline: true,
    now: 10,
  });
  assert.deepEqual(later.shown.map((row) => row.id), []);
  const wanted = suborbSrc.slice(
    suborbSrc.indexOf("const automated = isAutomatedSession"),
    suborbSrc.indexOf("if (!wanted"),
  );
  assert.match(wanted, /wanted = pinnedHere \|\| forced \|\| \(!automated && \(isNew \|\| moved\)\)/);
  const sync = sliceFn(main, "function syncOpenSuborbDialogs", "function noteSuborbList");
  assert.doesNotMatch(sync, /openSuborbPanel/);
});

test("HO-BUG-002 catch-up is wired to the session list without a new poller", () => {
  const note = sliceFn(main, "function noteSuborbList", "function armSuborbDismiss");
  assert.match(note, /syncOpenSuborbDialogs\(profile\)/);
  const sync = sliceFn(main, "function syncOpenSuborbDialogs", "function noteSuborbList");
  assert.match(sync, /suborbDialogCatchUp\(/);
  assert.match(sync, /catchUpSession\(id, \{ adoptRun: false \}\)/);
  assert.doesNotMatch(sync, /setInterval|setTimeout/);
  const deliver = sliceFn(main, "function deliverSessions", "function sessionRunIsLive");
  assert.match(deliver, /state\.sessionListGen = \(state\.sessionListGen \|\| 0\) \+ 1/);
  assert.match(main, /setInterval\(refreshBotChats, 4000\)/);
  assert.match(lib, /std::thread::sleep\(std::time::Duration::from_secs\(3\)\)/);
  const watch = sliceFn(lib, "async fn poll_bot_chats", "fn session_map");
  assert.match(watch, /"type": "sessions"/);
  assert.doesNotMatch(watch, /syncOpenSuborbDialogs|open_suborb/);
});
