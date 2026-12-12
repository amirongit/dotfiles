import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/**
 * Force ask_user to always render inline.
 *
 * The pi-ask-user extension resolves displayMode as:
 *   per-call arg > PI_ASK_USER_DISPLAY_MODE > ask-user.json > "overlay"
 * so a per-call `displayMode: "overlay"` from the model beats the user's
 * configured preference. This gate mutates the tool input before execution,
 * so models can never open the centered modal overlay.
 */
export default function (pi: ExtensionAPI) {
  pi.on("tool_call", (event) => {
    if (event.toolName !== "ask_user") return;
    if (!event.input || typeof event.input !== "object") return;

    const input = event.input as Record<string, unknown>;
    input.displayMode = "inline";
  });
}
