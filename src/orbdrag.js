/**
 * R-OB-08 (Devon 2026-11-10: 「是時候把球都可以隨意移動了, 我就說了要跟 Rainmeter
 * 的效果」「而被框碰到時, 球應該自動偏移到框外, 而不是消失, 直到原本位置沒框」).
 *
 * Free orb positions, Rainmeter-skin style: modifier+drag an orb anywhere in
 * the work area and it stays there. The spot is saved per orb in config.json
 * `orb_positions` through the app's own `set_orb_position` command. A drop
 * stays exactly where it lands (Devon: 「我就是要到處拖」); Settings 「所有光球
 * 返原位」 (`reset_orb_positions`) is the only way back to the design spots.
 *
 * Dodge: when an open panel (or plan) covers an orb's home, the orb moves to
 * the nearest free spot outside every panel, clear of the other orbs, and
 * comes back once its home is clear again. Pure geometry lives here; main.js
 * owns the DOM.
 */

import { ORB, ORB_HALO_PX, ORB_WORK_CLEAR_PX, workFrame } from "./morph.js";

/** Pointer travel before a modifier press becomes a drag instead of a click. */
export const ORB_DRAG_THRESHOLD_PX = 5;
/** Disc edge to work-area edge. */
export const ORB_EDGE_GAP_PX = 4;
/** Disc-to-disc clearance between two main orbs (R-SO-02 uses 12 for discs). */
export const ORB_DISC_GAP_PX = 12;
/** Extra air between the halo box and a panel when dodging. */
export const ORB_DODGE_GAP_PX = 6;
/** Slide out / back. Same curve and length class as the fan (R-SO-02 #10). */
export const ORB_DODGE_MS = 220;
export const ORB_DODGE_EASE = "cubic-bezier(.2,.8,.2,1)";
/** A parked dodge stays put unless a new spot is this much nearer home. */
export const ORB_DODGE_KEEP_PX = 40;
/** Largest stored coordinate. The live clamp is the monitor work area. */
export const ORB_MAX_COORD = 10000;

const PROFILE_ID = /^[A-Za-z0-9_.\-]+$/;
const SESSION_ID = /^[A-Za-z0-9_\-]+$/;

/**
 * R-OB-08 (Devon 2026-11-13): a sub-orb id is `suborb:<profile>:<session>`.
 * Same charset as a profile (1–64) and a pinned session (1–128). The `+N`
 * badge (`suborb-more:…`) is not a session and has no saved spot.
 */
export function validSuborbOrbId(id) {
  const text = String(id ?? "");
  if (!text.startsWith("suborb:")) return false;
  const rest = text.slice("suborb:".length);
  const cut = rest.indexOf(":");
  if (cut <= 0 || cut >= rest.length - 1) return false;
  const profile = rest.slice(0, cut);
  const session = rest.slice(cut + 1);
  if (profile.length > 64 || session.length > 128 || session.includes(":")) return false;
  if (profile === "." || profile === "..") return false;
  return PROFILE_ID.test(profile) && SESSION_ID.test(session);
}

/** `orb_positions` key: a profile / chrome orb, or one dragged sub-orb. */
export function validOrbId(id) {
  const text = String(id ?? "");
  if (text.startsWith("suborb:")) return validSuborbOrbId(text);
  return text.length > 0 && text.length <= 128 && PROFILE_ID.test(text);
}

/**
 * Resting orbs drag. A sub-orb drags like a main orb (Devon 2026-11-13);
 * one that has never been dragged still follows the fan until that drop.
 * An open panel moves by its header, not by this gesture.
 */
export function orbDraggable(kind, id, visual) {
  if (visual !== "orb") return false;
  if (kind === "suborb") return validSuborbOrbId(id);
  return validOrbId(id);
}

/**
 * Where a sub-orb centre sits. No saved drop → the fan slot (it follows the
 * parent). A drop stays put when the fan moves. A live drag or a dodge wins.
 */
