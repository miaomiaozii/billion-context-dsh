import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { defaultConfig } from "acp-kernel";
import { startServer } from "../src/server.ts";
import { SessionStore, _setStoreForTest } from "../src/persist.ts";
import type { ProxyOptions } from "../src/config.ts";
import { _setForTest as setRegistryForTest } from "../src/registry.ts";

function listen(server: http.Server): Promise<void> {
    if (server.listening) return Promise.resolve();
    return once(server, "listening").then(() => undefined);
}

function close(server: http.Server): Promise<void> {
    return new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
}

type CapturedBody = {
    model?: string;
    stream?: boolean;
    messages: { role: string; content?: string | null }[];
    tools?: { function?: { name?: string } }[];
};

test("DSH compaction requests (x-deepseek-harness-compact: 1) are forwarded unchanged", async () => {
    _setStoreForTest(new SessionStore({ enabled: false }));
    setRegistryForTest({});

    const captured: CapturedBody[] = [];
    const upstream = http.createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on("data", (chunk: Buffer) => chunks.push(chunk));
        req.on("end", () => {
            captured.push(JSON.parse(Buffer.concat(chunks).toString("utf8")) as CapturedBody);
            res.writeHead(200, { "content-type": "application/json" });
            res.end(JSON.stringify({
                id: "resp",
                object: "chat.completion",
                choices: [{ index: 0, message: { role: "assistant", content: "summary" }, finish_reason: "stop" }],
            }));
        });
    });
    upstream.listen(0, "127.0.0.1");
    await listen(upstream);
    const upstreamPort = (upstream.address() as { port: number }).port;

    const opts: ProxyOptions = {
        port: 0,
        host: "127.0.0.1",
        upstream: "http://127.0.0.1",
        routes: { [`http://127.0.0.1:${upstreamPort}`]: { models: { "deepseek-v4-pro": { context: 1_000_000 } } } },
        modelContextLimit: 1_000_000,
        kernelConfig: defaultConfig(1_000_000),
        compress: { injectTool: true, injectNudge: true },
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

    const url = `http://127.0.0.1:${proxyPort}/bili/http://127.0.0.1:${upstreamPort}/v1/chat/completions`;
    const body = {
        model: "deepseek-v4-pro",
        stream: false,
        messages: [
            { role: "system", content: "You are a helpful assistant." },
            { role: "user", content: "Summarize this conversation: hello" },
        ],
    };

    try {
        // 1) DSH compaction request → byte-identical body reaches the upstream.
        const compactResp = await fetch(url, {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "x-deepseek-harness-session-id": "dsh-session-1",
                "x-deepseek-harness-compact": "1",
            },
            body: JSON.stringify(body),
        });
        assert.equal(compactResp.status, 200);
        await compactResp.text();
        assert.equal(captured.length, 1);
        assert.deepEqual(captured[0], body);

        // 2) Regular DSH request → compression injected (compress tool + system prompt).
        const regularResp = await fetch(url, {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "x-deepseek-harness-session-id": "dsh-session-1",
            },
            body: JSON.stringify(body),
        });
        assert.equal(regularResp.status, 200);
        await regularResp.text();
        assert.equal(captured.length, 2);

        const regularBody = captured[1]!;
        const toolNames = (regularBody.tools ?? []).map((t) => t.function?.name);
        assert.ok(toolNames.includes("compress"), "regular request should get the compress tool injected");
        const sys = regularBody.messages.find((m) => m.role === "system");
        assert.ok(
            (sys?.content ?? "").length > "You are a helpful assistant.".length,
            "regular request should get the compression system prompt injected",
        );
    } finally {
        await close(proxy);
        await close(upstream);
    }
});
