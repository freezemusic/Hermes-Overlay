import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isProtected, ownersFor } from "./codeowners.mjs";

const text = readFileSync(new URL("../.github/CODEOWNERS", import.meta.url), "utf8");

test("GitHub's documented patterns keep the last match", () => {
  const owners = "*.js @js-owner # inline\n* @global-owner\n";
  assert.deepEqual(ownersFor(owners, "src/app.js"), ["@global-owner"]);
  assert.deepEqual(ownersFor("*.js @js-owner\n", "src/app.js"), ["@js-owner"]);
  assert.deepEqual(ownersFor("*.js @js-owner\n", "README.md"), null);
  const logs = "/build/logs/ @doctocat\n";
  assert.deepEqual(ownersFor(logs, "build/logs/error.log"), ["@doctocat"]);
  assert.deepEqual(ownersFor(logs, "build/logs/sub/error.log"), ["@doctocat"]);
  assert.equal(ownersFor(logs, "other/build/logs/error.log"), null);
  const oneLevel = "docs/* docs@example.com\n";
  assert.deepEqual(ownersFor(oneLevel, "docs/getting-started.md"), ["docs@example.com"]);
  assert.equal(ownersFor(oneLevel, "docs/build-app/troubleshooting.md"), null);
  const anywhere = "apps/ @octocat\n";
  assert.deepEqual(ownersFor(anywhere, "apps/foo"), ["@octocat"]);
  assert.deepEqual(ownersFor(anywhere, "src/apps/foo"), ["@octocat"]);
  assert.deepEqual(ownersFor("/docs/ @doctocat\n", "docs/guide.md"), ["@doctocat"]);
  assert.deepEqual(ownersFor("/docs/ @doctocat\n", "docs/build-app/troubleshooting.md"), ["@doctocat"]);
  assert.deepEqual(ownersFor("**/logs @octocat\n", "deeply/nested/logs/today"), ["@octocat"]);
  const cleared = "/apps/ @octocat\n/apps/github\n";
  assert.deepEqual(ownersFor(cleared, "apps/github/index.js"), []);
  assert.equal(isProtected(cleared, "apps/github/index.js"), false);
  assert.equal(isProtected(cleared, "apps/other/index.js"), true);
});

test("negation and character ranges are skipped, not applied", () => {
  const sample = "*.js @js-owner\n!important.js\nfile[1].js @other\n";
  assert.equal(isProtected(sample, "important.js"), true);
  assert.deepEqual(ownersFor(sample, "file1.js"), ["@js-owner"]);
});

test("this repository does not put the whole tree under an owner", () => {
  assert.doesNotMatch(text, /^\s*\*\s+@/m);
  assert.doesNotMatch(text, /^\s*\/src\//m);
  assert.doesNotMatch(text, /^\s*\/src-tauri\/src\/\s+@/m);
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    assert.match(trimmed, /@freezemusic\s*$/);
    assert.equal(trimmed.includes("@") && !trimmed.endsWith("@freezemusic"), false, trimmed);
  }
});

test("protected paths are only the core set", () => {
  const protectedPaths = [
    ".github/CODEOWNERS",
    ".github/workflows/ci.yml",
    ".github/workflows/release.yml",
    ".github/workflows/evidence.yml",
    ".github/workflows/auto-merge.yml",
    "scripts/check-pr-body.mjs",
    "scripts/codeowners.mjs",
    "scripts/pr-auto-merge.mjs",
    "scripts/windows-clickthrough.ps1",
    "scripts/ci-fake-dashboard.mjs",
    "package.json",
    "package-lock.json",
    "src-tauri/Cargo.toml",
    "src-tauri/Cargo.lock",
    "rust-toolchain.toml",
    "vite.config.js",
    "src-tauri/tauri.conf.json",
    "src-tauri/tauri.dev.conf.json",
    "src-tauri/tauri.windows.conf.json",
    "src-tauri/build.rs",
    "scripts/tauri.mjs",
    "src-tauri/capabilities/default.json",
    "src-tauri/permissions/hermes.toml",
    "src-tauri/src/secrets.rs",
    "src-tauri/src/config.rs",
    "src-tauri/src/client/mod.rs",
    "src-tauri/src/client/endpoints.rs",
    "src-tauri/src/client/kanban.rs",
    "src-tauri/src/client/ws.rs",
    "src-tauri/src/client/turn.rs",
    "src-tauri/src/client/attach.rs",
    "src-tauri/src/hermes.rs",
    "src-tauri/src/sse.rs",
  ];
  const openPaths = [
    "src/main.js",
    "src/keyguard.js",
    "src/linkguard.js",
    "src/settings-save.js",
    "src-tauri/src/lib.rs",
    "src-tauri/src/interaction.rs",
    "src-tauri/src/main.rs",
    "src-tauri/src/client-extra/mod.rs",
    "src-tauri/icons/icon.png",
    "hermes-plugin/overlay-slash/plugin.yaml",
    "README.md",
    "AGENTS.md",
    "REQUIREMENTS.md",
    "SPEC.md",
    "scripts/minimize_offscreen_logic_test.rs",
    ".github/pull_request_template.md",
    "CONTRIBUTING.md",
    "index.html",
    "apps/package.json",
  ];
  for (const path of protectedPaths) assert.equal(isProtected(text, path), true, path);
  for (const path of openPaths) assert.equal(isProtected(text, path), false, path);
});
