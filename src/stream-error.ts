import type http from "node:http";

/**
 * Abort a mid-stream upstream failure by destroying the downstream socket
 * instead of faking a clean completion.
 *
 * WHY: server.ts forward() routes streams through protocol rewriters. When the
 * upstream stream aborts mid-response (connection reset, proxy drop) or a
 * rewriter throws, the client has already received the 2xx + headers, so the
 * failure cannot be reported as a plain HTTP error. The previous behavior
 * wrote a synthetic "❌ [ACP] stream error: ..." text delta + finish + [DONE],
 * which downstream agents treat as the model's real reply — they see a
 * successful turn, never retry, and silently stop mid-task.
 *
 * A hard socket close makes the client observe a transport failure instead,
 * which its retry policy recovers from transparently (e.g. the DSH harness
 * retries TRANSPORT errors by default). Best-effort and never throws.
 */
export function abortMidStream(res: http.ServerResponse, message: string, log?: (msg: string) => void): void {
    log?.(`[acp-proxy: stream aborted mid-response: ${message}]`);
    try {
        if (!res.writableEnded && !res.destroyed) {
            res.destroy();
        }
    } catch {
        /* client already gone */
    }
}
