// Fail a pull request whose body is missing a requirement-ID section or an evidence section.
// HTML comments do not count. The unfilled pull request template does not pass.

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const REQUIREMENT_ID = /\bR-[A-Z]{2,}-\d+\b/;
const SPEC_REF = /\bSPEC(?:\.md)?\s*§\s*\d+(?:\.\d+)?/i;
const NONE = /\bnone\b/i;
const EVIDENCE = [
  /\b(?:npm test|cargo test|node --test)\b/,
  /\b[\w./@+-]+\.test\.js\b/,
  /\b[\w./@+-]+_test\.rs\b/,
  /\.(?:png|jpe?g|gif|webp|mp4|webm|mov)\b/i,
  /截圖|錄影|screenshot|screen recording/i,
];

export function validatePrBody(body) {
  const original = body == null ? "" : String(body);
  if (original.trim() === "" || original.trim() === "null") {
    return { ok: false, errors: ["PR body is empty"] };
  }
  const text = blankFences(stripHtmlComments(original.replace(/\r\n/g, "\n")));
  const sections = splitSections(text);
  const errors = [];
  const requirements = sections.find((section) => /requirements|條文/i.test(section.heading));
  const evidence = sections.find((section) => /evidence|證據/i.test(section.heading));
  if (!requirements) {
    errors.push("missing requirement-ID section");
  } else if (!REQUIREMENT_ID.test(requirements.body) && !SPEC_REF.test(requirements.body) && !NONE.test(requirements.body)) {
    errors.push("requirement-ID section has no requirement ID");
  }
  if (!evidence) {
    errors.push("missing evidence section");
  } else if (!EVIDENCE.some((pattern) => pattern.test(evidence.body))) {
    errors.push("evidence section has no test or screenshot");
  }
  return { ok: errors.length === 0, errors };
}

function stripHtmlComments(text) {
  return text.replace(/<!--[\s\S]*?-->/g, "");
}

function blankFences(text) {
  let fence = false;
  return text
    .split("\n")
    .map((line) => {
      if (/^```/.test(line)) {
        fence = !fence;
        return "";
      }
      return fence ? "" : line;
    })
    .join("\n");
}

function splitSections(text) {
  const sections = [];
  let current = null;
  for (const line of text.split("\n")) {
    const heading = /^(#{1,6})\s+(.+?)\s*$/.exec(line);
    if (heading) {
      current = { heading: heading[2], body: "" };
      sections.push(current);
      continue;
    }
    if (current) current.body += `${line}\n`;
  }
  return sections;
}

function isMain() {
  const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
  return import.meta.url === entry;
}

if (isMain()) {
  const file = process.argv[2];
  const body = file ? readFileSync(file, "utf8") : readFileSync(0, "utf8");
  const result = validatePrBody(body);
  if (!result.ok) {
    for (const error of result.errors) console.error(error);
    process.exit(1);
  }
}
