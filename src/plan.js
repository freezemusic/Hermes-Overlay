/** Detect a Hermes `/plan` reply and pull a title out of its markdown. */

/** Both separators. A missing slash before `.hermes` (`Workbench.hermes\plans\`) still matches. */
const PLAN_PATH = /\.hermes[\\/]plans[\\/]([^\s)]+?)\.md/;
/** Only used by the sub-orb tail badge (tailSignals), never to open a plan. */
const PLAN_MIN_CHARS = 200;

export function isHermesPlanPath(path) {
  return PLAN_PATH.test(String(path || ""));
}

/** R-PL-10: the lower-case file stem that identifies a plan file, whatever the folder or slash. */
export function planRefBase(path) {
  const match = String(path || "").match(PLAN_PATH);
  if (!match) return "";
  return (match[1].split(/[\\/]/).pop() || "").toLowerCase();
}

/** The `.hermes/plans/<file>.md` form of a path (or "" when it is not one). */
function planRefRelative(path) {
  const match = String(path || "").match(PLAN_PATH);
  if (!match) return "";
  return `.hermes/plans/${match[1].split(/[\\/]/).pop()}.md`;
}

/**
 * R-PL-10 (Devon 2026-11-20 「有 .md 就可以看計劃」): the plan file a bot message
 * refers to, by its own write_file, any tool call on that path (patch, read...)
 * or the path in its text. Only shows the chip; it never opens a plan by itself.
 */
export function planRefFor(message) {
  if (!message || message.role !== "bot" || message.live) return null;
  const candidates = [String(message.plan?.path || ""), ...(Array.isArray(message.plan_refs) ? message.plan_refs : []), String(message.text || "")];
  for (const raw of candidates) {
    const base = planRefBase(raw);
    if (base) return { base, path: planRefRelative(raw) };
  }
  return null;
}

/**
 * R-PL-10: may this path be read from the server? Only an absolute
 * `.hermes/plans/<one file>.md`, with separators normalised and no `..`, UNC or file: form.
 */
