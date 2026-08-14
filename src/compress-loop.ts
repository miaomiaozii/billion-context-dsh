import { acpLang, acpMsg, localizeAcp } from "./acp-i18n.js";

/** Build the user-visible marker for an ACP proxy tool's result. Failure is
 *  detected on the RAW result (both the English and the localized failure
 *  phrasings are recognized); the displayed text is then localized per the
 *  configured language. */
export function buildVisibilityMarker(toolName: string, result: string): string {
    const lines = result.split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
    const failed = lines.some((l) =>
        l.includes("FAILED")
        || l.includes("失败")
        || l.includes("not found")
        || l.includes("未找到")
        || l.includes("is required")
        || l.includes("必须提供")
        || l.includes("No blocks matched")
        || l.includes("没有匹配")
    );
    const icons: Record<string, string> = {
        compress: "📦",
        decompress: "📤",
        search_context: "🔍",
        acp_status: "📊",
    };
    const icon = failed ? "❌" : (icons[toolName] ?? "📦");

    const msg = acpMsg[acpLang()];
    const localized = localizeAcp(result);

    if (toolName === "acp_status") {
        return `\n${icon} [ACP] ${msg.statusHeader()}\n${localized.trim()}\n`;
    }

    const inner = (localized.split("\n").map((l) => l.trim()).find((l) => l.length > 0) ?? "")
        .replace(/^\[/, "").replace(/\]$/, "").trim();
    return `\n${icon} [ACP] ${inner}\n`;
}
