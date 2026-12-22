import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type PermissionState = "allow" | "ask" | "deny";

export interface CompiledPattern {
  pattern: string;
  state: PermissionState;
  regex: RegExp;
}

export interface BashPolicy {
  globalBash: CompiledPattern[];
  projectBash: CompiledPattern[];
  toolsBash?: PermissionState;
  defaultBash: PermissionState;
}

interface PermissionRecord {
  bash: Record<string, PermissionState>;
  tools: Record<string, PermissionState>;
  defaultBash?: PermissionState;
}

const STATES = new Set<PermissionState>(["allow", "ask", "deny"]);
const NEVER_MATCH = /$^/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeState(value: unknown): PermissionState | undefined {
  return typeof value === "string" && STATES.has(value as PermissionState)
    ? (value as PermissionState)
    : undefined;
}

function normalizeRecord(value: unknown): Record<string, PermissionState> {
  const result: Record<string, PermissionState> = {};
  if (!isRecord(value)) return result;
  for (const [key, raw] of Object.entries(value)) {
    const state = normalizeState(raw);
    if (state) result[key] = state;
  }
  return result;
}

function normalizePolicyInput(value: unknown): PermissionRecord {
  const record = isRecord(value) ? value : {};
  const defaultPolicy = isRecord(record.defaultPolicy) ? record.defaultPolicy : {};
  return {
    bash: normalizeRecord(record.bash),
    tools: normalizeRecord(record.tools),
    defaultBash: normalizeState(defaultPolicy.bash),
  };
}

function compilePattern(pattern: string, state: PermissionState): CompiledPattern {
  if (pattern.length > 500) {
    return { pattern, state, regex: NEVER_MATCH };
  }

  let escaped = pattern
    .replaceAll("\\", "/")
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".");

  if (escaped.endsWith(" .*")) {
    escaped = `${escaped.slice(0, -3)}( .*)?`;
  }

  return {
    pattern,
    state,
    regex: new RegExp(`^${escaped}$`, "s"),
  };
}

function compileRecord(record: Record<string, PermissionState>): CompiledPattern[] {
  return Object.entries(record).map(([pattern, state]) => compilePattern(pattern, state));
}

function findMatch(patterns: readonly CompiledPattern[], name: string) {
  const normalized = name.replaceAll("\\", "/");
  for (let index = patterns.length - 1; index >= 0; index -= 1) {
    const pattern = patterns[index];
    if (pattern.regex.test(normalized)) {
      return {
        state: pattern.state,
        matchedPattern: pattern.pattern,
      };
    }
  }
  return undefined;
}

export function buildPolicy(globalRaw: unknown, projectRaw: unknown = {}): BashPolicy {
  const globalInput = normalizePolicyInput(globalRaw);
  const projectInput = normalizePolicyInput(projectRaw);

  const globalBash = compileRecord(globalInput.bash);
  const projectBash = compileRecord(projectInput.bash);

  const mergedTools = { ...globalInput.tools, ...projectInput.tools };
  const toolsBashMatch = findMatch(compileRecord(mergedTools), "bash");

  const defaultBash = projectInput.defaultBash ?? globalInput.defaultBash ?? "ask";

  return {
    globalBash,
    projectBash,
    toolsBash: toolsBashMatch?.state,
    defaultBash,
  };
}

export function checkCommandState(
  command: string,
  policy: BashPolicy,
): { state: PermissionState; matchedPattern?: string } {
  const globalMatch = findMatch(policy.globalBash, command);
  const projectMatch = findMatch(policy.projectBash, command);

  if (globalMatch?.state === "deny") return globalMatch;
  if (projectMatch) return projectMatch;
  if (globalMatch) return globalMatch;
  if (policy.toolsBash) return { state: policy.toolsBash };
  return { state: policy.defaultBash };
}

export function parseJsonc(text: string): unknown {
  let withoutComments = "";
  let index = 0;
  let inString = false;

  while (index < text.length) {
    const char = text[index];

    if (inString) {
      withoutComments += char;
      if (char === "\\" && index + 1 < text.length) {
        withoutComments += text[index + 1];
        index += 2;
        continue;
      }
      if (char === '"') inString = false;
      index += 1;
      continue;
    }

    if (char === '"') {
      inString = true;
      withoutComments += char;
      index += 1;
      continue;
    }

    if (char === "/" && text[index + 1] === "/") {
      const newline = text.indexOf("\n", index);
      index = newline === -1 ? text.length : newline;
      continue;
    }

    if (char === "/" && text[index + 1] === "*") {
      const close = text.indexOf("*/", index + 2);
      index = close === -1 ? text.length : close + 2;
      continue;
    }

    withoutComments += char;
    index += 1;
  }

  let withoutTrailingCommas = "";
  index = 0;
  inString = false;

  while (index < withoutComments.length) {
    const char = withoutComments[index];

    if (inString) {
      withoutTrailingCommas += char;
      if (char === "\\" && index + 1 < withoutComments.length) {
        withoutTrailingCommas += withoutComments[index + 1];
        index += 2;
        continue;
      }
      if (char === '"') inString = false;
      index += 1;
      continue;
    }

    if (char === '"') {
      inString = true;
      withoutTrailingCommas += char;
      index += 1;
      continue;
    }

    if (char === ",") {
      let lookahead = index + 1;
      while (lookahead < withoutComments.length && /\s/.test(withoutComments[lookahead])) {
        lookahead += 1;
      }
      const next = withoutComments[lookahead];
      if (next === "}" || next === "]") {
        index += 1;
        continue;
      }
    }

    withoutTrailingCommas += char;
    index += 1;
  }

  return JSON.parse(withoutTrailingCommas);
}

function defaultAgentDir(): string {
  return process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent");
}

interface FileSnapshot {
  stamp: string;
  raw: unknown;
}

function readPolicySnapshot(path: string): FileSnapshot {
  if (!existsSync(path)) return { stamp: "missing", raw: undefined };
  try {
    const stat = statSync(path);
    const stamp = `${stat.mtimeMs}:${stat.size}`;
    const raw = parseJsonc(readFileSync(path, "utf-8"));
    return { stamp, raw };
  } catch {
    return { stamp: "invalid", raw: undefined };
  }
}

const policyCache = new Map<string, { stamp: string; policy: BashPolicy }>();

export function loadPolicyForCwd(cwd: string, agentDir: string = defaultAgentDir()): BashPolicy {
  const globalPath = join(agentDir, "pi-permissions.jsonc");
  const projectPath = join(cwd, ".pi", "agent", "pi-permissions.jsonc");

  const globalSnapshot = readPolicySnapshot(globalPath);
  const projectSnapshot = readPolicySnapshot(projectPath);
  const cacheKey = `${agentDir}\u0000${cwd}`;
  const stamp = `${globalSnapshot.stamp}\u0000${projectSnapshot.stamp}`;

  const cached = policyCache.get(cacheKey);
  if (cached?.stamp === stamp) return cached.policy;

  const policy = buildPolicy(globalSnapshot.raw, projectSnapshot.raw);
  policyCache.set(cacheKey, { stamp, policy });
  return policy;
}
