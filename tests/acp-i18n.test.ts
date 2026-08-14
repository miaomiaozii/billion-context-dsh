import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { configureAcpLang, normalizeAcpLang, acpLang, acpMsg, localizeAcp } from "../src/acp-i18n.ts";
import { buildVisibilityMarker } from "../src/compress-loop.ts";

afterEach(() => configureAcpLang("en"));

test("normalizeAcpLang accepts zh variants and falls back to en", () => {
    assert.equal(normalizeAcpLang(undefined), "en");
    assert.equal(normalizeAcpLang("en"), "en");
    assert.equal(normalizeAcpLang("fr"), "en");
    assert.equal(normalizeAcpLang("zh"), "zh");
    assert.equal(normalizeAcpLang("zh-CN"), "zh");
    assert.equal(normalizeAcpLang("zh-TW"), "zh");
});

test("configureAcpLang only installs known languages", () => {
    configureAcpLang("zh");
    assert.equal(acpLang(), "zh");
    configureAcpLang("de");
    assert.equal(acpLang(), "en");
    configureAcpLang("zh-CN");
    assert.equal(acpLang(), "zh");
});

test("acpMsg renders English messages unchanged in en mode", () => {
    assert.equal(acpMsg.en.searchFailQuery(), "[search_context FAILED: query is required]");
    assert.equal(acpMsg.en.searchNoMatch("auth"), '[No blocks matched "auth"]');
    assert.equal(
        acpMsg.en.compressed("m00001–m00003", 1, 1000, ""),
        "[Compressed m00001–m00003 → 1 block(s), ~1000 tokens saved.]",
    );
    assert.equal(
        acpMsg.en.noValidRanges(),
        "[Compression FAILED: no valid ranges parsed from the tool call. Check your startId/endId parameters.]",
    );
});

test("acpMsg renders Chinese messages in zh mode", () => {
    assert.equal(acpMsg.zh.searchFailQuery(), "[search_context 失败：必须提供 query 参数]");
    assert.equal(acpMsg.zh.searchNoMatch("auth"), '[没有匹配 "auth" 的块]');
    assert.equal(
        acpMsg.zh.compressed("m00001–m00003", 1, 1000, ""),
        "[已压缩 m00001–m00003 → 1 个块，约节省 1000 tokens。]",
    );
    assert.equal(
        acpMsg.zh.noValidRanges(),
        "[压缩失败：未能从工具调用中解析出有效范围，请检查 startId/endId 参数。]",
    );
    assert.equal(acpMsg.zh.toolFailed("compress", "boom"), "❌ [ACP] compress 失败：boom");
});

test("localizeAcp translates kernel compress warnings in zh mode", () => {
    assert.equal(
        localizeAcp("Excluded 2 protected message(s) m00003, m00004 from compression range (recent/last-user zone).", "zh"),
        "已从压缩范围排除 2 条受保护消息 m00003, m00004（最近消息/最后用户保护区）。",
    );
    assert.equal(
        localizeAcp(
            "Skipped range (m00005..m00008) — overlaps an earlier range in the batch; the earlier range takes precedence. Keep ranges disjoint.",
            "zh",
        ),
        "已跳过范围（m00005..m00008）——与本批中较早的范围重叠，以较早范围为准；请保持范围互不重叠。",
    );
    assert.equal(
        localizeAcp(
            "Skipped range (m00005..m00008) — already compressed (messages consumed by existing block(s)); nothing to compress.",
            "zh",
        ),
        "已跳过范围（m00005..m00008）——已被压缩（消息已并入现有块），无需再压缩。",
    );
    assert.equal(
        localizeAcp(
            "Total compressible content too small (120 chars across 2 range(s), min 500). Combine more messages into your range(s) to meet the threshold.",
            "zh",
        ),
        "可压缩内容总量过小（2 个范围共 120 字符，下限 500）。请把更多消息并入范围以达到阈值。",
    );
    assert.equal(
        localizeAcp("range m00001..m00005: ref not found", "zh"),
        "范围 m00001..m00005：ref not found",
    );
});

