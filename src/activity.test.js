import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  THINKING_WATCHDOG_MS,
  TOAST_MAX,
  ACTIVITY_TICK_MS,
  activityTickWanted,
  activityTicks,
  emptyActivity,
  pushToast,
  reduceActivity,
  formatToastClock,
  orbMotion,
  statusAfterWatchdog,
  toastAnchor,
  toastSide,
} from "./activity.js";

test("thinking follows send, tools, tokens, and terminal events", () => {
  let state = emptyActivity();
  let step = reduceActivity(state, { type: "send" }, 0);
  assert.equal(step.state.thinking, true);
  assert.equal(step.state.streaming, false);
  assert.equal(step.state.deadline, THINKING_WATCHDOG_MS);
  state = step.state;

  step = reduceActivity(state, { type: "run.started" }, 1000);
  assert.equal(step.state.thinking, true);
  assert.equal(step.state.deadline, 1000 + THINKING_WATCHDOG_MS);

  step = reduceActivity(step.state, { type: "tool.progress", text: "讀檔" }, 2000);
  assert.equal(step.state.thinking, true);
  assert.equal(step.toast.kind, "tool");
  assert.equal(step.toast.text, "讀檔");
  assert.equal(step.unread, true);
  assert.equal(step.state.deadline, 2000 + THINKING_WATCHDOG_MS);

  step = reduceActivity(step.state, { type: "delta" }, 3000);
  assert.equal(step.state.thinking, false);
  assert.equal(step.state.streaming, true);
  assert.equal(step.toast, null);

  step = reduceActivity(step.state, { type: "completed", text: "做好" }, 4000);
  assert.deepEqual(step.state, emptyActivity());
  assert.equal(step.toast.kind, "message");
  assert.equal(step.unread, true);

  step = reduceActivity({ thinking: true, streaming: false, deadline: 1 }, { type: "failed", text: "" }, 9);
  assert.equal(step.state.thinking, false);
  assert.equal(step.toast.kind, "error");
  assert.equal(step.toast.text, "回覆失敗");

  step = reduceActivity({ thinking: true, streaming: true, deadline: 1 }, { type: "cancelled" }, 9);
  assert.equal(step.toast.text, "已停止");

  step = reduceActivity({ thinking: true, streaming: true, deadline: 1 }, { type: "watchdog" }, 90_000);
  assert.deepEqual(step.state, emptyActivity());

  const quiet = reduceActivity(emptyActivity(), { type: "tool.progress", name: "_thinking", text: "_thinking" }, 5000);
  assert.equal(quiet.state.thinking, true);
  assert.equal(quiet.toast, null);
  assert.equal(quiet.unread, false);
  assert.equal(quiet.state.deadline, 5000 + THINKING_WATCHDOG_MS);
  const reasoning = reduceActivity(emptyActivity(), { type: "tool.progress", name: "reasoning", text: "reasoning" }, 1);
  assert.equal(reasoning.toast, null);
  assert.equal(reasoning.unread, false);
  assert.equal(statusAfterWatchdog("思考中…"), "等候中");
  assert.equal(statusAfterWatchdog("等緊批准"), "等緊批准");
  assert.equal(statusAfterWatchdog("閒置"), "閒置");

  assert.equal(orbMotion(reduceActivity(emptyActivity(), { type: "send" }, 0).state, "busy"), "spin");
  assert.equal(orbMotion(reduceActivity(emptyActivity(), { type: "delta" }, 0).state, "busy"), "spin");
  assert.equal(orbMotion(reduceActivity({ thinking: true, streaming: false, deadline: 1 }, { type: "watchdog" }, 90_000).state, "busy"), "wait");
  assert.equal(orbMotion(emptyActivity(), "idle"), "idle");
  assert.equal(orbMotion(emptyActivity(), "error"), "idle");
});

