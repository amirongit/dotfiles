import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  pi.on("tool_call", (event) => {
    if (event.toolName !== "ask_user") return;
    if (!event.input || typeof event.input !== "object") return;

    const input = event.input as Record<string, unknown>;
    input.displayMode = "overlay";
  });
}