export function suborbRestCentre({ fan = null, saved = null, drag = null, dodge = null } = {}) {
  const point = (value) => {
    const x = Number(value?.x);
    const y = Number(value?.y);
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  };
  return point(drag) || point(dodge) || point(saved) || point(fan);
}

/**
 * Centre of a disc border box. The tether ends here, not on the top-left
 * and not on the shell's top-left (R-OB-08).
 */
export function boxCentre(box) {
  const x = Number(box?.x ?? box?.left);
  const y = Number(box?.y ?? box?.top);
  const w = Number(box?.width ?? box?.w);
  const h = Number(box?.height ?? box?.h);
  if (![x, y, w, h].every(Number.isFinite) || w < 1 || h < 1) return null;
  return { x: x + w / 2, y: y + h / 2 };
}

/**
 * Map a disc centre into the tether SVG's user space.
 *
 * `point` and `layer` (`x`, `y`, `w`, `h`) are one space: both viewport CSS
 * pixels, or both screen pixels. `viewW` / `viewH` are the SVG user units
 * (the CSS client size when the SVG has no viewBox). `view / box` cancels
 * devicePixelRatio when the rendered box is physical and the user space is
 * CSS. A non-zero layer origin is the rail, the layout viewport, or the
 * window; writing viewport coordinates without subtracting it shifts every
 * end by that vector.
 *
 * `screen` is only for a point that is still screen pixels while `layer` is
 * already viewport CSS. `originX` / `originY` are the window position and
 * `scale` is devicePixelRatio (1, 1.25, 1.5, …).
 */
export function tetherLayerPoint(point, layer = null, screen = null) {
  let x = Number(point?.x);
  let y = Number(point?.y);
  if (screen) {
    const scale = Number(screen.scale);
    const s = Number.isFinite(scale) && scale > 0 ? scale : 1;
    x = (x - (Number(screen.originX) || 0)) / s;
    y = (y - (Number(screen.originY) || 0)) / s;
  }
  const originX = Number(layer?.x) || 0;
  const originY = Number(layer?.y) || 0;
  const boxW = Number(layer?.w);
  const boxH = Number(layer?.h);
  const viewW = Number(layer?.viewW);
  const viewH = Number(layer?.viewH);
  const scaleX = boxW > 0 && viewW > 0 ? viewW / boxW : 1;
  const scaleY = boxH > 0 && viewH > 0 ? viewH / boxH : 1;
  return { x: (x - originX) * scaleX, y: (y - originY) * scaleY };
}

/** Parent disc radius plus this gap: the tether starts outside the parent disc. */
export const TETHER_PARENT_GAP = 2;
/** Sub-orb radius plus this gap: the tether stops outside the sub-orb circle. */
export const TETHER_CHILD_GAP = 1;
export const TETHER_SOLID_OPACITY = 0.6;
export const TETHER_DRAG_OPACITY = 0.8;
export const TETHER_DRAG_DASH = "4 3";
/** Longer than this, the middle of a resting tether fades. */
export const TETHER_LONG_PX = 160;
export const TETHER_LONG_MID_OPACITY = 0.35;
/** Edge-to-edge air kept after a sub-orb drop. */
export const SUBORB_DROP_GAP_PX = 8;

/**
 * Shorten a centre-to-centre segment so it starts `parentRadius + parentGap`
 * out from the parent and stops `childRadius + childGap` short of the child.
 * Gaps are in the same units as the points (CSS px after the layer map).
 */
export function insetTetherEnds(parent, child, {
  parentRadius = 22,
  childRadius = 9.9,
  parentGap = TETHER_PARENT_GAP,
  childGap = TETHER_CHILD_GAP,
} = {}) {
  const x1 = Number(parent?.x);
  const y1 = Number(parent?.y);
  const x2 = Number(child?.x);
  const y2 = Number(child?.y);
  if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (!(len > 0)) return { x1, y1, x2: x1, y2: y1 };
  const ux = dx / len;
  const uy = dy / len;
  const start = Math.min(Math.max(0, parentRadius + parentGap), len / 2);
  const end = Math.min(Math.max(0, childRadius + childGap), len / 2);
  return {
    x1: x1 + ux * start,
    y1: y1 + uy * start,
    x2: x2 - ux * end,
    y2: y2 - uy * end,
  };
}

