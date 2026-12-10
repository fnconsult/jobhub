/**
 * The iOS job's sampler of the machine's load (ci/host-load.sh, #1326), run as mobile-e2e.yml runs it, against fake
 * `top` and `memory_pressure` first on PATH: what it keeps, and that it stops once the run is done.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(__dirname, "ci", "host-load.sh");

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "host-load-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

/** Runs the sampler until its `samples`-th sample is taken, the run then said done: its log, and how it ended. */
function sample(samples: number) {
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const done = join(dir, "stack.json.done");
  const count = join(dir, "count");
  writeFileSync(count, "0");
  const script = (name: string, body: string) => { writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`); chmodSync(join(bin, name), 0o755); };
  // macOS's `top -l 2` prints two samples, the first one's CPU figures meaningless: the second is the one kept.
  script("top", `
n=$(( $(cat ${count}) + 1 )); echo $n > ${count}
[ "$n" -ge ${samples} ] && touch ${done}
for s in first second; do
  echo "Processes: 512 total, 3 running"
  echo "Load Avg: 7.10, 5.20, 3.30"
  echo "CPU usage: $s% user, 1% sys, 0% idle"
  echo "PhysMem: 6900M used (1200M wired, 900M compressor), 80M unused."
  echo "Swapins: 120. Swapouts: 450."
  echo ""
  echo "PID    COMMAND          %CPU MEM   RSIZE"
  echo "4242   node-$s          180.0 900M  880M"
done`);
  script("memory_pressure", 'echo "System-wide memory free percentage: 9%"');
  const log = join(dir, "maestro", "host-load.log");
  const result = spawnSync("bash", [SCRIPT, log, done], { encoding: "utf8", timeout: 20_000, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOST_LOAD_INTERVAL: "0" } });
  return { status: result.status, log: existsSync(log) ? readFileSync(log, "utf8") : "", stderr: result.stderr };
}

describe("ci/host-load.sh (#1326)", () => {
  it("keeps, every sample, its time, the machine's load, memory and swap, and its busiest processes", () => {
    const { status, log } = sample(1);
    expect(status).toBe(0);
    expect(log).toMatch(/^=== \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/m);
    expect(log).toContain("System-wide memory free percentage: 9%");
    expect(log).toContain("Load Avg: 7.10, 5.20, 3.30");
    expect(log).toContain("Swapins: 120. Swapouts: 450.");
    expect(log).toContain("4242   node-second");
  });

  it("keeps top's second sample only, the first one's CPU being meaningless", () => {
    const { log } = sample(1);
    expect(log).toContain("CPU usage: second% user");
    expect(log).not.toContain("first");
  });

  it("samples again and again until the run is done, its log's folder made", () => {
    const { status, log } = sample(3);
    expect(status).toBe(0);
    expect(log.match(/^=== /gm)).toHaveLength(3);
  });
});
