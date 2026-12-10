// The web server's timings for the mobile stack (#1326): e2e/support/server-timing.mjs, loaded as the stack's
// `next start` loads it (NODE_OPTIONS --import), in a real node process serving real requests.
import { spawn } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

const PRELOAD = path.resolve(import.meta.dirname, "server-timing.mjs");

/** A server with a slow route, a fast one and one that blocks its event loop, asked each once: what it printed. */
async function serve(): Promise<string> {
  const program = `
    const http = require("node:http");
    // The web app's shared Postgres pool (apps/web/src/database/pool.ts), its counts as pg's Pool keeps them.
    globalThis.__jobhubPools = new Map([["postgres://jobhub@localhost/jobhub", { totalCount: 10, idleCount: 0, waitingCount: 3 }]]);
    const server = http.createServer((req, res) => {
      if (req.url.startsWith("/slow")) return setTimeout(() => res.end("slow"), 400);
      if (req.url.startsWith("/block")) { const end = Date.now() + 700; while (Date.now() < end) {} }
      res.end("ok");
    });
    server.listen(0, async () => {
      const base = "http://127.0.0.1:" + server.address().port;
      await fetch(base + "/slow?email=someone%40e2e.jobbbox.test");
      await fetch(base + "/fast");
      await fetch(base + "/block");
      setTimeout(() => process.exit(0), 600);
    });
  `;
  const child = spawn(process.execPath, ["--import", PRELOAD, "-e", program], {
    env: { ...process.env, E2E_SERVER_TIMING_SLOW_MS: "300", E2E_SERVER_TIMING_LOOP_MS: "300", E2E_SERVER_TIMING_EVERY_MS: "200" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  await new Promise((resolve) => child.on("exit", resolve));
  return output;
}

describe("e2e/support/server-timing.mjs (#1326)", () => {
  it("prints each request slower than the threshold, with its time, method, path, status and duration", async () => {
    const output = await serve();
    expect(output).toMatch(/^\[timing\] \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z GET \/slow 200 \d+ ms \(pool: 10 open, 0 idle, 3 waiting\)$/m);
    expect(output).not.toContain("/fast");
  });

  it("prints, while requests wait for one of the pool's connections, how many do", async () => {
    expect(await serve()).toMatch(/^\[timing\] \S+ pool: 10 open, 0 idle, 3 waiting$/m);
  });

  it("leaves out a request's query, which names Candidates", async () => {
    expect(await serve()).not.toContain("email=");
  });

  it("prints when the event loop was held past the threshold, and for how long", async () => {
    const output = await serve();
    expect(output).toMatch(/^\[timing\] \S+ event loop held up to \d+ ms \(pid \d+\)$/m);
  });
});