/** Resting, dragging, or long-line paint. Opacity is the stroke's own. */
export function tetherStyle({ length = 0, dragging = false } = {}) {
  if (dragging) return { dash: TETHER_DRAG_DASH, opacity: TETHER_DRAG_OPACITY, fade: false };
  if (Number(length) > TETHER_LONG_PX) {
    return { dash: "", opacity: 1, fade: true, end: TETHER_SOLID_OPACITY, mid: TETHER_LONG_MID_OPACITY };
  }
  return { dash: "", opacity: TETHER_SOLID_OPACITY, fade: false };
}

/**
 * Push only the dropped centre until its disc is `gap` px clear of every
 * other disc (edge to edge). Other centres stay put. Already-clear drops
 * are returned unchanged.
 */
export function separateSuborbDrop(point, others, { radius = 9.9, gap = SUBORB_DROP_GAP_PX } = {}) {
  let x = Number(point?.x);
  let y = Number(point?.y);
  if (![x, y].every(Number.isFinite)) return { x: 0, y: 0 };
  const min = Math.max(0, radius) * 2 + Math.max(0, gap);
  const list = (others || []).filter((item) => Number.isFinite(Number(item?.x)) && Number.isFinite(Number(item?.y)));
  for (let pass = 0; pass < 8; pass += 1) {
    let moved = false;
    for (const other of list) {
      const dx = x - Number(other.x);
      const dy = y - Number(other.y);
      const dist = Math.hypot(dx, dy);
      if (dist >= min - 1e-6) continue;
      const push = min - dist;
      const ux = dist < 1e-6 ? 1 : dx / dist;
      const uy = dist < 1e-6 ? 0 : dy / dist;
      x += ux * push;
      y += uy * push;
      moved = true;
    }
    if (!moved) break;
  }
  return { x: Math.round(x), y: Math.round(y) };
}

/** One tether from outside the parent disc to outside the sub-orb. No hit of its own. */
export function suborbTether(parent, child, layer = null, screen = null, radii = null) {
  const map = layer || screen
    ? (point) => tetherLayerPoint(point, layer, screen)
    : (point) => ({ x: Number(point?.x), y: Number(point?.y) });
  const a = map(parent);
  const b = map(child);
  if (![a.x, a.y, b.x, b.y].every(Number.isFinite)) return null;
  return insetTetherEnds(a, b, radii || {});
}

/** Top-left used when a sub-orb had no fan slot and no drop (the old corner disc). */
export const SUBORB_CORNER_FALLBACK_PX = 8;
/**
 * A resting sub-orb may keep `is-morphing` / `is-collapsing` / `opening=panel`
 * after the clip if `animationend` never arrives. Longer than the open (480ms)
 * and the close (~333ms); short enough that a stuck disc is put back on its slot.
 */
export const SUBORB_ANIM_FLAG_MS = 1200;

/**
 * True when this centre must not be stored or tethered (R-OB-08, R-PN-11).
 * Off-screen, crossing the screen edge (centre within the disc radius of an
 * edge), the origin, or the old (8,8) fallback. A drop clamped to the work
 * area sits at least radius+4px in, so it is not rejected.
 */
