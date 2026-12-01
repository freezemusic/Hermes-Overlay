import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  COOLING_MS,
  PIPELINE_CHECKS,
  checkGate,
  decide,
  normalizeCheck,
  pathsFromFiles,
  policyFromRules,
  pushTimeFrom,
  pushedAtFromCommit,
} from "./pr-auto-merge.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const now = Date.parse("2026-12-01T12:00:00Z");

function policy() {
  return {
    requireCodeOwnerReview: true,
    requiredApprovals: 0,
    requireLastPushApproval: false,
    requiredChecks: [...PIPELINE_CHECKS],
  };
}

function checks(overrides = {}) {
  return PIPELINE_CHECKS.map((name) => ({
    name,
    status: "completed",
    conclusion: "success",
    completedAt: "2026-12-01T11:00:00Z",
    ...overrides[name],
  }));
}

function input(extra = {}) {
  return {
    state: "OPEN",
    draft: false,
    baseRef: "main",
    defaultBranch: "main",
    labels: [],
    reviewDecision: null,
    files: ["src/main.js"],
    codeownersText: "/src-tauri/src/secrets.rs @freezemusic\n",
    body: "## 條文 / Requirements\n\nnone\n\n## 證據 / Evidence\n\nsrc/foo.test.js\n",
    pushedAt: now - COOLING_MS,
    now,
    checks: checks(),
    policy: policy(),
    autoMergeEnabled: false,
    autoMergeMethod: null,
    ...extra,
  };
}

test("a clean pull request enables squash auto-merge at 60 minutes and not before", () => {
  assert.equal(decide(input()).action, "enable");
  assert.equal(decide(input({ pushedAt: now - COOLING_MS + 1 })).action, "skip");
  assert.ok(decide(input({ pushedAt: now - COOLING_MS + 1 })).blockers.includes("cooling off"));
});

test("protected paths, hold, changes requested, and a bad body never enable", () => {
  for (const extra of [
    { files: ["src/main.js", "src-tauri/src/secrets.rs"] },
    { labels: ["hold"] },
    { reviewDecision: "CHANGES_REQUESTED" },
    { body: "## 條文 / Requirements\n\nR-CT-01\n" },
    { draft: true },
    { baseRef: "feature" },
    { state: "CLOSED" },
    { pushedAt: null },
    { mergeStateStatus: "BEHIND" },
    { mergeStateStatus: "DIRTY" },
    { mergeStateStatus: "UNKNOWN" },
  ]) {
    assert.equal(decide(input(extra)).action, "skip", JSON.stringify(extra));
    assert.equal(decide(input({ ...extra, autoMergeEnabled: true, autoMergeMethod: "SQUASH" })).action, "disable");
  }
});

test("a protected path stays disabled even after the owner approved it", () => {
  const decision = decide(input({
    files: [".github/CODEOWNERS"],
    codeownersText: "/.github/CODEOWNERS @freezemusic\n",
    reviewDecision: "APPROVED",
    autoMergeEnabled: true,
    autoMergeMethod: "SQUASH",
  }));
  assert.equal(decision.action, "disable");
  assert.match(decision.blockers.join("\n"), /protected path/);
});

test("checks must be finished and passing, and the latest run wins", () => {
  assert.equal(decide(input({ checks: checks({ test: { conclusion: "failure" } }) })).action, "skip");
  assert.equal(decide(input({ checks: checks({ "pr-body": { status: "in_progress", conclusion: "" } }) })).action, "skip");
  const rolled = checks();
  rolled.push({ name: "test", status: "completed", conclusion: "success", completedAt: "2026-12-01T11:30:00Z" });
  rolled[0] = { name: "test", status: "completed", conclusion: "failure", completedAt: "2026-12-01T10:00:00Z" };
  assert.equal(checkGate(rolled, PIPELINE_CHECKS).ok, true);
  assert.match(checkGate(checks().filter((check) => check.name !== "linux-build"), []).reason, /missing check linux-build/);
  const withSelf = checks();
  withSelf.push({ name: "auto-merge", status: "in_progress", conclusion: "", completedAt: "" });
  assert.equal(checkGate(withSelf, [...PIPELINE_CHECKS, "auto-merge"]).ok, true);
});

