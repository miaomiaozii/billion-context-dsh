import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { defaultConfig } from "acp-kernel";
import { startServer } from "../src/server.ts";
import { SessionStore, _setStoreForTest } from "../src/persist.ts";
import type { ProxyOptions } from "../src/config.ts";
import { _setForTest as setRegistryForTest } from "../src/registry.ts";

/**
 * DSH (DeepSeek Harness) full compression loop:
 *   round 1-2 grow the session; round 3 hits the over-limit threshold and the
 *   proxy injects a compress nudge; the mock model calls the compress tool;
 *   the proxy compresses server-side and re-requests; round 4 must show the
 *   folded history (original text gone, summary block present) and the
 *   summary must survive into subsequent rounds.
 */

const BIG_A = "BIG_A_" + "x".repeat(40000);
const BIG_B = "BIG_B_" + "y".repeat(20000);
const BIG_C = "BIG_C_" + "z".repeat(20000);

type Captured = { url: string; body: Record<string, unknown> & { messages: { role: string; content?: string | null }[] } };

function listen(server: http.Server): Promise<void> {
    if (server.listening) return Promise.resolve();
    return once(server, "listening").then(() => undefined);
}

function close(server: http.Server): Promise<void> {
    return new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
}

function sseLine(obj: unknown): string {
    return `data: ${JSON.stringify(obj)}\n\n`;
}