export function suborbCentreRejected(point, { radius = 9.9, vw = 0, vh = 0, size = null } = {}) {
  const x = Number(point?.x);
  const y = Number(point?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return true;
  const r = Math.max(0, Number(radius) || 0);
  // `<= r` so a disc sitting on the corner (centre exactly one radius in) is
  // unplaced. A clamped drop is radius+4px in, so it stays.
  if (x <= r || y <= r) return true;
  if (vw > 0 && x >= vw - r) return true;
  if (vh > 0 && y >= vh - r) return true;
  const disc = Number(size);
  const half = Number.isFinite(disc) ? disc / 2 : r;
  const fallbackX = SUBORB_CORNER_FALLBACK_PX + half;
  const fallbackY = SUBORB_CORNER_FALLBACK_PX + half;
  if (Math.hypot(x - fallbackX, y - fallbackY) <= 1) return true;
  return false;
}

/**
 * R-OB-08: a tether only goes to a sub-orb that is visibly resting in place.
 * Mid-animation, fully faded, or parked on an unplaced centre gets no line.
 * `unset` is the CSS default centre of a shell that was never placed
 * (default `--ax`/`--ay` of 22px on a shell at the rail origin).
 */
export function suborbTetherWanted({
  state = "orb",
  opening = "",
  morphing = false,
  collapsing = false,
  fan = "",
  hidden = false,
  opacity = 1,
  centre = null,
  radius = 9.9,
  vw = 0,
  vh = 0,
  size = null,
  unset = null,
} = {}) {
  if (state !== "orb") return false;
  if (opening === "panel" || morphing || collapsing) return false;
  if (fan === "collapsed" || fan === "tucked" || fan === "hidden") return false;
  if (hidden) return false;
  const fade = Number(opacity);
  if (!Number.isFinite(fade) || fade <= 0.01) return false;
  const disc = size == null ? radius * 2 : size;
  if (suborbCentreRejected(centre, { radius, vw, vh, size: disc })) return false;
  const ux = Number(unset?.x);
  const uy = Number(unset?.y);
  if (Number.isFinite(ux) && Number.isFinite(uy)) {
    if (Math.hypot(Number(centre?.x) - ux, Number(centre?.y) - uy) <= 1) return false;
  }
  return true;
}

/**
 * A sub-orb that should be a resting disc, but still carries an open/close
 * flag past `limit`. An open panel (`state === "panel"` and not collapsing)
 * is not resting; its seam may keep `is-morphing`.
 */
export function suborbStuckAnim({
  state = "orb",
  opening = "",
  morphing = false,
  collapsing = false,
  since = 0,
  now = 0,
  limit = SUBORB_ANIM_FLAG_MS,
} = {}) {
  if (state === "panel" && !collapsing) return false;
  const flagged = morphing === true || collapsing === true || opening === "panel";
  if (!flagged) return false;
  if (!(Number(since) > 0) || Number(now) - Number(since) < limit) return false;
  return true;
}

/**
 * HO-BUG-004. A centre may be used as a glide start or a tether end only after
 * the shell has been placed on a real spot. Until then the disc is still the
 * CSS default (`--ax`/`--ay` 22px) and must not be shown or tethered. A placed
 * centre that fails the (0, 0) / edge / (8, 8) guards is not usable either.
 * A real slot at (22, 22) stays usable, because `placed` is what distinguishes
 * it from the unset default.
 */
export function suborbAnchoredCentre(centre, { placed = false, radius = 9.9, vw = 0, vh = 0, size = null } = {}) {
  if (placed !== true) return null;
  const disc = size == null ? radius * 2 : size;
  if (suborbCentreRejected(centre, { radius, vw, vh, size: disc })) return null;
  return { x: Number(centre.x), y: Number(centre.y) };
}

/**
 * Fan slot top-left (`homeX`/`homeY`) → disc centre, or null when that centre
 * is the screen corner or any other unplaced spot.
 */
export function suborbPlaceCentre(slot, { size = 19.8, vw = 0, vh = 0 } = {}) {
  const x = Number(slot?.x);
  const y = Number(slot?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const disc = Number(size);
  const s = Number.isFinite(disc) ? disc : 19.8;
  const centre = { x: x + s / 2, y: y + s / 2 };
  if (suborbCentreRejected(centre, { radius: s / 2, vw, vh, size: s })) return null;
  return centre;
}

/** `orb_positions` from settings: only valid ids with whole, in-range coordinates. */
export function normalizeOrbPositions(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [id, value] of Object.entries(raw)) {
    if (!validOrbId(id) || !value || typeof value !== "object") continue;
    if (typeof value.x !== "number" || typeof value.y !== "number") continue;
    const x = Math.round(value.x);
    const y = Math.round(value.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < 0 || y < 0 || x > ORB_MAX_COORD || y > ORB_MAX_COORD) continue;
    out[id] = { x, y };
  }
  return out;
}

/** Bounds for an orb centre: the disc stays inside the work area (screen minus taskbar). */
export function orbBounds({ vw = 1280, vh = 800, insets = null, orb = ORB } = {}) {
  const frame = workFrame(vw, vh, insets);
  const r = orb / 2;
  const minX = frame.left + r + ORB_EDGE_GAP_PX;
  const maxX = frame.left + frame.width - r - ORB_EDGE_GAP_PX;
  const minY = frame.top + r + ORB_EDGE_GAP_PX;
  const maxY = frame.top + frame.height - r - ORB_WORK_CLEAR_PX;
  return {
    minX,
    maxX: Math.max(minX, maxX),
    minY,
    maxY: Math.max(minY, maxY),
  };
}

export function clampOrbPoint(point, screen = {}) {
  const b = orbBounds(screen);
  const x = Number(point?.x);
  const y = Number(point?.y);
  return {
    x: Math.round(Math.min(b.maxX, Math.max(b.minX, Number.isFinite(x) ? x : b.minX))),
    y: Math.round(Math.min(b.maxY, Math.max(b.minY, Number.isFinite(y) ? y : b.minY))),
  };
}

/** A press becomes a drag once it travels the threshold. */
export function dragStarted(dx, dy, threshold = ORB_DRAG_THRESHOLD_PX) {
  return Math.hypot(Number(dx) || 0, Number(dy) || 0) >= threshold;
}

/**
 * Same rule as Ctrl+click (R-CT): the press must have begun with the modifier
 * down. Without OS hit testing (browser preview) the orb is clickable, so a
 * drag is allowed too.
 */
export function orbDragAllowed({ supported = true, ctrlAtDown = false, modifierNow = false, pressFrozen = false } = {}) {
  if (supported === false) return true;
  return ctrlAtDown === true || modifierNow === true || pressFrozen === true;
}

/** Disc plus halo around a centre, as a box (same box `orbCoveredBy` measures). */
export function haloBox(point, { orb = ORB, halo = ORB_HALO_PX } = {}) {
  const r = orb / 2 + halo;
  return { x: point.x - r, y: point.y - r, w: r * 2, h: r * 2 };
}

function intersects(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function validCover(box) {
  return box && box.w >= 1 && box.h >= 1;
}

/** True when an open panel meets this centre's disc + halo. */
export function pointCovered(point, covers, opts = {}) {
  const box = haloBox(point, opts);
  return (covers || []).some((cover) => validCover(cover) && intersects(box, cover));
}

function spotFree(point, covers, others, bounds, opts) {
  if (point.x < bounds.minX - 0.5 || point.x > bounds.maxX + 0.5) return false;
  if (point.y < bounds.minY - 0.5 || point.y > bounds.maxY + 0.5) return false;
  const gap = opts.gap ?? ORB_DODGE_GAP_PX;
  const box = haloBox(point, opts);
  const padded = { x: box.x - gap, y: box.y - gap, w: box.w + gap * 2, h: box.h + gap * 2 };
  if ((covers || []).some((cover) => validCover(cover) && intersects(padded, cover))) return false;
  // `disc` is the drawn disc (a sub-orb is smaller); `orb` stays the cover size.
  const radius = (opts.disc ?? opts.orb ?? ORB) / 2;
  return !(others || []).some((other) => {
    if (!other) return false;
    const otherR = Number.isFinite(other.r) ? other.r : radius;
    return Math.hypot(other.x - point.x, other.y - point.y) < radius + otherR + ORB_DISC_GAP_PX;
  });
}

/**
 * Nearest free centre to `home` outside every cover (disc + halo + gap clear
 * of each panel), inside the work area, and at least a disc + 12px from every
 * point in `others`. Tries the four sides and corners of each cover first,
 * sliding along a side past neighbouring orbs, then a ring search. null when
 * nothing fits (the caller keeps the old fade-to-0 as a last resort).
 */
export function findDodgeSpot(home, { covers = [], others = [], screen = {}, orb = ORB, halo = ORB_HALO_PX, gap = ORB_DODGE_GAP_PX, disc = orb } = {}) {
  if (!home) return null;
  const opts = { orb, halo, gap, disc };
  const bounds = orbBounds({ ...screen, orb });
  const reach = orb / 2 + halo + gap + 1;
  const step = orb + ORB_DISC_GAP_PX + 2;
  const candidates = [];
  const add = (x, y) => {
    candidates.push({
      x: Math.round(Math.min(bounds.maxX, Math.max(bounds.minX, x))),
      y: Math.round(Math.min(bounds.maxY, Math.max(bounds.minY, y))),
    });
  };
  for (const cover of covers) {
    if (!validCover(cover)) continue;
    const left = cover.x - reach;
    const right = cover.x + cover.w + reach;
    const top = cover.y - reach;
    const bottom = cover.y + cover.h + reach;
    for (let k = 0; k <= 8; k += 1) {
      const offsets = k === 0 ? [0] : [k * step, -k * step];
      for (const off of offsets) {
        add(left, home.y + off);
        add(right, home.y + off);
        add(home.x + off, top);
        add(home.x + off, bottom);
      }
    }
    add(left, top);
    add(right, top);
    add(left, bottom);
    add(right, bottom);
  }
  const dist = (p) => Math.hypot(p.x - home.x, p.y - home.y);
  let best = null;
  for (const p of candidates) {
    if (!spotFree(p, covers, others, bounds, opts)) continue;
    if (!best || dist(p) < dist(best) - 0.01) best = p;
  }
  if (best) return best;
  // Ring search: covers may chain into each other or meet the screen edge.
  const span = Math.hypot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
  for (let radius = 16; radius <= span + 16; radius += 16) {
    const count = Math.max(12, Math.round((2 * Math.PI * radius) / 16));
    let ring = null;
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2;
      const p = { x: Math.round(home.x + Math.cos(a) * radius), y: Math.round(home.y + Math.sin(a) * radius) };
      if (!spotFree(p, covers, others, bounds, opts)) continue;
      if (!ring || dist(p) < dist(ring)) ring = p;
    }
    if (ring) return ring;
  }
  return null;
}

/**
 * Where every resting orb should sit right now. `orbs` is
 * `[{ id, home, current? }]` in a stable order; `covers` are the open panel
 * boxes. Uncovered orbs stay home. Covered orbs get a dodge spot that keeps
 * clear of every other orb's spot (earlier dodges included). A covered orb
 * that is already parked on a still-valid spot keeps it, so a panel that
 * grows by a pixel does not make the orbs hop. `null` spot = no room (fade). *
 * An item may carry `parent` (the profile id) and `follows: true` (a sub-orb
 * that has never been dropped, so it rides the parent's fan). Such a follower
 * never blocks its own parent: its home is worked out from wherever the
 * parent sits, so counting it would push the parent off every spot it picks
 * and the pair would hop forever (Devon 2026-11-16 「光球在跳」: 608,986 <->
 * 608,928 every ~0.5 s). Dropped sub-orbs (`follows` false) still block.
 */
function dodgeMeasure(item, opts) {
  const orb = Number(item?.orb) > 0 ? item.orb : (opts.orb ?? ORB);
  const halo = item && Object.prototype.hasOwnProperty.call(item, "halo") ? item.halo : (opts.halo ?? ORB_HALO_PX);
  // R-OB-08: the cover check keeps the 44px disc + 34px halo for sub-orbs too
  // (Devon 2026-11-13). `disc` is the drawn size, used only for disc-to-disc air.
  const disc = Number(item?.disc) > 0 ? item.disc : orb;
  return { orb, halo, gap: opts.gap ?? ORB_DODGE_GAP_PX, disc };
}

export function planOrbDodges(orbs, covers, screen = {}, opts = {}) {
  const list = (orbs || []).filter((item) => item && item.id && item.home);
  const out = new Map();
  const taken = [];
  const covered = [];
  for (const item of list) {
    const own = dodgeMeasure(item, opts);
    if (pointCovered(item.home, covers, own)) covered.push(item);
    else {
      out.set(item.id, { spot: item.home, dodged: false });
      taken.push({ x: item.home.x, y: item.home.y, r: own.disc / 2, owner: followerOwner(item) });
    }
  }
  for (const item of covered) {
    const own = dodgeMeasure(item, opts);
    const bounds = orbBounds({ ...screen, orb: own.orb });
    // A parent's own fan moves with it, so it is not an obstacle for that parent.
    const others = taken.filter((other) => !(other.owner && other.owner === item.id));
    const fresh = findDodgeSpot(item.home, { covers, others, screen, ...own });
    const parked = item.current
      && !(Math.abs(item.current.x - item.home.x) < 0.5 && Math.abs(item.current.y - item.home.y) < 0.5)
      && spotFree(item.current, covers, others, bounds, { orb: own.orb, halo: own.halo, gap: 0, disc: own.disc });
    const far = (p) => Math.hypot(p.x - item.home.x, p.y - item.home.y);
    // Hysteresis: a parked orb stays unless the new spot is clearly nearer home.
    const spot = parked && (!fresh || far(item.current) <= far(fresh) + ORB_DODGE_KEEP_PX) ? item.current : fresh;
    out.set(item.id, { spot, dodged: true });
    if (spot) taken.push({ x: spot.x, y: spot.y, r: own.disc / 2, owner: followerOwner(item) });
  }
  return out;
}

/** The parent a fan follower rides with, else null (a main orb or a dropped sub-orb). */
function followerOwner(item) {
  return item?.follows === true && typeof item.parent === "string" && item.parent ? item.parent : null;
}

/** A parked dodge that flips back to a spot it left this recently counts as a hop. */
export const ORB_DODGE_SETTLE_MS = 2000;
/** Hops to one spot inside ORB_DODGE_SETTLE_MS before the orb is held still. */
export const ORB_DODGE_MAX_RETURNS = 2;

function spotKey(point) {
  return point ? `${Math.round(point.x)},${Math.round(point.y)}` : "home";
}

/** Rounded cover boxes: the dodge gate resets whenever a panel moves, opens or closes. */
export function dodgeCoverKey(covers) {
  return (covers || [])
    .filter(validCover)
    .map((c) => `${Math.round(c.x)},${Math.round(c.y)},${Math.round(c.w)},${Math.round(c.h)}`)
    .sort()
    .join("|");
}

/**
 * R-OB-08 settle guard. Planning is meant to be stable on its own; this is the
 * belt and braces. With the same covers, an orb that keeps going back to a
 * spot it left inside ORB_DODGE_SETTLE_MS is held where it is after
 * ORB_DODGE_MAX_RETURNS returns, until the covers change.
 */
export function createDodgeSettle({ windowMs = ORB_DODGE_SETTLE_MS, maxReturns = ORB_DODGE_MAX_RETURNS } = {}) {
  const seen = new Map();
  return {
    allow(id, target, { now = Date.now(), coverKey = "" } = {}) {
      let entry = seen.get(id);
      if (!entry || entry.coverKey !== coverKey) {
        entry = { coverKey, moves: [] };
        seen.set(id, entry);
      }
      entry.moves = entry.moves.filter((move) => now - move.t <= windowMs);
      const key = spotKey(target);
      const returns = entry.moves.filter((move) => move.key === key).length;
      if (returns >= maxReturns) return false;
      entry.moves.push({ key, t: now });
      return true;
    },
    forget(id) {
      seen.delete(id);
    },
  };
}
