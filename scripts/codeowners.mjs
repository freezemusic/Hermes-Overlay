// GitHub CODEOWNERS matching for the auto-merge gate.
// Syntax follows https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners
// Last matching pattern wins. A match with no owners is not protected.
// Negation (`!`) and character ranges (`[]`) are invalid in CODEOWNERS and are skipped.

export function normalizePath(filePath) {
  return String(filePath).replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
}

export function parseCodeowners(text) {
  const rules = [];
  const source = String(text).replace(/^\uFEFF/, "");
  for (const rawLine of source.split(/\r?\n/)) {
    const line = stripComment(rawLine).trim();
    if (!line || line.startsWith("#")) continue;
    const tokens = tokenize(line);
    if (tokens.length === 0) continue;
    const pattern = tokens[0];
    if (pattern.startsWith("!") || pattern.includes("[") || pattern.includes("]")) continue;
    const regex = compile(pattern);
    if (!regex) continue;
    rules.push({ pattern, owners: tokens.slice(1), regex });
  }
  return rules;
}

// null = no pattern matched. [] = matched a pattern that names no owner.
export function ownersFor(text, filePath) {
  const path = normalizePath(filePath);
  let matched = false;
  let owners = [];
  for (const rule of parseCodeowners(text)) {
    if (rule.regex.test(path)) {
      matched = true;
      owners = rule.owners;
    }
  }
  return matched ? owners : null;
}

export function isProtected(text, filePath) {
  const owners = ownersFor(text, filePath);
  return owners != null && owners.length > 0;
}

export function protectedFiles(text, paths) {
  return paths.filter((filePath) => isProtected(text, filePath));
}

function stripComment(line) {
  let out = "";
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "\\" && i + 1 < line.length) {
      out += line[i] + line[i + 1];
      i++;
      continue;
    }
    if (line[i] === "#") break;
    out += line[i];
  }
  return out;
}

function tokenize(line) {
  const out = [];
  let cur = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "\\" && i + 1 < line.length) {
      cur += line[++i];
      continue;
    }
    if (c === " " || c === "\t") {
      if (cur) {
        out.push(cur);
        cur = "";
      }
      continue;
    }
    cur += c;
  }
  if (cur) out.push(cur);
  return out;
}

function compile(pattern) {
  let p = pattern;
  const directory = p.endsWith("/");
  if (directory) p = p.slice(0, -1);
  if (!p) return null;
  let anchored = false;
  if (p.startsWith("/")) {
    anchored = true;
    p = p.slice(1);
  }
  if (p.includes("/")) anchored = true;
  const last = p.split("/").pop();
  const children = directory || (!last.includes("*") && !last.includes("?"));
  const body = globToRegex(p);
  const suffix = children ? "(?:/.*)?" : "";
  const prefix = anchored ? "^" : "(?:^|/)";
  return new RegExp(prefix + body + suffix + "$");
}

// `for` increments i after each continue, so a 3-character `**/` advances i by 2 here.
function globToRegex(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    if (glob.startsWith("**/", i)) {
      re += "(?:.*/)?";
      i += 2;
      continue;
    }
    if (glob.startsWith("**", i)) {
      re += ".*";
      i += 1;
      continue;
    }
    const c = glob[i];
    if (c === "*") {
      re += "[^/]*";
      continue;
    }
    if (c === "?") {
      re += "[^/]";
      continue;
    }
    if ("\\.+^${}()|[]".includes(c)) {
      re += "\\" + c;
      continue;
    }
    re += c;
  }
  return re;
}
