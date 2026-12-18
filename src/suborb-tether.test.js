import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import {
  SUBORB_ANIM_FLAG_MS,
  insetTetherEnds,
  suborbCentreRejected,
  suborbPlaceCentre,
  suborbStuckAnim,
  suborbTether,
  suborbTetherWanted,
} from "./orbdrag.js";

const SCREEN = { vw: 1920, vh: 1080 };
const SIZE = 19.8;
const RADIUS = SIZE / 2;

function wanted(extra = {}) {
  return suborbTetherWanted({
    state: "orb",
    centre: { x: 520, y: 340 },
    radius: RADIUS,
    size: SIZE,
    ...SCREEN,
    ...extra,
  });
}

test("R-OB-08 a stuck-animation sub-orb gets no tether", () => {
  assert.equal(wanted({ morphing: true }), false);
  assert.equal(wanted({ collapsing: true }), false);
  assert.equal(wanted({ opening: "panel" }), false);
  assert.equal(wanted({ fan: "collapsed" }), false);
  assert.equal(wanted({ fan: "tucked" }), false);
  assert.equal(wanted({ fan: "hidden" }), false);
});

test("R-OB-08 a sub-orb at (0,0) or any unplaced centre gets no tether", () => {
  assert.equal(wanted({ centre: { x: 0, y: 0 } }), false);
  assert.equal(wanted({ centre: { x: -4, y: 200 } }), false);
  assert.equal(wanted({ centre: { x: 5, y: 400 } }), false, "within its radius of the screen edge");
  assert.equal(wanted({ centre: { x: RADIUS, y: RADIUS } }), false, "disc sitting on the screen corner");
  assert.equal(wanted({ centre: { x: 2000, y: 400 } }), false, "off the right edge");
  assert.equal(wanted({ centre: { x: 400, y: 2000 } }), false, "off the bottom edge");
  const fallback = { x: 8 + RADIUS, y: 8 + RADIUS };
  assert.equal(suborbCentreRejected(fallback, { radius: RADIUS, size: SIZE, ...SCREEN }), true);
  assert.equal(wanted({ centre: fallback }), false, "(8,8) fallback");
  assert.equal(wanted({ centre: { x: 22, y: 22 }, unset: { x: 22, y: 22 } }), false, "unplaced shell default");
  assert.equal(wanted({ opacity: 0 }), false);
  assert.equal(wanted({ opacity: 0.01 }), false);
  assert.equal(wanted({ hidden: true }), false);
  assert.equal(wanted({ state: "panel" }), false);
  assert.equal(wanted({ state: "pill" }), false, "a preview pill is not a resting disc");
});

test("R-OB-08 a resting on-screen sub-orb still gets a tether", () => {
  assert.equal(wanted(), true);
  assert.equal(wanted({ opacity: 0.18 }), true, "proximity floor is still visible");
  const inset = RADIUS + 4;
  assert.equal(wanted({ centre: { x: inset, y: 400 } }), true, "a clamped drop is not the corner");
  assert.equal(wanted({ centre: { x: 22, y: 22 } }), true, "a real slot at (22,22) is not the unset default");
});

test("R-PN-11 a stuck sub-orb is re-placed onto a valid slot, never the corner", () => {
  const now = 10_000;
  const since = now - SUBORB_ANIM_FLAG_MS;
  assert.equal(SUBORB_ANIM_FLAG_MS >= 1000, true);
  assert.equal(suborbStuckAnim({
    state: "orb",
    morphing: true,
    since,
    now,
  }), true);
  assert.equal(suborbStuckAnim({
    state: "orb",
    collapsing: true,
    opening: "panel",
    since,
    now,
  }), true);
  assert.equal(suborbStuckAnim({
    state: "orb",
    morphing: true,
    since: now - 200,
    now,
  }), false, "a live open is shorter than the safety timeout");
  assert.equal(suborbStuckAnim({
    state: "panel",
    morphing: true,
    since: 1,
    now,
  }), false, "an open panel keeps its seam flag");
  const slot = { x: 400, y: 280 };
  const centre = suborbPlaceCentre(slot, { size: SIZE, ...SCREEN });
  assert.deepEqual(centre, { x: 400 + RADIUS, y: 280 + RADIUS });
  assert.equal(suborbCentreRejected(centre, { radius: RADIUS, size: SIZE, ...SCREEN }), false);
  assert.equal(suborbPlaceCentre({ x: -RADIUS, y: -RADIUS }, { size: SIZE, ...SCREEN }), null, "(0,0) centre");
  assert.equal(suborbPlaceCentre({ x: 0, y: 0 }, { size: SIZE, ...SCREEN }), null, "top-left on the corner");
  assert.equal(suborbPlaceCentre({ x: 8, y: 8 }, { size: SIZE, ...SCREEN }), null, "(8,8) fallback");
  assert.equal(suborbPlaceCentre(null, { size: SIZE, ...SCREEN }), null);
});