test("DSH compress loop: nudge → compress → re-request → folded history with summary preserved", async () => {
    _setStoreForTest(new SessionStore({ enabled: false }));
    setRegistryForTest({});

    const captured: Captured[] = [];
    const upstream = http.createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on("data", (chunk: Buffer) => chunks.push(chunk));
        req.on("end", () => {
            const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Captured["body"];
            captured.push({ url: req.url ?? "", body });
            const n = captured.length;
            res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
            const line = (obj: unknown) => res.write(sseLine(obj));
            const usageLine = (prompt: number, completion: number) =>
                line({ id: `r${n}`, object: "chat.completion.chunk", model: "deepseek-v4-pro", choices: [], usage: { prompt_tokens: prompt, completion_tokens: completion, total_tokens: prompt + completion } });
            const end = () => { res.write("data: [DONE]\n\n"); res.end(); };
            if (n === 1) {
                line({ id: "r1", object: "chat.completion.chunk", model: "deepseek-v4-pro", choices: [{ index: 0, delta: { role: "assistant", content: "Reply one", reasoning_content: "R1" }, finish_reason: null }] });
                line({ id: "r1", object: "chat.completion.chunk", model: "deepseek-v4-pro", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
                usageLine(10000, 5);
                end();
                return;
            }
            if (n === 2) {
                line({ id: "r2", object: "chat.completion.chunk", model: "deepseek-v4-pro", choices: [{ index: 0, delta: { content: "Reply two" }, finish_reason: null }] });
                line({ id: "r2", object: "chat.completion.chunk", model: "deepseek-v4-pro", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
                usageLine(30000, 6);
                end();
                return;
            }
            if (n === 3) {
                const tagOf = (m: { role: string; content?: string | null }) => {
                    if (typeof m.content !== "string") return undefined;
                    return m.content.match(/<acp [^>]*>([a-zA-Z0-9_]+)<\/acp>/)?.[1];
                };
                const bigMsg = body.messages.find((m) => m.role === "user" && typeof m.content === "string" && m.content.includes("BIG_B_"));
                const startId = tagOf(bigMsg!) ?? "m00005";
                const args = JSON.stringify({ content: [{ startId, endId: startId, topic: "turn two", summary: "TURN TWO SUMMARY: the user pasted another large block of example content for the assistant to process; again no actionable question beyond acknowledging the input." }] });
                line({ id: "r3", object: "chat.completion.chunk", model: "deepseek-v4-pro", choices: [{ index: 0, delta: { role: "assistant", content: null, tool_calls: [{ index: 0, id: "call_c", type: "function", function: { name: "compress", arguments: args } }] }, finish_reason: null }] });
                line({ id: "r3", object: "chat.completion.chunk", model: "deepseek-v4-pro", choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] });
                end();
                return;
            }
            line({ id: `r${n}`, object: "chat.completion.chunk", model: "deepseek-v4-pro", choices: [{ index: 0, delta: { content: "Post-compress answer" }, finish_reason: null }] });
            line({ id: `r${n}`, object: "chat.completion.chunk", model: "deepseek-v4-pro", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
            usageLine(12000, 8);
            end();
        });
    });
    upstream.listen(0, "127.0.0.1");
    await listen(upstream);
    const upstreamPort = (upstream.address() as { port: number }).port;

    const opts: ProxyOptions = {
        port: 0,
        host: "127.0.0.1",
        upstream: "http://127.0.0.1",
        routes: { [`http://127.0.0.1:${upstreamPort}`]: { models: { "deepseek-v4-pro": { context: 40000 } } } },
        modelContextLimit: 40000,
        kernelConfig: defaultConfig(40000),
        compress: { injectTool: true, injectNudge: true, nudgeGrowthTokens: 8000, preserveRecentMessages: 2, preserveRecentTokens: 500 },
        promptCache: { routing: "auto" },
        sessionHeader: "x-acp-session",
        log: false,
        debug: false,
        passthrough: false,
        autoUpdate: false,
        mitm: { enabled: false, domains: [] },
    };
    const proxy = await startServer(opts);
    await listen(proxy);
    const proxyPort = (proxy.address() as { port: number }).port;

    const base = `http://127.0.0.1:${proxyPort}/bili/http://127.0.0.1:${upstreamPort}/v1/chat/completions`;
    const headers = { "content-type": "application/json", "x-deepseek-harness-session-id": "dsh-compress-session" };
    const round = async (messages: { role: string; content: string; reasoning_content?: string }[]) => {
        const resp = await fetch(base, { method: "POST", headers, body: JSON.stringify({ model: "deepseek-v4-pro", stream: true, messages }) });
        assert.equal(resp.status, 200);
        return await resp.text();
    };

    const sys = [{ role: "system", content: "You are a coding assistant." }];

    try {
        await round([...sys, { role: "user", content: BIG_A }]);
        await round([...sys, { role: "user", content: BIG_A }, { role: "assistant", content: "Reply one", reasoning_content: "R1" }, { role: "user", content: BIG_B }]);

        // Round 3: usage 30000/40000 = 75% → over-limit nudge must be injected.
        const r3 = await round([...sys, { role: "user", content: BIG_A }, { role: "assistant", content: "Reply one", reasoning_content: "R1" }, { role: "user", content: BIG_B }, { role: "assistant", content: "Reply two" }, { role: "user", content: BIG_C }]);
        // By the time round() returns, bili has already seen the compress tool
        // call, compressed server-side, and re-requested → 4 upstream requests.
        assert.equal(captured.length, 4, "round 3 request plus compress re-request reach the upstream");
        const nudge = captured[2]!.body.messages.find((m) => m.role === "user" && typeof m.content === "string" && /compress now/i.test(m.content));
        assert.ok(nudge, "over-limit nudge message injected into round 3 request");
        assert.ok(r3.includes("Compressed"), "client stream reports successful compression");
        assert.ok(
            captured[3]!.body.messages.some((m) => m.role === "tool" && typeof m.content === "string" && m.content.includes("Compressed")),
            "re-request carries the compress tool result",
        );

        // Round 4: folded history — BIG_B original is gone, summary block present.
        await round([...sys, { role: "user", content: BIG_A }, { role: "assistant", content: "Reply one", reasoning_content: "R1" }, { role: "user", content: BIG_B }, { role: "assistant", content: "Reply two" }, { role: "user", content: BIG_C }, { role: "assistant", content: "Post-compress answer" }, { role: "user", content: "fourth question" }]);
        assert.equal(captured.length, 5, "round 4 request reaches the upstream");
        const r5 = captured[4]!;
        const texts = r5.body.messages.map((m) => (typeof m.content === "string" ? m.content : "")).join("\n");
        assert.ok(!texts.includes("BIG_B_"), "compressed message no longer sent to the upstream");
        assert.ok(texts.includes("TURN TWO SUMMARY"), "compressed summary survives into the folded history");
        assert.ok(texts.includes("Compressed conversation section"), "kernel summary block present in the folded history");
    } finally {
        await close(proxy);
        await close(upstream);
    }
});
