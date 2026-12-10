// The web server's own timings, for the mobile stack (#1326, apps/mobile/maestro/start-stack.sh): loaded by `next start`
// (NODE_OPTIONS --import, playwright.config.ts) when E2E_SERVER_TIMING is set, it prints to the server's log, which the
// mobile-e2e job keeps:
//   [timing] <ISO time> <method> <path> <status> <duration> ms (pool: …)   a request slower than E2E_SERVER_TIMING_SLOW_MS (2 s)
//   [timing] <ISO time> event loop held up to <duration> ms (pid …)        a stall past E2E_SERVER_TIMING_LOOP_MS (500 ms)
//   [timing] <ISO time> pool: <n> open, <n> idle, <n> waiting               queries waiting for one of the pool's connections
// A flow that waited in vain for the stack is read against them: whether the server was slow, and whether its own work
// held it (its event loop), its database pool did (apps/web/src/database/pool.ts: its connections all taken), or the
// machine did (ci/host-load.sh). A path only, never its query, which names Candidates.
import http from "node:http";
import { monitorEventLoopDelay } from "node:perf_hooks";

const slowMs = Number(process.env.E2E_SERVER_TIMING_SLOW_MS ?? 2000);
const loopMs = Number(process.env.E2E_SERVER_TIMING_LOOP_MS ?? 500);
const everyMs = Number(process.env.E2E_SERVER_TIMING_EVERY_MS ?? 5000);
const now = () => new Date().toISOString();

/** The web app's Postgres pools (apps/web/src/database/pool.ts keeps them on globalThis). */
const pools = () => [...(globalThis.__jobhubPools?.values() ?? [])];
/** A pool's connections and the queries waiting for one, as pg counts them. */
const counts = (pool) => `${pool.totalCount} open, ${pool.idleCount} idle, ${pool.waitingCount} waiting`;

const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (event, request, response) {
  if (event === "request") {
    const start = performance.now();
    response.once("finish", () => {
      const ms = Math.round(performance.now() - start);
      if (ms < slowMs) return;
      const pool = pools().map((each) => ` (pool: ${counts(each)})`).join("");
      console.log(`[timing] ${now()} ${request.method} ${request.url.split("?")[0]} ${response.statusCode} ${ms} ms${pool}`);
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
  for (const pool of pools()) {
    if (pool.waitingCount > 0) console.log(`[timing] ${now()} pool: ${counts(pool)}`);
  }
}, everyMs).unref();
