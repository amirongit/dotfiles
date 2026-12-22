import test from "node:test";
import assert from "node:assert/strict";
import { buildPolicy } from "../policy.ts";
import { decideBashCommand } from "../decision.ts";

test("allows compound commands when every segment is allowed", () => {
  const policy = buildPolicy({ bash: { "*": "ask", "ls*": "allow", "cat*": "allow" } });
  const decision = decideBashCommand("ls && cat foo", policy);
  assert.equal(decision.action, "defer");
  assert.equal(decision.state, "allow");
});

test("prompts when full command looks allowed but a segment needs ask", () => {
  const policy = buildPolicy({ bash: { "*": "ask", "ls*": "allow", "cat*": "allow" } });
  const decision = decideBashCommand("ls; rm -rf x", policy);
  assert.equal(decision.action, "prompt-ask");
  assert.equal(decision.state, "ask");
  assert.equal(decision.fullState, "allow");
  assert.ok(decision.segments.some((s) => s.command === "rm -rf x" && s.state === "ask"));
});

test("blocks when any segment is denied and names segment and pattern", () => {
  const policy = buildPolicy({
    bash: { "*": "ask", "ls*": "allow", "find *-delete*": "deny" },
  });
  const decision = decideBashCommand("ls; find . -delete", policy);
  assert.equal(decision.action, "block-deny");
  assert.equal(decision.state, "deny");
  assert.ok(decision.message?.includes("find . -delete"));
  assert.ok(decision.message?.includes("find *-delete*"));
});

test("redirection forces ask even when segment pattern allows", () => {
  const policy = buildPolicy({ bash: { "*": "ask", "cat*": "allow" } });
  const decision = decideBashCommand("cat foo > bar", policy);
  assert.equal(decision.action, "prompt-ask");
  assert.equal(decision.state, "ask");
  assert.equal(decision.fullState, "allow");
});

test("defers when the full command itself already requires ask", () => {
  const policy = buildPolicy({ bash: { "*": "ask", "ls*": "allow" } });
  const decision = decideBashCommand("rm x; ls", policy);
  assert.equal(decision.action, "defer");
  assert.equal(decision.state, "ask");
  assert.equal(decision.fullState, "ask");
});

test("deny wins over ask reasons", () => {
  const policy = buildPolicy({
    bash: { "*": "ask", "cat*": "allow", "find *-delete*": "deny" },
  });
  const decision = decideBashCommand("cat > out; find . -delete", policy);
  assert.equal(decision.action, "block-deny");
  assert.equal(decision.state, "deny");
});

test("allows pipelines when every command is allowed", () => {
  const policy = buildPolicy({ bash: { "*": "ask", "cat*": "allow", "grep*": "allow" } });
  const decision = decideBashCommand("cat foo | grep bar", policy);
  assert.equal(decision.action, "defer");
  assert.equal(decision.state, "allow");
});
