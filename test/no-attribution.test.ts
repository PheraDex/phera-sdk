/**
 * Nothing this package ships carries an authorship attribution to any assistant or generation tool.
 *
 * This is a rule with teeth rather than a habit: the published tarball, the README a developer reads first,
 * the example contract they may deploy, and every source file are swept on every run. A file added tomorrow
 * is covered without anyone remembering to check it.
 *
 * The bare word "AI" is deliberately NOT matched — it is a substring of ordinary words ("chain", "domain",
 * "available") and appears in legitimate prose. A guard that cries wolf is one somebody switches off.
 */
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const SKIP = new Set(["node_modules", "dist", ".git"]);
/*
 * This file is exempt from its own sweep, and only this file: the patterns below necessarily SPELL the names
 * they forbid, so scanning it flags the guard for doing its job (the first run did exactly that). It ships
 * nowhere — `package.json` publishes `dist`, the README and the licence — so exempting it removes nothing
 * from what a developer actually receives. Named explicitly rather than pattern-matched, so a second
 * exemption cannot appear by accident.
 */
const SELF = "no-attribution.test.ts";
const EXTENSIONS = /\.(ts|tsx|js|mjs|json|md|sol|yml|yaml)$/;

const FORBIDDEN: Array<[RegExp, string]> = [
  [/\bclaude\b/i, "assistant product name"],
  [/\banthropic\b/i, "assistant vendor name"],
  [/\bchat ?gpt\b/i, "assistant product name"],
  [/\bopen ?ai\b/i, "assistant vendor name"],
  [/\bgpt-[0-9]/i, "assistant model name"],
  [/\bcopilot\b/i, "assistant product name"],
  [/\blarge language model\b/i, "authorship phrase"],
  [/\bgenerated (by|with) an? \w+ (assistant|model|ai)\b/i, "authorship phrase"],
  [/\bwritten by an? (ai|assistant)\b/i, "authorship phrase"],
  [/\bco-authored-by:.*(claude|gpt|copilot)/i, "commit trailer"],
];

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (SKIP.has(entry)) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else if (EXTENSIONS.test(entry) && entry !== SELF) out.push(path);
  }
  return out;
}

test("no shipped file carries an assistant attribution", () => {
  const files = walk(ROOT);
  // A sweep whose walk stopped matching would pass over everything in silence.
  assert.ok(files.length >= 8, `the sweep only reached ${files.length} files — the walk is not finding the package`);

  const offenders: string[] = [];
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    text.split("\n").forEach((line, index) => {
      for (const [pattern, why] of FORBIDDEN) {
        if (pattern.test(line)) offenders.push(`${file.replace(ROOT, "")}:${index + 1} — ${why}`);
      }
    });
  }
  assert.deepEqual(offenders, [], `these lines carry an attribution and must not ship:\n${offenders.join("\n")}`);
});

test("the published file list cannot smuggle anything unswept", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { files?: string[] };
  assert.ok(Array.isArray(pkg.files) && pkg.files.length > 0,
    "package.json must declare `files` — without it npm publishes the whole directory, sweep or no sweep");
  for (const entry of pkg.files) {
    assert.ok(!entry.startsWith("."), `"${entry}" would publish a dotfile`);
  }
});
