import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { abortMidStream } from "../src/stream-error.ts";

/** Minimal response stub that records writes/destroys; abortMidStream only reads writableEnded/destroyed and calls destroy(). */
function makeStub(opts: { ended?: boolean; destroyed?: boolean } = {}) {
    const state = { written: [] as Buffer[], destroyCalls: 0 };
    const res = {
        writableEnded: opts.ended ?? false,
        destroyed: opts.destroyed ?? false,
        write(chunk: string | Buffer) {
            state.written.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            return true;
        },
        end() {
            return this;
        },
        destroy() {
            state.destroyCalls += 1;
        },
    } as unknown as http.ServerResponse;
    return { res, state };
}

test("abortMidStream: destroys the socket and writes no fake success events", () => {
    const { res, state } = makeStub();
    abortMidStream(res, "fetch failed");
    assert.equal(state.destroyCalls, 1);
    assert.equal(state.written.length, 0);
});

test("abortMidStream: leaves an already-ended response alone", () => {
    const { res, state } = makeStub({ ended: true });
    abortMidStream(res, "late error");
    assert.equal(state.destroyCalls, 0);
});

test("abortMidStream: leaves an already-destroyed response alone", () => {
    const { res, state } = makeStub({ destroyed: true });
    abortMidStream(res, "late error");
    assert.equal(state.destroyCalls, 0);
});

test("abortMidStream: never throws even if destroy throws (client gone)", () => {
    const res = {
        writableEnded: false,
        destroyed: false,
        destroy() {
            throw new Error("destroy EPIPE");
        },
    } as unknown as http.ServerResponse;
    assert.doesNotThrow(() => abortMidStream(res, "x"));
});

test("abortMidStream: calls the optional log callback", () => {
    const { res } = makeStub();
    let logged = "";
    abortMidStream(res, "logged-msg", (m) => (logged = m));
    assert.match(logged, /stream aborted/);
    assert.match(logged, /logged-msg/);
});