test("localizeAcp translates acp_status report lines in zh mode", () => {
    const report = [
        "CONTEXT BREAKDOWN",
        "  2.1K tool (50%) | 1.0K text (24%) | 1.1K summaries (26%)",
        "  Top tools: bash (30%), pwsh (20%)",
        "",
        "COMPRESSED BLOCKS — 2 active (1.1K summary, 9.0K original)",
        "  Tier usage: T1: 1.1K",
        "  b5 (T1)  9.0K→1.1K  12 msgs  \"early setup\"",
        "",
        "UNCOMPRESSED — 4.5K | 30 visible messages",
        "  (no uncompressed messages)",
        "Tip: buildStatusReport({scope:\"uncompressed\", view:\"messages\", tool:\"bash\"}) for per-message listing",
    ].join("\n");
    const zh = localizeAcp(report, "zh");
    assert.ok(zh.includes("上下文构成"), "CONTEXT BREAKDOWN header translated");
    assert.ok(zh.includes("主要工具：bash (30%), pwsh (20%)"), "Top tools translated");
    assert.ok(zh.includes("压缩块 — 2 个活动（摘要 1.1K，原始 9.0K）"), "COMPRESSED BLOCKS header translated");
    assert.ok(zh.includes("层级占用：T1: 1.1K"), "Tier usage translated");
    assert.ok(zh.includes("12 条消息"), "msgs translated inline");
    assert.ok(zh.includes("未压缩 — 4.5K | 30 条可见消息"), "UNCOMPRESSED header translated");
    assert.ok(zh.includes("（没有未压缩消息）"), "empty note translated");
    assert.ok(zh.includes("提示：buildStatusReport"), "tip line translated");
});

test("localizeAcp translates decompress results in zh mode", () => {
    assert.equal(localizeAcp("[decompress FAILED: blockId is required]", "zh"), "[decompress 失败：必须提供 blockId]");
    assert.equal(localizeAcp("[Block b5 not found]", "zh"), "[未找到块 b5]");
    assert.equal(localizeAcp("[Restored block b5 — 12 item(s)]", "zh"), "[已还原块 b5 — 12 项]");
    assert.equal(localizeAcp("[Restored block b5 — 12 item(s), full]", "zh"), "[已还原块 b5 — 12 项，完整]");
    assert.equal(
        localizeAcp("Content (12345 chars) written to: C:\\tmp\\x.txt\nUse the read tool to access it.", "zh"),
        "内容（12345 字符）已写入：C:\\tmp\\x.txt\n请用 read 工具读取。",
    );
});

test("localizeAcp passes unknown lines through and is idempotent on Chinese", () => {
    assert.equal(localizeAcp("some opaque line 42", "zh"), "some opaque line 42");
    const zh = "已从压缩范围排除 2 条受保护消息 m00003（最近消息/最后用户保护区）。";
    assert.equal(localizeAcp(zh, "zh"), zh, "already-Chinese text must not be mangled");
});

test("localizeAcp is a no-op in en mode", () => {
    const text = "CONTEXT BREAKDOWN\n  Top tools: bash (30%)";
    assert.equal(localizeAcp(text, "en"), text);
    assert.equal(localizeAcp(text), text, "defaults to en before configureAcpLang");
});

test("buildVisibilityMarker localizes results in zh mode and still detects failures", () => {
    configureAcpLang("zh");
    const ok = buildVisibilityMarker("compress", "[Compressed m00001–m00003 → 1 block(s), ~1000 tokens saved.]");
    assert.ok(ok.includes("📦"), "success icon kept");
    assert.ok(ok.includes("已压缩 m00001–m00003 → 1 个块"), "inner line localized");

    const fail = buildVisibilityMarker("search_context", "[没有匹配 \"auth\" 的块]");
    assert.ok(fail.includes("❌"), "Chinese failure text still detected as failure");

    const status = buildVisibilityMarker("acp_status", "CONTEXT BREAKDOWN\n  Top tools: bash (30%)");
    assert.ok(status.includes("📊"), "status icon kept");
    assert.ok(status.includes("acp_status 结果："), "status header localized");
    assert.ok(status.includes("上下文构成"), "status body localized");
});

test("buildVisibilityMarker keeps English output in en mode (default)", () => {
    const ok = buildVisibilityMarker("compress", "[Compressed m00001–m00003 → 1 block(s), ~1000 tokens saved.]");
    assert.ok(ok.includes("Compressed m00001–m00003 → 1 block(s)"), "English inner line preserved");
    const status = buildVisibilityMarker("acp_status", "CONTEXT BREAKDOWN");
    assert.ok(status.includes("acp_status result:"), "English status header preserved");
});
