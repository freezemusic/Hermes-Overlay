import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  ARC_STEP_DEG,
  ARC_STEP_GAP_MS,
  THINKING_WATCHDOG_MS,
  TOAST_MAX,
  activityTicks,
  arcClassNames,
  arcFadeDelay,
  arcPaint,
  arcPhase,
  beginQuietArc,
  emptyActivity,
  noteArcEvent,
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

test("the arc steps forward at most once a second and never backwards", () => {
  for (const type of ["send", "run.started", "tool", "tool.progress", "delta"]) {
    assert.equal(activityTicks({ type }), true, type);
  }
  for (const type of ["watchdog", "completed", "failed", "cancelled", "status", ""]) {
    assert.equal(activityTicks({ type }), false, type);
  }
  assert.equal(statusAfterWatchdog("思考中…"), "等候中");
  assert.equal(statusAfterWatchdog("卡住"), "卡住");
  assert.doesNotMatch(statusAfterWatchdog("思考中…"), /卡住/);

  let hand = noteArcEvent(null, 0);
  assert.equal(hand.deg, ARC_STEP_DEG);
  assert.equal(hand.stepped, true);
  for (const at of [100, 200, 500, ARC_STEP_GAP_MS - 1]) {
    const next = noteArcEvent(hand, at);
    assert.equal(next.deg, hand.deg);
    assert.equal(next.stepped, false);
    assert.equal(next.since, at);
    hand = next;
  }
  const again = noteArcEvent(hand, ARC_STEP_GAP_MS);
  assert.equal(again.deg, ARC_STEP_DEG * 2);
  assert.ok(again.deg > hand.deg);
  let cursor = again;
  for (let i = 2; i < 12; i += 1) {
    cursor = noteArcEvent(cursor, i * ARC_STEP_GAP_MS);
    assert.equal(cursor.deg, (i + 1) * ARC_STEP_DEG);
    assert.ok(cursor.deg > cursor.deg - ARC_STEP_DEG);
  }

  const parked = { deg: 180, lastStep: 0, since: 0 };
  assert.equal(arcPhase(THINKING_WATCHDOG_MS), "wait");
  const resumed = noteArcEvent(parked, THINKING_WATCHDOG_MS);
  assert.equal(resumed.deg, ARC_STEP_DEG);
  assert.equal(resumed.since, THINKING_WATCHDOG_MS);

  const quiet = beginQuietArc(null, 5);
  assert.equal(quiet.deg, 0);
  assert.equal(beginQuietArc(quiet, 50_000), quiet);
  assert.equal(noteArcEvent(quiet, 5).deg, ARC_STEP_DEG);
});

test("quiet fade is class steps, and grey is not a stall signal", () => {
  assert.equal(arcPhase(0), "live");
  assert.equal(arcPhase(29_999), "live");
  assert.equal(arcPhase(30_000), "fade30");
  assert.equal(arcPhase(60_000), "fade60");
  assert.equal(arcPhase(90_000), "wait");
  assert.equal(arcFadeDelay(0), 30_000);
  assert.equal(arcFadeDelay(30_000), 30_000);
  assert.equal(arcFadeDelay(60_000), 30_000);
  assert.equal(arcFadeDelay(90_000), null);
  const hand = { deg: 90, lastStep: 0, since: 0 };
  assert.deepEqual(arcClassNames(hand, 0), []);
  assert.deepEqual(arcClassNames(hand, 30_000), ["is-arc-30"]);
  assert.deepEqual(arcClassNames(hand, 60_000), ["is-arc-60"]);
  assert.deepEqual(arcClassNames(hand, 90_000), ["is-arc-wait"]);
  const live = arcPaint(hand, 0);
  const faded = arcPaint(hand, 60_000);
  const grey = arcPaint(hand, 90_000);
  assert.equal(live.opacity, 1);
  assert.equal(live.sweep, 90);
  assert.equal(live.turn, 90);
  assert.equal(live.color, null);
  assert.equal(arcPaint(hand, 30_000).opacity, 0.7);
  assert.equal(faded.opacity, 0.5);
  assert.equal(faded.turn, 90);
  assert.deepEqual(grey, {
    phase: "wait", turn: 0, sweep: 60, origin: -30, color: "#14142b", opacity: 0.7, weight: 2,
  });
  assert.equal(arcPaint(hand, 90_000, { suborb: true }).sweep, 90);
  assert.equal(arcPaint(hand, 90_000, { suborb: true }).origin, -45);
  const stall = arcPaint({ deg: 0, lastStep: null, since: 0 }, 90_000);
  assert.equal(stall.color, grey.color);
  assert.equal(stall.phase, "wait");

  const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
  const main = readFileSync(new URL("./main.js", import.meta.url), "utf8");
  assert.match(main, /noteArcEvent\(/);
  assert.match(main, /syncSuborbArc\(/);
  assert.doesNotMatch(main, /pulseActivityTick|is-activity-tick/);
  const arcFns = main.slice(main.indexOf("function releaseArc"), main.indexOf("function armWatchdog"));
  assert.doesNotMatch(arcFns, /offsetWidth/);
  assert.match(arcFns, /noteArcEvent/);
  assert.match(css, /transition:\s*transform 240ms cubic-bezier\(\.2,\.8,\.2,1\)/);
  assert.match(css, /--arc-sweep:\s*60deg/);
  assert.match(css, /--arc-origin:\s*-30deg/);
  assert.match(css, /--arc-sweep:\s*90deg/);
  assert.match(css, /--arc-origin:\s*-45deg/);
  assert.match(css, /--arc-color:\s*#14142b/);
  assert.match(css, /color-mix\(in srgb, rgb\(var\(--bot-rgb\)\) 75%, #14142b\)/);
  assert.match(css, /transparent 14px, #000 14px, #000 15px/);
  assert.match(css, /transparent 13px, #000 13px, #000 15px/);
  assert.match(css, /transparent 6px, #000 6px, #000 8px/);
  assert.match(css, /inset:\s*-2\.5px/);
  assert.match(main, /SUBORB_ARC_OUTSET_PX/);
  assert.match(css, /--arc-opacity:\s*\.7/);
  assert.match(css, /--arc-opacity:\s*\.5/);
  assert.match(css, /conic-gradient\(from var\(--arc-origin/);
  assert.doesNotMatch(css, /orb-activity-tick/);
  assert.match(css, /\.bot-btn \.spinner \{[^}]*pointer-events:\s*none/s);
  assert.match(css, /\.suborb-disc\.is-running::after,[\s\S]*?pointer-events:\s*none/);
  const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
  assert.match(reduced, /\.bot-btn\.is-thinking \.spinner,[\s\S]*?transition:\s*none !important/);
  assert.match(reduced, /--arc-opacity/);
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