test("a real activity event ticks once; quiet-busy and a stall are the same state", () => {
  assert.equal(ACTIVITY_TICK_MS, 420);
  for (const type of ["send", "run.started", "tool", "tool.progress", "delta"]) {
    assert.equal(activityTicks({ type }), true, type);
  }
  for (const type of ["watchdog", "completed", "failed", "cancelled", "status", ""]) {
    assert.equal(activityTicks({ type }), false, type);
  }
  assert.equal(activityTicks({ type: "status", state: "busy" }), false);
  assert.equal(activityTicks({ type: "tool.progress", name: "_thinking", text: "_thinking" }), true);

  const live = reduceActivity(emptyActivity(), { type: "tool.progress", text: "讀檔" }, 0).state;
  assert.equal(orbMotion(live, "busy"), "spin");
  assert.equal(activityTickWanted({ type: "tool.progress" }, live, "busy"), true);
  assert.equal(activityTickWanted({ type: "delta" }, reduceActivity(live, { type: "delta" }, 10).state, "busy"), true);

  const quiet = reduceActivity(live, { type: "watchdog" }, THINKING_WATCHDOG_MS).state;
  assert.equal(orbMotion(quiet, "busy"), "wait");
  assert.equal(activityTickWanted({ type: "watchdog" }, quiet, "busy"), false);
  // Still busy and no new event: a quiet tool and a stall look the same.
  // A later tool event may tick once, but it does not invent a stall signal.
  assert.equal(orbMotion(emptyActivity(), "busy"), "wait");
  assert.equal(orbMotion(quiet, "busy"), orbMotion(emptyActivity(), "busy"));
  const nudged = reduceActivity(quiet, { type: "tool" }, THINKING_WATCHDOG_MS + 1);
  assert.equal(orbMotion(nudged.state, "busy"), "wait");
  assert.equal(activityTickWanted({ type: "tool" }, nudged.state, "busy"), true);
  assert.equal(activityTickWanted({ type: "tool" }, emptyActivity(), "idle"), false);
  assert.equal(activityTickWanted({ type: "completed" }, emptyActivity(), "idle"), false);
});

test("the orb tick is one-shot and waiting does not spin", () => {
  const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
  const main = readFileSync(new URL("./main.js", import.meta.url), "utf8");
  assert.match(main, /activityTickWanted\(event,/);
  assert.match(main, /pulseActivityTick\(/);
  assert.match(main, /is-activity-tick/);
  assert.match(css, new RegExp(`animation:\\s*orb-activity-tick ${ACTIVITY_TICK_MS}ms linear 1`));
  assert.doesNotMatch(css, /orb-activity-tick[^;}]*infinite/);
  const orbThink = css.match(/\.bot-btn\.is-thinking \.spinner \{[^}]*\}/s)?.[0] || "";
  assert.match(orbThink, /animation:\s*none/);
  assert.doesNotMatch(orbThink, /infinite/);
  assert.match(css, /\.bot-btn\.is-waiting \.spinner \{[^}]*animation:\s*none/s);
  assert.match(css, /\.bot-btn \.spinner \{[^}]*pointer-events:\s*none/s);
  const subRunning = css.match(/\.suborb-disc\.is-running::after \{[^}]*\}/s)?.[0] || "";
  assert.match(subRunning, /animation:\s*none/);
  assert.match(subRunning, /pointer-events:\s*none/);
  assert.doesNotMatch(subRunning, /infinite/);
  assert.match(css, /\.suborb-disc\.is-running\.is-waiting::after \{[^}]*animation:\s*none/s);
  const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
  assert.match(reduced, /\.bot-btn\.is-activity-tick \.spinner \{[^}]*animation:\s*none/s);
  assert.match(reduced, /\.suborb-disc\.is-activity-tick::after,[\s\S]*?\{[^}]*animation:\s*none/);
});

test("toast clock is 24-hour HH:MM", () => {
  assert.equal(formatToastClock(new Date(2026, 9, 15, 21, 42, 7)), "21:42");
  assert.equal(formatToastClock(new Date(2026, 9, 15, 9, 5, 0)), "09:05");
  assert.equal(formatToastClock(new Date(2026, 9, 15, 0, 0, 0)), "00:00");
  assert.doesNotMatch(formatToastClock(new Date(2026, 9, 15, 21, 42)), /下午|上午|AM|PM/i);
});

test("toasts stack to three and sit away from the screen edge", () => {
  let stack = [];
  for (const id of ["a", "b", "c", "d"]) stack = pushToast(stack, { id });
  assert.equal(stack.length, TOAST_MAX);
  assert.deepEqual(stack.map((item) => item.id), ["b", "c", "d"]);
  const rightOrb = { x: 900, y: 40, w: 52, h: 52 };
  assert.equal(toastSide(rightOrb, 1000), "left");
  const left = toastAnchor(rightOrb, { width: 1000, height: 800 }, 1);
  assert.equal(left.side, "left");
  assert.ok(left.x < rightOrb.x);
  assert.ok(left.y > rightOrb.y);
  const leftOrb = { x: 16, y: 40, w: 52, h: 52 };
  assert.equal(toastSide(leftOrb, 1000), "right");
});
