import test from "node:test";
import assert from "node:assert/strict";
import { buildPolicy, checkCommandState, parseJsonc } from "../policy.ts";

test("parseJsonc strips comments and trailing commas", () => {
  const parsed = parseJsonc(`{
    // line comment
    "bash": {
      "*": "ask", /* block comment */
      "ls*": "allow",
    },
  }`);
  assert.deepEqual(parsed, { bash: { "*": "ask", "ls*": "allow" } });
});

test("matches wildcard patterns with last-match-wins", () => {
  const policy = buildPolicy({
    bash: {
      "*": "ask",
      "ls*": "allow",
      "find *-delete*": "deny",
      "rm*": "deny",
      "rm safe": "allow",
    },
  });

  assert.equal(checkCommandState("ls -la", policy).state, "allow");
  assert.equal(checkCommandState("ls -la", policy).matchedPattern, "ls*");
  assert.equal(checkCommandState("find . -delete", policy).state, "deny");
  assert.equal(checkCommandState("find . -name '*.ts'", policy).state, "ask");
  assert.equal(checkCommandState("rm safe", policy).state, "allow");
  assert.equal(checkCommandState("rm -rf x", policy).state, "deny");
  assert.equal(checkCommandState("curl example.com", policy).state, "ask");
});

test("trailing ' *' pattern makes the argument optional", () => {
  const policy = buildPolicy({ bash: { "*": "ask", "git status *": "allow" } });
  assert.equal(checkCommandState("git status", policy).state, "allow");
  assert.equal(checkCommandState("git status -s", policy).state, "allow");
});

test("project policy cannot relax a global deny", () => {
  const policy = buildPolicy(
    { bash: { "*": "ask", "bad*": "deny" } },
    { bash: { "bad*": "allow" } },
  );
  assert.equal(checkCommandState("bad thing", policy).state, "deny");
});

test("fallback order is pattern, tools.bash, defaultPolicy.bash, ask", () => {
  const toolFallsBack = buildPolicy({
    tools: { bash: "allow" },
    defaultPolicy: { bash: "deny" },
  });
  assert.equal(checkCommandState("something", toolFallsBack).state, "allow");

  const defaultFallsBack = buildPolicy({
    tools: { bash: "allow" },
    defaultPolicy: { bash: "deny" },
  });
  assert.equal(checkCommandState("something", defaultFallsBack).state, "allow");

  const defaultAsk = buildPolicy({});
  assert.equal(checkCommandState("something", defaultAsk).state, "ask");

  const bashPatternWins = buildPolicy({
    bash: { "*": "deny" },
    tools: { bash: "allow" },
  });
  assert.equal(checkCommandState("something", bashPatternWins).state, "deny");
});
