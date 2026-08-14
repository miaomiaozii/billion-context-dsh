// Display language for user-visible ACP messages: compress/search_context/
// decompress/acp_status results rendered by bili (the tool-result text the
// model sees and the user reads in the conversation). The language is resolved
// ONCE at startup by loadOptions() (config file `"lang": "zh"` or the ACP_LANG
// env var) and stored here so the renderers do not re-read the config file per
// request. Defaults to English — behavior is unchanged unless `lang` is set.
//
// Scope note: only bili-rendered results are localized. The kernel's prompt
// nudge text and tool descriptions stay English (model-facing injection, not
// displayed content); kernel status reports pass through the line translator
// in localizeAcp(), which maps the known headers/labels and leaves anything
// unrecognized untouched.

export type AcpLang = "en" | "zh";

let active: AcpLang = "en";

/** Set the display language. Called once from loadOptions() at startup. */
export function configureAcpLang(lang: AcpLang | string): void {
    active = normalizeAcpLang(lang);
}

/** Normalize a raw config/env value into an AcpLang. Unknown values fall back
 *  to English so a typo in the config file degrades to the old behavior. */
export function normalizeAcpLang(raw: string | undefined): AcpLang {
    return raw === "zh" || raw === "zh-CN" || raw === "zh-TW" ? "zh" : "en";
}

/** Current display language for user-visible ACP messages. */
export function acpLang(): AcpLang {
    return active;
}

/** Message templates for bili-rendered ACP results, localized per language. */
export const acpMsg = {
    en: {
        searchFailQuery: () => "[search_context FAILED: query is required]",
        searchNoMatch: (query: string) => `[No blocks matched "${query}"]`,
        searchResult: (count: number, query: string, lines: string) =>
            `Found ${count} block(s) for "${query}":\n\n${lines}`,
        unknownTool: (name: string) => `[Unknown proxy tool: ${name}]`,
        noValidRanges: () =>
            "[Compression FAILED: no valid ranges parsed from the tool call. Check your startId/endId parameters.]",
        compressFailed: (errs: string) => `[Compression FAILED: ${errs}]`,
        noBlocksCreated: () => "no blocks created",
        compressed: (detail: string, blocks: number, tokens: number, warn: string) =>
            `[Compressed ${detail} → ${blocks} block(s), ~${tokens} tokens saved.${warn}]`,
        toolFailed: (name: string, err: string) => `\u274c [ACP] ${name} FAILED: ${err}`,
        statusHeader: () => "acp_status result:",
    },
    zh: {
        searchFailQuery: () => "[search_context 失败：必须提供 query 参数]",
        searchNoMatch: (query: string) => `[没有匹配 "${query}" 的块]`,
        searchResult: (count: number, query: string, lines: string) =>
            `找到 ${count} 个匹配 "${query}" 的块：\n\n${lines}`,
        unknownTool: (name: string) => `[未知代理工具：${name}]`,
        noValidRanges: () =>
            "[压缩失败：未能从工具调用中解析出有效范围，请检查 startId/endId 参数。]",
        compressFailed: (errs: string) => `[压缩失败：${errs}]`,
        noBlocksCreated: () => "没有创建任何块",
        compressed: (detail: string, blocks: number, tokens: number, warn: string) =>
            `[已压缩 ${detail} → ${blocks} 个块，约节省 ${tokens} tokens。${warn}]`,
        toolFailed: (name: string, err: string) => `\u274c [ACP] ${name} 失败：${err}`,
        statusHeader: () => "acp_status 结果：",
    },
} as const;

/** Exact full-line translations for kernel report/recap output (acp_status /
 *  decompress / formatRanges). Keys are matched against the TRIMMED line. */
const ZH_LINE_EXACT: Record<string, string> = {
    "CONTEXT BREAKDOWN": "上下文构成",
    "No compressed blocks.": "没有压缩块。",
    "(no uncompressed messages)": "（没有未压缩消息）",
    "No active compression blocks.": "没有活动压缩块。",
    "Call with blockId to get the full summary.": "传入 blockId 可获取完整摘要。",
    "Use the read tool to access it.": "请用 read 工具读取。",
    "[No specific ranges detected \u2014 compress any consumed content.]":
        "[未检测到具体范围——压缩任何已消费的内容即可。]",
    "Sorted by size": "按大小排序",
    "Sorted by time": "按时间排序",
    "Sorted by tool": "按工具排序",
    "Sorted by age": "按年龄排序",
};

/** Pattern → replacement rules for kernel/bili lines that carry parameters.
 *  Applied in order against the TRIMMED line; the first match wins. Anything
 *  unmatched passes through. */
