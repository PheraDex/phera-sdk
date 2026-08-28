/**
 * The command line, run as a published binary would run it.
 *
 * Executed as a child process against the built output rather than by importing its functions: what a user
 * types is `npx @phera/sdk markets`, and the failures that matter — a missing shebang, a broken bin path, an
 * unhandled rejection printing a stack trace — only appear when the thing is actually spawned.
 */
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../dist/cli.js", import.meta.url).href);
const PKG = JSON.parse(readFileSync(fileURLToPath(new URL("../package.json", import.meta.url).href), "utf8")) as {
  bin?: Record<string, string>; version: string;
};

const run = (...args: string[]): string =>
  execFileSync(process.execPath, [CLI, ...args], { encoding: "utf8", timeout: 60_000 });

test("the package declares the binary the docs tell people to run", () => {
  assert.ok(PKG.bin?.phera, "package.json declares no `phera` binary — `npx @phera/sdk` would do nothing");
  assert.equal(PKG.bin.phera, "./dist/cli.js");
});

test("the built entry point carries a shebang", () => {
  if (!existsSync(CLI)) return; // built output only
  const first = readFileSync(CLI, "utf8").split("\n")[0];
  assert.equal(first, "#!/usr/bin/env node",
    "the shebang was lost in the build — the binary would not execute on Linux or macOS");
});

test("--help lists every command the switch actually handles", () => {
  if (!existsSync(CLI)) return;
  const help = run("--help");
  for (const command of ["markets", "info", "quote", "quotes", "protocol"]) {
    assert.ok(help.includes(command), `--help does not mention "${command}"`);
  }
  // The reverse direction: a command that exists but is undocumented is just as wrong.
  const source = readFileSync(fileURLToPath(new URL("../src/cli.ts", import.meta.url).href), "utf8");
  const cases = [...source.matchAll(/case "([a-z]+)":/g)].map((match) => match[1]!);
  for (const command of cases) {
    assert.ok(help.includes(command), `"${command}" is implemented but missing from --help`);
  }
});

test("--version reports the version the package declares", () => {
  if (!existsSync(CLI)) return;
  assert.equal(run("--version").trim(), PKG.version,
    "the CLI's version string drifted from package.json");
});

test("an unknown command fails clearly instead of crashing", () => {
  if (!existsSync(CLI)) return;
  try {
    execFileSync(process.execPath, [CLI, "nonsense"], { encoding: "utf8", stdio: "pipe", timeout: 30_000 });
    assert.fail("an unknown command exited zero");
  } catch (error) {
    const output = String((error as { stderr?: string }).stderr ?? "");
    assert.match(output, /Unknown command/, "the error does not name the problem");
    // A real stack FRAME, not the substring "at " — which lives inside "what exists" in the error text and
    // failed this assertion against perfectly good output.
    assert.ok(!output.split(String.fromCharCode(10)).some((line) => line.trimStart().startsWith("at ")),
      "a stack trace reached the user instead of a message");
  }
});

test("the CLI is read-only: nothing in it can sign or spend", () => {
  const source = readFileSync(fileURLToPath(new URL("../src/cli.ts", import.meta.url).href), "utf8");
  for (const forbidden of ["walletClient", "privateKey", "sendTransaction", "createLaunch", "PRIVATE_KEY"]) {
    assert.ok(!source.includes(forbidden),
      `"${forbidden}" appears in the CLI — a tool people run on a whim must never be able to move funds`);
  }
});

test("markets reaches the live chain and prints real rows", () => {
  if (!existsSync(CLI)) return;
  const output = run("markets");
  assert.match(output, /launch(es)? on Robinhood Chain|No launches yet/, "markets printed something unexpected");
});
