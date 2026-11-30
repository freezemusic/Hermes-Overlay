/** Thinking arc, streaming cursor, and toast timing. No infinite idle motion.
 *  The closed orb is a clock hand: a real activity event steps it forward.
 *  Quiet time only fades it. Grey at 90s means quiet, not stalled.
 *  A status that only says busy/running is not a step. */

export const THINKING_WATCHDOG_MS = 90_000;
export const ARC_STEP_DEG = 30;
export const ARC_STEP_GAP_MS = 1_000;
export const ARC_STEP_MS = 240;
export const ARC_FADE_30_MS = 30_000;
export const ARC_FADE_60_MS = 60_000;
export const TOAST_MS = 5_000;
export const TOAST_MAX = 3;

const ACTIVITY_TICK_TYPES = new Set(["send", "run.started", "tool", "tool.progress", "delta"]);

export function emptyActivity() {
  return { thinking: false, streaming: false, deadline: null };
}

/**
 * send / run.started -> thinking.
 * tool.progress keeps the spinner and raises a toast.
 * Names starting with "_" (and "reasoning") stay internal: spinner only.
 * assistant delta -> streaming (spinner off).
 * completed / failed / cancelled / watchdog clear both.
 * The closed orb keeps its arc while thinking or streaming. A real activity
 * event may step that arc; the watchdog does not. A run that is still busy
 * then waits without motion. Any live event resets the 90s deadline.
 * Busy/running with no new event is the same client state for a quiet tool
 * and a stall — grey only means those 90s passed.
 */
export function isInternalProgress(event) {
  const name = String(event?.name || "").trim();
  const text = String(event?.text || "").trim();
  const head = name || text.split(/\s|—/)[0] || "";
  if (!head) return false;
  return head.startsWith("_") || /^reasoning$/i.test(head);
}

/** After the watchdog, replace a 思考中 label. The run may still be busy. */
export function statusAfterWatchdog(current) {
  const text = String(current || "");
  if (text.includes("思考中")) return "等候中";
  return text;
}

/**
 * Orb ring: arc up while a run is producing events (`spin` — shown, not an
 * infinite animation), static wait after the watchdog, idle otherwise.
 * Waiting must not start an infinite animation. `spin` here means the
 * recently-live arc, not a continuous rotation.
 */
export function orbMotion(activity, statusState = "idle") {
  if (activity?.thinking || activity?.streaming) return "spin";
  if (statusState === "busy") return "wait";
  return "idle";
}

/** True only for an activity event that just arrived. Not watchdog, not
 *  a terminal event, and not a status/list row that still says running. */
export function activityTicks(event) {
  return ACTIVITY_TICK_TYPES.has(String(event?.type || ""));
}

/** Elapsed quiet time → live, fade30 (.7), fade60 (.5), or wait (grey). */
export function arcPhase(elapsed) {
  const age = Number(elapsed) || 0;
  if (age >= THINKING_WATCHDOG_MS) return "wait";
  if (age >= ARC_FADE_60_MS) return "fade60";
  if (age >= ARC_FADE_30_MS) return "fade30";
  return "live";
}

/** Ms until the next fade class. Null once the arc is already grey. */
export function arcFadeDelay(elapsed) {
  const age = Number(elapsed) || 0;
  if (age < ARC_FADE_30_MS) return ARC_FADE_30_MS - age;
  if (age < ARC_FADE_60_MS) return ARC_FADE_60_MS - age;
  if (age < THINKING_WATCHDOG_MS) return THINKING_WATCHDOG_MS - age;
  return null;
}

export function arcClassNames(hand, now) {
  if (!hand) return [];
  const phase = arcPhase(now - hand.since);
  if (phase === "fade30") return ["is-arc-30"];
  if (phase === "fade60") return ["is-arc-60"];
  if (phase === "wait") return ["is-arc-wait"];
  return [];
}

/** Running became true and no stream event has been seen. No step. */
export function beginQuietArc(hand, now) {
  if (hand) return hand;
  return { deg: 0, lastStep: null, since: now };
}

