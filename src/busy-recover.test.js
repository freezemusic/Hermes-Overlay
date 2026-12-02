import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const main = readFileSync(new URL("./main.js", import.meta.url), "utf8");
const client = readFileSync(new URL("../src-tauri/src/client/mod.rs", import.meta.url), "utf8");
const turn = readFileSync(new URL("../src-tauri/src/client/turn.rs", import.meta.url), "utf8");

function sliceBetween(source, start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, `${start} .. ${end}`);
  return source.slice(from, to);
}

test("HO-BUG-001 fetch_run asks the server before an open run stays running", () => {
  const fetchRun = sliceBetween(client, "pub async fn fetch_run", "pub async fn steer_run");
  assert.match(fetchRun, /live_session_run/);
  assert.match(fetchRun, /open_run_status/);
  assert.doesNotMatch(
    fetchRun,
    /let status = if controls\.is_empty\(\) \{ "running" \} else \{ "waiting_for_approval" \}/,
  );
  const decide = sliceBetween(turn, "pub fn open_run_status", "fn json_field");
  assert.match(decide, /waiting_for_approval/);
  assert.match(decide, /"completed"/);
  assert.match(decide, /"running"/);
  const live = sliceBetween(turn, "pub fn session_run_is_live", "fn json_field");
  assert.match(live, /"waiting"/);
  assert.match(live, /"working"/);
  assert.doesNotMatch(live, /"idle"|"curating"|"organising"|"organizing"/);
});

test("HO-BUG-001 a busy panel rechecks and returns to idle when the server run is over", () => {
  const refresh = sliceBetween(main, "function refreshBotChats", "function armChatRefresh");
  assert.match(refresh, /recoverRunControls\(bot\.id\)/);
  assert.match(refresh, /isSuborbId\(id\)/);
  assert.match(refresh, /recoverRunControls\(id\)/);
  assert.match(refresh, /thread\.stopping/);
  assert.match(refresh, /catchUpSession/);
  assert.doesNotMatch(refresh, /loadBotHistory|reloadOpenSession/);
  const recover = sliceBetween(main, "async function recoverRunControls", "function noteTool");
  assert.match(recover, /!asking && !approving && decision === "idle"/);
  assert.match(recover, /releaseIdleSuborb\(id\)/);
  assert.match(recover, /!isSuborbId\(id\)/);
  assert.match(recover, /!thread\.stopping && !thread\.watchReply && !thread\.cancelHold/);
  assert.match(recover, /setBotStatus\(id, "閒置", "idle"\)/);
  assert.match(recover, /clearRunSession\(thread\)/);
  assert.match(recover, /noteActivity\(id, \{ type: "completed", text: "" \}\)/);
});
