// Decide whether a pull request may enable squash auto-merge.
// The workflow checks out the default branch and runs this file from there.
// It never reads the pull request head.
// The clock is GitHub's pushedDate when that field is set. On this repository
// it is null, so the clock is the earliest check-run started_at on the head
// SHA (set by GitHub when CI starts, a few seconds after the push). A re-run
// does not move it. The git committer date is not used.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { protectedFiles } from "./codeowners.mjs";
import { validatePrBody } from "./check-pr-body.mjs";

export const COOLING_MS = 60 * 60 * 1000;
export const HOLD_LABEL = "hold";
export const SELF_CHECK = "auto-merge";
// Check-run names already reported by this repo's CI, plus the evidence job.
export const PIPELINE_CHECKS = [
  "test",
  "linux-build",
  "windows-nsis",
  "windows-clickthrough",
  "pr-body",
];

const PASSING = new Set(["success", "skipped", "neutral"]);

export function pushedAtFromCommit(commit) {
  const value = commit?.pushedDate;
  if (typeof value !== "string" || value === "") return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

export function pushTimeFrom(commit, checks) {
  const pushed = pushedAtFromCommit(commit);
  if (pushed != null) return pushed;
  let earliest = null;
  for (const check of checks || []) {
    const value = check?.startedAt || check?.started_at || check?.createdAt || check?.created_at || "";
    const parsed = Date.parse(value);
    if (Number.isNaN(parsed)) continue;
    if (earliest == null || parsed < earliest) earliest = parsed;
  }
  return earliest;
}

export function pathsFromFiles(files) {
  const out = [];
  for (const file of files || []) {
    if (file?.filename) out.push(file.filename);
    if (file?.previous_filename) out.push(file.previous_filename);
  }
  return out;
}

export function policyFromRules(rules) {
  if (!Array.isArray(rules)) return null;
  const pulls = rules.filter((rule) => rule && rule.type === "pull_request");
  const statuses = rules.filter((rule) => rule && rule.type === "required_status_checks");
  const counts = pulls
    .map((rule) => rule.parameters?.required_approving_review_count)
    .filter((count) => typeof count === "number");
  const checks = statuses.flatMap((rule) =>
    (rule.parameters?.required_status_checks || []).map((check) => check?.context).filter(Boolean),
  );
  return {
    requireCodeOwnerReview: pulls.some((rule) => rule.parameters?.require_code_owner_review === true),
    requiredApprovals: counts.length ? Math.max(...counts) : null,
    requireLastPushApproval: pulls.some((rule) => rule.parameters?.require_last_push_approval === true),
    requiredChecks: [...new Set(checks)],
  };
}

export function normalizeCheck(raw) {
  const startedAt = raw.startedAt || raw.started_at || raw.createdAt || raw.created_at || "";
  return {
    name: raw.name || raw.context || "",
    status: String(raw.status || "").toLowerCase(),
    conclusion: String(raw.conclusion ?? raw.state ?? "").toLowerCase(),
    startedAt,
    completedAt: raw.completedAt || raw.completed_at || raw.updated_at || startedAt,
  };
}

export function checkGate(checks, requiredChecks) {
  const latest = new Map();
  for (const raw of checks || []) {
    const check = raw.name ? raw : normalizeCheck(raw);
    if (!check.name || check.name === SELF_CHECK) continue;
    const prev = latest.get(check.name);
    if (!prev || stamp(check) >= stamp(prev)) latest.set(check.name, check);
  }
  const names = [...new Set([...PIPELINE_CHECKS, ...(requiredChecks || [])])].filter((name) => name !== SELF_CHECK);
  for (const name of names) {
    const check = latest.get(name);
    if (!check) return { ok: false, reason: `missing check ${name}` };
    const status = check.status || "completed";
    if (status !== "completed") return { ok: false, reason: `pending check ${name}` };
    if (!PASSING.has(check.conclusion)) {
      return { ok: false, reason: `check ${name} ${check.conclusion || "incomplete"}` };
    }
  }
  return { ok: true, reason: "" };
}

function stamp(check) {
  const parsed = Date.parse(check.completedAt || "");
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function decide(input) {
  const blockers = [];
  if (String(input.state || "").toUpperCase() !== "OPEN") blockers.push("not open");
  if (input.draft) blockers.push("draft");
  if (input.baseRef !== input.defaultBranch) blockers.push("base is not the default branch");
  if ((input.labels || []).includes(HOLD_LABEL)) blockers.push("hold label");
  if (input.reviewDecision === "CHANGES_REQUESTED") blockers.push("changes requested");
  if (input.mergeStateStatus === "BEHIND") blockers.push("branch is behind");
  if (input.mergeStateStatus === "DIRTY") blockers.push("merge conflict");
  if (input.mergeStateStatus === "UNKNOWN") blockers.push("merge state unknown");
  const owned = protectedFiles(input.codeownersText || "", input.files || []);
  if (owned.length) blockers.push(`protected path: ${owned.slice(0, 20).join(", ")}`);
  const body = validatePrBody(input.body || "");
  if (!body.ok) blockers.push(...body.errors);
  if (input.pushedAt == null || Number.isNaN(input.pushedAt)) blockers.push("missing push time");
  else if (input.now - input.pushedAt < COOLING_MS) blockers.push("cooling off");
  const checks = checkGate(input.checks || [], input.policy?.requiredChecks || []);
  if (!checks.ok) blockers.push(checks.reason);
  blockers.push(...policyBlockers(input.policy));

  const eligible = blockers.length === 0;
  const enabled = Boolean(input.autoMergeEnabled);
  const squash = input.autoMergeMethod === "SQUASH";
  if (eligible && (!enabled || !squash)) return { action: "enable", blockers };
  if (!eligible && enabled) return { action: "disable", blockers };
  return { action: "skip", blockers };
}

function policyBlockers(policy) {
  if (!policy) return ["branch rules are not readable"];
  const blockers = [];
  if (!policy.requireCodeOwnerReview) blockers.push("code owner review is not required");
  if (policy.requiredApprovals !== 0) blockers.push("required approvals must be 0");
  if (policy.requireLastPushApproval) blockers.push("last push approval is required");
  const have = new Set(policy.requiredChecks || []);
  for (const name of PIPELINE_CHECKS) {
    if (!have.has(name)) blockers.push(`ruleset missing required check ${name}`);
  }
  return blockers;
}

const PR_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      number
      isDraft
      state
      baseRefName
      reviewDecision
      mergeStateStatus
      body
      headRefOid
      autoMergeRequest { mergeMethod }
      labels(first: 100) { nodes { name } }
      commits(last: 1) { nodes { commit { pushedDate } } }
    }
  }
}`;

function isMain() {
  const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
  return import.meta.url === entry;
}

function gh(args) {
  try {
    return execFileSync("gh", args, {
      encoding: "utf8",
      env: process.env,
      maxBuffer: 20 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    const stderr = err.stderr ? String(err.stderr) : "";
    const stdout = err.stdout ? String(err.stdout) : "";
    const error = new Error((stderr || stdout || err.message).trim());
    error.stderr = stderr;
    throw error;
  }
}

function git(args) {
  return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function parseJson(text) {
  const trimmed = text.trim();
  return trimmed ? JSON.parse(trimmed) : null;
}

function flattenPages(text, pick) {
  const pages = parseJson(text);
  if (!Array.isArray(pages)) return [];
  const out = [];
  for (const page of pages) out.push(...pick(page));
  return out;
}

function hint(stderr) {
  const text = stderr.toLowerCase();
  if (text.includes("auto-merge") || text.includes("auto merge")) {
    return "Settings → General → Pull Requests: turn on Allow auto-merge, and keep Allow squash merging on.";
  }
  if (text.includes("resource not accessible by integration")) {
    return "Settings → Actions → General → Workflow permissions: select Read and write permissions. If it still fails, also turn on Allow GitHub Actions to create and approve pull requests. Do not add a PAT.";
  }
  return "";
}

function assertTrustedCheckout(repo, branch) {
  const remote = gh(["api", `repos/${repo}/commits/${encodeURIComponent(branch)}`, "--jq", ".sha"]).trim();
  const local = git(["rev-parse", "HEAD"]);
  if (local !== remote) {
    throw new Error(`refusing to run: checkout ${local} is not ${branch} at ${remote}`);
  }
}

function ensureHoldLabel(repo) {
  try {
    const names = parseJson(gh(["label", "list", "--repo", repo, "--limit", "200", "--json", "name"])) || [];
    if (names.some((label) => label.name === HOLD_LABEL)) return;
    gh([
      "label", "create", HOLD_LABEL,
      "--repo", repo,
      "--color", "B60205",
      "--description", "Pause auto-merge. The workflow will not squash-merge this pull request.",
    ]);
  } catch (err) {
    console.error(`could not ensure the hold label: ${err.message}`);
  }
}

function loadPull(repo, number, codeownersText, policy, defaultBranch, now) {
  const [owner, name] = repo.split("/");
  const data = parseJson(gh([
    "api", "graphql",
    "-f", `query=${PR_QUERY}`,
    "-F", `owner=${owner}`,
    "-F", `name=${name}`,
    "-F", `number=${number}`,
  ]));
  const pull = data?.data?.repository?.pullRequest;
  if (!pull) throw new Error(`pull request ${number} was not found`);
  const sha = pull.headRefOid;
  const checkRuns = flattenPages(
    gh(["api", "--paginate", "--slurp", `repos/${repo}/commits/${sha}/check-runs?per_page=100`]),
    (page) => page.check_runs || [],
  ).map(normalizeCheck);
  const statuses = flattenPages(
    gh(["api", "--paginate", "--slurp", `repos/${repo}/commits/${sha}/statuses?per_page=100`]),
    (page) => (Array.isArray(page) ? page : []),
  ).map((status) => {
    const state = String(status.state || "").toLowerCase();
    const pending = state === "pending";
    return normalizeCheck({
      name: status.context,
      status: pending ? "queued" : "completed",
      conclusion: pending ? "" : state === "error" ? "failure" : state,
      updated_at: status.updated_at,
    });
  });
  const seen = new Set(checkRuns.map((check) => check.name));
  const files = flattenPages(
    gh(["api", "--paginate", "--slurp", `repos/${repo}/pulls/${number}/files?per_page=100`]),
    (page) => (Array.isArray(page) ? page : []),
  );
  const commit = pull.commits?.nodes?.[0]?.commit;
  return {
    number: pull.number,
    headSha: sha,
    input: {
      state: pull.state,
      draft: pull.isDraft,
      baseRef: pull.baseRefName,
      defaultBranch,
      labels: (pull.labels?.nodes || []).map((label) => label.name),
      reviewDecision: pull.reviewDecision,
      mergeStateStatus: pull.mergeStateStatus,
      files: pathsFromFiles(files),
      codeownersText,
      body: pull.body || "",
      pushedAt: pushTimeFrom(commit, checkRuns),
      now,
      checks: [...checkRuns, ...statuses.filter((status) => !seen.has(status.name))],
      policy,
      autoMergeEnabled: Boolean(pull.autoMergeRequest),
      autoMergeMethod: pull.autoMergeRequest?.mergeMethod || null,
    },
  };
}

function apply(repo, loaded, decision) {
  const why = decision.blockers.join("; ");
  if (decision.action === "skip") {
    console.log(`#${loaded.number} skip: ${why || "squash auto-merge already enabled"}`);
    return;
  }
  if (process.env.DRY_RUN === "1") {
    console.log(`#${loaded.number} dry-run ${decision.action}: ${why || "eligible"}`);
    return;
  }
  if (decision.action === "disable") {
    console.log(`#${loaded.number} disable auto-merge: ${why}`);
    gh(["pr", "merge", String(loaded.number), "--repo", repo, "--disable-auto"]);
    return;
  }
  console.log(`#${loaded.number} enable squash auto-merge`);
  if (loaded.input.autoMergeEnabled) {
    gh(["pr", "merge", String(loaded.number), "--repo", repo, "--disable-auto"]);
  }
  gh([
    "pr", "merge", String(loaded.number),
    "--repo", repo,
    "--squash",
    "--auto",
    "--match-head-commit", loaded.headSha,
  ]);
}

