import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { showApprovalBadge } from "./approval.js";
import { clarifyPending } from "./clarify.js";
import { historyNoticeSealed } from "./sessions.js";

async function noticeWaiting(message) {
  const { historyNoticeWaiting } = await import("./sessions.js");
  return historyNoticeWaiting(message);
}

const main = readFileSync(new URL("./main.js", import.meta.url), "utf8");

/** SA repro: session already finished, local still holds the old clarify. */
function saNotice(id = "c-old") {
  return {
    role: "notice",
    tool_name: "clarify",
    tool_call_id: id,
    text: JSON.stringify({
      text: "邊隻色？",
      asked_at: 1_700_000_000,
      timeout_s: 3600,
      tool_call_id: id,
    }),
  };
}

function parkedClarify(id = "c-old", askedAt = 1_700_000_000_000) {
  return {
    role: "clarify",
    promptId: id,
    status: "pending",
    askedAt,
    question: "邊隻色？",
  };
}

async function waitingOf(messages) {
  const clarifyWait = (messages || []).some((message) => (
    clarifyPending(message) || (message?.tool_name === "clarify" && message?.role === "notice" && !historyNoticeSealed(message))
  ));
  const approvalWait = (messages || []).some((message) => (
    message?.role === "approval" && (message.status === "pending" || message.status === "sending")
  ));
  return { clarifyWait, approvalWait };
}

test("HO-BUG-003 a finished session drops the closed-orb 等你答 badge without opening the panel", async () => {
  const { applyClarifySnapshot } = await import("./clarify.js");
  const { orbWaitLabel } = await import("./approval.js");
  const startedAt = Date.now();
  const notice = saNotice();
  const parked = parkedClarify();
  const transcript = [notice, { role: "user", text: "later" }, { role: "bot", text: "done" }];
  const first = applyClarifySnapshot(transcript, {
    openRequests: [],
    startedAt,
    requestIdsAtStart: ["c-old"],
  });
  const parkedResult = applyClarifySnapshot([parked], {
    openRequests: [],
    startedAt,
    requestIdsAtStart: ["c-old"],
  });
  assert.equal(first.cleared, true);
  assert.equal(parkedResult.cleared, true);
  assert.equal(await noticeWaiting(notice), false);
  assert.equal(historyNoticeSealed(notice), true);
  assert.equal(clarifyPending(parked), false);
  const flags = await waitingOf([...transcript, parked]);
  const closed = orbWaitLabel("System Architect", { ...flags, panelOpen: false });
  assert.equal(closed.badge, false);
  assert.equal(closed.label, "System Architect");
  assert.equal(showApprovalBadge(false, flags.clarifyWait), false);
  const refresh = main.slice(main.indexOf("function refreshBotChats"), main.indexOf("function armChatRefresh"));
  assert.match(main, /setInterval\(refreshBotChats, 4000\)/);
  assert.match(refresh, /reconcileStaleClarify\(bot\.id\)/);
  assert.doesNotMatch(refresh, /openBotPanel|panelIsOpen/);
  const reconcile = main.slice(main.indexOf("async function reconcileStaleClarify"), main.indexOf("function finishClarifySnapshot"));
  assert.match(reconcile, /check_session_run/);
  assert.doesNotMatch(reconcile, /setInterval|panelIsOpen|openBotPanel/);
});

test("HO-BUG-003 an empty snapshot clears only clarify waits that predate it", async () => {
  const { applyClarifySnapshot } = await import("./clarify.js");
  const { orbWaitLabel } = await import("./approval.js");
  const startedAt = 5_000_000;
  const older = parkedClarify("question-1", startedAt - 1_000);
  const newer = parkedClarify("question-2", startedAt + 1_000);
  const messages = [older, newer];
  const restored = applyClarifySnapshot(messages, {
    openRequests: [],
    startedAt,
    requestIdsAtStart: ["question-1"],
  });
  assert.equal(restored.cleared, true);
  assert.equal(older.status, "stale");
  assert.equal(newer.status, "pending");
  assert.equal(clarifyPending(newer), true);
  const closed = orbWaitLabel("System Architect", { clarifyWait: true, panelOpen: false });
  assert.equal(closed.badge, true);
  assert.equal(closed.label, "System Architect，有問題等你答");
});

test("HO-BUG-003 a real pending clarify or approval is left in place", async () => {
  const { applyClarifySnapshot } = await import("./clarify.js");
  const { orbWaitLabel } = await import("./approval.js");
  const startedAt = Date.now();
  const card = parkedClarify("p-live", startedAt - 5_000);
  const approval = { role: "approval", requestId: "a1", status: "pending", description: "rm tmp" };
  const notice = saNotice("c-live");
  const messages = [notice, card, approval];
  const restored = applyClarifySnapshot(messages, {
    openRequests: [{ kind: "clarify", prompt_id: "p-live", method: "clarify" }],
    startedAt,
    requestIdsAtStart: ["p-live", "c-live"],
  });
  assert.equal(restored.cleared, false);
  assert.equal(restored.memory.absentAt, 0);
  assert.equal(card.status, "pending");
  assert.equal(approval.status, "pending");
  assert.equal(historyNoticeSealed(notice), false);
  assert.equal(await noticeWaiting(notice), true);
  const clarify = orbWaitLabel("System Architect", { clarifyWait: true, panelOpen: false });
  assert.equal(clarify.badge, true);
  assert.equal(clarify.label, "System Architect，有問題等你答");
  const tool = orbWaitLabel("System Architect", { approvalWait: true, panelOpen: false });
  assert.equal(tool.label, "System Architect，有工具等緊批准");
  assert.equal(showApprovalBadge(true, true), false);
});

test("HO-BUG-003 opening and closing the panel does not restore a finished session badge", async () => {
  const { applyClarifySnapshot } = await import("./clarify.js");
  const { orbWaitLabel } = await import("./approval.js");
  const startedAt = Date.now();
  const original = saNotice();
  const first = applyClarifySnapshot([original], {
    openRequests: [],
    startedAt,
    requestIdsAtStart: ["c-old"],
  });
  assert.equal(first.memory.ids.includes("c-old"), true);
  for (const panelOpen of [true, false]) {
    const chrome = orbWaitLabel("System Architect", { clarifyWait: false, panelOpen });
    assert.equal(chrome.badge, false);
    assert.equal(chrome.label, "System Architect");
  }
  const reloaded = saNotice();
  const again = applyClarifySnapshot([reloaded], { openRequests: [], memory: first.memory });
  assert.equal(again.cleared, true);
  assert.equal(await noticeWaiting(reloaded), false);
  assert.equal(orbWaitLabel("System Architect", { clarifyWait: false, panelOpen: false }).badge, false);
  const opened = main.slice(main.indexOf("function applyOpened"), main.indexOf("function beginBotHistory"));
  assert.match(opened, /settleRememberedClarify\(thread\)/);
  const bots = main.slice(main.indexOf("const clarifyWait"), main.indexOf("if (chrome.badge)"));
  assert.match(bots, /historyNoticeWaiting/);
  assert.match(main, /orbWaitLabel\(bot\.name/);
});