const ZH_LINE_PATTERNS: Array<[RegExp, (m: RegExpExecArray) => string]> = [
    // --- bili-rendered bracketed results (fallback for marker/display paths) ---
    [/^\[Compressed (.+) \u2192 (\d+) block\(s\), ~(\d+) tokens saved\.(.*)\]$/, (m) => `[已压缩 ${m[1]} → ${m[2]} 个块，约节省 ${m[3]} tokens。${m[4]}]`],
    [/^\[Compression FAILED: (.*)\]$/, (m) => `[压缩失败：${m[1]}]`],
    [/^\[search_context FAILED: (.*)\]$/, (m) => `[search_context 失败：${m[1]}]`],
    [/^\[No blocks matched "(.*)"\]$/, (m) => `[没有匹配 "${m[1]}" 的块]`],
    [/^\[Unknown proxy tool: (.*)\]$/, (m) => `[未知代理工具：${m[1]}]`],
    [/^Found (\d+) block\(s\) for "(.*)":$/, (m) => `找到 ${m[1]} 个匹配 "${m[2]}" 的块：`],
    // --- compress result warnings/errors (kernel) ---
    [/^range (\S+)\.\.(\S+): (.*)$/, (m) => `范围 ${m[1]}..${m[2]}：${m[3]}`],
    [
        /^Skipped range \((\S+)\.\.(\S+)\) \u2014 overlaps an earlier range in the batch; the earlier range takes precedence\. Keep ranges disjoint\.$/,
        (m) => `已跳过范围（${m[1]}..${m[2]}）——与本批中较早的范围重叠，以较早范围为准；请保持范围互不重叠。`,
    ],
    [
        /^Skipped range \((\S+)\.\.(\S+)\) \u2014 already compressed \(messages consumed by existing block\(s\)\); nothing to compress\.$/,
        (m) => `已跳过范围（${m[1]}..${m[2]}）——已被压缩（消息已并入现有块），无需再压缩。`,
    ],
    [
        /^Excluded (\d+) protected message\(s\) (.+) from compression range \(recent\/last-user zone\)\.$/,
        (m) => `已从压缩范围排除 ${m[1]} 条受保护消息 ${m[2]}（最近消息/最后用户保护区）。`,
    ],
    [
        /^Range is entirely within the protected zone \(the last (\d+) messages and\/or the most recent user message\): (.+)\. Adjust startId\/endId to older messages\.$/,
        (m) => `范围完全落在保护区内（最后 ${m[1]} 条消息和/或最近一条用户消息）：${m[2]}。请把 startId/endId 调整为更早的消息。`,
    ],
    [
        /^Requested range\(s\) already compressed \(e\.g\. (\S+)\.\.(\S+)\); remaining compressible content (\d+) chars < min (\d+)\. Nothing to do \u2014 run acp_status to see current compressible ranges\.$/,
        (m) => `请求的范围已被压缩（如 ${m[1]}..${m[2]}）；剩余可压缩内容 ${m[3]} 字符 < 下限 ${m[4]}。无需操作——运行 acp_status 查看当前可压缩范围。`,
    ],
    [
        /^Total compressible content too small \((\d+) chars across (\d+) range\(s\), min (\d+)\)\. Combine more messages into your range\(s\) to meet the threshold\.$/,
        (m) => `可压缩内容总量过小（${m[2]} 个范围共 ${m[1]} 字符，下限 ${m[3]}）。请把更多消息并入范围以达到阈值。`,
    ],
    // --- decompress results (bili decompress-shared.ts) ---
    [/^\[decompress FAILED: blockId is required\]$/, () => "[decompress 失败：必须提供 blockId]"],
    [/^\[Block (\S+) not found\]$/, (m) => `[未找到块 ${m[1]}]`],
    [/^\[Restored block (\S+) \u2014 (\d+) item\(s\), full\]$/, (m) => `[已还原块 ${m[1]} — ${m[2]} 项，完整]`],
    [/^\[Restored block (\S+) \u2014 (\d+) item\(s\)\]$/, (m) => `[已还原块 ${m[1]} — ${m[2]} 项]`],
    [/^Content \((\d+) chars\) written to: (.*)$/, (m) => `内容（${m[1]} 字符）已写入：${m[2]}`],
    [/^\[Failed to write to (.+): (.*)\]$/, (m) => `[写入 ${m[1]} 失败：${m[2]}]`],
    // --- acp_status overview / drilldowns (kernel report.ts) ---
    [/^COMPRESSED BLOCKS \u2014 (\d+) active \((.+) summary, (.+) original\)$/, (m) => `压缩块 — ${m[1]} 个活动（摘要 ${m[2]}，原始 ${m[3]}）`],
    [/^COMPRESSED \u2014 (\d+) blocks \| (.+) original \u2192 (.+) summary$/, (m) => `已压缩 — ${m[1]} 个块 | 原始 ${m[2]} → 摘要 ${m[3]}`],
    [/^Top tools: (.*)$/, (m) => `主要工具：${m[1]}`],
    [/^Tier usage: (.*)$/, (m) => `层级占用：${m[1]}`],
    [/^UNCOMPRESSED \u2014 (.+) \| (\d+) visible messages$/, (m) => `未压缩 — ${m[1]} | ${m[2]} 条可见消息`],
    [/^UNCOMPRESSED \u2014 (.+): (.+) \| (\d+) msgs \| (\d+)% of visible$/, (m) => `未压缩 — ${m[1]}：${m[2]} | ${m[3]} 条消息 | 可见内容的 ${m[4]}%`],
    [/^UNCOMPRESSED \u2014 (.+) \| (\d+) msgs$/, (m) => `未压缩 — ${m[1]} | ${m[2]} 条消息`],
    [/^\.\.\. and (\d+) more ranges$/, (m) => `…… 还有 ${m[1]} 个范围`],
    [/^(\d+) of (\d+) shown\.$/, (m) => `显示 ${m[1]} / ${m[2]} 条。`],
    [/^Compressible ranges \((\d+), oldest first\):$/, (m) => `可压缩范围（${m[1]} 个，从最早开始）：`],
    [/^Nudge: ACTIVE \u2014 (.*)$/, (m) => `提示：激活 — ${m[1]}`],
    [/^Nudge: idle \u2014 (.*)$/, (m) => `提示：空闲 — ${m[1]}`],
    [/^Tip: buildStatusReport\(\{scope:"uncompressed", view:"messages", tool:"(.+)"\}\) for per-message listing$/, (m) => `提示：buildStatusReport({scope:"uncompressed", view:"messages", tool:"${m[1]}"}) 可按消息逐条列出`],
    // --- recap output (kernel buildRecap) ---
    [/^Block (\S+) not found\. Active blocks: (.*)$/, (m) => `未找到块 ${m[1]}。活动块：${m[2]}`],
    [/^Block (\S+) is inactive \(deactivated by nested compression\)\.$/, (m) => `块 ${m[1]} 已停用（被嵌套压缩停用）。`],
    [/^Active compression blocks \((\d+)\):$/, (m) => `活动压缩块（${m[1]}）：`],
    [/^(\S+) \| (\d+) messages \| topic: "(.*)"$/, (m) => `${m[1]} | ${m[2]} 条消息 | 主题："${m[3]}"`],
    [/^(\d+) messages$/, (m) => `${m[1]} 条消息`],
];