test("branch rules must require code owners, zero approvals, and the pipeline checks", () => {
  assert.equal(decide(input({ policy: { ...policy(), requiredApprovals: 1 } })).action, "skip");
  assert.equal(decide(input({ policy: { ...policy(), requireCodeOwnerReview: false } })).action, "skip");
  assert.equal(decide(input({ policy: { ...policy(), requireLastPushApproval: true } })).action, "skip");
  assert.equal(decide(input({ policy: { ...policy(), requiredChecks: ["test"] } })).action, "skip");
  assert.equal(decide(input({ policy: null })).action, "skip");
  const again = decide(input({ autoMergeEnabled: true, autoMergeMethod: "SQUASH" }));
  assert.equal(again.action, "skip");
  assert.equal(decide(input({ autoMergeEnabled: true, autoMergeMethod: "MERGE" })).action, "enable");
});

test("ruleset JSON uses the stricter rule and ignores the auto-merge job", () => {
  const parsed = policyFromRules([
    {
      type: "pull_request",
      parameters: { required_approving_review_count: 0, require_code_owner_review: true, require_last_push_approval: false },
    },
    {
      type: "pull_request",
      parameters: { required_approving_review_count: 2, require_code_owner_review: false, require_last_push_approval: true },
    },
    {
      type: "required_status_checks",
      parameters: { required_status_checks: [{ context: "test" }, { context: "pr-body" }] },
    },
    {
      type: "required_status_checks",
      parameters: { required_status_checks: [{ context: "auto-merge" }] },
    },
  ]);
  assert.equal(parsed.requiredApprovals, 2);
  assert.equal(parsed.requireCodeOwnerReview, true);
  assert.equal(parsed.requireLastPushApproval, true);
  assert.deepEqual(parsed.requiredChecks, ["test", "pr-body", "auto-merge"]);
  assert.equal(policyFromRules([]).requireCodeOwnerReview, false);
  assert.equal(policyFromRules(null), null);
});

test("push time comes from pushedDate, and renames touch both paths", () => {
  assert.equal(pushedAtFromCommit({ committedDate: "2020-01-01T00:00:00Z", pushedDate: null }), null);
  assert.equal(pushedAtFromCommit({ pushedDate: "2026-12-01T11:00:00Z" }), Date.parse("2026-12-01T11:00:00Z"));
  assert.equal(pushTimeFrom(
    { committedDate: "2020-01-01T00:00:00Z", pushedDate: null },
    [{ started_at: "2026-12-01T11:30:00Z" }, { started_at: "2026-12-01T11:00:00Z" }],
  ), Date.parse("2026-12-01T11:00:00Z"));
  assert.equal(pushTimeFrom(
    { pushedDate: "2026-12-01T10:00:00Z" },
    [{ started_at: "2026-12-01T11:00:00Z" }],
  ), Date.parse("2026-12-01T10:00:00Z"));
  assert.equal(pushTimeFrom({ pushedDate: null }, [
    normalizeCheck({ name: "test", started_at: "2026-12-01T11:00:00Z", completed_at: "2026-12-01T11:40:00Z" }),
    normalizeCheck({ name: "test", started_at: "2026-12-01T11:20:00Z", completed_at: "2026-12-01T11:50:00Z" }),
  ]), Date.parse("2026-12-01T11:00:00Z"));
  assert.deepEqual(
    pathsFromFiles([{ filename: "src/new.js", previous_filename: "src-tauri/src/secrets.rs" }]),
    ["src/new.js", "src-tauri/src/secrets.rs"],
  );
});

test("the workflow stays on the default branch and the check names match CI", () => {
  const auto = readFileSync(new URL("../.github/workflows/auto-merge.yml", import.meta.url), "utf8");
  const evidence = readFileSync(new URL("../.github/workflows/evidence.yml", import.meta.url), "utf8");
  const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const source = readFileSync(new URL("./pr-auto-merge.mjs", import.meta.url), "utf8");
  assert.match(auto, /pull_request_target:/);
  assert.match(auto, /cron: "\*\/15 \* \* \* \*"/);
  assert.match(auto, /github\.event_name == 'pull_request_target' && github\.event\.pull_request\.base\.ref/);
  assert.doesNotMatch(auto, /pull_request\.head/);
  assert.doesNotMatch(auto, /secrets\./);
  assert.match(auto, /contents: write/);
  assert.match(auto, /pull-requests: write/);
  assert.match(evidence, /name: pr-body/);
  assert.doesNotMatch(evidence, /pull_request\.body/);
  assert.match(source, /--squash/);
  assert.match(source, /--auto/);
  assert.match(source, /--disable-auto/);
  assert.match(source, /--match-head-commit/);
  assert.doesNotMatch(source, /--admin/);
  assert.doesNotMatch(source, /committedDate/);
  for (const name of PIPELINE_CHECKS) {
    if (name === "pr-body") continue;
    assert.match(ci, new RegExp(`^  ${name}:`, "m"), name);
  }
  assert.equal(root.length > 0, true);
});
