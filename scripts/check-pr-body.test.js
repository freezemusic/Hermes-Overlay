import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { validatePrBody } from "./check-pr-body.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const template = readFileSync(new URL("../.github/pull_request_template.md", import.meta.url), "utf8");

function body({ requirements = "R-CT-01", evidence = "src/foo.test.js failed before this change and passes after." } = {}) {
  return `## 條文 / Requirements\n\n${requirements}\n\n## 證據 / Evidence\n\n${evidence}\n`;
}

test("the unfilled template fails", () => {
  const result = validatePrBody(template);
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes("requirement-ID section has no requirement ID"));
  assert.ok(result.errors.includes("evidence section has no test or screenshot"));
});

test("HTML comments do not satisfy either section", () => {
  const result = validatePrBody(`## Requirements\n\n<!-- R-SY-01 and none -->\n\n## Evidence\n\n<!-- screenshot demo.mp4 src/foo.test.js -->\n`);
  assert.equal(result.ok, false);
});

test("a requirement ID or a SPEC section passes, and so does an explicit none", () => {
  assert.equal(validatePrBody(body()).ok, true);
  assert.equal(validatePrBody(body({ requirements: "見 SPEC §11" })).ok, true);
  assert.equal(validatePrBody(body({ requirements: "SPEC.md §3.6" })).ok, true);
  assert.equal(validatePrBody(body({ requirements: "R-NS-02" })).ok, true);
  assert.equal(validatePrBody(body({ requirements: "none\n流程改動，冇產品條文。" })).ok, true);
  assert.equal(validatePrBody(body({ requirements: "- IDs:" })).ok, false);
});

test("evidence accepts a test, a cargo run, or a screenshot, and rejects a bare sentence", () => {
  assert.equal(validatePrBody(body({ evidence: "cargo test --manifest-path src-tauri/Cargo.toml" })).ok, true);
  assert.equal(validatePrBody(body({ evidence: "截圖：面板打開" })).ok, true);
  assert.equal(validatePrBody(body({ evidence: "short video demo.mp4" })).ok, true);
  assert.equal(validatePrBody(body({ evidence: "scripts/plan_file_logic_test.rs" })).ok, true);
  const rejected = validatePrBody(body({ evidence: "looks good" }));
  assert.equal(rejected.ok, false);
  assert.ok(rejected.errors.includes("evidence section has no test or screenshot"));
});

test("missing headings and an empty body are reported", () => {
  assert.deepEqual(validatePrBody("").errors, ["PR body is empty"]);
  assert.deepEqual(validatePrBody("null").errors, ["PR body is empty"]);
  const result = validatePrBody("## 測試 / Test plan\n\n- npm test\n");
  assert.ok(result.errors.includes("missing requirement-ID section"));
  assert.ok(result.errors.includes("missing evidence section"));
});

test("a fenced heading does not count as a section", () => {
  const result = validatePrBody("```\n## Requirements\nR-CT-01\n## Evidence\nsrc/foo.test.js\n```\n");
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes("missing requirement-ID section"));
});

test("the CLI exits 1 for an empty file and 0 for a filled body", () => {
  const dir = mkdtempSync(join(tmpdir(), "pr-body-"));
  const empty = join(dir, "empty.md");
  const filled = join(dir, "filled.md");
  writeFileSync(empty, "");
  writeFileSync(filled, body());
  const script = join(root, "scripts/check-pr-body.mjs");
  const bad = spawnSync(process.execPath, [script, empty], { encoding: "utf8" });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /PR body is empty/);
  const good = spawnSync(process.execPath, [script, filled], { encoding: "utf8" });
  assert.equal(good.status, 0);
});