/**
 * One forward step of 30°, at most once per second. The angle only grows,
 * so the transition never plays backwards. A throttled event still restarts
 * the fade clock. Coming out of the 90s park, the step is +30 from 12 o'clock.
 */
export function noteArcEvent(hand, now) {
  const prev = hand || { deg: 0, lastStep: null, since: now };
  const waiting = arcPhase(now - prev.since) === "wait";
  const gap = prev.lastStep == null ? Infinity : now - prev.lastStep;
  const stepped = waiting || gap >= ARC_STEP_GAP_MS;
  return {
    deg: stepped ? (waiting ? ARC_STEP_DEG : prev.deg + ARC_STEP_DEG) : prev.deg,
    lastStep: stepped ? now : prev.lastStep,
    since: now,
    stepped,
  };
}

/** Paint values for the closed arc. `color` null means the bot colour. */
export function arcPaint(hand, now, { suborb = false } = {}) {
  const phase = arcPhase(now - (hand?.since ?? now));
  if (phase === "wait") {
    return {
      phase,
      turn: 0,
      sweep: suborb ? 90 : 60,
      origin: suborb ? -45 : -30,
      color: "#14142b",
      opacity: 0.7,
      weight: 2,
    };
  }
  const opacity = phase === "fade60" ? 0.5 : phase === "fade30" ? 0.7 : 1;
  return {
    phase,
    turn: hand?.deg || 0,
    sweep: 90,
    origin: 0,
    color: null,
    opacity,
  };
}

export function reduceActivity(state, event, now = 0) {
  const current = state || emptyActivity();
  const live = (patch) => ({
    thinking: patch.thinking,
    streaming: patch.streaming,
    deadline: now + THINKING_WATCHDOG_MS,
  });
  switch (event.type) {
    case "send":
    case "run.started":
      return { state: live({ thinking: true, streaming: false }), toast: null, unread: false };
    case "tool.progress": {
      const quiet = isInternalProgress(event);
      return {
        state: live({ thinking: true, streaming: false }),
        toast: quiet ? null : { kind: "tool", text: event.text || "工具" },
        unread: !quiet,
      };
    }
    case "tool":
      return {
        state: live({
          thinking: current.thinking && !current.streaming,
          streaming: current.streaming,
        }),
        toast: null,
        unread: false,
      };
    case "delta":
      return { state: live({ thinking: false, streaming: true }), toast: null, unread: false };
    case "completed": {
      const text = String(event.text || "").trim();
      return {
        state: { thinking: false, streaming: false, deadline: null },
        toast: text ? { kind: "message", text } : null,
        unread: !!text,
      };
    }
    case "failed":
    case "cancelled":
      return {
        state: { thinking: false, streaming: false, deadline: null },
        toast: {
          kind: "error",
          text: String(event.text || "").trim() || (event.type === "cancelled" ? "已停止" : "回覆失敗"),
        },
        unread: true,
      };
    case "watchdog":
      return { state: emptyActivity(), toast: null, unread: false };
    default:
      return { state: current, toast: null, unread: false };
  }
}

export function pushToast(stack, item, max = TOAST_MAX) {
  return [...stack, item].slice(-max);
}

/** Side away from the nearer screen edge. `left` means the toast sits left of the orb. */
export function toastSide(orb, viewportWidth) {
  const center = orb.x + orb.w / 2;
  const width = viewportWidth || 1;
  return width - center < center ? "left" : "right";
}

/** 24-hour HH:MM. Locale 12-hour strings such as 下午09:42 are not used. */
export function formatToastClock(date = new Date()) {
  const value = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  return `${String(value.getHours()).padStart(2, "0")}:${String(value.getMinutes()).padStart(2, "0")}`;
}

export function toastAnchor(orb, viewport, index = 0) {
  const width = 280;
  const gap = 12;
  const stack = 8;
  const side = toastSide(orb, viewport.width);
  const rawX = side === "left" ? orb.x - width - gap : orb.x + orb.w + gap;
  const x = Math.max(8, Math.min(rawX, Math.max(8, viewport.width - width - 8)));
  const y = Math.max(8, orb.y + index * (72 + stack));
  return { side, x, y, width };
}
