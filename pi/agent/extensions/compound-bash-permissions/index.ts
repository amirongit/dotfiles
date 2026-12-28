import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { decideBashCommand } from "./decision.ts";
import { loadPolicyForCwd } from "./policy.ts";

export default function (pi: ExtensionAPI) {
  pi.on("tool_call", async (event, ctx) => {
    if (event.toolName !== "bash") return;

    const input = event.input as { command?: unknown } | undefined;
    if (!input || typeof input.command !== "string") return;

    const policy = loadPolicyForCwd(ctx.cwd);
    const decision = decideBashCommand(input.command, policy);

    if (decision.action === "defer") return;

    if (decision.action === "block-deny") {
      return {
        block: true,
        reason: decision.message ?? "Bash command blocked by compound-command permission policy.",
      };
    }

    if (!ctx.hasUI) {
      return {
        block: true,
        reason: `${decision.message ?? "Compound bash command requires approval."}\nNo interactive UI is available to confirm it.`,
      };
    }

    const choice = await ctx.ui.select(
      `Allow compound bash command?\n${decision.message ?? "Allow this command?"}`,
      ["Allow", "Reject"],
      { blockedKind: "permission" },
    );
    if (choice !== "Allow") {
      return {
        block: true,
        reason: "User denied compound bash command.",
      };
    }

    return;
  });
}
