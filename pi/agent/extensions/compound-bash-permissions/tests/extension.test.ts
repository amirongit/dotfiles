import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import extension from "../index.ts";

function loadHandler(agentDir: string) {
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  let handler: ((event: unknown, ctx: unknown) => Promise<unknown>) | undefined;
  const pi = {
    on(name: string, fn: (event: unknown, ctx: unknown) => Promise<unknown>) {
      if (name === "tool_call") handler = fn;
    },
  } as never;
  extension(pi);
  if (!handler) throw new Error("tool_call handler not registered");
  return {
    handler,
    restore() {
      if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
      else process.env.PI_CODING_AGENT_DIR = previous;
    },
  };
}

function makeEnv() {
  const root = mkdtempSync(join(tmpdir(), "compound-bash-"));
  const agentDir = join(root, "agent");
  const cwd = join(root, "project");
  mkdirSync(agentDir, { recursive: true });
  mkdirSync(cwd, { recursive: true });
  writeFileSync(
    join(agentDir, "pi-permissions.jsonc"),
    JSON.stringify({
      defaultPolicy: { bash: "ask" },
      bash: {
        "*": "ask",
        "ls*": "allow",
        "find *-delete*": "deny",
      },
    }),
  );
  return { root, agentDir, cwd };
}

function bashEvent(command: string) {
  return { toolName: "bash", input: { command } };
}

test("blocks denied segment via hook", async () => {
  const env = makeEnv();
  const { handler, restore } = loadHandler(env.agentDir);
  try {
    const result = await handler(bashEvent("ls; find . -delete"), {
      cwd: env.cwd,
      hasUI: true,
      ui: { confirm: async () => true },
    });
    assert.deepEqual((result as { block?: boolean }).block, true);
  } finally {
    restore();
    rmSync(env.root, { recursive: true, force: true });
  }
});

test("prompts for ask segment when full command would be allowed", async () => {
  const env = makeEnv();
  const { handler, restore } = loadHandler(env.agentDir);
  let prompts = 0;
  try {
    const result = await handler(bashEvent("ls; rm -rf x"), {
      cwd: env.cwd,
      hasUI: true,
      ui: {
        confirm: async () => {
          prompts += 1;
          return true;
        },
      },
    });
    assert.equal(prompts, 1);
    assert.equal(result, undefined);
  } finally {
    restore();
    rmSync(env.root, { recursive: true, force: true });
  }
});

test("blocks prompted command when user rejects", async () => {
  const env = makeEnv();
  const { handler, restore } = loadHandler(env.agentDir);
  try {
    const result = await handler(bashEvent("ls; rm -rf x"), {
      cwd: env.cwd,
      hasUI: true,
      ui: { confirm: async () => false },
    });
    assert.equal((result as { block?: boolean }).block, true);
  } finally {
    restore();
    rmSync(env.root, { recursive: true, force: true });
  }
});

test("defers without prompting when full command already asks", async () => {
  const env = makeEnv();
  const { handler, restore } = loadHandler(env.agentDir);
  let prompts = 0;
  try {
    const result = await handler(bashEvent("rm x; ls"), {
      cwd: env.cwd,
      hasUI: true,
      ui: {
        confirm: async () => {
          prompts += 1;
          return true;
        },
      },
    });
    assert.equal(prompts, 0);
    assert.equal(result, undefined);
  } finally {
    restore();
    rmSync(env.root, { recursive: true, force: true });
  }
});

test("allows allowed compound command without prompting", async () => {
  const env = makeEnv();
  const { handler, restore } = loadHandler(env.agentDir);
  let prompts = 0;
  try {
    const result = await handler(bashEvent("ls && ls -la"), {
      cwd: env.cwd,
      hasUI: true,
      ui: {
        confirm: async () => {
          prompts += 1;
          return true;
        },
      },
    });
    assert.equal(prompts, 0);
    assert.equal(result, undefined);
  } finally {
    restore();
    rmSync(env.root, { recursive: true, force: true });
  }
});
