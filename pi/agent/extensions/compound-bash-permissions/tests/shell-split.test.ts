import test from "node:test";
import assert from "node:assert/strict";
import { analyzeCommand } from "../shell-split.ts";

test("splits all top-level separators", () => {
  const result = analyzeCommand("ls; rm -rf x && echo hi || pwd | wc -l & cat a\necho b");
  assert.deepEqual(result.segments, [
    "ls",
    "rm -rf x",
    "echo hi",
    "pwd",
    "wc -l",
    "cat a",
    "echo b",
  ]);
  assert.deepEqual(result.askReasons, []);
});

test("does not split inside quotes or on escaped separators", () => {
  const result = analyzeCommand(`echo "a; b" && printf 'c && d' | grep x\\ y file`);
  assert.deepEqual(result.segments, [`echo "a; b"`, `printf 'c && d'`, `grep x\\ y file`]);
  assert.deepEqual(result.askReasons, []);
});

test("ignores comments to end of line", () => {
  const result = analyzeCommand("ls # comment; rm x\npwd");
  assert.deepEqual(result.segments, ["ls", "pwd"]);
  assert.deepEqual(result.askReasons, []);
});

test("recursively extracts command substitutions and backticks", () => {
  const result = analyzeCommand("echo $(ls; rm x) && pwd");
  assert.ok(result.segments.includes("ls"));
  assert.ok(result.segments.includes("rm x"));
  assert.ok(result.segments.includes("pwd"));

  const backtick = analyzeCommand("echo `pwd; rm y`");
  assert.ok(backtick.segments.includes("pwd"));
  assert.ok(backtick.segments.includes("rm y"));
});

test("recursively extracts subshells", () => {
  const result = analyzeCommand("(ls; rm x) | grep y");
  assert.deepEqual(result.segments, ["ls", "rm x", "grep y"]);
  assert.deepEqual(result.askReasons, []);
});

test("marks redirections as ask reasons", () => {
  for (const command of ["cat a > b", "echo x >> y", "cmd 2> err", "cmd < in", "cmd <<EOF"]) {
    const result = analyzeCommand(command);
    assert.ok(
      result.askReasons.some((reason) => reason.includes("redirection")),
      `expected redirection reason for: ${command}`,
    );
  }
});

test("marks process substitution as ask and recurses into it", () => {
  const result = analyzeCommand("diff <(ls) <(rm x)");
  assert.ok(result.segments.includes("ls"));
  assert.ok(result.segments.includes("rm x"));
  assert.ok(result.askReasons.some((reason) => reason.includes("process")));
});

test("marks unterminated quotes as unparseable", () => {
  const result = analyzeCommand(`echo "oops`);
  assert.ok(result.askReasons.some((reason) => reason.includes("unterminated")));
});

test("does not treat arithmetic expansion as a command", () => {
  const result = analyzeCommand("echo $((1 + 2))");
  assert.deepEqual(result.segments, ["echo $((1 + 2))"]);
  assert.deepEqual(result.askReasons, []);
});