function main() {
  if (!process.env.GH_TOKEN && process.env.GITHUB_TOKEN) process.env.GH_TOKEN = process.env.GITHUB_TOKEN;
  const repo = process.env.REPO || process.env.GITHUB_REPOSITORY || "";
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new Error("REPO must be owner/name");
  }
  const defaultBranch = gh(["repo", "view", repo, "--json", "defaultBranchRef", "--jq", ".defaultBranchRef.name"]).trim();
  if (process.env.DRY_RUN !== "1") assertTrustedCheckout(repo, defaultBranch);
  const codeownersText = readFileSync(process.env.CODEOWNERS_PATH || ".github/CODEOWNERS", "utf8");
  const rules = parseJson(gh(["api", `repos/${repo}/rules/branches/${encodeURIComponent(defaultBranch)}`]));
  const policy = policyFromRules(rules);
  ensureHoldLabel(repo);
  const only = process.env.PR_NUMBER || "";
  const numbers = only
    ? [Number(only)]
    : (parseJson(gh([
      "pr", "list", "--repo", repo, "--state", "open", "--base", defaultBranch, "--limit", "200", "--json", "number",
    ])) || []).map((pull) => pull.number);
  if (!only && numbers.length === 200) console.error("warning: stopped at 200 open pull requests");
  const now = Date.now();
  let failed = 0;
  for (const number of numbers) {
    if (!Number.isInteger(number) || number <= 0) continue;
    try {
      const loaded = loadPull(repo, number, codeownersText, policy, defaultBranch, now);
      apply(repo, loaded, decide(loaded.input));
    } catch (err) {
      failed += 1;
      console.error(`#${number} error: ${err.message}`);
      const extra = hint(err.stderr || err.message || "");
      if (extra) console.error(extra);
    }
  }
  if (failed) process.exit(1);
}

if (isMain()) {
  try {
    main();
  } catch (err) {
    console.error(err.message);
    const extra = hint(err.stderr || err.message || "");
    if (extra) console.error(extra);
    process.exit(1);
  }
}