test("R-OB-08 / R-PN-11 main.js skips the tether and puts a stuck disc back on its slot", () => {
  const main = readFileSync(new URL("./main.js", import.meta.url), "utf8");
  const paint = main.slice(main.indexOf("function paintSuborbTethers()"), main.indexOf("function paintFanParent("));
  assert.match(paint, /suborbTetherWanted/);
  assert.match(paint, /suborbTether\(parentOrbBox/);
  const place = main.slice(main.indexOf("function renderSuborbs()"), main.indexOf("/** Fan slot centre written by renderSuborbs"));
  assert.match(place, /suborbStuckAnim/);
  assert.match(place, /clearSuborbAnimFlags\(shell\)/);
  assert.match(place, /suborbPlaceCentre/);
  assert.match(place, /if \(placeSuborbShell\(shell\)\) glideSuborb/);
  const layout = main.slice(main.indexOf("function suborbLayoutCentre"), main.indexOf("function suborbPlacedFree"));
  assert.doesNotMatch(layout, /8 \+ suborbSizePx/);
  const shell = main.slice(main.indexOf("function placeSuborbShell"), main.indexOf("function wireSuborbPanel"));
  assert.match(shell, /suborbCentreRejected/);
  assert.doesNotMatch(shell, /: 8\)/);
  const origin = main.slice(main.indexOf("function cascadeOriginBox"), main.indexOf("function openSuborbPanel("));
  assert.doesNotMatch(origin, /: 8\)/);
});

const PARK = { radius: RADIUS, size: SIZE, ...SCREEN };
const PARENT = { x: 1862, y: 876 };
/** CSS `--ax`/`--ay` fallback. An unplaced disc centre sits here. */
const UNSET = { x: 22, y: 22 };

function childEndGap(line, centre) {
  return Math.hypot(line.x2 - centre.x, line.y2 - centre.y);
}

test("HO-BUG-004 an unplaced sub-orb is not displayed and draws no tether", async () => {
  const { suborbAnchoredCentre } = await import("./orbdrag.js");
  assert.equal(typeof suborbAnchoredCentre, "function");
  assert.equal(suborbAnchoredCentre(UNSET, { placed: false, ...PARK }), null);
  assert.equal(suborbAnchoredCentre(null, { placed: false, ...PARK }), null);
  assert.equal(suborbTether(PARENT, suborbAnchoredCentre(UNSET, { placed: false, ...PARK })), null);
  const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
  const dom = new JSDOM(`<!doctype html><style>${css}</style><body>
    <div class="morph" data-kind="suborb" data-state="orb">
      <button class="bot-btn morph-orb suborb-disc"></button>
    </div>
    <div class="morph" data-kind="suborb" data-state="orb" data-placed="1">
      <button class="bot-btn morph-orb suborb-disc"></button>
    </div>
  </body>`);
  const [unplaced, placed] = dom.window.document.querySelectorAll(".suborb-disc");
  assert.equal(dom.window.getComputedStyle(unplaced).visibility, "hidden", "no valid position, do not display");
  assert.equal(dom.window.getComputedStyle(placed).visibility, "visible");
  const main = readFileSync(new URL("./main.js", import.meta.url), "utf8");
  const paint = main.slice(main.indexOf("function paintSuborbTethers()"), main.indexOf("function paintFanParent("));
  assert.match(paint, /dataset\.placed !== "1"/);
  assert.match(paint, /suborbAnchoredCentre/);
  const place = main.slice(main.indexOf("function placeSuborbShell"), main.indexOf("function wireSuborbPanel"));
  assert.match(place, /dataset\.placed = "1"/);
  const hits = main.slice(main.indexOf("function collectHits()"), main.indexOf("function orbShellAtPoint"));
  assert.match(hits, /dataset\.placed !== "1"/);
});

