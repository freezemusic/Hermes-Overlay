import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import { clipPath, insetsFor, ORB, orbHaloInsets, restoreIdleOrbClip, seamClipStillClosed } from "./morph.js";
import { applyOrbFadeFrame, opacityFramesMonotonic, opacityFramesToward, orbDiscHit } from "./proximity.js";
import { KANBAN_STATUSES } from "./kanban.js";

const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

function channel(value) {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

function contrast(ink, paper) {
  const a = luminance(ink);
  const b = luminance(paper);
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}

function mix(ink, paper, alpha) {
  const parse = (hex) => {
    const n = Number.parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const fg = parse(ink);
  const bg = parse(paper);
  const channels = fg.map((value, index) => Math.round(bg[index] * (1 - alpha) + value * alpha));
  return `#${channels.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

function infiniteSelectors(source) {
  const found = [];
  const re = /([^{}@]+)\{([^{}]*)\}/g;
  let match = re.exec(source);
  while (match) {
    const body = match[2];
    if (/animation\s*:/.test(body) && /infinite/.test(body)) {
      found.push(match[1].trim());
    }
    match = re.exec(source);
  }
  return found;
}

test("modifier select is a light hairline control", () => {
  const block = css.slice(css.indexOf(".field select {"));
  assert.match(block, /appearance:\s*none/);
  assert.match(block, /-webkit-appearance:\s*none/);
  assert.match(block, /color-scheme:\s*light/);
  assert.match(block, /background-color:\s*rgb\(255 255 255 \/ \.96\)/);
  assert.match(css, /\.field select option \{[^}]*background-color:\s*#f7f8f8/s);
  assert.match(css, /\.field select option \{[^}]*color:\s*#14142b/s);
});

test("hud glass stays readable and follows the v20 rulings", () => {
  assert.doesNotMatch(css, /backdrop-filter/);
  assert.doesNotMatch(css, /#edff45/);
  assert.doesNotMatch(css, /border-radius:\s*16px/);
  assert.doesNotMatch(css, /ease-spring/);
  assert.doesNotMatch(css, /scale\(\s*\.98\s*\)|scale\(\s*0\.98\s*\)/);
  assert.match(css, /--glass-fog:\s*rgb\(247 248 248 \/ \.88\)/);
  assert.match(css, /--glass-fog-soft:\s*rgb\(247 248 248 \/ \.88\)/);
  assert.match(css, /--bot-20:\s*rgb\(var\(--bot-rgb\) \/ \.20\)/);
  assert.match(css, /--text:\s*#0000f2/);
  assert.match(css, /--text-body:\s*#14142b/);
  assert.doesNotMatch(css, /color:\s*#000091/);
  assert.doesNotMatch(css, /color:\s*#1a1a1a/);
  assert.doesNotMatch(css, /color:\s*var\(--nous-navy\)/);
  assert.doesNotMatch(css, /color:\s*var\(--nous-ink-dark\)/);
  assert.match(css, /--nous-navy:\s*#000091/);
  assert.match(css, /--noise:\s*url\("\.\/assets\/noise\.png"\)/);
  assert.match(css, /--r-panel:\s*3px/);
  assert.match(css, /--r-sm:\s*3px/);
  assert.doesNotMatch(css, /--r-panel:\s*(?:6|10)px/);
  assert.match(css, /--dur-1:\s*120ms/);
  assert.match(css, /--dur-2:\s*200ms/);
  assert.match(css, /--dur-enter:\s*0?\.48s/);
  assert.match(css, /--shadow-pop:\s*0 4px 40px rgb\(0 0 145 \/ \.6\)/);
  assert.doesNotMatch(css, /0 12px 40px/);
  assert.match(css, /--ease-morph:\s*cubic-bezier\(\.2,\s*\.8,\s*\.2,\s*1\)/);
  assert.match(css, /\.morph \{[^}]*--pill-h:\s*44px/s);
  assert.match(css, /\.morph \{[^}]*--pill-w:\s*320px/s);
  assert.match(css, /\.morph \{[^}]*clip-path:\s*inset\(/s);
  assert.match(css, /\.morph \{[^}]*pointer-events:\s*none/s);
  assert.match(css, /\.morph\[data-state="pill"\]:not\(\.is-collapsing\):not\(\[data-opening="panel"\]\) \.morph-pill \{[^}]*pointer-events:\s*auto/s);
  assert.match(css, /\.morph\.is-growing-pill \{[^}]*transition:\s*clip-path 200ms cubic-bezier\(\.2,\s*\.8,\s*\.2,\s*1\) 0s/s);
  assert.match(css, /\.morph\.is-growing-panel \{[^}]*transition:\s*clip-path 480ms cubic-bezier\(\.2,\s*\.8,\s*\.2,\s*1\) 0s/s);
  assert.match(css, /\.morph\.is-collapsing \{[^}]*pointer-events:\s*none/s);
  assert.doesNotMatch(css, /\.morph\.is-collapsing \{[^}]*transition:\s*clip-path/s);
  assert.match(css, /\.morph\.is-morphing \.plan-window\.is-seam-grow[\s\S]{0,240}display:\s*flex/);
  assert.match(css, /\.morph\.is-morphing\[data-kind="bot"\]\[data-state="panel"\] \{[^}]*overflow:\s*visible/s);
  assert.match(css, /\.morph\.is-morphing\[data-kind="bot"\]\[data-state="panel"\] \{[^}]*filter:\s*none/s);
  assert.match(css, /\.morph\.is-morphing\[data-kind="bot"\]\[data-state="panel"\] \{[^}]*background:\s*transparent/s);
  assert.match(css, /\.morph\.is-content-promoted \.content,\s*\n\.morph\.is-content-promoted \.morph-body \{[^}]*translateZ\(0\)/s);
  assert.match(css, /\.morph\.is-orb-moving \.morph-orb \{[^}]*contain:\s*none/s);
  assert.match(css, /\.morph\.is-orb-docked \.morph-orb,[\s\S]*contain:\s*none/);
  assert.match(css, /\.morph\.is-morphing \.morph-pill \{[^}]*transition:\s*none/s);
  assert.match(css, /\.morph\.is-morphing \.bot-btn::before,[\s\S]*?transition:\s*none !important/);
  assert.match(css, /\.plan-window\.is-plan-parked \{[^}]*visibility:\s*visible/s);
  assert.match(css, /\.morph\[data-state="panel"\] \.morph-orb:hover::before \{[^}]*transition:\s*none/s);
  assert.match(css, /\.morph\.is-morphing:not\(\.is-orb-docked\):not\(\.is-orb-moving\) \.morph-orb,[\s\S]{0,120}scale\(1\)/);
  const mainSrc = readFileSync(new URL("./main.js", import.meta.url), "utf8");
  assert.doesNotMatch(mainSrc, /dataset\.seam = "grown"/);
  assert.match(mainSrc, /setSeamPhase\(plan, "grown", \{ dom: false \}\)/);
  assert.match(mainSrc, /seamLocked\(section\)/);
  const grow = mainSrc.slice(mainSrc.indexOf("function growPlan"), mainSrc.indexOf("function visualQuiet"));
  assert.match(grow, /beginSeamClip\(shell\)/);
  assert.match(grow, /finishSeamClip\(anim\)/);
  assert.match(grow, /planRevealClip\(shell, 1\)/);
  assert.match(grow, /planEase\(t\)/);
  assert.match(grow, /reveal=0/);
  assert.match(grow, /pointerEvents = "none"/);
  assert.doesNotMatch(grow, /width = "0px"|writeSeamWidth|seamWidthPx|FIRST_PAINT_MS|seamScaleAt/);
  assert.match(grow, /mode=clip/);
  assert.match(grow, /seam-sample/);
  assert.doesNotMatch(grow, /setTimeout\(\(\) => sample/);
  assert.doesNotMatch(grow, /requestAnimationFrame\(step\)|requestAnimationFrame\(awaitCalm\)/);
  assert.match(grow, /willChange = "transform"/);
  assert.match(grow, /flex = "none"/);
  assert.match(grow, /transform = "none"/);
  assert.doesNotMatch(grow, /\.animate\(|fill:\s*"forwards"|whenAnimEnds|onfinish|startTime/);
  assert.doesNotMatch(grow, /offsetWidth|getBoundingClientRect|commitStyles|flushHits|showPlanHost/);
  assert.match(mainSrc, /function beginSeamClip/);
  assert.match(mainSrc, /function pumpSeamPresent/);
  assert.match(mainSrc, /function watchPresent/);
  assert.match(mainSrc, /present-frame/);
  const present = mainSrc.slice(mainSrc.indexOf("function watchPresent"), mainSrc.indexOf("function pumpSeamPresent"));
  assert.match(present, /state !== "finished"/);
  assert.doesNotMatch(present, /playState === "running"/);
  assert.match(mainSrc, /watchPresent\(shell, shellAnim, "panel"\)/);
  const seamClip = mainSrc.slice(mainSrc.indexOf("function beginSeamClip"), mainSrc.indexOf("function finishSeamClip"));
  assert.match(seamClip, /shell\.animate\(/);
  assert.match(seamClip, /holdMotion\(shell\)/);
  assert.match(seamClip, /fill: "both"/);
  assert.match(seamClip, /id: "seam-clip"/);
  assert.match(seamClip, /planRevealClip\(shell, 0\)/);
  assert.match(seamClip, /exactOpenClip\(shell\)/);
  assert.match(seamClip, /easing: PLAN_EASE/);
  assert.match(seamClip, /const duration = PLAN_GROW_MS/);
  assert.match(seamClip, /alignSeamClock\(anim/);
  assert.match(seamClip, /warmPresented/);
  // R-PL-04: the pump must outlive a reveal that ends late.
  assert.match(seamClip, /pumpSeamPresent\(shell, duration \* SEAM_PUMP_SPAN\)/);
  assert.match(mainSrc, /const SEAM_PUMP_SPAN = 3;/);
  assert.match(seamClip, /shell\.style\.clipPath = from/);
  assert.doesNotMatch(seamClip, /drivePresentedSeam|__hermesSeamFrame|transition = "none"/);
  assert.doesNotMatch(seamClip, /\.pause\(\)|startTime|setKeyframes|updateTiming|PLAN_GROW_MS - 12/);
  const presentedFrame = mainSrc.slice(mainSrc.indexOf("function onPresentedSeamFrame"), mainSrc.indexOf("function runRafSeam"));
  assert.match(presentedFrame, /seamFrameStep/);
  assert.match(presentedFrame, /present-hold/);
  assert.match(presentedFrame, /reanchor gap=/);
  assert.match(presentedFrame, /first: !slot\.live/);
  const pump = mainSrc.slice(mainSrc.indexOf("function pumpSeamPresent"), mainSrc.indexOf("function beginSeamClip"));
  assert.match(pump, /translate3d\(0,0,0\)/);
  assert.match(pump, /translate3d\(0,0,1px\)/);
  assert.match(pump, /id: "seam-pump"/);
  assert.match(pump, /seam-tick/);
  assert.match(pump, /documentElement/);
  assert.doesNotMatch(pump, /translateZ|\.morph-orb|shell\.append/);
  assert.doesNotMatch(mainSrc, /startTime = now - atMs/);
  const scaler = mainSrc.slice(mainSrc.indexOf("function scaleOrb"), mainSrc.indexOf("function moveOrbToHeader"));
  assert.match(scaler, /transformOrigin = "center center"/);
  assert.doesNotMatch(scaler, /translate/);
  const move = mainSrc.slice(mainSrc.indexOf("function moveOrbToHeader"), mainSrc.indexOf("function releaseContent"));
  assert.doesNotMatch(move, /startTime|commitStyles|translate/);
  assert.match(move, /scaleOrb\(shell, token, 1, scale, PILL_PANEL_MS, EASE\)/);
  assert.doesNotMatch(move, /duration: PLAN_GROW_MS/);
  assert.doesNotMatch(move, /style\.opacity|holdContent/);
  assert.match(mainSrc, /scaleOrb\(shell, token, fromScale, 1, duration, easing, true\)/);
  assert.match(mainSrc, /function beginBotHistory/);
  assert.match(mainSrc, /prefetchBotChats\(\)/);
  assert.match(mainSrc, /rememberPlan\(thread\)/);
  assert.doesNotMatch(mainSrc, /orbMove/);
  assert.match(mainSrc, /shellAnim\.startTime = now/);
  assert.match(css, /\.morph \.morph-orb \{[^}]*transform-origin:\s*center center/s);
  assert.match(css, /\.morph\[data-header="bottom"\] \.center-panel > \.composer \{[^}]*order:\s*7/s);
  assert.match(css, /\.morph\[data-header="bottom"\] \.center-panel > \.panel-header,[\s\S]*order:\s*8/);
  assert.match(css, /\.morph\[data-anchor="end"\] \.center-panel > \.panel-header/);
  assert.match(css, /\.morph\[data-anchor="start"\] \.center-panel > \.panel-header/);
  assert.match(css, /\.morph \.plan-window \.plan-head \{[^}]*padding-left:\s*0/s);
  assert.match(css, /\.morph \.plan-window \.plan-head \{[^}]*padding-right:\s*0/s);
  assert.match(css, /\.morph \.plan-window \.plan-head \{[^}]*width:\s*100%/s);
  assert.match(css, /\.morph \.plan-window \.plan-head \{[^}]*overflow:\s*hidden/s);
  assert.match(css, /\.plan-title \{[^}]*min-width:\s*0/s);
  assert.doesNotMatch(css, /\.morph\[data-anchor="end"\] \.panel-header,/);
  assert.doesNotMatch(css, /--icon-dx|--icon-dy/);
  assert.match(css, /\.morph-glow \{[^}]*width:\s*96px/s);
  assert.match(css, /\.morph-glow \{[^}]*translate\(-48px,\s*-48px\)/s);
  assert.match(css, /\.morph-glow \{[^}]*rgb\(var\(--bot-rgb\) \/ \.12\)/s);
  assert.match(css, /\.morph\[data-state="orb"\] \.morph-glow \{[^}]*opacity:\s*0/s);
  assert.match(css, /\.morph\.is-orb-docked:not\(\.is-collapsing\) \.morph-glow \{[^}]*opacity:\s*1/s);
  assert.match(css, /\.morph\.is-orb-docked:not\(\.is-collapsing\) \.morph-glow \{[^}]*opacity 160ms linear 320ms/s);
  assert.match(css, /\.morph\.is-collapsing \.morph-glow \{[^}]*opacity 80ms linear !important/s);
  assert.doesNotMatch(css, /(^|\n)\.morph-fill::after \{/);
  assert.doesNotMatch(css, /\.morph\[data-state="orb"\] \.morph-fill::after/);
  assert.doesNotMatch(css, /\.morph\.is-orb-moving \.morph-glow \{[^}]*opacity:\s*0\.4/s);
  assert.match(mainSrc, /planEase\(/);
  assert.match(mainSrc, /PLAN_EASE/);
  assert.doesNotMatch(css, /scaleX\(0\.001\)/);
  assert.match(mainSrc, /easing: "linear"/);
  assert.match(mainSrc, /function warmPlanLayer/);
  assert.match(mainSrc, /function capturePlanRaster/);
  assert.doesNotMatch(mainSrc, /style\.width = `\$\{seamWidthPx\(full, t\)\}px`/);
  const warm = mainSrc.slice(mainSrc.indexOf("function applyParkedPlan"), mainSrc.indexOf("function armPlanSeam"));
  assert.match(warm, /offsetWidth/);
  assert.match(warm, /opacity = "1"/);
  assert.match(warm, /zIndex = "-1"/);
  assert.doesNotMatch(warm, /opacity = "0"/);
  assert.match(css, /\.plan-fit \{[^}]*transform-origin:\s*left center/s);
  assert.match(css, /\.morph\[data-state="panel"\] \.plan-window\.is-seam-grow \{[^}]*overflow:\s*hidden !important/s);
  assert.match(css, /\.morph:has\(\.plan-window\.is-plan-parked\) \.morph-fill \{[^}]*background-color:\s*#f8f8fc/s);
  assert.match(css, /\.morph \.center-panel \{[^}]*overflow:\s*visible/s);
  assert.match(css, /\.morph-stroke \{[^}]*background:\s*#0000f2/s);
  assert.match(css, /\.morph-stroke \{[^}]*visibility:\s*hidden/s);
  assert.match(css, /\.morph\.is-growing-panel \.morph-stroke \{[^}]*visibility:\s*visible/s);
  assert.match(css, /\.morph \.center-panel > \.hud-corner,\s*\n\.morph \.plan-window > \.hud-corner \{[^}]*z-index:\s*8/s);
  assert.match(css, /\.morph\[data-state="panel"\]:not\(\.is-morphing\):not\(\.is-collapsing\) \.center-panel,[\s\S]*overflow:\s*visible !important/);
  assert.match(mainSrc, /FRAME_BLEED \+ HAIRLINE/);
  assert.doesNotMatch(mainSrc, /function revealPlanFrame/);
  assert.match(mainSrc, /requestAnimationFrame\(\(\) => requestAnimationFrame\(resolve\)\)/);
  const reveal = mainSrc.slice(mainSrc.indexOf("async function playPlanSeam"), mainSrc.indexOf("function stopSeamClock"));
  assert.equal(reveal.split("await nextPaint()").length - 1, 0);
  assert.equal(reveal.split("await nextFrame()").length - 1, 0);
  assert.doesNotMatch(reveal, /holdQuiet\(/);
  assert.match(reveal, /seamLocked\(plan\)/);
  assert.match(reveal, /holdSeamVisual/);
  assert.match(reveal, /lockPlanBox/);
  assert.match(reveal, /getComputedStyle\(plan\)\.transform/);
  assert.doesNotMatch(reveal, /visibility = "visible"|SEAM_MIN|scaleX\(0\.001\)/);
  assert.match(reveal, /growPlan/);
  const beforeClock = grow.slice(0, grow.indexOf("await finishSeamClip"));
  assert.match(beforeClock, /visibility = "visible"/);
  assert.match(beforeClock, /width = `\$\{Math\.round\(full\)\}px`/);
  assert.match(beforeClock, /beginSeamClip\(shell\)/);
  assert.match(beforeClock, /transform = "none"/);
  assert.match(beforeClock, /reveal=0/);
  assert.doesNotMatch(beforeClock, /FIRST_PAINT_MS/);
  assert.doesNotMatch(reveal, /flushHits|offsetWidth|getBoundingClientRect/);
  const hold = mainSrc.slice(mainSrc.indexOf("function holdSeamVisual"), mainSrc.indexOf("function seamLocked"));
  assert.doesNotMatch(hold, /SEAM_MIN|scaleX\(0\.001\)/);
  const opened = mainSrc.slice(mainSrc.indexOf("async function runShellMorph"), mainSrc.indexOf("function raisePanel"));
  assert.ok(opened.indexOf("restoreHostedPlan") > 0 && opened.indexOf("restoreHostedPlan") < opened.indexOf("getAnimations?.().forEach"));
  const planCloseAt = opened.indexOf("await collapsePlanSeam(shell, token)");
  const phaseAt = opened.indexOf("for (const step of phaseList");
  const contentOutAt = opened.indexOf("beginPanelCollapseContent(shell)");
  assert.ok(planCloseAt > 0 && contentOutAt > planCloseAt && contentOutAt < phaseAt);
  assert.doesNotMatch(opened.slice(0, planCloseAt), /releaseContent\(shell\)/);
  const planCloseFn = mainSrc.slice(mainSrc.indexOf("async function collapsePlanSeam"), mainSrc.indexOf("async function runShellMorph"));
  assert.match(planCloseFn, /PLAN_COLLAPSE_MS/);
  assert.match(planCloseFn, /COLLAPSE_EASE/);
  assert.match(planCloseFn, /id: "plan-collapse"/);
  assert.match(planCloseFn, /planRevealClip\(shell, 1\)/);
  assert.match(planCloseFn, /planRevealClip\(shell, 0\)/);
  assert.match(planCloseFn, /setSeamPhase\(plan, "", \{ dom: false \}\)/);
  assert.match(planCloseFn, /watchPresent\(shell, anim, "plan-collapse"\)/);
  assert.match(planCloseFn, /classList\.add\("is-plan-collapse"\)/);
  assert.match(planCloseFn, /promoteCollapseLayer\(shell\)/);
  assert.match(planCloseFn, /await whenAnimReaches\(anim, PLAN_COLLAPSE_HANDOFF_MS\)/);
  const seamBody = planCloseFn.slice(0, planCloseFn.indexOf("function whenAnimReaches"));
  assert.match(seamBody, /_collapsePlanAt = performance\.now\(\)/);
  const afterHandoff = seamBody.slice(seamBody.lastIndexOf("await whenAnimReaches"));
  assert.match(afterHandoff, /armPanelCollapse\(shell\)/);
  assert.doesNotMatch(afterHandoff, /applyParkedPlan/);
  assert.match(planCloseFn, /id: "panel-collapse"/);
  assert.match(planCloseFn, /plan=\$\{mark\.plan\.toFixed\(1\)\} panel=\$\{mark\.panel\.toFixed\(1\)\} end=\$\{mark\.end\.toFixed\(1\)\}/);
  assert.match(mainSrc, /logCollapseSpan\(shell\)/);
  assert.match(mainSrc, /state\.osModifierDown === true && state\.cronHover === true/);
  assert.match(mainSrc, /planBodyLead\(focus\.markdown, focus\.title\)/);
  assert.match(mainSrc, /textContent !== "計劃"/);
  assert.doesNotMatch(mainSrc, /title\.textContent = focus\.title/);
  const afterPlanWait = planCloseFn.slice(planCloseFn.lastIndexOf("await whenAnimReaches"));
  assert.doesNotMatch(afterPlanWait, /applyParkedPlan/);
  const contentOutFn = mainSrc.slice(mainSrc.indexOf("function beginPanelCollapseContent"), mainSrc.indexOf("async function collapsePlanSeam"));
  assert.match(contentOutFn, /releaseContent\(shell\)/);
  assert.match(contentOutFn, /classList\.remove\("is-plan-collapse", "is-content-hold", "open"\)/);
  const seamCall = opened.slice(opened.lastIndexOf("planOpen"));
  assert.match(seamCall, /await playPlanSeam\(shell, token\)/);
  assert.match(seamCall, /planPresented\(plan\)/);
  assert.match(seamCall, /await waitPlanPresented\(shell\)/);
  assert.doesNotMatch(seamCall, /flushHits|revealPlanFrame|offsetWidth|getBoundingClientRect/);
  const picked = mainSrc.slice(mainSrc.indexOf("async function selectBot"), mainSrc.indexOf("function openBotPanel"));
  assert.match(picked, /renderChat\(id\);\n  openBotPanel\(id\)/);
  assert.ok(picked.indexOf("openBotPanel(id)") > 0 && picked.indexOf("openBotPanel(id)") < picked.indexOf("await pending"));
  assert.ok(picked.indexOf("await pending") < picked.lastIndexOf("renderChat(id)"));
  assert.match(mainSrc, /function presentationBusy/);
  assert.match(mainSrc, /function visibleShellAt/);
  assert.match(mainSrc, /click-retarget/);
  assert.match(mainSrc, /backgroundBlocked\(\)/);
  const prefetch = mainSrc.slice(mainSrc.indexOf("function prefetchBotChats"), mainSrc.indexOf("function prefetchOrbUnderCursor"));
  assert.match(prefetch, /for \(const bot of state\.bots\)/);
  assert.match(prefetch, /beginBotHistory\(bot\.id\)/);
  assert.match(mainSrc, /dataset\.sizeLock = "1"/);
  assert.doesNotMatch(mainSrc, /dataset\.planHoldUntil|dataset\.quietUntil|dataset\.freezeUntil/);
  assert.match(mainSrc, /FREEZE_AFTER_GROW_MS = 600/);
  assert.match(mainSrc, /holdPlanContent\(shell, FREEZE_AFTER_GROW_MS\)/);
  assert.match(mainSrc, /holdFreeze\(shell, FREEZE_AFTER_GROW_MS\)/);
  assert.match(mainSrc, /HERMES_OVERLAY_DEBUG_LOG/);
  assert.match(mainSrc, /debug_log_enabled/);
  assert.match(mainSrc, /function motionFrozen/);
  assert.match(mainSrc, /plan-anim-cancel-blocked/);
  const finish = grow.slice(grow.indexOf("await finishSeamClip"));
  assert.match(finish, /setSeamPhase\(plan, "grown", \{ dom: false \}\)/);
  assert.match(finish, /planRevealClip\(shell, 1\)/);
  assert.match(finish, /seam-clip-stuck/);
  assert.match(finish, /getComputedStyle\(shell\)\.clipPath/);
  assert.match(finish, /seamClipStillClosed/);
  assert.match(mainSrc, /PLAN_GROW_MS \* 2/);
  assert.match(mainSrc, /return current < 8/);
  assert.match(finish, /holdMotion\(shell\)/);
  assert.match(finish, /presentSeamFinal\(shell, anim\)/);
  assert.ok(finish.indexOf("if (!shell._seamFinal)") < finish.indexOf("getComputedStyle(shell).clipPath"));
  assert.doesNotMatch(finish, /seamLog\("lock"\)|dataset\.seam\s*=|lockPlanRevealed|\.animate\(|\.cancel\(|fill=forwards|retireGrownSeam|removeProperty\("clip-path"\)|writeSeamWidth/);
  const retire = mainSrc.slice(mainSrc.indexOf("function retireGrownSeam"), mainSrc.indexOf("function setSeamPhase"));
  const retireFlush = retire.indexOf("getComputedStyle(plan).transform");
  const retireCancel = retire.indexOf(".cancel(");
  assert.ok(retireFlush > 0 && retireCancel > retireFlush);
  const settle = mainSrc.slice(mainSrc.indexOf("function settleShell"), mainSrc.indexOf("function stopShellTransition"));
  const settleBody = settle.slice(settle.indexOf("{"));
  assert.match(settle, /dom=0/);
  assert.doesNotMatch(settleBody, /classList|\.style|opacity|visibility|hidden|transition/);
  const queued = mainSrc.slice(mainSrc.indexOf("function applyQueuedShell"), mainSrc.indexOf("function armQuietFlush"));
  assert.match(queued, /seamRevealLive\(shell\)/);
  assert.match(queued, /snapshotPlanGeometry/);
  assert.match(queued, /restorePlanGeometry/);
  assert.match(mainSrc, /plan-geometry/);
  assert.match(mainSrc, /close-replaced/);
  assert.match(mainSrc, /seam-final/);
  assert.match(mainSrc, /function presentSeamFinal/);
  assert.ok(mainSrc.indexOf("function presentSeamFinal") > mainSrc.indexOf("function pumpSeamPresent"));
  assert.ok(mainSrc.indexOf("function presentSeamFinal") < mainSrc.indexOf("function alignSeamClock"));
  assert.match(mainSrc, /\[data-role='plan-close'\]/);
  assert.match(queued, /classList\.remove\("is-morphing", "is-plan-seam", "is-plan-arming", "is-growing-panel"\)/);
  assert.match(queued, /pinRestingNodes\(shell\)/);
  assert.match(mainSrc, /function pinRestingNodes\(shell\) \{\s*if \(!shell \|\| shell\.dataset\.state !== "panel"\) return;/);
  assert.match(mainSrc, /function prelayoutOpenPlan/);
  const seamRun = mainSrc.slice(mainSrc.indexOf("const run = (async () => {"), mainSrc.indexOf("seamLog(\"anim-start\""));
  assert.match(seamRun, /prelayoutOpenPlan\(shell, plan\)/);
  assert.ok(seamRun.indexOf("prelayoutOpenPlan") < seamRun.indexOf("beginSeamClip"));
  assert.match(mainSrc, /PLAN_EASE/);
  assert.match(queued, /resting: true/);
  assert.match(queued, /focus=researcher|deferredParts/);
  const flush = mainSrc.slice(mainSrc.indexOf("function armQuietFlush"), mainSrc.indexOf("function flushDeferredChat"));
  assert.match(flush, /framesLater\(2/);
  assert.match(mainSrc, /refresh-tick-defer/);
  assert.match(mainSrc, /holdCollapseGate\(shell\)/);
  assert.match(mainSrc, /releaseCollapseGate\(shell\)/);
  assert.match(mainSrc, /collapseQuietUntil = performance\.now\(\) \+ 1100/);
  assert.match(mainSrc, /collapse-release/);
  assert.match(mainSrc, /orb-restyle/);
  assert.match(mainSrc, /for \(const el of \[shell, fill, orb, glow, stroke\]\)/);
  assert.match(mainSrc, /el\.style\.removeProperty\("will-change"\)/);
  assert.match(mainSrc, /el\.style\.removeProperty\("background"\)/);
  assert.match(mainSrc, /el\.style\.removeProperty\("overflow"\)/);
  assert.match(mainSrc, /el\.style\.removeProperty\("box-shadow"\)/);
  assert.match(mainSrc, /shell\.style\.removeProperty\("--bot-rgb"\)/);
  assert.match(mainSrc, /function paintIdleChromeColor/);
  assert.match(mainSrc, /function retractPlanHit/);
  assert.match(mainSrc, /sendHitRects\(keep, "plan-close", true\)/);
  assert.match(mainSrc, /paintPlan\(id, \{ force: true \}\)/);
  assert.match(mainSrc, /dataset\.planRepublish = "1"/);
  assert.match(mainSrc, /function restingTransform/);
  assert.match(mainSrc, /shell\._idleDim = null/);
  assert.match(mainSrc, /class=active-off/);
  assert.match(mainSrc, /glyph\.textContent !== shortText/);
  assert.match(mainSrc, /nameLabel\.textContent !== bot\.name/);
  const raster = mainSrc.slice(mainSrc.indexOf("function capturePlanRaster"), mainSrc.indexOf("function warmPlanLayer"));
  assert.ok(raster.indexOf("phase === \"growing\"") > 0 && raster.indexOf("phase === \"growing\"") < raster.indexOf("offsetWidth"));
  const warmFn = mainSrc.slice(mainSrc.indexOf("function warmPlanLayer"), mainSrc.indexOf("function pumpPlanWarm"));
  assert.match(warmFn, /pumpPlanWarm\(shell, plan\)/);
  assert.match(warmFn, /planPresented\(plan\)/);
  const warmPump = mainSrc.slice(mainSrc.indexOf("function pumpPlanWarm"), mainSrc.indexOf("function armPlanSeam"));
  assert.match(warmPump, /id: "plan-warm"/);
  assert.match(warmPump, /translate3d/);
  assert.match(warmPump, /clipPath: open/);
  assert.match(warmPump, /debugLog\("plan-warm"/);
  assert.match(warmPump, /warmPresented = "1"/);
  assert.match(warmPump, /presented >= 6/);
  assert.match(warmPump, /sweep >= 190/);
  assert.match(warmPump, /delay: 200/);
  assert.match(warm, /setProperty\("opacity", "0\.01"\)/);
  assert.match(mainSrc, /function promoteClosedSeam/);
  assert.match(mainSrc, /function waitPresentedFrames/);
  assert.match(mainSrc, /invoke\("wait_presented_frames"/);
  assert.match(mainSrc, /invoke\("modifier_down_now"\)/);
  assert.match(mainSrc, /orbOpenFromPress/);
  assert.match(mainSrc, /pageOpenBlocked/);
  const promote = mainSrc.slice(mainSrc.indexOf("function promoteLayer"), mainSrc.indexOf("function growPlan"));
  assert.match(promote, /translateZ\(0\)/);
  assert.match(promote, /willChange = "clip-path, transform"/);
  assert.match(promote, /planRevealClip\(shell, 0\)/);
  assert.match(promote, /waitPresentedFrames\(2\)/);
  assert.match(promote, /seam-present/);
  assert.ok(grow.indexOf("await promoteClosedSeam(shell)") < grow.indexOf("beginSeamClip(shell)"));
  assert.match(mainSrc, /function alignSeamClock/);
  const seamClock = mainSrc.slice(mainSrc.indexOf("function alignSeamClock"), mainSrc.indexOf("function beginSeamClip"));
  assert.match(seamClock, /anim\.pause\(\)/);
  assert.match(seamClock, /currentTime = 0/);
  assert.ok(seamClock.split("currentTime = 0").length - 1 >= 2);
  assert.match(seamClock, /requestAnimationFrame/);
  assert.match(seamClock, /current > 16/);
  assert.match(seamClock, /presented <= 3/);
  assert.match(seamClock, /gap > 40/);
  assert.match(seamClock, /current > 75/);
  assert.match(seamClock, /present-hold/);
  assert.match(seamClock, /reanchor gap=/);
  assert.match(seamClock, /seamFrameStep/);
  assert.match(seamClock, /seamVisibleMs/);
  assert.match(seamClock, /seamAdvanceMs/);
  // R-PL-04: cadence is re-measured every frame and the wall clock is passed,
  // not a frameMs learned once from the first (possibly doubled) gap.
  assert.match(seamClock, /seamCadenceMs\(gaps\)/);
  assert.match(seamClock, /wallMs: wallStamp/);
  assert.doesNotMatch(seamClock, /!frameMs && gap >= 8/);
  assert.match(seamClock, /currentTime = 20/);
  assert.match(seamClock, /currentTime = 45/);
  assert.match(seamClock, /shownMs <= 20\.5/);
  assert.match(seamClock, /warm && !heldOpen/);
  assert.doesNotMatch(seamClock, /presented <= 2/);
  assert.doesNotMatch(seamClock, /revealOf\(prior\) <= 0\.30/);
  assert.doesNotMatch(seamClock, /pin\(16\)/);
  assert.doesNotMatch(seamClock, /now - /);
  const rehearsal = mainSrc.slice(mainSrc.indexOf("function placeRehearsalStand"), mainSrc.indexOf("function primePlanCompositor"));
  assert.match(rehearsal, /plan-rehearsal/);
  assert.match(rehearsal, /requestIdleCallback/);
  assert.match(rehearsal, /plan-rehearsal-host/);
  assert.match(rehearsal, /left:-4px;top:-4px;width:1px;height:1px;overflow:hidden/);
  assert.match(rehearsal, /opacity = "1"/);
  assert.match(rehearsal, /translate3d\(-300vw, -300vh, 0\)/);
  assert.match(rehearsal, /selectBot\(id\)/);
  assert.match(rehearsal, /rehearsalWaitReason/);
  assert.match(rehearsal, /noteRehearsalDefer/);
  assert.match(rehearsal, /rehearsedProfiles\.delete/);
  assert.match(rehearsal, /publishHits\("first-paint"\)/);
  assert.match(rehearsal, /revealOverlay\.shown/);
  assert.match(rehearsal, /abortPlanRehearsal/);
  assert.match(rehearsal, /start profile=/);
  assert.match(rehearsal, /finish profile=/);
  assert.match(rehearsal, /PLAN_GROW_MS/);
  assert.match(rehearsal, /easing: PLAN_EASE/);
  assert.match(rehearsal, /id: "plan-rehearsal"/);
  assert.doesNotMatch(rehearsal, /0\.01/);
  assert.doesNotMatch(rehearsal, /hitSilence|pauseHitSync|announcePanelHits|set_hit_rects|warmPresented/);
  const hitCollect = mainSrc.slice(mainSrc.indexOf("function collectHits"), mainSrc.indexOf("let hitFrame"));
  assert.match(hitCollect, /dataset\.rehearsal === "1"/);
  assert.match(hitCollect, /_rehearsalHit/);
  assert.match(hitCollect, /unionOpenPlanRect/);
  const openBot = mainSrc.slice(mainSrc.indexOf("function openBotPanel"), mainSrc.indexOf("function closeBotPanel"));
  assert.match(openBot, /abortPlanRehearsal\(shell\)/);
  assert.match(mainSrc, /reuse side=/);
  assert.match(mainSrc, /id: "orb-idle"/);
  assert.match(mainSrc, /setProperty\("--hit-opacity", floor\)/);
  assert.match(mainSrc, /anim\.id !== "orb-idle"/);
  const seamHit = css.slice(css.indexOf(".morph.is-plan-seam[data-state=\"panel\"]"));
  assert.match(seamHit, /\.center-panel \* \{\s*pointer-events:\s*auto !important;/);
  assert.doesNotMatch(seamHit.slice(0, 500), /plan-window/);
  const place = mainSrc.slice(mainSrc.indexOf("function placeShellElement"), mainSrc.indexOf("function layoutShell"));
  assert.match(place, /style\.width === `\$\{placed\.width\}px`/);
  assert.match(place, /return placed/);
  assert.match(place, /_geomHeld = 1/);
  const layout = mainSrc.slice(mainSrc.indexOf("function layoutShell"), mainSrc.indexOf("function parkFinalBox"));
  assert.match(layout, /_geomHeld && visual !== "panel"/);
  assert.match(layout, /dataset\.rehearsal === "1"/);
  const paintClipFn = mainSrc.slice(mainSrc.indexOf("function paintClip"), mainSrc.indexOf("function shellGeom"));
  assert.match(paintClipFn, /held === next \|\| held === px/);
  assert.match(paintClipFn, /orbHaloInsets/);
  assert.match(css, /\.seam-tick \{[^}]*width:\s*1px/s);
  assert.match(css, /\.seam-tick \{[^}]*height:\s*1px/s);
  assert.match(css, /\.seam-tick \{[^}]*background:\s*#fff/s);
  assert.match(css, /\.seam-tick \{[^}]*opacity:\s*1/s);
  assert.match(css, /\.seam-tick \{[^}]*pointer-events:\s*none/s);
  assert.match(css, /\.seam-tick \{[^}]*left:\s*-1px/s);
  assert.match(css, /\.seam-tick \{[^}]*position:\s*fixed/s);
  assert.match(css, /\.morph\.is-plan-seam \{[^}]*translateZ\(0\)/s);
  assert.match(css, /\.morph\.is-plan-seam \{[^}]*will-change:\s*clip-path, transform/s);
  assert.match(css, /\.plan-hit-host \{[^}]*translateZ\(0\)/s);
  assert.match(css, /\.plan-hit-host \{[^}]*will-change:\s*transform/s);
  assert.doesNotMatch(css, /\.seam-tick \{[^}]*--ax/s);
  assert.match(mainSrc, /cmd=set_hit_rects/);
  assert.match(mainSrc, /function announcePanelHits/);
  assert.match(mainSrc, /function announceOrbHits/);
  assert.match(mainSrc, /function coverBottomFooter/);
  const announce = mainSrc.slice(mainSrc.indexOf("function announcePanelHits"), mainSrc.indexOf("function announceOrbHits"));
  assert.match(announce, /coverBottomFooter\(rect, shell\)/);
  assert.match(announce, /unionOpenPlanRect/);
  assert.doesNotMatch(announce, /pushCloseHit\(keep, shell/);
  assert.match(announce, /close=omitted/);
  assert.match(announce, /panel-close-at/);
  assert.match(announce, /when=later/);
  assert.match(mainSrc, /BOTTOM_HIT_SLACK = 32/);
  assert.match(mainSrc, /const runaway = measured > host\.bottom \+ BOTTOM_HIT_SLACK \+ 48/);
  assert.match(mainSrc, /slot\?\.upper \|\| slot\?\.runaway/);
  assert.match(mainSrc, /if \(wasOpen\) retractPlanHit\(shell\)/);
  assert.match(mainSrc, /function layoutBox/);
  const collect = mainSrc.slice(mainSrc.indexOf("function collectHits"), mainSrc.indexOf("let hitFrame"));
  assert.match(collect, /dataset\.state === "panel" && shell\.dataset\.planOpen !== "1"/);
  assert.match(collect, /layoutBox\(shell\)/);
  assert.match(collect, /box\.w > laid\.w \+ 1/);
  assert.match(mainSrc, /plan-chip-at/);
  assert.match(css, /\.morph \.center-panel \{[^}]*height:\s*100%/s);
  assert.match(css, /\.settings-scroll \{[^}]*overflow:\s*auto/s);
  assert.match(css, /\.morph \.center-panel\.settings-panel \{[^}]*overflow:\s*hidden/s);
  assert.match(css, /\.morph \.center-panel\.settings-panel\[hidden\][^{]*\{[^}]*display:\s*none/s);
  assert.match(css, /\.morph\[data-state="orb"\] \.center-panel\.settings-panel[^{]*\{[^}]*display:\s*none/s);
  assert.match(css, /\.alt-warning \{[^}]*color:\s*#14142b/s);
  assert.doesNotMatch(css, /\.alt-warning \{[^}]*color:\s*var\(--nous-orange\)/s);
  assert.match(css, /\.kanban-empty\.is-retry \{[^}]*color:\s*#14142b/s);
  assert.doesNotMatch(css, /\.kanban-empty\.is-retry \{[^}]*(animation|@keyframes)/s);
  assert.match(css, /\.kanban-empty\.is-unavailable \{[^}]*color:\s*#14142b/s);
  assert.doesNotMatch(css, /\.kanban-empty\.is-unavailable \{[^}]*(animation|@keyframes)/s);
  assert.match(css, /\.kanban-empty\.is-login \{[^}]*color:\s*#14142b/s);
  assert.doesNotMatch(css, /\.kanban-empty\.is-login \{[^}]*(animation|@keyframes)/s);
  assert.match(css, /\.kanban-error \{[^}]*color:\s*#14142b/s);
  assert.doesNotMatch(css, /\.kanban-error \{[^}]*color:\s*var\(--nous-red\)/s);
  assert.match(css, /\.kanban-error \{[^}]*border-left:[^;]*var\(--nous-red\)/s);
  assert.match(css, /\.morph\[data-state="orb"\] \.morph-orb \{[^}]*overflow:\s*visible/s);
  assert.doesNotMatch(css, /\.morph\[data-state="orb"\] \.morph-orb:not\(\.orb--cron\) \{[^}]*overflow:\s*hidden/s);
  assert.match(css, /\.morph\[data-state="orb"\]:not\(\.is-morphing\):not\(\.is-collapsing\)[^{]*\{[^}]*background:\s*transparent/s);
  assert.match(css, /\.morph\[data-state="orb"\]:not\(\.is-morphing\):not\(\.is-collapsing\) \.morph-fill[^{]*\{[^}]*background:\s*transparent/s);
  assert.match(css, /#conn-banner\[data-sticky="keys"\] \{[^}]*border-radius:\s*2px/s);
  assert.match(css, /\.morph\[data-orb-covered="1"\] \.morph-orb \{[^}]*pointer-events:\s*none !important/s);
  assert.match(css, /\.kanban-panel:has\(> \.kanban-empty:not\(\[hidden\]\)\) > \.kanban \{[^}]*display:\s*none/s);
  assert.match(css, /\.kanban-crumb-profile \{[^}]*JetBrains Mono/s);
  assert.match(css, /\.kanban-board-pick \{[^}]*JetBrains Mono/s);
  assert.match(css, /\.kanban-board-pick \{[^}]*#616191/s);
  assert.match(css, /\.kanban-board-pick \{[^}]*appearance:\s*none/s);
  assert.match(css, /\.kanban-done-chevron \{[^}]*var\(--nous-blue\)/s);
  assert.match(css, /\.composer textarea:disabled \{[^}]*#616191/s);
  assert.match(css, /\.composer textarea:disabled::placeholder \{[^}]*#616191/s);
  assert.match(css, /\.send-btn:disabled[^{]*\{[^}]*#616191/s);
  assert.match(css, /\.send-btn:disabled[^{]*\{[^}]*rgb\(97 97 145 \/ \.16\)/s);
  assert.doesNotMatch(css, /\.send-btn:disabled[^{]*\{[^}]*#0000f2/s);
  assert.match(css, /\.approval-heading \{[^}]*#0000f2/s);
  assert.match(css, /\.approval-heading \{[^}]*font:[^;]*11px/s);
  assert.doesNotMatch(css, /\.approval-heading \{[^}]*--fs-micro/s);
  assert.match(css, /\.send-btn:disabled[^{]*\{[^}]*#3a3a68/s);
  assert.ok(contrast("#3a3a68", mix("#616191", "#f8f8fc", 0.16)) >= 4.5);
  assert.match(css, /\.approval-actions button\.approval-primary \{[^}]*#0000f2/s);
  assert.match(css, /\.approval-actions button\.approval-secondary \{[^}]*#616191/s);
  assert.doesNotMatch(css, /\.composer textarea:disabled \{[^}]*rgb\(255 255 255/s);
  assert.match(css, /#conn-banner\[data-parked="panel"\] \{[^}]*overflow-wrap:\s*anywhere/s);
  assert.match(css, /\.kanban-col\[data-status="done"\] > \.kanban-col-head \{[^}]*cursor:\s*pointer/s);
  assert.match(css, /\.settings-panel \.bot-row input\[type="checkbox"\] \{[^}]*width:\s*14px/s);
  assert.doesNotMatch(css, /\.bot-row input\[type="checkbox"\] \{[^}]*width:\s*16px/s);
  assert.match(css, /\.alt-warning::before \{[^}]*background:\s*var\(--nous-orange\)/s);
  // R-AD-08: sticky inside the non-scrolling form (overflow hidden), never inside .settings-scroll.
  assert.match(css, /\.morph\[data-header="bottom"\] \.settings-head \{\s*position:\s*sticky;\s*bottom:\s*0;/);
  assert.match(html, /<div class="settings-scroll">/);
  const scrollAt = html.indexOf('<div class="settings-scroll">');
  const closeAt = html.indexOf('id="btn-settings-close"');
  assert.ok(closeAt > 0 && closeAt < scrollAt);
  assert.match(mainSrc, /hit-close/);
  const closeHit = mainSrc.slice(mainSrc.indexOf("function pushCloseHit"), mainSrc.indexOf("function collectHits"));
  assert.match(closeHit, /dataset\.header === "bottom"/);
  assert.match(closeHit, /CLOSE_PAD_PX/);
  assert.match(closeHit, /slot\?\.upper/);
  assert.match(mainSrc, /mode=orb/);
  const freezeFn = mainSrc.slice(mainSrc.indexOf("function holdFreeze"), mainSrc.indexOf("function planAnimLocked"));
  assert.doesNotMatch(freezeFn, /cancel\(|cancelAnimationFrame|removeEventListener|pauseHitSync/);
  assert.doesNotMatch(settleBody, /cancel\(|cancelAnimationFrame|removeEventListener|pauseHitSync/);
  assert.match(mainSrc, /shell\._clipHold = shellAnim/);
  assert.match(mainSrc, /mode=widen/);
  assert.match(mainSrc, /function holdPlanClip/);
  assert.match(mainSrc, /dataset\.cronSig/);
  assert.match(mainSrc, /print === state\.kanban\.fingerprint/);
  assert.match(css, /\.morph\.is-morphing \.bubble,\s*\n\.morph\.is-collapsing \.bubble \{[^}]*animation:\s*none !important/s);
  assert.match(css, /\.morph\.is-morphing \.bubble,\s*\n\.morph\.is-collapsing \.bubble \{[^}]*opacity:\s*1/s);
  assert.match(mainSrc, /function planSwapBlocked/);
  const paint = mainSrc.slice(mainSrc.indexOf("function paintPlan"), mainSrc.indexOf("function wirePlanWindow"));
  assert.ok(paint.indexOf("planSwapBlocked") >= 0 && paint.indexOf("planSwapBlocked") < paint.indexOf("replaceHtml"));
  const chatFn = mainSrc.slice(mainSrc.indexOf("function renderChat"), mainSrc.indexOf("function planWindow"));
  assert.doesNotMatch(chatFn, /innerHTML/);
  assert.match(chatFn, /syncChatInPlace|mountChat/);
  assert.match(css, /\.plan-window\[data-size-lock="1"\] \{[^}]*overflow:\s*hidden !important/s);
  assert.match(mainSrc, /function visualQuiet/);
  assert.match(mainSrc, /holdQuiet\(/);
  assert.match(mainSrc, /seamWait = "1"/);
  assert.match(mainSrc, /function prefetchOrbUnderCursor/);
  assert.match(mainSrc, /pointerenter/);
  assert.match(mainSrc, /setInterval\(refreshBotChats, 4000\)/);
  assert.match(mainSrc, /inplace: true/);
  assert.doesNotMatch(mainSrc, /Bubble markdown waits until the clip/);
  const parked = mainSrc.slice(mainSrc.indexOf("function stopShellTransition"), mainSrc.indexOf("async function runShellMorph"));
  assert.match(parked, /applyParkedPlan/);
  assert.doesNotMatch(parked, /opacity = "0"/);
  assert.match(mainSrc, /classList\.add\("is-plan-seam"\)/);
  assert.match(mainSrc, /pauseHitSync\(\)/);
  const clipFn = mainSrc.slice(mainSrc.indexOf("function playClip"), mainSrc.indexOf("function planWidthPx"));
  assert.match(clipFn, /sealPlanSide\(shell, shellTo\)/);
  assert.match(mainSrc, /function sealPlanSide/);
  assert.match(clipFn, /transition-delay", "0s"/);
  assert.match(clipFn, /moveOrbToHeader\(shell, token\)/);
  assert.doesNotMatch(mainSrc, /Promise\.all\(\[growPlan\(shell, token\), moveOrbToHeader/);
  assert.match(mainSrc, /primePanelTail/);
  assert.match(css, /\.content \{[^}]*opacity:\s*0/s);
  assert.doesNotMatch(css, /\.content \{[^}]*transition:\s*opacity/s);
  assert.doesNotMatch(css, /\.morph-body \{[^}]*transition:\s*opacity/s);
  const fade = mainSrc.slice(mainSrc.indexOf("function playContentIn"), mainSrc.indexOf("function primePanelTail"));
  assert.match(fade, /opacity:\s*0/);
  assert.match(fade, /opacity:\s*1/);
  assert.match(fade, /fill:\s*"forwards"/);
  assert.match(fade, /CONTENT_IN_MS \/ duration/);
  assert.match(fade, /duration: duration > 0 \? duration/);
  assert.match(fade, /startTime = now/);
  assert.doesNotMatch(fade, /delay|holdContent|style\.opacity/);
  assert.match(mainSrc, /playContentIn\(shell, duration\)/);
  const clipEnd = mainSrc.slice(mainSrc.indexOf("return whenAnimEnds(shellAnim"), mainSrc.indexOf("function planWidthPx"));
  assert.doesNotMatch(clipEnd, /holdContent|style\.opacity/);
  assert.match(css, /\.morph\.is-orb-moving \.morph-orb::before,\s*\n\.morph\.is-orb-docked \.morph-orb::before \{[^}]*transition:\s*none/s);
  assert.match(css, /\.open \.content \{[^}]*opacity:\s*1/s);
  assert.match(css, /\.morph\.is-collapsing \.morph-body,\n\.morph\.is-collapsing \.content,\n\.morph\.is-collapsing \.morph-pill \{[^}]*opacity:\s*1/s);
  assert.match(css, /\.morph\.is-collapsing \.morph-body,\n\.morph\.is-collapsing \.content,\n\.morph\.is-collapsing \.morph-pill \{[^}]*transition:\s*none/s);
  assert.doesNotMatch(css, /is-collapsing:not\(\.is-plan-collapse\) \.content[\s\S]{0,200}opacity 80ms/);
  assert.match(css, /\.panel-header \.icon-btn:active,[\s\S]*?transition:\s*none/);
  assert.match(css, /\.morph\.is-collapsing,\n\.morph\.is-collapsing \.morph-fill,[\s\S]*?transition:\s*none !important/);
  assert.match(mainSrc, /function lockPlanRevealed/);
  const lock = mainSrc.slice(mainSrc.indexOf("function lockPlanRevealed"), mainSrc.indexOf("function clearPlanMotion"));
  assert.match(lock, /style\.width = `\$\{full\}px`/);
  assert.match(lock, /getComputedStyle\(plan\)\.width/);
  assert.doesNotMatch(lock, /cancelPlanAnims|transform = "none"|removeProperty\("clip-path"\)/);
  const hitBlock = mainSrc.slice(mainSrc.indexOf("function hitBlockReason"), mainSrc.indexOf("function orbShellAtPoint"));
  assert.match(hitBlock, /is-plan-seam/);
  assert.match(hitBlock, /hitSilence\.size > 0/);
  assert.match(hitBlock, /collapseBusy\(\)/);
  assert.match(hitBlock, /collapseQuiet\(\)/);
  assert.match(hitBlock, /motionFrozen\(\)/);
  const libRs = readFileSync(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8");
  const interactionRs = readFileSync(new URL("../src-tauri/src/interaction.rs", import.meta.url), "utf8");
  assert.match(libRs, /fn reveal_overlay/);
  assert.match(libRs, /fn wait_presented_frames/);
  assert.match(libRs, /fn modifier_down_now/);
  assert.match(interactionRs, /fn modifier_physically_down/);
  assert.match(interactionRs, /fn wait_presented_frames/);
  assert.match(interactionRs, /connect_after_paint/);
  assert.match(interactionRs, /AFTER_PAINT/);
  assert.match(interactionRs, /DeviceState::checked_new/);
  assert.match(libRs, /fn fit_overlay/);
  assert.match(libRs, /fn map_overlay_for_layout/);
  assert.match(libRs, /set_window_opacity\(\&window, 0\.0\)/);
  assert.match(mainSrc, /invoke\("map_overlay_for_layout"\)/);
  assert.match(libRs, /set_decorations\(false\)/);
  assert.match(libRs, /window\.show\(\)/);
  const revealFn = libRs.slice(libRs.indexOf("fn reveal_overlay"), libRs.indexOf("fn stop_chat"));
  assert.doesNotMatch(revealFn, /place_overlay/);
  assert.match(revealFn, /hold_empty_input_shape/);
  assert.match(revealFn, /reapply_live_input_shape/);
  assert.match(revealFn, /set_window_opacity\(\&window, 1\.0\)/);
  assert.match(interactionRs, /SWP_SHOWWINDOW/);
  assert.match(interactionRs, /SWP_NOMOVE \| SWP_NOSIZE \| SWP_NOZORDER \| SWP_NOACTIVATE \| SWP_FRAMECHANGED/);
  assert.doesNotMatch(interactionRs, /fn hit_window_proc/);
  assert.doesNotMatch(interactionRs, /GWLP_WNDPROC/);
  assert.doesNotMatch(interactionRs, /WM_NCHITTEST/);
  assert.match(interactionRs, /WM_WINDOWPOSCHANGING/);
  assert.match(interactionRs, /style_without_user_resize/);
  assert.doesNotMatch(interactionRs, /fn set_window_transparent/);
  assert.doesNotMatch(libRs, /reassert_window_exstyle/);
  assert.match(interactionRs, /set_ignore_cursor_events/);
  assert.doesNotMatch(revealFn, /set_focus\(\)/);
  assert.match(interactionRs, /fn cover_linux_monitor/);
  assert.match(interactionRs, /set_default_size/);
  assert.match(interactionRs, /move_resize/);
  assert.match(interactionRs, /hold_empty_input_shape/);
  assert.match(mainSrc, /function revealOverlay/);
  assert.match(mainSrc, /invoke\("reveal_overlay"\)/);
  assert.match(mainSrc, /invoke\("fit_overlay"\)/);
  assert.match(mainSrc, /scheduleOverlayReveal\(\)/);
  assert.match(mainSrc, /publishHits\("final-size"\)/);
  assert.match(mainSrc, /publishHits\("after-reveal", true\)/);
  assert.match(mainSrc, /n=0 kept=1/);
  assert.match(mainSrc, /guardPublishedHits/);
  assert.match(mainSrc, /ctrlOrbRect/);
  assert.match(libRs, /cmd=set_hit_rects/);
  assert.match(libRs, /trace_debug\("hit-rects"/);
  assert.match(libRs, /let mapped: Vec<interaction::HitRect>/);
  assert.match(interactionRs, /hit-ctrl/);
  assert.match(mainSrc, /hit-ctrl/);
  assert.match(css, /\.plan-window\.is-seam-grow > \.plan-fit \{[^}]*flex:\s*none/s);
  assert.match(css, /\.morph \.plan-window\.is-seam-grow > \.plan-fit \{[^}]*transform:\s*translateZ\(0\)/s);
  assert.match(css, /\.morph \.plan-window\.is-seam-grow > \.plan-fit \{[^}]*box-shadow:\s*inset 0 0 0 1px #0000f2/s);
  assert.match(css, /\.plan-hit-host > \.plan-window\.is-seam-grow > \.plan-fit \{[^}]*translateZ\(0\)/s);
  const planEdge = mainSrc.slice(mainSrc.indexOf("function pinPlanEdge"), mainSrc.indexOf("function growPlan"));
  assert.match(planEdge, /translateZ\(0\)/);
  assert.match(planEdge, /inset 0 0 0 1px #0000f2/);
  assert.ok(grow.indexOf("pinPlanEdge(fit)") >= 0 && grow.indexOf("pinPlanEdge(fit)") < grow.indexOf("promoteClosedSeam"));
  assert.match(grow, /PLAN_GROW_MS/);
  assert.match(interactionRs, /fn shape_after_flush/);
  assert.match(interactionRs, /fn should_keep_hit_rects/);
  assert.match(interactionRs, /fn orb_or_pill_under_cursor/);
  assert.match(interactionRs, /fn ensure_modifier_target/);
  assert.match(interactionRs, /fn resolve_input_shape/);
  assert.match(interactionRs, /"frozen"/);
  assert.match(interactionRs, /"cursor-missing"/);
  assert.match(interactionRs, /hit-shape/);
  assert.match(interactionRs, /space=css/);
  assert.match(libRs, /ignored=1 reason=frozen/);
  assert.match(interactionRs, /KEY_DOWN/);
  assert.match(interactionRs, /modifier_down/);
  assert.match(interactionRs, /fn spawn_modifier_monitor/);
  assert.match(interactionRs, /fn publish_key_edge/);
  assert.match(interactionRs, /fn arm_opacity_shape_hold/);
  assert.match(interactionRs, /fn note_opacity_written/);
  assert.match(interactionRs, /opacity_shape_deferred/);
  const keyEdge = interactionRs.slice(interactionRs.indexOf("fn publish_key_edge"), interactionRs.indexOf("fn spawn_modifier_monitor"));
  assert.match(keyEdge, /arm_opacity_shape_hold/);
  assert.match(keyEdge, /push_opacity_edge/);
  assert.match(keyEdge, /stage=rust/);
  assert.match(keyEdge, /stage=emit/);
  assert.ok(keyEdge.indexOf("arm_opacity_shape_hold") < keyEdge.indexOf("push_opacity_edge"));
  assert.ok(keyEdge.indexOf("push_opacity_edge") < keyEdge.indexOf("app.emit"));
  assert.match(interactionRs, /let defer_shrink = opacity_shape_deferred/);
  assert.match(interactionRs, /fn shape_adds_hittable/);
  assert.match(interactionRs, /fn shape_combine_action/);
  assert.match(interactionRs, /ShapeCombine::Apply/);
  assert.doesNotMatch(interactionRs, /if defer_shape/);
  assert.doesNotMatch(interactionRs, /painted_shape\.clone\(\)/);
  assert.doesNotMatch(interactionRs, /HardwareAccelerationPolicy/);
  assert.doesNotMatch(libRs, /WEBKIT_DISABLE_COMPOSITING_MODE/);
  assert.doesNotMatch(libRs, /tune_overlay_webview/);
  assert.match(interactionRs, /fn page_modifier/);
  assert.match(interactionRs, /"key_edge": true/);
  assert.match(interactionRs, /spawn_modifier_monitor\(app\.clone\(\)/);
  const monitor = interactionRs.slice(interactionRs.indexOf("fn spawn_modifier_monitor"), interactionRs.indexOf("pub fn spawn_poll"));
  assert.match(monitor, /DeviceState::checked_new/);
  assert.match(monitor, /publish_key_edge/);
  assert.match(monitor, /from_millis\(5\)/);
  assert.doesNotMatch(monitor, /from_millis\(16\)/);
  assert.doesNotMatch(monitor, /sync_os_hit_region|FocusProbe|hitBlockReason/);
  assert.match(interactionRs, /__hermesOpacityEdge/);
  assert.match(interactionRs, /fn release_opacity_shape_next_frame/);
  assert.match(interactionRs, /OPACITY_SHAPE_GEN/);
  const presentLog = interactionRs.slice(interactionRs.indexOf("fn log_opacity_present"), interactionRs.indexOf("pub fn note_opacity_written"));
  assert.match(presentLog, /after-paint/);
  assert.match(presentLog, /release_opacity_shape_next_frame/);
  assert.ok(presentLog.indexOf("source == \"after-paint\"") < presentLog.indexOf("clear_opacity_shape_hold"));
  const pageFlags = interactionRs.slice(interactionRs.indexOf("let (page_held, page_key)"), interactionRs.indexOf("fade_hold = next_hold"));
  assert.match(pageFlags, /page_modifier/);
  assert.match(pageFlags, /page_held == held/);
  assert.match(interactionRs, /ORB_FADE_EMIT: Duration = Duration::from_millis\(168\)/);
  assert.match(interactionRs, /fn proximity_emit_hold/);
  assert.match(mainSrc, /osModifierDown/);
  assert.match(mainSrc, /modifier_down/);
  assert.match(mainSrc, /payload\.key_edge === true/);
  assert.match(mainSrc, /function paintHeldPanels/);
  assert.match(mainSrc, /osModifierDown: state\.osModifierDown/);
  const edge = mainSrc.slice(mainSrc.indexOf("function applyOpacityEdge"), mainSrc.indexOf("function applyFrames"));
  assert.match(edge, /paintHeldPanels/);
  assert.match(edge, /return/);
  assert.match(edge, /opacity-stage/);
  assert.match(edge, /opacity-write/);
  assert.match(edge, /note_opacity_written/);
  assert.match(edge, /__hermesOpacityEdge/);
  assert.ok(edge.indexOf("paintHeldPanels") < edge.indexOf("opacity-write"));
  assert.ok(edge.indexOf("opacity-write") < edge.indexOf("note_opacity_written"));
  assert.doesNotMatch(edge, /renderBots|flushHits|publishHits|refreshBotChats/);
  const keyListen = mainSrc.slice(mainSrc.indexOf("payload.key_edge"), mainSrc.indexOf("applyFrames", mainSrc.indexOf("payload.key_edge")));
  assert.match(keyListen, /applyOpacityEdge/);
  assert.match(keyListen, /return/);
  assert.doesNotMatch(keyListen, /renderBots|flushHits|publishHits|refreshBotChats/);
  const heldPaint = mainSrc.slice(mainSrc.indexOf("function paintLayerOpacity"), mainSrc.indexOf("function applyFrames"));
  assert.match(heldPaint, /data-state="panel"/);
  assert.match(heldPaint, /style\.opacity/);
  assert.match(heldPaint, /planNode\(shell\)/);
  // In-shell plan stays 1 (it takes the shell's opacity); a hosted plan gets the
  // same value as the shell, so it fades with the panel while Ctrl is held (R-CT-05).
  assert.match(heldPaint, /paintLayerOpacity\(plan, shell\.contains\(plan\) \? "1" : next\)/);
  assert.doesNotMatch(heldPaint, /String\(panelRestOpacity\(\)\)\)/);
  // CI reads the drawn plan opacity from the opt-in debug log only.
  assert.match(edge, /if \(debugFile\.enabled\) logPlanLook\(/);
  assert.match(mainSrc, /function logPlanLook[\s\S]*?debugLog\("plan-look", `down=\$\{down\} held=\$\{held\}[^`]*hosted=[^`]*opacity=/);
  assert.match(mainSrc, /function planNode\(shell\)[\s\S]*?\.plan-window/);
  assert.doesNotMatch(heldPaint, /requestAnimationFrame/);
  assert.doesNotMatch(heldPaint, /setProperty\("--hit-opacity"/);
  assert.doesNotMatch(heldPaint, /renderBots|flushHits|publishHits|refreshBotChats|rehearse/);
  assert.match(mainSrc, /setPointerCapture/);
  assert.match(mainSrc, /logPointer\("down"/);
  assert.match(mainSrc, /pressOrbId/);
  assert.match(mainSrc, /latched_orb/);
  assert.match(mainSrc, /press_frozen/);
  assert.match(mainSrc, /POINTER_QUIET_MS/);
  assert.match(interactionRs, /latched_orb/);
  assert.match(interactionRs, /press_frozen/);
  assert.match(libRs, /n=0 kept=1/);
  assert.match(libRs, /retain_modifier_orb/);
  assert.match(interactionRs, /cmd=input-shape n=\{\} platform=linux/);
  assert.match(interactionRs, /cmd=input-shape n=\{\} platform=windows/);
  assert.match(css, /\.morph-pill \{[^}]*height:\s*44px/s);
  assert.match(css, /\.morph-pill \{[^}]*width:\s*320px/s);
  assert.match(css, /\.morph\[data-state="panel"\]:not\(\.is-morphing\) \.morph-orb \{[^}]*scale\(calc\(28 \/ 44\)\)/s);
  assert.match(css, /\.morph\.is-morphing \{[^}]*will-change:\s*clip-path, transform, opacity/s);
  assert.match(css, /\.morph\[data-hit-id\] \{[^}]*will-change:\s*auto/s);
  assert.match(css, /@media \(prefers-reduced-motion:\s*reduce\) \{[\s\S]*\.morph-body,\s*\.morph-pill \{[^}]*opacity 120ms linear/);
  assert.doesNotMatch(css, /panel-from-orb|panel-to-orb|scale\(0\.92\)/);
  assert.doesNotMatch(css, /@keyframes panel-in/);
  assert.match(css, /animation:\s*toast-in var\(--dur-enter\) var\(--ease-out\)/);
  assert.match(css, /url\("\.\/assets\/fonts\/barlow-condensed-500\.woff2"\)/);
  assert.match(css, /url\("\.\/assets\/fonts\/noto-sans-hk-400\.woff2"\)/);
  assert.doesNotMatch(html, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
  assert.match(css, /:lang\(en\)/);
  const upper = css.indexOf("text-transform: uppercase");
  assert.ok(upper > 0);
  assert.match(css.slice(Math.max(0, upper - 400), upper), /:lang\(en\)/);
  assert.equal([...css.matchAll(/text-transform:\s*uppercase/g)].length, 1);
  assert.match(css, /html\.platform-linux \{[^}]*--glass-fog:\s*rgb\(247 248 248 \/ \.92\)/s);
  assert.match(css, /\.center-panel,[\s\S]*?border:\s*1px solid var\(--nous-blue\)/);
  assert.match(css, /\.hud-corner \{[^}]*border:\s*1px solid rgba\(0,\s*0,\s*242,\s*\.4\)/s);
  assert.match(css, /\.hud-corner\.tl \{[^}]*top:\s*-3px/s);
  assert.match(css, /\.hud-corner\.tl \{[^}]*left:\s*-3px/s);
  assert.match(css, /\.hud-corner\.br \{[^}]*bottom:\s*-3px/s);
  assert.match(css, /\.hud-corner\.tr \{[^}]*right:\s*-3px/s);
  assert.match(html, /class="hud-corner tl"/);
  assert.match(html, /class="hud-corner br"/);
});

test("chat is the primary panel and the hover label does not stick", () => {
  const template = html.slice(html.indexOf('id="bot-panel-template"'), html.indexOf("</template>"));
  assert.match(template, /data-role="tab-chat"/);
  assert.match(template, /data-role="tab-bot"/);
  assert.match(template, /data-role="view-chat"/);
  assert.match(template, /data-role="view-bot" hidden/);
  assert.match(template, /data-role="chat"/);
  assert.match(template, /data-role="session"/);
  const chatAt = template.indexOf('data-role="chat"');
  const soulAt = template.indexOf('data-role="soul"');
  const composerAt = template.indexOf('class="composer"');
  assert.ok(chatAt > 0 && chatAt < composerAt);
  assert.ok(soulAt > chatAt);
  assert.match(css, /\.chat-messages \{[^}]*flex:\s*1 1 96px/s);
  assert.match(css, /\.chat-messages \{[^}]*min-height:\s*96px/s);
  assert.match(css, /\.chat-messages \{[^}]*overflow-y:\s*auto/s);
  assert.match(css, /\.chat-messages \{[^}]*overflow-anchor:\s*none/s);
  assert.match(css, /\.composer \{[^}]*flex:\s*none/s);
  assert.match(css, /\.bot-btn \.bot-label \{[^}]*opacity:\s*0/s);
  assert.match(html, /id="orb-hover-label"/);
  assert.match(css, /\.orb-hover-label \{[^}]*pointer-events:\s*none/s);
  const main = readFileSync(new URL("./main.js", import.meta.url), "utf8");
  const mock = main.slice(main.indexOf("function useMock"), main.indexOf("function useHermes"));
  const hermes = main.slice(main.indexOf("function useHermes"), main.indexOf("async function connectHermes"));
  assert.doesNotMatch(mock, /selectBot/);
  assert.doesNotMatch(hermes, /selectBot/);
  assert.match(main, /previewBlocked/);
  assert.match(main, /iconShift/);
  assert.match(main, /followTail/);
  assert.match(main, /CLOSE_PAD_PX = 36/);
  assert.match(main, /close:\$\{id\}/);
  assert.match(main, /BANNER_OK_MS = 4000/);
  assert.match(css, /#conn-banner \{[^}]*top:\s*96px/s);
  assert.match(css, /#conn-banner \{[^}]*pointer-events:\s*none/s);
  assert.match(css, /\.conn-banner\.ok,\s*\.conn-banner\.info \{[^}]*border-radius:\s*999px/s);
  assert.match(css, /\.conn-banner \.banner-action \{[^}]*pointer-events:\s*auto/s);
  assert.match(css, /\.conn-banner \{[^}]*rgba\(248,\s*248,\s*252,\s*\.92\)/s);
  assert.match(css, /\.conn-banner \{[^}]*#14142b/s);
  assert.match(css, /\.conn-banner \{[^}]*12px\/1\.4/s);
  assert.match(css, /\.conn-banner \{[^}]*padding:\s*6px 12px/s);
  assert.match(css, /\.conn-banner \{[^}]*rgb\(0 0 242 \/ \.35\)/s);
  assert.match(css, /\.conn-banner \.banner-action \{[^}]*text-decoration:\s*none/s);
  assert.match(css, /\.conn-banner \.banner-link \{[^}]*#0000f2/s);
  assert.match(css, /\.conn-banner \.banner-link \{[^}]*text-decoration:\s*underline/s);
  assert.match(css, /\.conn-banner \.banner-copy \{[^}]*#14142b/s);
  assert.match(css, /\.conn-banner \.banner-copy \{[^}]*text-decoration:\s*none/s);
  assert.match(main, /banner-link/);
  assert.ok(contrast("#14142b", "#f8f8fc") >= 7);
  assert.ok(contrast("#0000f2", "#f8f8fc") >= 7);
  assert.doesNotMatch(html, /<legend>Kanban server<\/legend>/);
  assert.match(html, /class="hint kanban-server-hint"/);
  assert.match(html, /<span>Kanban server<\/span>/);
  assert.match(css, /\.settings-panel \.kanban-server-hint \{[^}]*12px\/1\.5/s);
  assert.match(css, /\.settings-panel \.kanban-server-hint \{[^}]*#616191/s);
  assert.match(css, /\.settings-panel \.roster-head \{[^}]*margin-top:\s*24px/s);
  assert.match(css, /\.settings-panel \.roster-head h3 \{[^}]*12px\/1 /s);
  assert.match(css, /\.settings-panel \.roster-head h3 \{[^}]*#0000f2/s);
  assert.match(css, /\.settings-panel \.roster-head h3::before \{[^}]*content:\s*none/s);
  assert.match(css, /\.settings-panel \.bot-row input::placeholder,\s*\n\.settings-panel \.field input::placeholder \{[^}]*#616191/s);
  assert.match(css, /\.settings-panel \.experimental legend::before \{[^}]*content:\s*none/s);
  assert.match(css, /\.settings-panel legend \{[^}]*12px\/1 var\(--font-label\)/s);
  assert.match(css, /\.settings-panel legend \{[^}]*#0000f2/s);
  assert.match(css, /\.settings-panel fieldset \{[^}]*margin:\s*24px 0 0/s);
  assert.match(html, /placeholder="可留空"/);
  assert.match(html, /<span>Dashboard session token<\/span>/);
  assert.doesNotMatch(html, /Dashboard session token（可留空）/);
  assert.match(main, /placeholder="詳情（可留空）"/);
  assert.doesNotMatch(main, /placeholder="專用位址（可留空）"/);
  assert.match(css, /\.settings-panel \.bot-row \.key-missing \{[^}]*#e5484d/s);
  assert.match(css, /\.settings-panel \.bot-row \.key-missing \{[^}]*12px\/1\.5/s);
});

test("bot panels own SOUL and the settings orb owns the gateway", () => {
  const template = html.slice(html.indexOf('id="bot-panel-template"'), html.indexOf("</template>"));
  assert.match(template, /SOUL\.md/);
  assert.match(template, /data-role="session"/);
  assert.match(template, /揀一個對話/);
  assert.match(template, /data-role="plan"/);
  assert.match(template, /data-role="plan-body"/);
  assert.match(template, /data-role="plan-preview-mode"/);
  assert.match(template, /data-role="plan-source-mode"/);
  assert.match(template, /data-role="plan-close"/);
  assert.match(template, /關閉計劃視窗/);
  assert.match(template, /預覽/);
  assert.match(template, /原文/);
  const chatView = template.slice(template.indexOf('data-role="view-chat"'), template.indexOf('data-role="view-bot"'));
  assert.doesNotMatch(chatView, /data-role="plan"/);
  assert.match(template, /data-role="soul"/);
  const settings = html.slice(html.indexOf('id="settings"'), html.indexOf('id="kanban-panel"'));
  assert.doesNotMatch(settings, /data-role="plan"/);
  assert.doesNotMatch(template, /Gateway/);
  assert.doesNotMatch(html, /Gateway 位址/);
  assert.match(html, /<span>Kanban server<\/span>/);
  assert.match(html, /id="settings"/);
  assert.doesNotMatch(html, /data-tauri-drag-region/);
  assert.doesNotMatch(html, /游標靠近時淡出/);
  assert.match(html, /id="orb-menu"/);
  assert.match(html, /隱藏呢個 Bot/);
  assert.doesNotMatch(html, /隱藏保留金鑰/);
  assert.match(css, /\.orb-menu-btn \{[^}]*text-transform:\s*none/s);
});

test("orbs, bubbles, toasts, and kanban keep the mapped class names", () => {
  assert.match(css, /\.bot-btn \.bot-hit \{[^}]*inset:\s*-12px/s);
  assert.match(css, /\.bot-btn \.bot-hit \{[^}]*border-radius:\s*50%/s);
  assert.match(css, /\.bot-btn,[\s\S]*?contain:\s*layout style/);
  assert.match(css, /\.center-panel\[hidden\][^}]*display:\s*none/s);
  assert.match(css, /\.bubble\.bot \{[^}]*border-left:\s*2px solid var\(--bot\)/s);
  assert.match(css, /\.bubble\.bot \{[^}]*color:\s*#14142b/s);
  assert.match(css, /\.bubble\.user \{[^}]*background:\s*var\(--bot-10\)/s);
  assert.match(css, /\.bubble\.user \{[^}]*border:\s*1px solid #0000f2/s);
  assert.match(css, /\.bubble\.user \{[^}]*color:\s*#14142b/s);
  const panelCss = css.replace(/\.orb-glyph \{[^}]*\}/s, "");
  assert.doesNotMatch(panelCss, /(?:^|[^\w-])color:\s*var\(--bot\)/);
  assert.match(css, /\.orb-glyph \{[^}]*color:\s*var\(--bot-ink, var\(--bot\)\)/s);
  assert.doesNotMatch(css, /(?:^|[^\w-])background:\s*var\(--bot\)/);
  assert.doesNotMatch(css, /(?:^|[^\w-])background-color:\s*var\(--bot\)/);
  assert.match(css, /\.bubble\.bot pre \{[^}]*background:\s*#000/s);
  assert.match(css, /\.bubble\.bot pre \{[^}]*color:\s*#fff/s);
  assert.match(css, /\.bubble\.bot pre \{[^}]*font:\s*400 11px\/1\.45 var\(--font-mono\)/s);
  assert.match(css, /\.bubble\.bot pre \{[^}]*border-radius:\s*2px/s);
  assert.match(css, /\.bubble\.bot pre \{[^}]*border:\s*1px solid var\(--bot-20\)/s);
  assert.match(css, /\.cmd-chip[^}]*font:\s*400 var\(--fs-meta\)/s);
  assert.match(css, /\.send-btn \{[^}]*background:\s*#0000f2/s);
  assert.match(css, /\.send-btn \{[^}]*color:\s*#fff/s);
  assert.match(css, /\.icon-btn,[\s\S]*?color:\s*#0000f2/);
  assert.match(css, /\.toast \{[^}]*max-width:\s*280px/s);
  assert.match(css, /\.toast \{[^}]*border-radius:\s*var\(--r-sm\)/s);
  assert.match(css, /\.kanban-panel \{[^}]*width:\s*min\(960px, 80vw\)/s);
  assert.match(css, /\.kanban-panel \{[^}]*--grid-line:\s*var\(--bot-5\)/s);
  assert.match(css, /\.kanban-col-head \{[^}]*color:\s*var\(--nous-blue\)/s);
  assert.match(css, /\.orb-core \{[^}]*#fff 0 36%/s);
  assert.doesNotMatch(css, /\.orb-core \{[^}]*var\(--bot-20\) 55%/s);
  assert.match(css, /\.bot-btn\[data-hit-id\] \{[^}]*opacity:\s*var\(--hit-opacity,\s*1\)/s);
  assert.match(css, /\.morph\[data-state="orb"\]\[data-hit-id\] \{[^}]*transition:\s*none !important/s);
  assert.doesNotMatch(css, /\.morph\[data-state="orb"\]\[data-hit-id\] \{[^}]*opacity:\s*1/s);
  assert.doesNotMatch(css, /\.morph\[data-state="orb"\]\[data-hit-id\] \{[^}]*transition:\s*opacity/s);
  assert.match(css, /\.morph\[data-state="orb"\]\[data-hit-id\] \{[^}]*will-change:\s*opacity/s);
  assert.match(css, /\.morph\[data-state="orb"\] \{\s*transition:\s*none !important/s);
  assert.match(html, /光球（包括設定、看板同排程）預設實色/);
  assert.match(css, /\.bot-btn::before,[\s\S]*?rgb\(var\(--bot-rgb\) \/ \.55\)/);
  assert.match(css, /\.plan-window \{[^}]*border:\s*1px solid var\(--nous-blue\)/s);
  assert.match(css, /\.plan-window \{[^}]*border-radius:\s*var\(--r-panel\)/s);
  assert.match(css, /\.plan-window \{[^}]*rgba\(248,\s*248,\s*252,\s*\.92\)/s);
  assert.match(css, /\.morph\[data-state="panel"\]:not\(\.is-morphing\):not\(\.is-collapsing\) \{[^}]*overflow:\s*visible/s);
  assert.match(css, /\.morph\.is-collapsing \.center-panel,\s*\n\.morph\.is-collapsing \.content,\s*\n\.morph\.is-collapsing \.morph-body \{[^}]*overflow:\s*hidden/s);
  assert.match(css, /\[data-plan-open="1"\]:not\(\.is-collapsing\) \.plan-window:not\(\[hidden\]\):not\(\.is-plan-parked\) \*,[\s\S]*?pointer-events:\s*auto !important/);
  assert.match(css, /\.plan-hit-host > \.plan-window:not\(\[hidden\]\):not\(\.is-plan-parked\) \* \{[^}]*pointer-events:\s*auto !important/s);
  assert.doesNotMatch(css, /clip-path:\s*none !important/);
  assert.match(css, /\.morph \.plan-window \{[^}]*left:\s*100%/s);
  assert.match(css, /\.morph \.plan-window \{[^}]*margin-left:\s*0/s);
  assert.match(css, /\.morph \.plan-window \{[^}]*border-left:\s*none/s);
  assert.match(css, /\.morph \.plan-window \{[^}]*box-shadow:\s*none/s);
  assert.match(css, /\.plan-window::before \{[^}]*display:\s*none/s);
  assert.match(css, /\.morph\[data-plan-side="left"\] \.plan-window \{[^}]*right:\s*100%/s);
  assert.match(css, /\.morph\[data-plan-side="left"\] \.plan-window \{[^}]*border-right:\s*none/s);
  assert.match(css, /\.morph\[data-plan-open="1"\]:not\(\[data-plan-side="left"\]\) > \.center-panel > \.hud-corner\.tr/);
  assert.match(css, /\.morph\[data-plan-open="1"\]\[data-plan-side="left"\] > \.plan-window > \.hud-corner\.br/);
  assert.match(css, /\.orb--cron \{[^}]*--bot-rgb:\s*97 97 145/s);
  assert.doesNotMatch(css, /\.bot-btn\.orb--cron::before,[\s\S]*?opacity:\s*0 !important/);
  assert.doesNotMatch(css, /\.morph\.is-morphing \.bot-btn\.orb--cron::before/);
  assert.doesNotMatch(css, /\.bot-btn\.orb--cron::before \{[^}]*clip-path/s);
  assert.doesNotMatch(css, /max\(var\(--hit-opacity,\s*0\.55\)/);
  assert.match(css, /\.cron-panel \{[^}]*width:\s*min\(320px, 86vw\)/s);
  assert.doesNotMatch(css, /transparent calc\(100% - 3px\)/);
  assert.match(css, /radial-gradient\(circle closest-side,\s*transparent calc\(100% - 2px\)/);
  assert.match(css, /\.morph\[data-bot-id="cron"\]\[data-state="orb"\] \{[^}]*overflow:\s*visible/s);
  assert.match(css, /\.cron-name \{[^}]*color:\s*#10102a/s);
  assert.match(css, /\.cron-panel > \.hud-corner \{[^}]*z-index:\s*8/s);
  assert.match(css, /\.cron-dot \{[^}]*width:\s*6px/s);
  assert.match(css, /\.cron-dot\.is-on \{[^}]*background:\s*#0000f2/s);
  assert.match(css, /\.cron-dot\.is-off \{[^}]*border:\s*1px solid #616191/s);
  assert.match(css, /\.cron-arc \{[^}]*width:\s*12px/s);
  assert.doesNotMatch(css, /repeating-conic-gradient/);
  assert.doesNotMatch(css, /\.orb--cron \.orb-glyph/);
  assert.match(css, /0 0 10px 2px rgba\(0,\s*0,\s*242,\s*\.25\)/);
  assert.match(css, /\.bot-btn\.orb--cron\.is-failed::after \{[^}]*#e5484d/s);
  assert.doesNotMatch(css, /\.is-failed \.orb-core/);
  assert.doesNotMatch(css, /\.bot-btn\.orb--cron \.orb-core \{[^}]*rgb\(var\(--bot-rgb\) \/ \.55\)/s);
  assert.match(css, /\.bot-btn\.orb--cron\.is-idle::after \{[^}]*opacity:\s*0/s);
  assert.doesNotMatch(css, /\.is-cron-fail\[data-hit-id\]/);
  assert.match(css, /\.cron-readout \{[^}]*background:\s*rgba\(248,\s*248,\s*252,\s*\.82\)/s);
  assert.match(css, /\.orb--cron \.bot-label \{[^}]*background:\s*rgba\(248,\s*248,\s*252,\s*\.82\)/s);
  assert.match(html, /id="cron-panel"[\s\S]{0,500}class="hud-corner br"/);
  assert.match(css, /\.cron-group-title \{[^}]*color:\s*var\(--nous-blue\)/s);
  assert.match(css, /\.cron-group-title \{[^}]*text-transform:\s*none/s);
  assert.match(html, /id="cron-panel"/);
  assert.match(html, /只供查看。開關留喺 Hermes。/);
  const main = readFileSync(new URL("./main.js", import.meta.url), "utf8");
  assert.match(main, /id: "content-collapse"/);
  assert.match(main, /tag: "session-switch"/);
  assert.match(main, /classes\.push\("is-idle"\)/);
  assert.match(main, /kanbanChangeLine/);
  assert.match(main, /showToast\("kanban"/);
  assert.match(main, /list_cron_jobs/);
  assert.match(main, /__applyKanbanBoard/);
  assert.match(main, /睇計劃/);
  assert.match(main, /notePlans\(thread\)/);
  assert.match(main, /dropParkedAnchor/);
  assert.match(main, /includePlan/);
  assert.match(main, /composerKeyAction/);
  assert.match(main, /ownComposerKey/);
  assert.match(main, /composer-own/);
  assert.match(main, /action === "send"/);
  assert.match(main, /event\.target !== composerField/);
  assert.match(main, /CRON_ORB_BLEED/);
  assert.match(main, /is-cron-live/);
  assert.match(main, /is-cron-fail/);
  assert.match(main, /hostOpenPlan\(shell\)/);
  assert.match(main, /restoreHostedPlan\(shell\)/);
  assert.doesNotMatch(main, /seatOpenPlan|unseatOpenPlan|planSeat/);
  const idleOpacity = main.slice(main.indexOf("function idleOrbOpacity"), main.indexOf("function planWidthPx"));
  assert.doesNotMatch(idleOpacity, /0\.55/);
  // Solid by default: restOpacity(0) is 1 (proximity.test.js, R-OB-07).
  assert.match(idleOpacity, /return orbRestOpacity\(\);/);
  assert.match(main, /上次 /);
  assert.doesNotMatch(main.slice(main.indexOf("function closeKanban"), main.indexOf("function startKanbanPoll")), /stopKanbanPoll/);
  const hermes = readFileSync(new URL("../src-tauri/src/hermes.rs", import.meta.url), "utf8");
  assert.match(hermes, /\/api\/jobs\?include_disabled=true/);
  assert.match(hermes, /\/api\/crons/);
  assert.match(css, /\.plan-title \{[^}]*color:\s*#0000f2/s);
  assert.match(css, /\.plan-title \{[^}]*text-transform:\s*none/s);
  assert.match(css, /\.plan-body \{[^}]*color:\s*#14142b/s);
  assert.match(css, /\.plan-body pre \{[^}]*background:\s*#000/s);
  assert.match(css, /\.plan-body pre \{[^}]*color:\s*#fff/s);
  assert.match(css, /\.plan-body pre \{[^}]*font:\s*400 11px\/1\.45 var\(--font-mono\)/s);
  assert.match(css, /\.plan-body pre \{[^}]*border-radius:\s*2px/s);
  assert.match(main, /STACK_GAP \+ 2 \* FRAME_BLEED/);
  assert.match(css, /\.bot-btn \.bot-label \{[^}]*color:\s*#0000f2/s);
  assert.match(css, /\.bot-btn \.bot-label \{[^}]*text-shadow:[^;]*#fff/s);
  assert.match(css, /\.bot-btn \.bot-label \{[^}]*rgb\(247 248 248 \/ \.92\)/s);
  assert.match(css, /\.orb--kanban \.orb-core \{[^}]*rotate\(45deg\)/s);
  assert.doesNotMatch(css, /\.orb--kanban \.orb-core \{[^}]*scale\(/s);
  assert.match(css, /\.orb--kanban \.orb-core \{[^}]*border:\s*1px solid #616191/s);
  assert.match(css, /\.orb--kanban \.orb-glyph \{[^}]*color:\s*#616191/s);
  assert.match(css, /\.orb--kanban \.orb-glyph \{[^}]*text-shadow:\s*none/s);
  assert.match(css, /\.orb--kanban \.orb-core \{[^}]*background:\s*#fff/s);
  assert.doesNotMatch(css, /#0e0e24/);
  assert.doesNotMatch(css, /0 0 0 5px rgb\(0 0 0/);
  assert.match(css, /\.bot-btn\.is-waiting \.spinner \{[^}]*animation:\s*none/s);
  assert.match(css, /\.kanban-col-head:lang\(en\)/);
  assert.match(css, /\.bot-btn \.spinner \{[^}]*border:\s*1px solid transparent/s);
  assert.match(css, /\.bot-btn \.spinner \{[^}]*border-top-color:\s*var\(--bot-60\)/s);
  assert.doesNotMatch(css, /\.bot-btn \.spinner \{[^}]*border:\s*[2-9]px/s);
  assert.match(css, /\.bot-btn \.spinner \{[^}]*inset:\s*1px/s);
  assert.match(css, /\.is-thinking \.spinner \{[^}]*animation:\s*spin 900ms linear infinite/s);
  assert.match(main, /cronOrbActive/);
  assert.match(main, /cronGroupNote/);
  const cron = readFileSync(new URL("./cron.js", import.meta.url), "utf8");
  assert.match(cron, /CRON_NONE = "未有排程"/);
  assert.match(css, /\.chat-messages\.streaming \.bubble\.bot\[data-live\]::after \{[^}]*infinite/s);
  assert.match(css, /@media \(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /\.is-thinking \.bot-status \.spinner::before \{[^}]*content:\s*"···"/s);
});

test("idle document.getAnimations has no infinite iterations", () => {
  const selectors = infiniteSelectors(css);
  assert.ok(selectors.length >= 2, selectors.join(" | "));
  for (const selector of selectors) {
    for (const part of selector.split(",")) {
      assert.match(part, /\.is-thinking|\.is-running|\.streaming/, part);
    }
  }
  const dom = new JSDOM(`<!doctype html><style>${css}</style><body>
    <button class="bot-btn"><span class="spinner"></span><span class="orb-core"></span></button>
    <div class="chat-messages"><div class="bubble bot" data-live="1"></div></div>
  </body>`);
  const { document } = dom.window;
  document.getAnimations = () =>
    selectors
      .flatMap((selector) => selector.split(",").map((part) => part.trim().replace(/::[a-z-]+/g, "")))
      .filter((selector) => {
        try {
          return selector && document.querySelector(selector);
        } catch {
          return null;
        }
      })
      .map(() => ({ effect: { getTiming: () => ({ iterations: Infinity }) } }));
  const idle = document.getAnimations().filter((item) => item.effect.getTiming().iterations === Infinity);
  assert.equal(idle.length, 0);
  document.querySelector(".bot-btn").classList.add("is-thinking");
  document.querySelector(".chat-messages").classList.add("streaming");
  const live = document.getAnimations().filter((item) => item.effect.getTiming().iterations === Infinity);
  assert.ok(live.length >= 2);
});

test("plan reveal computed clip-path reaches fully open", () => {
  assert.match(css, /\.morph\[data-state="panel"\] \{[^}]*transition-property:\s*opacity !important/s);
  assert.match(css, /\.morph\[data-state="panel"\] \{[^}]*transition-duration:\s*0s !important/s);
  assert.doesNotMatch(css, /\.morph\[data-state="panel"\] \{[^}]*transition-property:\s*clip-path/s);
  const closed = "inset(-4px -4px -4px -4px round 3px)";
  const open = "inset(-4px -428px -4px -4px round 3px)";
  const dom = new JSDOM(`<!doctype html><style>${css}</style><div class="morph" data-state="panel"></div>`);
  const { document, getComputedStyle } = dom.window;
  const shell = document.querySelector(".morph");
  shell.style.clipPath = closed;
  shell.animate = (frames) => {
    const last = frames[frames.length - 1];
    if (last?.clipPath) shell.style.clipPath = last.clipPath;
    return { id: "seam-clip", playState: "finished", finished: Promise.resolve(true) };
  };
  shell.style.setProperty("transition", "none", "important");
  const anim = shell.animate([
    { clipPath: closed },
    { clipPath: open },
  ], { duration: 280, easing: "cubic-bezier(.3,.6,.2,1)", fill: "both", id: "seam-clip" });
  shell.style.clipPath = open;
  const computed = getComputedStyle(shell).clipPath;
  assert.equal(computed, open);
  assert.equal(seamClipStillClosed(computed, open), false);
  assert.equal(seamClipStillClosed(closed, open), true);
  assert.equal(anim.id, "seam-clip");
  assert.notEqual(getComputedStyle(shell).transitionProperty, "clip-path");
  const bare = document.createElement("div");
  bare.className = "morph";
  bare.dataset.state = "panel";
  document.body.append(bare);
  bare.style.transition = "none";
  bare.style.clipPath = open;
  assert.notEqual(getComputedStyle(bare).transitionProperty, "clip-path");
  assert.equal(getComputedStyle(bare).clipPath, open);
  assert.equal(seamClipStillClosed(getComputedStyle(bare).clipPath, open), false);
});

function orbFadeSampleTimes(duration = 120, dt = 1000 / 30) {
  const times = [];
  for (let t = 0; t <= duration + dt + 1e-9; t += dt) times.push(t);
  if (!times.some((t) => Math.abs(t - duration) < 1e-6)) times.push(duration);
  times.sort((a, b) => a - b);
  if (times[times.length - 1] <= duration + 1e-6) times.push(duration + dt);
  return times;
}

function sampleComputedOrbFade(shell, getComputedStyle, target, painted, duration = 120) {
  let clock = null;
  const frames = [];
  const times = orbFadeSampleTimes(duration);
  for (const t of times) {
    const stepped = applyOrbFadeFrame(shell, clock, t, target, duration, painted);
    clock = stepped.clock;
    painted = Number.parseFloat(getComputedStyle(shell).opacity);
    frames.push(painted);
  }
  const before = shell.style.opacity;
  const extra = applyOrbFadeFrame(shell, clock, times[times.length - 1] + 16, target, duration, painted);
  frames.push(Number.parseFloat(getComputedStyle(shell).opacity));
  return { frames, extra, styleChanged: shell.style.opacity !== before };
}

test("a near orb's computed opacity drops below 0.3", () => {
  const dom = new JSDOM(`<!doctype html><style>${css}</style><body>
    <div class="morph" data-state="orb" data-hit-id="bot:default" style="--hit-opacity:1"></div>
  </body>`);
  const { document, getComputedStyle } = dom.window;
  const shell = document.querySelector(".morph");
  const faded = sampleComputedOrbFade(shell, getComputedStyle, 0.18, 1);
  assert.ok(faded.frames[0] > 0.9, `first frame ${faded.frames[0]}`);
  assert.equal(shell.style.getPropertyValue("--hit-opacity"), "");
  const shown = faded.frames[faded.frames.length - 1];
  assert.ok(shown < 0.3, `near opacity ${shown}`);
  assert.equal(faded.extra.wrote, false);
  assert.equal(faded.styleChanged, false);
});

test("computed orb opacity stays monotonic through the last frame", () => {
  const dom = new JSDOM(`<!doctype html><style>${css}</style><body>
    <div class="morph" data-state="orb" data-hit-id="bot:default"></div>
  </body>`);
  const { document, getComputedStyle } = dom.window;
  const shell = document.querySelector(".morph");
  const fadeOut = sampleComputedOrbFade(shell, getComputedStyle, 0.18, 1);
  assert.equal(opacityFramesMonotonic(fadeOut.frames), true, JSON.stringify(fadeOut.frames));
  assert.equal(opacityFramesToward(fadeOut.frames, 0.18), true, JSON.stringify(fadeOut.frames));
  assert.ok(fadeOut.frames[0] > 0.9);
  assert.ok(Math.abs(fadeOut.frames[fadeOut.frames.length - 1] - 0.18) < 0.001, JSON.stringify(fadeOut.frames));
  const arrived = fadeOut.frames.findIndex((value) => Math.abs(value - 0.18) < 0.001);
  assert.ok(arrived > 0);
  for (let i = arrived; i < fadeOut.frames.length; i += 1) {
    assert.ok(Math.abs(fadeOut.frames[i] - 0.18) < 0.001, JSON.stringify(fadeOut.frames));
  }
  assert.equal(fadeOut.extra.wrote, false);
  assert.equal(fadeOut.styleChanged, false);

  const fadeIn = sampleComputedOrbFade(shell, getComputedStyle, 1, fadeOut.frames[fadeOut.frames.length - 1]);
  assert.equal(opacityFramesMonotonic(fadeIn.frames), true, JSON.stringify(fadeIn.frames));
  assert.equal(opacityFramesToward(fadeIn.frames, 1), true, JSON.stringify(fadeIn.frames));
  assert.ok(fadeIn.frames[0] < 0.3, JSON.stringify(fadeIn.frames));
  assert.ok(Math.abs(fadeIn.frames[fadeIn.frames.length - 1] - 1) < 0.001, JSON.stringify(fadeIn.frames));
  const solid = fadeIn.frames.findIndex((value) => Math.abs(value - 1) < 0.001);
  assert.ok(solid > 0);
  for (let i = solid; i < fadeIn.frames.length; i += 1) {
    assert.ok(Math.abs(fadeIn.frames[i] - 1) < 0.001, JSON.stringify(fadeIn.frames));
  }
  assert.equal(fadeIn.extra.wrote, false);
  assert.equal(fadeIn.styleChanged, false);
});

test("idle cron orb matches another idle orb", () => {
  const dom = new JSDOM(`<!doctype html><style>${css}</style><body>
    <div class="morph" data-bot-id="cron" data-state="orb" data-hit-id="bot:cron" style="opacity:0.18; --hit-opacity:0.77">
      <button class="bot-btn morph-orb orb--cron is-idle">
        <span class="orb-core"></span>
        <span class="orb-glyph">時</span>
      </button>
    </div>
    <div class="morph" data-bot-id="planner" data-state="orb" data-hit-id="bot:planner" style="opacity:0.18; --hit-opacity:0.77; --bot:#616191; --bot-rgb:97 97 145">
      <button class="bot-btn morph-orb is-idle" style="--bot:#616191; --bot-rgb:97 97 145">
        <span class="orb-core"></span>
        <span class="orb-glyph">策</span>
      </button>
    </div>
  </body>`);
  const { document, getComputedStyle } = dom.window;
  const cron = document.querySelector("[data-bot-id='cron']");
  const other = document.querySelector("[data-bot-id='planner']");
  const cronBtn = cron.querySelector(".bot-btn");
  const otherBtn = other.querySelector(".bot-btn");
  const same = (a, b, prop) => assert.equal(getComputedStyle(a).getPropertyValue(prop), getComputedStyle(b).getPropertyValue(prop), prop);
  same(cron, other, "opacity");
  assert.notEqual(getComputedStyle(cron).opacity, "0.55");
  same(cronBtn.querySelector(".orb-core"), otherBtn.querySelector(".orb-core"), "background-image");
  same(cronBtn.querySelector(".orb-core"), otherBtn.querySelector(".orb-core"), "box-shadow");
  same(cronBtn.querySelector(".orb-glyph"), otherBtn.querySelector(".orb-glyph"), "color");
  assert.equal(getComputedStyle(cron).opacity, "0.18");
  assert.equal(cron.style.getPropertyValue("--hit-opacity"), "0.77");
  assert.notEqual(getComputedStyle(cron).opacity, cron.style.getPropertyValue("--hit-opacity"));
  // jsdom does not resolve ::before. Compare the declarations that apply to
  // each button; idle cron may add a disc clip and nothing else.
  const wash = (el, prop) => {
    let value = "";
    for (const sheet of document.styleSheets) {
      for (const rule of sheet.cssRules) {
        const text = rule.selectorText || "";
        if (!text.includes("::before") || !rule.style) continue;
        const hit = text.split(",").some((part) => {
          if (!part.includes("::before")) return false;
          const selector = part.replace(/::before/g, "").trim();
          if (!selector) return false;
          try { return el.matches(selector); } catch { return false; }
        });
        if (!hit) continue;
        const next = rule.style.getPropertyValue(prop);
        if (next) value = next;
      }
    }
    return value;
  };
  assert.equal(wash(cronBtn, "opacity"), wash(otherBtn, "opacity"));
  assert.equal(wash(cronBtn, "background"), wash(otherBtn, "background"));
  assert.match(wash(cronBtn, "background"), /rgb\(var\(--bot-rgb\) \/ \.55\)/);
  assert.equal(wash(cronBtn, "opacity"), "0.85");
  assert.equal(wash(otherBtn, "clip-path"), "");
  assert.equal(wash(cronBtn, "clip-path"), "");
  cron.classList.add("is-cron-live");
  assert.equal(getComputedStyle(cron).opacity, "1");
  assert.notEqual(getComputedStyle(other).opacity, "1");
});

test("failed cron ring and done ripple are outside the idle opacity", () => {
  assert.match(css, /\.cron-status\.is-failed::after \{[^}]*opacity:\s*1/s);
  assert.match(css, /\.cron-status\.is-failed::after \{[^}]*#e5484d/s);
  assert.match(css, /\.cron-status\.is-done::after \{[^}]*animation:\s*cron-ring 400ms/s);
  assert.match(css, /\.bot-btn\.orb--cron\.is-failed::after,\s*\n\.bot-btn\.orb--cron\.is-done::after \{[^}]*content:\s*none/s);
  assert.doesNotMatch(css, /\.is-cron-fail\[data-hit-id\]/);
  const dom = new JSDOM(`<!doctype html><style>${css}</style><body>
    <div class="bot-rail">
      <div class="morph" data-bot-id="cron" data-state="orb" data-hit-id="bot:cron" style="opacity:0.18; --hit-opacity:0.77">
        <button class="bot-btn morph-orb orb--cron is-failed">
          <span class="orb-core"></span>
          <span class="orb-glyph">時</span>
        </button>
      </div>
      <span class="cron-status is-failed" style="--p:1"></span>
      <div class="morph" data-bot-id="planner" data-state="orb" data-hit-id="bot:planner" style="opacity:0.18; --hit-opacity:0.77">
        <button class="bot-btn morph-orb is-idle">
          <span class="orb-core"></span>
        </button>
      </div>
    </div>
  </body>`);
  const { document, getComputedStyle } = dom.window;
  const cron = document.querySelector("[data-bot-id='cron']");
  const other = document.querySelector("[data-bot-id='planner']");
  const ring = document.querySelector(".cron-status");
  assert.equal(getComputedStyle(cron).opacity, getComputedStyle(other).opacity);
  assert.equal(getComputedStyle(cron).opacity, "0.18");
  assert.notEqual(getComputedStyle(cron).opacity, "0.77");
  assert.equal(ring.parentElement, cron.parentElement);
  assert.equal(ring.closest("[data-hit-id]"), null);
  assert.equal(
    getComputedStyle(cron.querySelector(".orb-core")).backgroundImage,
    getComputedStyle(other.querySelector(".orb-core")).backgroundImage,
  );
  cron.classList.add("is-cron-done");
  ring.classList.remove("is-failed");
  ring.classList.add("is-done");
  assert.equal(getComputedStyle(cron).opacity, "0.18");
  assert.notEqual(getComputedStyle(cron.querySelector(".orb-core")).opacity, "0");
});

test("muted text is #14142b and an idle orb has no rim wash", () => {
  assert.match(css, /--text-muted:\s*#14142b/);
  assert.doesNotMatch(css, /--text-muted:\s*#616191/);
  assert.match(css, /\.plan-toggle \{[^}]*color:\s*#14142b/s);
  assert.doesNotMatch(css, /\.morph\[data-state="orb"\] \.morph-fill::after/);
  assert.match(css, /\.orb-glyph \{[^}]*color:\s*var\(--bot-ink, var\(--bot\)\)/s);
  const main = readFileSync(new URL("./main.js", import.meta.url), "utf8");
  assert.match(main, /dataset\.intent === "close"/);
  assert.match(main, /closeYieldsToOpen/);
  assert.match(main, /chromeToggleAction/);
  assert.match(main, /function seatKanbanClose/);
  const drag = main.slice(main.indexOf("function bindPanelDrag"), main.indexOf("function removeBotPanels"));
  assert.match(drag, /panelDragHost\(panel\)/);
  assert.doesNotMatch(drag, /\|\| panel/);
  assert.match(drag, /Math\.abs\(dx\) < 1 && Math\.abs\(dy\) < 1/);
  assert.match(drag, /dataset\.dragged = "1"/);
  assert.match(main, /dataset\?\.dragged === "1"/);
  assert.match(main, /clampDroppedBox/);
  const paint = main.slice(main.indexOf("function paintClip"), main.indexOf("function planNode"));
  assert.doesNotMatch(paint, /removeProperty\("clip-path"\)/);
  assert.match(main, /state\.modifierHeld === true/);
  assert.match(main, /function noteChordKey/);
});

test("open then close restores the same idle orb halo", () => {
  const main = readFileSync(new URL("./main.js", import.meta.url), "utf8");
  const commit = main.slice(main.indexOf("function commitClosedShell"), main.indexOf("function restingTransform"));
  const restoreAt = commit.indexOf("restoreIdleOrbClip(shell, idle)");
  assert.ok(restoreAt > commit.indexOf('"is-morphing"'));
  assert.ok(restoreAt > commit.indexOf("writeClip(shell, idle)"));
  assert.match(main, /function finishClose[\s\S]*runShellMorph\(shell, "orb"\)/);
  assert.match(main, /function closeSettings[\s\S]*runShellMorph\(shell, "orb"\)/);
  assert.match(main, /function closeKanban[\s\S]*runShellMorph\(shell, "orb"\)/);
  assert.match(main, /function closeCron[\s\S]*runShellMorph\(shell, "orb"\)/);
  assert.match(main, /closeOpenPanel\(action\.id\)/);
  const dom = new JSDOM(`<!doctype html><style>${css}</style><body>
    <div class="morph" data-kind="bot" data-bot-id="writer" data-state="orb" data-visual="orb" data-hit-id="bot:writer" style="width:360px;height:520px">
      <div class="morph-stroke"></div>
      <div class="morph-fill"></div>
      <button class="bot-btn morph-orb" style="--bot:#f2f200;--bot-rgb:242 242 0">
        <span class="orb-core"></span>
        <span class="orb-glyph">寫</span>
      </button>
    </div>
  </body>`);
  const { document, getComputedStyle } = dom.window;
  const shell = document.querySelector(".morph");
  const fill = shell.querySelector(".morph-fill");
  const btn = shell.querySelector(".morph-orb");
  shell.dataset.ax = String(ORB / 2);
  shell.dataset.ay = String(ORB / 2);
  const geom = {
    boxW: 360,
    boxH: 520,
    ax: ORB / 2,
    ay: ORB / 2,
  };
  const disc = insetsFor("orb", geom);
  const halo = clipPath(orbHaloInsets(disc));
  const tight = clipPath(disc);
  const declared = (el, prop) => {
    let value = "";
    for (const sheet of document.styleSheets) {
      for (const rule of sheet.cssRules) {
        const text = rule.selectorText || "";
        if (!text.includes("::before") || !rule.style) continue;
        const hit = text.split(",").some((part) => {
          if (!part.includes("::before")) return false;
          const selector = part.replace(/::before/g, "").trim();
          if (!selector) return false;
          try { return el.matches(selector); } catch { return false; }
        });
        if (!hit) continue;
        const next = rule.style.getPropertyValue(prop);
        if (next) value = next;
      }
    }
    return value;
  };
  const usedClip = (el) => {
    const anims = typeof el.getAnimations === "function" ? el.getAnimations() : [];
    for (const anim of anims) {
      if (anim.id === "orb-idle" || anim.playState === "idle") continue;
      const frames = anim.effect?.getKeyframes?.() || [];
      const last = [...frames].reverse().find((frame) => frame.clipPath);
      if (last?.clipPath) return last.clipPath;
    }
    return el.style.clipPath;
  };
  const snap = () => ({
    state: shell.dataset.state,
    visual: shell.dataset.visual,
    morphing: shell.classList.contains("is-morphing"),
    collapsing: shell.classList.contains("is-collapsing"),
    docked: shell.classList.contains("is-orb-docked"),
    open: shell.classList.contains("open"),
    usedClip: usedClip(shell),
    fillClip: fill.style.clipPath,
    shellOverflow: getComputedStyle(shell).overflow,
    shellBg: getComputedStyle(shell).backgroundColor,
    fillBg: getComputedStyle(fill).backgroundColor,
    btnOverflow: getComputedStyle(btn).overflow,
    btnTransform: getComputedStyle(btn).transform,
    btnW: getComputedStyle(btn).width,
    btnH: getComputedStyle(btn).height,
    inlineOverflow: shell.style.overflow,
    inlineBg: shell.style.backgroundColor,
    willChange: shell.style.willChange,
    clipRadius: shell.dataset.clipRadius,
    haloOpacity: declared(btn, "opacity"),
    haloInset: declared(btn, "inset"),
    haloBg: declared(btn, "background"),
    haloHit: declared(btn, "pointer-events"),
    haloTransition: declared(btn, "transition"),
  });
  shell.dataset.clipTop = String(disc.top);
  shell.dataset.clipRight = String(disc.right);
  shell.dataset.clipBottom = String(disc.bottom);
  shell.dataset.clipLeft = String(disc.left);
  shell.dataset.clipRadius = String(disc.radius);
  shell.getAnimations = () => [];
  fill.getAnimations = () => [];
  restoreIdleOrbClip(shell, disc);
  const idle = snap();
  assert.equal(idle.usedClip, halo);
  assert.equal(idle.shellOverflow, "visible");
  assert.equal(idle.btnOverflow, "visible");
  assert.equal(getComputedStyle(document.documentElement).getPropertyValue("--bot-size").trim(), "44px");
  assert.equal(idle.btnW, "var(--bot-size)");
  assert.equal(idle.btnH, "var(--bot-size)");
  assert.equal(idle.clipRadius, "22");
  assert.equal(idle.haloOpacity, "0.85");
  assert.equal(idle.haloInset, "calc(-1 * var(--orb-glow-radius))");
  assert.equal(idle.haloHit, "none");
  assert.match(idle.haloBg, /radial-gradient/);
  assert.equal(idle.shellBg, "rgba(0, 0, 0, 0)");
  assert.equal(idle.fillBg, "rgba(0, 0, 0, 0)");
  const hit = orbDiscHit({ x: 0, y: 0, w: 112, h: 112 }, { x: 12, y: 20, w: 44, h: 44 });
  assert.deepEqual(hit, { x: 12, y: 20, w: 44, h: 44 });
  for (const gesture of ["close", "escape", "other-orb"]) {
    const anim = {
      id: "panel-collapse",
      playState: "finished",
      effect: { getKeyframes: () => [{ clipPath: tight }, { clipPath: tight }] },
      cancel() { this.playState = "idle"; },
    };
    const dim = {
      id: "orb-idle",
      playState: "finished",
      effect: { getKeyframes: () => [{ opacity: 1 }, { opacity: 1 }] },
      cancel() { this.playState = "idle"; },
    };
    shell.dataset.state = "panel";
    shell.dataset.visual = "panel";
    shell.classList.add("is-morphing", "is-collapsing", "is-orb-docked", "open");
    shell.style.setProperty("overflow", "hidden", "important");
    shell.style.backgroundColor = "#f8f8fc";
    shell.style.willChange = "clip-path, transform, opacity";
    shell.style.clipPath = tight;
    fill.style.backgroundColor = "#f8f8fc";
    fill.style.clipPath = "inset(0px 0px 0px 0px round 3px)";
    btn.style.transform = "scale(0.636364)";
    shell.getAnimations = () => [anim, dim].filter((item) => item.playState !== "idle");
    fill.getAnimations = () => [];
    const mid = snap();
    assert.notDeepEqual(mid, idle, gesture);
    assert.equal(mid.usedClip, tight, gesture);
    shell.dataset.state = "orb";
    shell.dataset.visual = "orb";
    shell.classList.remove("is-morphing", "is-collapsing", "is-orb-docked", "is-orb-moving", "open", "is-growing-panel", "is-growing-pill");
    for (const el of [shell, fill, btn]) {
      el.style.removeProperty("will-change");
      el.style.removeProperty("background");
      el.style.removeProperty("background-color");
      el.style.removeProperty("overflow");
      el.style.removeProperty("transform");
    }
    shell.dataset.clipRadius = String(disc.radius);
    restoreIdleOrbClip(shell, disc);
    assert.equal(anim.playState, "idle", gesture);
    assert.equal(dim.playState, "finished", gesture);
    assert.deepEqual(snap(), idle, gesture);
  }
});

test("plan rehearsal restore keeps the orb's latest fade sample (R-OB-07)", () => {
  const main = readFileSync(new URL("./main.js", import.meta.url), "utf8");
  const body = main.slice(main.indexOf("delete shell._rehearsalHit;"), main.indexOf("if (saved?.pointer) shell.style.pointerEvents"));
  assert.match(body, /shell\.dataset\.state === "orb" \? shell\.dataset\.orbFade/);
  assert.ok(body.indexOf("if (faded) shell.style.opacity = faded") < body.indexOf("saved.opacity"));
});

test("session menu rows keep one line height when the list scrolls (R-SO-10)", () => {
  // jsdom has no layout, so read the cascade: a column flex item with
  // overflow:hidden has min-height 0 and shrinks to its padding unless
  // flex-shrink is 0. Devon 2026-11-02: a long list painted as blank slivers.
  const list = css.match(/\.session-menu\s*\{([^}]*)\}/);
  assert.ok(list, ".session-menu rule");
  assert.match(list[1], /display:\s*flex/);
  assert.match(list[1], /flex-direction:\s*column/);
  assert.match(list[1], /max-height:\s*240px/);
  assert.match(list[1], /overflow-y:\s*auto/);
  assert.match(css, /html\.platform-linux \.session-menu \{ padding-right: 22px; \}/, "rows stay clear of the GTK overlay scrollbar");
  const dom = new JSDOM(`<style>${css}</style><div class="chat-head"><div class="session-menu" role="listbox"><div class="session-menu-row" role="option"><span class="session-menu-label">a</span></div><p class="session-menu-empty">b</p></div></div>`);
  const { document, getComputedStyle } = dom.window;
  for (const sel of [".session-menu-row", ".session-menu-empty"]) {
    const style = getComputedStyle(document.querySelector(sel));
    const shrink = style.flexShrink || (style.flex === "none" ? "0" : "");
    assert.equal(shrink, "0", `${sel} must not shrink (flex ${style.flex} / shrink ${style.flexShrink})`);
  }
  assert.equal(getComputedStyle(document.querySelector(".session-menu-row")).height, "26px");
  for (const rule of css.matchAll(/([^{}]*\.session-menu-(?:row|empty)[^{}]*)\{([^}]*)\}/g)) {
    assert.doesNotMatch(rule[2], /flex(?:-shrink)?:\s*(?:1|auto|0 1)/, `${rule[1].trim()} brings shrinking back`);
  }
});

test("all eight kanban columns fit the 960px panel; a narrower panel scrolls sideways (R-KB-08)", () => {
  const rule = (sel) => {
    const m = css.match(new RegExp("(?:^|\\n)" + sel.replace(/[.[\]()]/g, "\\$&") + " \\{([^}]*)\\}"));
    assert.ok(m, `${sel} rule`);
    return m[1];
  };
  const board = rule(".kanban");
  const min = Number(board.match(/--kanban-col-min:\s*(\d+)px/)?.[1]);
  assert.ok(min > 0, "--kanban-col-min in px");
  assert.match(board, /grid-auto-columns:\s*minmax\(var\(--kanban-col-min\), 1fr\)/);
  assert.match(board, /overflow:\s*auto/);
  assert.doesNotMatch(board, /minmax\(140px/);
  const panelMax = Number(rule(".kanban-panel").match(/width:\s*min\((\d+)px/)[1]);
  const pad = Number(css.match(/--sp-4:\s*(\d+)px/)[1]);
  assert.equal(rule(".center-panel").match(/padding:\s*([^;]+);/)[1].trim(), "var(--sp-4)");
  assert.equal(KANBAN_STATUSES.length, 8);
  assert.ok(KANBAN_STATUSES.length * min <= panelMax - 2 * pad,
    `${KANBAN_STATUSES.length} x ${min}px must fit ${panelMax - 2 * pad}px`);
  assert.match(rule(".kanban-col"), /min-width:\s*0/);
  const head = rule(".kanban-col-head");
  assert.match(head, /font:\s*500 24px\/1 var\(--font-display\)/);
  assert.match(rule(".kanban-col-head > span:not(.kanban-done-chevron)"), /text-overflow:\s*ellipsis/);
  assert.match(rule(".kanban-meta"), /flex-wrap:\s*wrap/);
});

/** Every block for exactly this selector, joined (a selector can appear in more than one rule). */
function ruleBody(selector) {
  const out = [];
  let at = css.indexOf(`\n${selector} {`);
  while (at >= 0) {
    out.push(css.slice(at, css.indexOf("}", at)));
    at = css.indexOf(`\n${selector} {`, at + 1);
  }
  assert.ok(out.length, `rule ${selector}`);
  return out.join("\n");
}

test("R-AD-08 settings footer is its own sticky bar and the action row ends 16px above it", () => {
  const head = ruleBody('.morph[data-header="bottom"] .settings-head');
  assert.match(head, /position:\s*sticky/);
  assert.match(head, /bottom:\s*0/);
  assert.match(head, /background:\s*#f8f8fc/);
  assert.match(head, /border-top:\s*1px solid/);
  // The content area is the only scroller; the form itself never scrolls.
  assert.match(ruleBody(".settings-scroll"), /overflow:\s*auto/);
  assert.match(ruleBody('.morph[data-header="bottom"] #settings-form'), /overflow:\s*hidden/);
  const spacer = ruleBody('.morph[data-header="bottom"] .settings-scroll::after');
  assert.match(spacer, /display:\s*block/);
  const gap = Number(/height:\s*(\d+)px/.exec(spacer)?.[1]);
  assert.ok(gap >= 16, `gap ${gap}`);
  // The head is a sibling before the scroller; the action row is the scroller's last child.
  const scrollAt = html.indexOf('<div class="settings-scroll">');
  const headAt = html.indexOf('<header class="settings-head">');
  const actionsAt = html.indexOf('<div class="settings-actions">');
  assert.ok(headAt > 0 && headAt < scrollAt && actionsAt > scrollAt);
  const tail = html.slice(actionsAt, html.indexOf("</form>"));
  assert.equal((tail.match(/<div\b/g) || []).length, 2, "settings-actions + settings-actions-main only");
});

test("R-AD-09 show-names and tool-detail rows: 14px custom box, 13px #14142b label, 1.5, 8px between, 16px above", () => {
  for (const id of ["show-bot-names", "show-tool-detail"]) {
    assert.match(html, new RegExp(`<label class="show-toggle settings-toggle" for="${id}">\\s*<input id="${id}" type="checkbox" />`));
  }
  const row = ruleBody(".settings-panel .settings-toggle");
  assert.match(row, /display:\s*flex/);
  assert.match(row, /gap:\s*8px/);
  assert.match(row, /color:\s*#14142b/);
  assert.match(row, /font:\s*400 13px\/1\.5 var\(--font-body\)/);
  assert.match(ruleBody(".settings-panel :not(.settings-toggle) + .settings-toggle"), /margin-top:\s*16px/);
  assert.match(ruleBody(".settings-panel .settings-toggle + .settings-toggle"), /margin-top:\s*8px/);
  const box = ruleBody('.settings-panel .settings-toggle input[type="checkbox"]');
  assert.match(box, /width:\s*14px/);
  assert.match(box, /height:\s*14px/);
  // The shared custom checkbox (R-AD-04) still applies: appearance none, 1px blue border, radius 2px.
  const shared = ruleBody('.settings-panel input[type="checkbox"]');
  assert.match(shared, /appearance:\s*none/);
  assert.match(shared, /border:\s*1px solid rgba\(0, 0, 242, \.4\)/);
  assert.match(shared, /border-radius:\s*2px/);
  // Text size scales the label from 13px and outranks the generic 12px .show-toggle rule.
  assert.match(css, /html\[data-text-size\] \.settings-panel \.settings-toggle \{ font-size: calc\(13px \* var\(--text-scale, 1\)\); \}/);
  // The bot-row 「顯示」 keeps the old compact toggle.
  assert.match(ruleBody(".show-toggle"), /font:\s*400 12px\/1 var\(--font-body\)/);
});

test("R-AD-10 settings scrollbar sits in a 12px gutter clear of the 儲存 button", () => {
  const body = ruleBody(".settings-scroll");
  assert.match(body, /scrollbar-gutter:\s*stable/);
  assert.match(body, /margin-right:\s*-12px/);
  assert.match(body, /padding-right:\s*18px/);
  // The gutter reaches into the form's 16px padding, not past the card edge.
  assert.match(ruleBody("#settings-form"), /padding:\s*var\(--sp-4\)/);
  assert.match(css, /--sp-4:\s*16px/);
});
