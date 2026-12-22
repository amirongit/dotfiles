import { analyzeCommand } from "./shell-split.ts";
import { checkCommandState, type BashPolicy, type PermissionState } from "./policy.ts";

export interface SegmentDecision {
  command: string;
  state: PermissionState;
  matchedPattern?: string;
}

export type DecisionAction = "defer" | "prompt-ask" | "block-deny";

export interface BashDecision {
  action: DecisionAction;
  state: PermissionState;
  fullState: PermissionState;
  fullMatchedPattern?: string;
  segments: SegmentDecision[];
  askReasons: string[];
  message?: string;
}

const STATE_RANK: Record<PermissionState, number> = {
  allow: 0,
  ask: 1,
  deny: 2,
};

function worst(left: PermissionState, right: PermissionState): PermissionState {
  return STATE_RANK[right] > STATE_RANK[left] ? right : left;
}

function describeSegments(segments: SegmentDecision[]): string {
  return segments
    .map((segment) => {
      const pattern = segment.matchedPattern ? `; pattern "${segment.matchedPattern}"` : "";
      return `- "${segment.command}" (${segment.state}${pattern})`;
    })
    .join("\n");
}

export function decideBashCommand(command: string, policy: BashPolicy): BashDecision {
  const analysis = analyzeCommand(command);
  const segments: SegmentDecision[] = analysis.segments.map((segment) => {
    const check = checkCommandState(segment, policy);
    return {
      command: segment,
      state: check.state,
      matchedPattern: check.matchedPattern,
    };
  });

  const full = checkCommandState(command, policy);

  let state: PermissionState = "allow";
  for (const segment of segments) {
    state = worst(state, segment.state);
  }
  if (analysis.askReasons.length > 0) {
    state = worst(state, "ask");
  }

  if (state === "deny") {
    const denied = segments.filter((segment) => segment.state === "deny");
    return {
      action: "block-deny",
      state,
      fullState: full.state,
      fullMatchedPattern: full.matchedPattern,
      segments,
      askReasons: analysis.askReasons,
      message: `Blocked compound bash command:\n${describeSegments(denied)}`,
    };
  }

  if (state === "ask" && full.state === "allow") {
    const needingApproval = segments.filter((segment) => segment.state !== "allow");
    const lines: string[] = [];
    if (needingApproval.length > 0) {
      lines.push(describeSegments(needingApproval));
    }
    for (const reason of analysis.askReasons) {
      lines.push(`- ${reason}`);
    }
    return {
      action: "prompt-ask",
      state,
      fullState: full.state,
      fullMatchedPattern: full.matchedPattern,
      segments,
      askReasons: analysis.askReasons,
      message: `Compound bash command requires approval:\n${lines.join("\n")}\nCommand: ${command}`,
    };
  }

  return {
    action: "defer",
    state,
    fullState: full.state,
    fullMatchedPattern: full.matchedPattern,
    segments,
    askReasons: analysis.askReasons,
  };
}