test("HO-BUG-004 a new sub-orb does not glide from (22, 22), and a real glide keeps the tether on the disc", async () => {
  const { suborbAnchoredCentre } = await import("./orbdrag.js");
  assert.equal(suborbAnchoredCentre(UNSET, { placed: false, ...PARK }), null, "glide must not start at the CSS default");
  const previous = { x: 1800, y: 840 };
  assert.deepEqual(suborbAnchoredCentre(previous, { placed: true, ...PARK }), previous);
  // A placed slot that really is (22, 22) is still a position (R-OB-08).
  assert.deepEqual(suborbAnchoredCentre(UNSET, { placed: true, ...PARK }), UNSET);
  const mid = { x: 1831, y: 858 };
  const landed = { x: 1862, y: 850 };
  for (const centre of [mid, landed]) {
    const anchored = suborbAnchoredCentre(centre, { placed: true, ...PARK });
    const line = suborbTether(PARENT, anchored, null, null, { parentRadius: 22, childRadius: RADIUS });
    assert.ok(line, "tether exists once the disc has a position");
    assert.ok(childEndGap(line, centre) <= RADIUS + 1.01, `end stays on the disc at ${centre.x},${centre.y}`);
    assert.ok(childEndGap(line, UNSET) > 400, "end is not the unset default");
    assert.deepEqual(line, insetTetherEnds(PARENT, centre, { parentRadius: 22, childRadius: RADIUS }));
  }
  const main = readFileSync(new URL("./main.js", import.meta.url), "utf8");
  const render = main.slice(main.indexOf("function renderSuborbs()"), main.indexOf("/** Fan slot centre written by renderSuborbs"));
  assert.match(render, /const from = suborbGlideFrom\(shell\)/);
  assert.equal(render.split("const from = suborbGlideFrom(shell)").length - 1, 2, "followers and the +N badge");
  assert.doesNotMatch(render, /const from = suborbDiscCentre\(shell\)/);
  const glide = main.slice(main.indexOf("function glideSuborb(shell, from)"), main.indexOf("function suborbParkArgs"));
  assert.match(glide, /dataset\.placed !== "1"/);
  assert.match(glide, /suborbCentreRejected\(from/);
  assert.match(glide, /requestAnimationFrame\(tick\)/);
  assert.match(glide, /paintSuborbTethers\(\)/);
  assert.match(glide, /anim\.finished/);
  const fromFn = main.slice(main.indexOf("function suborbGlideFrom"), main.indexOf("function glideSuborb(shell, from)"));
  assert.match(fromFn, /suborbAnchoredCentre/);
  assert.match(fromFn, /dataset\?\.placed === "1"/);
});

test("HO-BUG-004 PR #39 (0, 0), edge, and (8, 8) guards still drop the tether", async () => {
  const { suborbAnchoredCentre } = await import("./orbdrag.js");
  const opts = { placed: true, ...PARK };
  assert.equal(suborbAnchoredCentre({ x: 0, y: 0 }, opts), null);
  assert.equal(suborbAnchoredCentre({ x: 5, y: 400 }, opts), null, "within its radius of the screen edge");
  assert.equal(suborbAnchoredCentre({ x: RADIUS, y: RADIUS }, opts), null, "disc sitting on the screen corner");
  assert.equal(suborbAnchoredCentre({ x: 2000, y: 400 }, opts), null);
  assert.equal(suborbAnchoredCentre({ x: 400, y: 2000 }, opts), null);
  const fallback = { x: 8 + RADIUS, y: 8 + RADIUS };
  assert.equal(suborbCentreRejected(fallback, PARK), true);
  assert.equal(suborbAnchoredCentre(fallback, opts), null, "(8,8) fallback");
  assert.equal(wanted({ centre: { x: 0, y: 0 } }), false);
  assert.equal(wanted({ centre: fallback }), false);
  assert.equal(wanted({ centre: { x: RADIUS + 4, y: 400 } }), true, "a clamped drop is not the corner");
  const slot = suborbAnchoredCentre({ x: 520, y: 340 }, opts);
  assert.deepEqual(slot, { x: 520, y: 340 });
  assert.equal(suborbTetherWanted({
    state: "orb",
    centre: slot,
    radius: RADIUS,
    size: SIZE,
    ...SCREEN,
  }), true);
});