export function isReadablePlanPath(path) {
  const raw = String(path || "").trim();
  if (!raw || /[\u0000-\u001f]/.test(raw)) return false;
  const norm = raw.replace(/\\/g, "/");
  if (/^file:/i.test(norm) || norm.startsWith("//")) return false;
  if (!(/^[A-Za-z]:\//.test(norm) || norm.startsWith("/"))) return false;
  if (norm.split("/").includes("..")) return false;
  const at = norm.indexOf("/.hermes/plans/");
  if (at < 0) return false;
  const file = norm.slice(at + "/.hermes/plans/".length);
  return file.length > 3 && !file.includes("/") && file.toLowerCase().endsWith(".md");
}

/**
 * R-PL-10: fields a live `write_file` / `patch` event may attach.
 * Anything that is not a `.hermes/plans/*.md` path is dropped here as well as in Rust.
 */
export function livePlanCarry(payload) {
  if (!payload || typeof payload !== "object") return null;
  const plan = payload.plan && typeof payload.plan === "object" ? payload.plan : null;
  const refs = Array.isArray(payload.plan_refs) ? payload.plan_refs.map((item) => String(item || "")).filter(Boolean) : [];
  const patch = payload.plan_patch && typeof payload.plan_patch === "object" ? payload.plan_patch : null;
  const content = String(plan?.content || "");
  const hasPlan = !!content && isHermesPlanPath(plan?.path);
  const planRefs = refs.filter((item) => isHermesPlanPath(item));
  const old = String(patch?.old ?? "");
  const hasPatch = !!patch && !!old && isHermesPlanPath(patch.path);
  if (!hasPlan && !planRefs.length && !hasPatch) return null;
  return {
    plan: hasPlan ? { path: String(plan.path), content } : null,
    plan_refs: planRefs,
    plan_patches: hasPatch ? [{
      path: String(patch.path),
      old,
      new: String(patch.new ?? ""),
      id: String(patch.id || payload.tool_id || ""),
      ...(patch.replace_all === true || patch.replaceAll === true ? { replaceAll: true } : {}),
    }] : [],
    // A successful patch that only names the file (V4A) still has to reread it.
    // A write_file carries the body itself, so it is not this signal.
    refresh: hasPatch || (planRefs.length > 0 && !hasPlan),
  };
}

/** Last finished bot message of the current turn. A live bubble and a side answer do not count. */
export function turnBotForPlan(messages) {
  const list = messages || [];
  let start = 0;
  for (let index = list.length - 1; index >= 0; index -= 1) {
    if (list[index]?.role === "user") {
      start = index;
      break;
    }
  }
  for (let index = list.length - 1; index >= start; index -= 1) {
    const message = list[index];
    if (message?.role === "bot" && !message.side && !message.live) return message;
  }
  return null;
}

function pushPlanRef(refs, found) {
  const path = String(found || "");
  if (!path || !isHermesPlanPath(path)) return refs;
  if (isReadablePlanPath(path)) {
    const next = refs.filter((have) => have !== path);
    next.push(path);
    return next;
  }
  if (refs.includes(path)) return refs;
  return [...refs, path];
}

/** Attach one live carry onto a bot message, using the same fields history already uses. */
export function applyLivePlanCarry(message, carry) {
  if (!message || message.role !== "bot" || !carry) return false;
  let changed = false;
  if (carry.plan && String(carry.plan.content || "") && isHermesPlanPath(carry.plan.path)) {
    const next = { path: String(carry.plan.path), content: String(carry.plan.content) };
    if (message.plan?.path !== next.path || message.plan?.content !== next.content) {
      message.plan = next;
      changed = true;
    }
  }
  let refs = Array.isArray(message.plan_refs) ? message.plan_refs.slice() : [];
  for (const path of carry.plan_refs || []) {
    const next = pushPlanRef(refs, path);
    if (next !== refs) {
      refs = next;
      changed = true;
    }
  }
  if (changed || (carry.plan_refs || []).length) {
    if (refs.length) message.plan_refs = refs;
  }
  if (!Array.isArray(message.plan_patches)) {
    if ((carry.plan_patches || []).length) message.plan_patches = [];
  }
  for (const patch of carry.plan_patches || []) {
    const path = String(patch?.path || "");
    const old = String(patch?.old ?? "");
    if (!path || !old || !isHermesPlanPath(path)) continue;
    if (!Array.isArray(message.plan_patches)) message.plan_patches = [];
    const id = String(patch.id || "");
    if (id && message.plan_patches.some((item) => item.id === id)) continue;
    message.plan_patches.push({
      path,
      old,
      new: String(patch.new ?? ""),
      ...(id ? { id } : {}),
      ...(patch.replaceAll === true ? { replaceAll: true } : {}),
    });
    changed = true;
  }
  return changed;
}

/**
 * Put a live plan carry on this turn's last finished bot message.
 * With no such message yet, keep it on `pending` until that message finishes.
 */
export function plantLivePlan(messages, carry, pending) {
  const target = turnBotForPlan(messages);
  if (target) {
    if (pending) applyLivePlanCarry(target, pending);
    applyLivePlanCarry(target, carry);
    return { attached: true, pending: null };
  }
  const bag = pending && pending.role === "bot" ? pending : { role: "bot", text: "" };
  applyLivePlanCarry(bag, carry);
  return { attached: false, pending: bag };
}

/** The newest readable full path any tool call used for this plan file. */
export function latestPlanPath(messages, base) {
  const list = messages || [];
  for (let index = list.length - 1; index >= 0; index -= 1) {
    const message = list[index];
    if (!message || message.role !== "bot") continue;
    const paths = [
      ...(Array.isArray(message.plan_patches) ? message.plan_patches.map((item) => item.path) : []),
      ...(Array.isArray(message.plan_refs) ? message.plan_refs : []),
      message.plan?.path,
    ].filter(Boolean).reverse();
    for (const path of paths) {
      if (planRefBase(path) === base && isReadablePlanPath(path)) return String(path);
    }
  }
  return "";
}

/** One OLD/NEW replacement. `replaceAll` replaces every match; otherwise the first. */
export function applyPlanPatch(text, patch) {
  const old = String(patch?.old ?? "");
  if (!old) return { text, ok: false };
  const source = String(text);
  const replacement = String(patch?.new ?? "");
  if (patch?.replaceAll === true || patch?.replace_all === true) {
    if (!source.includes(old)) return { text, ok: false };
    return { text: source.split(old).join(replacement), ok: true };
  }
  const at = source.indexOf(old);
  if (at < 0) return { text, ok: false };
  return { text: source.slice(0, at) + replacement + source.slice(at + old.length), ok: true };
}

/**
 * Rebuild a plan from history: the last write_file of this file, then every later
 * patch on it in order. `failed` counts patches that did not apply.
 */
export function reconstructPlan(messages, base) {
  let text = null;
  let path = "";
  let applied = 0;
  let failed = 0;
  for (const message of messages || []) {
    if (!message || message.role !== "bot") continue;
    const file = messagePlanFile(message);
    if (file && planRefBase(file.path) === base) {
      text = file.content;
      path = file.path;
      applied = 0;
      failed = 0;
    }
    for (const patch of Array.isArray(message.plan_patches) ? message.plan_patches : []) {
      if (planRefBase(patch.path) !== base || text === null) continue;
      const done = applyPlanPatch(text, patch);
      text = done.text;
      if (done.ok) applied += 1;
      else failed += 1;
    }
  }
  return { text, path, applied, failed };
}

const PLAN_NOTICE = "計劃檔內容唔在對話紀錄裡面。";

/** The record to show now from history alone (rebuilt, or the notice). */
export function historyPlanRecord(messages, ref) {
  if (!ref) return null;
  const built = reconstructPlan(messages, ref.base);
  if (built.text !== null) {
    const record = planRecordFromFile(built.text, built.path);
    const label = built.applied || built.failed ? "來源：對話紀錄重組" : "來源：對話紀錄";
    return { ...record, key: `ref:${ref.base}`, note: built.failed ? `${label} · 部分修改未套用` : label };
  }
  const title = planFileTitle(ref.path) || "計劃";
  return { title, path: ref.path, markdown: `${PLAN_NOTICE}\n\n\`${ref.path}\``, key: `ref:${ref.base}`, note: "" };
}

/** The live file text, shown with its label. */
export function livePlanRecord(history, text) {
  const record = planRecordFromFile(text, history.path);
  return { ...record, key: history.key, note: "來源：即時讀檔" };
}

function planRecordFromFile(content, path) {
  const heading = String(content || "").match(/^#{1,3}\s+(.+)$/m);
  const title = heading
    ? heading[1].replace(/[*_`]/g, "").trim()
    : (planFileTitle(path) || planFileTitle(content) || "計劃");
  return {
    title,
    path: String(path || ""),
    markdown: content,
    key: `${title}\n${content.length}\n${content.slice(0, 80)}\n${planTextHash(content)}`,
  };
}

function messagePlanFile(message) {
  const content = String(message?.plan?.content || "");
  if (!content) return null;
  const path = String(message.plan.path || "");
  if (path && !isHermesPlanPath(path)) return null;
  return { path, content };
}

function hasHeading(body) {
  return /^#{1,3}\s+\S/m.test(body);
}

function planFileTitle(body) {
  const match = String(body || "").match(PLAN_PATH);
  if (!match) return "";
  const file = match[1].split(/[\\/]/).pop() || "";
  return file.replace(/^\d{4}-\d{2}-\d{2}_\d+-/, "").trim();
}

function strictPlan(body) {
  if (/implementation plan/i.test(body) && hasHeading(body)) return true;
  if (PLAN_PATH.test(body) && (hasHeading(body) || body.length >= PLAN_MIN_CHARS)) return true;
  if (hasHeading(body) && /\*\*Goal:\*\*/i.test(body)) return true;
  return false;
}

/** Inner markdown of a ```markdown or ```plan fence that contains a heading. */
export function unwrapPlan(text) {
  const body = String(text || "");
  const re = /```(?:markdown|plan)[^\n]*\r?\n([\s\S]*?)```/gi;
  let match = re.exec(body);
  while (match) {
    const inner = match[1].trim();
    if (hasHeading(inner) || strictPlan(inner)) return inner;
    match = re.exec(body);
  }
  return "";
}

/** Text shape check for the sub-orb tail badge only. It never opens the plan window (R-PL-01). */
export function looksLikePlan(text) {
  const body = String(text || "").trim();
  if (!body) return false;
  if (unwrapPlan(body)) return true;
  return strictPlan(body);
}

/** Markdown to render. Fenced plans use the inside, not the fence. */
export function planSource(text) {
  const body = String(text || "").trim();
  return unwrapPlan(body) || body;
}

/**
 * Plan view state for the session on screen (R-PL-01, SPEC §6.7). The main bot
 * thread switches sessions, so seen keys, dismiss and focus live per session id.
 * A sub-orb thread only ever holds one session, so it gets one entry.
 * A fresh thread with no session id yet hands its entry to the first real id.
 */
export function planView(thread) {
  if (!thread) return null;
  if (!(thread.planViews instanceof Map)) thread.planViews = new Map();
  const key = String(thread.sessionId || "");
  let view = thread.planViews.get(key);
  if (!view && key && thread.planViews.has("")) {
    view = thread.planViews.get("");
    thread.planViews.delete("");
    thread.planViews.set(key, view);
  }
  if (!view) {
    view = { based: false, seen: new Set(), focus: "", dismissed: "" };
    thread.planViews.set(key, view);
  }
  return view;
}

/** Read-only peek: no entry is created. */
function peekPlanView(thread) {
  if (!thread || !(thread.planViews instanceof Map)) return null;
  return thread.planViews.get(String(thread.sessionId || "")) || null;
}

/**
 * Note the plans on screen. The first loaded paint of a session only records
 * what is already there: history, a reopened panel, a session switch and a
 * restart never auto-open an older plan. After that, only a new same-turn
 * write_file plan in the latest turn becomes the open plan.
 * Returns whether the focus changed.
 */
export function notePlans(thread, messages = thread?.messages) {
  if (!thread) return false;
  const view = planView(thread);
  const plans = plansIn(messages || []);
  if (!view.based) {
    if (!thread.loaded) return false;
    view.based = true;
    for (const item of plans) view.seen.add(item.key);
    return false;
  }
  const fresh = latestTurnPlan(messages || []);
  let changed = false;
  for (const item of plans) {
    if (view.seen.has(item.key)) continue;
    view.seen.add(item.key);
    if (fresh && item.key === fresh.key) {
      view.focus = item.key;
      view.dismissed = "";
      changed = true;
    }
  }
  return changed;
}

/** Back-compat name used by older callers. */
export function noteNewestPlan(thread) {
  return notePlans(thread);
}

/** 「睇計劃」: open this plan for the session on screen. */
export function focusPlan(thread, key) {
  const view = planView(thread);
  if (!view) return;
  view.focus = String(key || "");
  view.dismissed = "";
  if (view.focus) view.seen.add(view.focus);
}

/** ×: close the open plan for this session only. */
export function dismissPlan(thread) {
  const view = planView(thread);
  if (!view) return;
  view.dismissed = view.focus || "closed";
  view.focus = "";
}

export function planTitle(markdown) {
  const match = String(markdown || "").match(/^#{1,3}\s+(.+)$/m);
  const title = match ? match[1].replace(/[*_`]/g, "").trim() : "";
  return title || planFileTitle(markdown) || "計劃";
}

/** Header stays 「計劃」. The plan name is the first line of the body. */
export function planBodyLead(markdown, title) {
  const name = String(title || "").replace(/[*_`]/g, "").trim();
  const source = String(markdown || "");
  if (!name || name === "計劃") return source;
  const line = source.split(/\r?\n/).find((item) => item.trim()) || "";
  const shown = line.trim().replace(/^#{1,3}\s+/, "").replace(/[*_`]/g, "").trim();
  if (shown === name) return source;
  return `# ${name}\n\n${source}`;
}

/** Task text after `/plan`, or null when the message is not that command. */
export function planTask(text) {
  const match = String(text || "").trim().match(/^\/plan\b\s*(.*)$/i);
  if (!match) return null;
  return match[1].trim();
}

/** Composer modes. Empty is 「一般」. Debug and yolo are never modes. */
export const COMPOSE_GENERAL = "";
export const COMPOSE_PLAN = "plan";
export const COMPOSE_BTW = "btw";

const COMPOSE_ORDER = [COMPOSE_GENERAL, COMPOSE_PLAN, COMPOSE_BTW];

export function normalizeComposeMode(mode) {
  const value = String(mode || "").trim().toLowerCase();
  if (value === COMPOSE_PLAN) return COMPOSE_PLAN;
  if (value === COMPOSE_BTW) return COMPOSE_BTW;
  return COMPOSE_GENERAL;
}

export function composeModeLabel(mode) {
  const id = normalizeComposeMode(mode);
  if (id === COMPOSE_PLAN) return "Plan";
  if (id === COMPOSE_BTW) return "旁問";
  return "一般";
}

function commandToken(name) {
  return String(name || "").trim().replace(/^\//, "").toLowerCase();
}

/**
 * Which prefixed modes the gateway list offers.
 * A missing list (`exposed` false) keeps both. A listed command with enabled false is hidden.
 */
export function offeredComposeModes(commands, exposed) {
  if (!exposed) return { plan: true, btw: true };
  const names = new Set();
  for (const command of commands || []) {
    if (!command || command.enabled === false) continue;
    names.add(commandToken(command.name));
    for (const alias of command.aliases || []) names.add(commandToken(alias));
  }
  return { plan: names.has("plan"), btw: names.has("btw") };
}

export function effectiveComposeMode(mode, offered) {
  const id = normalizeComposeMode(mode);
  if (id === COMPOSE_PLAN && offered && offered.plan === false) return COMPOSE_GENERAL;
  if (id === COMPOSE_BTW && offered && offered.btw === false) return COMPOSE_GENERAL;
  return id;
}

/**
 * Per-panel compose mode for sub-orb panels (Shift+Tab bug, 2026-11-10).
 * A sub-orb panel starts from its bot's stored `compose_mode` the first time it is read,
 * then keeps its own value in memory. Changing one panel never changes another panel,
 * and a sub-orb change writes nothing to config.json (R-SO-09: no extra key).
 */
export function panelComposeModes() {
  const own = new Map();
  return {
    of(panelId, stored) {
      const key = String(panelId || "");
      if (!key) return normalizeComposeMode(stored);
      if (!own.has(key)) own.set(key, normalizeComposeMode(stored));
      return own.get(key);
    },
    set(panelId, mode) {
      const key = String(panelId || "");
      if (key) own.set(key, normalizeComposeMode(mode));
    },
    has(panelId) {
      return own.has(String(panelId || ""));
    },
  };
}

/** Most saved sub-orb modes per profile; matches SUBORB_MODE_CAP in config.rs. */
export const SUBORB_MODE_CAP = 32;

/**
 * The saved mode for one sub-orb session from settings `suborb_modes`
 * (`{ profile: [[session, mode], ...] }`), or null when nothing valid is saved.
 * "general" is a real choice (一般) and comes back as "".
 */
export function savedSuborbMode(saved, profile, sessionId) {
  const rows = saved && typeof saved === "object" ? saved[profile] : null;
  if (!Array.isArray(rows)) return null;
  let found = null;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 2 || row[0] !== sessionId) continue;
    const mode = row[1];
    if (mode === "general") found = COMPOSE_GENERAL;
    else if (mode === COMPOSE_PLAN || mode === COMPOSE_BTW) found = mode;
  }
  return found;
}

/** Wire value for set_suborb_mode: 一般 is sent as "general" so it is stored, not removed. */
export function suborbModeWire(mode) {
  const id = normalizeComposeMode(mode);
  return id || "general";
}

/** Shift+Tab and the chip advance through the modes the server still offers. */
export function nextComposeMode(mode, offered) {
  const visible = COMPOSE_ORDER.filter((id) => {
    if (id === COMPOSE_PLAN) return !offered || offered.plan !== false;
    if (id === COMPOSE_BTW) return !offered || offered.btw !== false;
    return true;
  });
  const current = effectiveComposeMode(mode, offered);
  const index = Math.max(0, visible.indexOf(current));
  return visible[(index + 1) % visible.length];
}

/**
 * Text the gateway should receive.
 * A line that already starts with `/` (including `/plan`, `/btw`, `/renew`, `/stop`) stays as typed.
 */
export function composeModeWire(text, mode) {
  const line = String(text ?? "").trim();
  const id = normalizeComposeMode(mode);
  if (!line || !id || line.startsWith("/")) return line;
  if (id === COMPOSE_PLAN) return `/plan ${line}`;
  if (id === COMPOSE_BTW) return `/btw ${line}`;
  return line;
}

/** Task text after `/btw`, or null when the message is not that command. */
export function sideQuestionTask(text) {
  const match = String(text || "").trim().match(/^\/btw\b\s*(.*)$/i);
  if (!match) return null;
  return match[1].trim();
}

/** `/btw` is a side question and goes out on its own, even while a turn is running. */
export function composeSkipsBusyQueue(text) {
  return sideQuestionTask(text) !== null;
}

/** Bubble copy. `command` stays `plan` or `btw` so plan linking still matches. */
export function composeBubble(text) {
  const line = String(text ?? "").trim();
  const task = planTask(line);
  if (task !== null) return { text: task, command: "plan" };
  const side = sideQuestionTask(line);
  if (side !== null) return { text: side, command: "btw" };
  return { text: line, command: "" };
}

/** Chip on a user bubble. Plan shows 「Plan」, a side question shows 「旁問」. */
export function planChipText(command) {
  if (command === "plan") return "Plan";
  if (command === "btw") return "旁問";
  return String(command || "");
}

export function planDemoMarkdown(task) {
  const name = String(task || "").trim() || "未命名任務";
  return [
    `# ${name} Implementation Plan`,
    "",
    "**Goal:** 先確認範圍，再拆步驟，唔會即刻執行。",
    "",
    "- 對齊現有面板",
    "- 計劃預覽同對話一齊留低",
    "",
    "檔案：`.hermes/plans/demo-plan.md`",
  ].join("\n");
}

/** FNV-1a of the whole plan, so a later edit with the same opening still refreshes. */
export function planTextHash(text) {
  let hash = 2166136261;
  const value = String(text || "");
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

/**
 * Every finished bot plan in order. Only a same-turn write_file to
 * `.hermes/plans/*.md` with content counts (R-PL-01). Chat text never makes a plan:
 * headings, **Goal:**, a plan path, a fence or a `/plan` reply alone do not.
 * Live bubbles are skipped.
 */
export function plansIn(messages) {
  const list = messages || [];
  const found = [];
  let turnBots = [];
  let turnFile = null;
  const flushTurn = () => {
    if (turnFile && turnBots.length) {
      const index = turnBots[turnBots.length - 1];
      found.push({ ...planRecordFromFile(turnFile.content, turnFile.path), index, fromFile: true });
    }
    turnBots = [];
    turnFile = null;
  };
  for (let index = 0; index < list.length; index += 1) {
    const message = list[index];
    if (!message) continue;
    if (message.role === "user") {
      flushTurn();
      continue;
    }
    if (message.role !== "bot" || message.live) continue;
    turnBots.push(index);
    const file = messagePlanFile(message);
    if (file) turnFile = file;
  }
  flushTurn();
  return found;
}

/** The file plan of the latest turn, or null. */
export function latestTurnPlan(messages) {
  const list = messages || [];
  let start = 0;
  for (let index = list.length - 1; index >= 0; index -= 1) {
    if (list[index] && list[index].role === "user") {
      start = index;
      break;
    }
  }
  const found = plansIn(list).filter((item) => item.index >= start);
  return found.length ? found[found.length - 1] : null;
}

/** Messages from the latest user turn through the end. No user row means the whole list. */
function latestTurn(messages) {
  const list = messages || [];
  let start = 0;
  for (let index = list.length - 1; index >= 0; index -= 1) {
    if (list[index] && list[index].role === "user") {
      start = index;
      break;
    }
  }
  return list.slice(start);
}

/**
 * The latest turn still has no write_file body, so the turn-end history reread
 * still has to bring it (R-PL-01). A live `write_file` that already carried the
 * body does not need that reread. An older file plan does not cancel a later turn.
 */
export function planNeedsFileCatchUp(messages) {
  const turn = latestTurn(messages);
  if (plansIn(turn).some((item) => item.fromFile)) return false;
  const lastUser = [...turn].reverse().find((item) => item && item.role === "user");
  if (lastUser?.command === "plan") return true;
  return turn.some((item) => item && item.role === "bot" && !item.live && PLAN_PATH.test(String(item.text || "")));
}

/** A quiet reread brought the latest turn's plan file, which the panel does not have yet. */
export function planFileCaughtUp(local, incoming) {
  return planNeedsFileCatchUp(local) && !planNeedsFileCatchUp(incoming);
}

/** Newest bot reply that is a plan. */
export function latestPlan(messages) {
  const found = plansIn(messages);
  return found.length ? found[found.length - 1] : null;
}

/**
 * Keep the open plan for this session so the next open can paint it before the
 * fetch. Tagged with the session id: another session never shows it.
 */
export function rememberPlan(thread) {
  if (!thread) return null;
  const view = peekPlanView(thread);
  const plans = plansIn(thread.messages || []);
  const focus = view?.focus ? plans.find((item) => item.key === view.focus) : null;
  if (!focus || view.dismissed === focus.key) {
    if (thread.loaded) thread.planCache = null;
    return thread.planCache || null;
  }
  thread.planCache = {
    key: focus.key,
    title: focus.title,
    markdown: focus.markdown,
    sessionId: String(thread.sessionId || ""),
  };
  return thread.planCache;
}

function focusedFileBase(record, focusKey) {
  const fromPath = planRefBase(record?.path);
  if (fromPath) return fromPath;
  const key = String(focusKey || "");
  return key.startsWith("ref:") ? key.slice(4) : "";
}

function planPatchCount(messages, base) {
  if (!base) return 0;
  let count = 0;
  for (const message of messages || []) {
    for (const patch of message?.plan_patches || []) {
      if (planRefBase(patch.path) === base) count += 1;
    }
  }
  return count;
}

function patchIdentity(patch) {
  const id = String(patch?.id || "");
  if (id) return id;
  return `${planRefBase(patch?.path)}\0${String(patch?.old ?? "")}\0${String(patch?.new ?? "")}`;
}

/** Ids of every known edit of this file, including one still waiting for a bot row. */
function patchIds(thread, base) {
  if (!base) return [];
  const ids = [];
  for (const message of thread?.messages || []) {
    for (const patch of message?.plan_patches || []) {
      if (planRefBase(patch.path) === base) ids.push(patchIdentity(patch));
    }
  }
  for (const patch of thread?.pendingPlanCarry?.plan_patches || []) {
    if (planRefBase(patch.path) === base && String(patch.old ?? "")) ids.push(patchIdentity(patch));
  }
  return ids;
}

function patchIsPlanted(messages, patch) {
  const id = String(patch?.id || "");
  const base = planRefBase(patch?.path);
  const old = String(patch?.old ?? "");
  const neu = String(patch?.new ?? "");
  for (const message of messages || []) {
    for (const item of message?.plan_patches || []) {
      if (id && String(item.id || "") === id) return true;
      if (!id && planRefBase(item.path) === base && String(item.old ?? "") === old && String(item.new ?? "") === neu) return true;
    }
  }
  return false;
}

function pendingPatches(thread, base) {
  return (thread?.pendingPlanCarry?.plan_patches || []).filter((patch) => (
    planRefBase(patch.path) === base && String(patch.old ?? "") && !patchIsPlanted(thread.messages, patch)
  ));
}

function patchedRecord(markdown, path, key, patches) {
  let text = String(markdown || "");
  if (!text || text.includes(PLAN_NOTICE)) return null;
  let applied = 0;
  let failed = 0;
  for (const patch of patches) {
    const done = applyPlanPatch(text, patch);
    text = done.text;
    if (done.ok) applied += 1;
    else failed += 1;
  }
  if (!applied && !failed) return null;
  const record = planRecordFromFile(text, path);
  const label = "來源：對話紀錄重組";
  return { ...record, key, note: failed ? `${label} · 部分修改未套用` : label };
}

/**
 * A successful file read stays the source of truth until a later edit of this
 * file arrives. A patch still waiting for a bot row does not throw the file away.
 */
function liveSnapshotCurrent(snapshot, thread, base) {
  if (!snapshot || snapshot.note !== "來源：即時讀檔") return false;
  if (Array.isArray(snapshot.coveredIds)) {
    return patchIds(thread, base).every((id) => snapshot.coveredIds.includes(id));
  }
  if (!Number.isInteger(snapshot.patchCount)) return false;
  if (snapshot.patchCount !== planPatchCount(thread.messages, base)) return false;
  return pendingPatches(thread, base).length === 0;
}

/**
 * Same focus key, latest body (HO-FEAT-001). A later patch does not add an entry.
 * A live read wins while its patch count still matches; otherwise the history
 * rebuild (plus a patch still waiting on `pendingPlanCarry`) is the body.
 */
function overlayPlanRecord(thread, found, focusKey) {
  if (!found) return null;
  const base = focusedFileBase(found, focusKey);
  if (!base) return found;
  const pending = pendingPatches(thread, base);
  const live = thread.planLive && thread.planLive.key === focusKey ? thread.planLive : null;
  if (live && liveSnapshotCurrent(live, thread, base)) return { ...live, key: focusKey };
  if (liveSnapshotCurrent(found, thread, base)) return found;
  let next = found;
  const rebuilt = historyPlanRecord(thread.messages, { base, path: found.path || live?.path || "" });
  if (rebuilt && !String(rebuilt.markdown || "").includes(PLAN_NOTICE)) {
    const failed = String(rebuilt.note || "").includes("部分修改未套用");
    if (found.note === "來源：即時讀檔" || rebuilt.markdown !== found.markdown || failed) next = { ...rebuilt, key: focusKey };
  }
  if (pending.length) {
    const patched = patchedRecord(next.markdown, next.path || found.path, focusKey, pending);
    if (patched) next = patched;
  }
  return next;
}

/**
 * Plan to show for this open: the session's focused plan, unless dismissed.
 * Nothing opens by itself; notePlans or 「睇計劃」 sets the focus.
 * Before the session loads, only that same session's cached open plan can grow with the clip.
 * An open file keeps this one key when a later patch changes the body (HO-FEAT-001).
 */
export function planForPanel(thread) {
  if (!thread) return null;
  const view = peekPlanView(thread);
  if (!view || !view.focus || view.dismissed === view.focus) return null;
  const plans = plansIn(thread.messages || []);
  const focus = plans.find((item) => item.key === view.focus);
  if (focus) return overlayPlanRecord(thread, focus, view.focus);
  const missing = thread.refPlans instanceof Map ? thread.refPlans.get(view.focus) : null;
  if (missing) return overlayPlanRecord(thread, missing, view.focus);
  if (thread.loaded) return null;
  const cached = thread.planCache;
  if (!cached || cached.key !== view.focus) return null;
  if (String(cached.sessionId || "") !== String(thread.sessionId || "")) return null;
  return overlayPlanRecord(thread, cached, view.focus);
}

/**
 * The open plan was patched. Does not open a closed window and does not move
 * the focus. The caller repaints, then rereads the file into this same key.
 */
export function syncOpenPlanPatches(thread, carry) {
  if (!thread || !carry) return null;
  const view = peekPlanView(thread);
  if (!view || !view.focus || view.dismissed === view.focus) return null;
  const shown = planForPanel(thread);
  if (!shown) return null;
  const base = focusedFileBase(shown, view.focus);
  if (!base) return null;
  const patches = (carry.plan_patches || []).filter((patch) => planRefBase(patch.path) === base && String(patch.old ?? ""));
  const named = carry.refresh === true && (carry.plan_refs || []).some((item) => planRefBase(item) === base);
  if (!patches.length && !named) return null;
  const history = historyPlanRecord(thread.messages, { base, path: shown.path || "" });
  return {
    changed: true,
    reread: true,
    ref: { base, path: shown.path || history?.path || "" },
    history: { ...(history || shown), key: view.focus, path: shown.path || history?.path || "" },
  };
}

/** Start one live read. A newer read or a newer patch drops this one. */
export function beginLivePlanRead(thread, base) {
  const generation = (thread.planReadGeneration || 0) + 1;
  thread.planReadGeneration = generation;
  return {
    generation,
    seenPatches: planPatchCount(thread.messages, base),
    coveredIds: patchIds(thread, base),
    base: String(base || ""),
  };
}

export function livePlanReadCurrent(thread, generation, base, seenPatches, coveredIds) {
  if (!thread || thread.planReadGeneration !== generation) return false;
  if (planPatchCount(thread.messages, base) !== seenPatches) return false;
  if (Array.isArray(coveredIds)) {
    const now = patchIds(thread, base);
    if (now.length !== coveredIds.length || now.some((id, index) => id !== coveredIds[index])) return false;
  }
  return true;
}

/** Remember a live read under the focus key already on screen. One key, no second entry. */
export function storeLivePlan(thread, focusKey, path, text, coveredIds) {
  if (!thread || !focusKey) return null;
  const body = String(text ?? "");
  if (!body.trim()) return null;
  const key = String(focusKey);
  const base = planRefBase(path) || (key.startsWith("ref:") ? key.slice(4) : "");
  const covered = Array.isArray(coveredIds) ? coveredIds.map((id) => String(id)) : patchIds(thread, base);
  const record = {
    ...livePlanRecord({ path: String(path || ""), key }, body),
    key,
    patchCount: planPatchCount(thread.messages, base),
    coveredIds: covered,
  };
  thread.planLive = record;
  if (thread.refPlans instanceof Map && thread.refPlans.has(key)) thread.refPlans.set(key, record);
  return record;
}