/** In-line replacements applied to every line after exact/pattern translation
 *  (catches mixed labels inside otherwise-numeric lines). */
function localizeZhInline(line: string): string {
    return line
        .replace(/(\d+) msgs\b/g, "$1 条消息")
        .replace(/\(no topic\)/g, "（无主题）")
        .replace(/\[PROTECTED: (.+?) \u2014 not compressible\]/g, "[受保护：$1 —— 不可压缩]")
        .replace(/\[(.+?) compressible \| (.+?) protected: (.+?)\]/g, "[$1 可压缩 | $2 受保护：$3]")
        .replace(/\[tool (\d+)% \| text (\d+)%\]/g, "[工具 $1% | 文本 $2%]")
        .replace(/\u26A0\uFE0F NOT recommended unless you are certain\./g, "⚠️ 除非你确定，否则不建议。");
}

/** Translate a whole ACP result/report string line by line. Known headers,
 *  labels and parameterized messages become Chinese; unrecognized lines pass
 *  through unchanged. Matching runs against the trimmed line while the
 *  original indentation is preserved. With lang "en" the text is returned
 *  as-is. */
export function localizeAcp(text: string, lang: AcpLang = active): string {
    if (lang === "en") return text;
    const lines = text.split("\n");
    const out: string[] = [];
    for (const raw of lines) {
        const line = raw.trim();
        if (line.length === 0) {
            out.push(raw);
            continue;
        }
        const indent = raw.slice(0, raw.length - raw.trimStart().length);
        const exact = ZH_LINE_EXACT[line];
        if (exact !== undefined) {
            out.push(indent + exact);
            continue;
        }
        let translated: string | null = null;
        for (const [pattern, build] of ZH_LINE_PATTERNS) {
            const m = pattern.exec(line);
            if (m) {
                translated = build(m);
                break;
            }
        }
        out.push(indent + localizeZhInline(translated ?? line));
    }
    return out.join("\n");
}
