// The web server's own timings, for the mobile stack (#1326, apps/mobile/maestro/start-stack.sh): loaded by `next start`
// (NODE_OPTIONS --import, playwright.config.ts) when E2E_SERVER_TIMING is set, it prints to the server's log, which the
// mobile-e2e job keeps:
//   [timing] <ISO time> <method> <path> <status> <duration> ms        a request slower than E2E_SERVER_TIMING_SLOW_MS (2 s)
//   [timing] <ISO time> event loop held up to <duration> ms (pid …)    a stall past E2E_SERVER_TIMING_LOOP_MS (500 ms)
// A flow that waited in vain for the stack is read against them: whether the server was slow, and whether its own work
// held it (its event loop) or the machine did (ci/host-load.sh). A path only, never its query, which names Candidates.
import http from "node:http";
import { monitorEventLoopDelay } from "node:perf_hooks";

const slowMs = Number(process.env.E2E_SERVER_TIMING_SLOW_MS ?? 2000);
const loopMs = Number(process.env.E2E_SERVER_TIMING_LOOP_MS ?? 500);
const everyMs = Number(process.env.E2E_SERVER_TIMING_EVERY_MS ?? 5000);
const now = () => new Date().toISOString();

const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (event, request, response) {
  if (event === "request") {
    const start = performance.now();
    response.once("finish", () => {
      const ms = Math.round(performance.now() - start);
      if (ms >= slowMs) console.log(`[timing] ${now()} ${request.method} ${request.url.split("?")[0]} ${response.statusCode} ${ms} ms`);
    });
  }
  return emit.apply(this, arguments);
};

const delay = monitorEventLoopDelay({ resolution: 20 });
delay.enable();
setInterval(() => {
  const held = Math.round(delay.max / 1e6);
  if (held >= loopMs) console.log(`[timing] ${now()} event loop held up to ${held} ms (pid ${process.pid})`);
  delay.reset();
}, everyMs).unref();
