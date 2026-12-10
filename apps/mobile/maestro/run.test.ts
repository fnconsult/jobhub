import { join } from "node:path";
import { FLOWS_TIMEOUT_MS, planRuns, PREPARE_TIMEOUT_MS, ran, recordedCaptures, settled } from "./run";
import { STOP_PUSH_DAEMON } from "./devices";

const ROOT = "/repo/apps/mobile/maestro";
const STACK = { helper: "http://127.0.0.1:4705", origin: "http://localhost:3705" };
const missing = () => false;
/** The `-e KEY=value` pairs of a Maestro command. */
const envOf = (command: string[]) => Object.fromEntries(command.flatMap((arg, index) => (command[index - 1] === "-e" ? [arg.split(/=(.*)/s).slice(0, 2)] : [])));
const present = () => true;

describe("the Maestro runs of one CI job (#705)", () => {
  it("sets the device up, then prepares the app, then runs the run's flows with its env, the run's Candidate signed in by its code", () => {
    const [first] = planRuns("iphone-se", { root: ROOT, stack: STACK, captures: "compare", referenceExists: present });
    expect(first!.name).toBe("iphone-se-light");
    expect(first!.setup.slice(0, 2)).toEqual([STOP_PUSH_DAEMON, ["xcrun", "simctl", "ui", "booted", "appearance", "light"]]);
    const env = { STACK_URL: "http://127.0.0.1:4705", STACK_EMAIL: "maestro.1@e2e.jobbbox.test", CAPTURES: "compare", CAPTURE_DIR: "iphone-se/light" };
    const prepare = first!.prepare("maestro.1@e2e.jobbbox.test", "/out/iphone-se-light");
    expect(prepare.slice(0, 3)).toEqual(["maestro", "test", join(ROOT, "subflows", "prepare.yaml")]);
    expect(envOf(prepare)).toMatchObject({ ...env, DEVICE: "iphone-se", ORIENTATION: "PORTRAIT" });
    const [flows, ...more] = first!.flows("maestro.1@e2e.jobbbox.test", "/out/iphone-se-light");
    expect(more).toEqual([]);
    expect(flows!.slice(0, 3)).toEqual(["maestro", "test", ROOT]);
    expect(flows).toEqual(expect.arrayContaining(["--include-tags=flow,key-screens", "--format=junit", "--output=/out/iphone-se-light/report.xml", "--test-output-dir=/out/iphone-se-light"]));
    expect(envOf(flows!)).toMatchObject({ ...env, DEVICE: "iphone-se", LAYOUT: "fullPage", THEME: "light" });
  });

  it("runs the key screens' flow alone in the dark theme and at the largest text size", () => {
    const [, dark, largest] = planRuns("iphone-se", { root: ROOT, stack: STACK, captures: "compare", referenceExists: present });
    for (const run of [dark!, largest!]) expect(run.flows("someone@e2e.jobbbox.test", "/out")[0]!.slice(0, 3)).toEqual(["maestro", "test", `${ROOT}/flows/2-ecrans-cles.yaml`]);
  });

  it("runs « Vers le coach » after them in the dark theme on a phone, its own report beside theirs (#1333)", () => {
    const [, dark, largest] = planRuns("iphone-se", { root: ROOT, stack: STACK, captures: "compare", referenceExists: present });
    const [keyScreens, versLeCoach, ...more] = dark!.flows("someone@e2e.jobbbox.test", "/out/iphone-se-dark");
    expect(more).toEqual([]);
    expect(keyScreens).toContain("--output=/out/iphone-se-dark/report.xml");
    expect(versLeCoach!.slice(0, 3)).toEqual(["maestro", "test", `${ROOT}/flows/8-vers-le-coach.yaml`]);
    expect(versLeCoach).toEqual(expect.arrayContaining(["--format=junit", "--output=/out/iphone-se-dark/report-vers-le-coach.xml", "--test-output-dir=/out/iphone-se-dark"]));
    expect(envOf(versLeCoach!)).toMatchObject({ DEVICE: "iphone-se", THEME: "dark", LAYOUT: "fullPage", STACK_EMAIL: "someone@e2e.jobbbox.test" });
    expect(largest!.flows("someone@e2e.jobbbox.test", "/out")).toHaveLength(1);
  });

  it("runs « Vers le coach » alone on the iPhone 15, which keeps no reference captures (#1333)", () => {
    const runs = planRuns("iphone-15", { root: ROOT, stack: STACK, captures: "compare", referenceExists: missing });
    expect(runs.map((run) => run.name)).toEqual(["iphone-15-light", "iphone-15-dark"]);
    for (const run of runs) {
      expect(run.captures.missing).toEqual([]);
      const [flows, ...more] = run.flows("someone@e2e.jobbbox.test", "/out");
      expect(more).toEqual([]);
      expect(flows!.slice(0, 3)).toEqual(["maestro", "test", `${ROOT}/flows/8-vers-le-coach.yaml`]);
    }
  });

  it("runs on Android with the stack's web port reached from the emulator as on the machine", () => {
    const runs = planRuns("android-foldable", { root: ROOT, stack: STACK, captures: "compare", referenceExists: present });
    expect(runs.map((run) => run.name)).toEqual([
      "foldable-unfolded-light",
      "foldable-unfolded-dark",
      "foldable-unfolded-light-largest-text",
      "foldable-folded-light",
      "foldable-folded-dark",
      "foldable-folded-light-largest-text",
    ]);
    expect(runs[0]!.setup[0]).toEqual(["adb", "reverse", "tcp:3705", "tcp:3705"]);
    expect(runs[0]!.setup).toContainEqual(["adb", "emu", "unfold"]);
  });

  it("keeps the device's own log of each run beside Maestro's, the app's process on iOS, the emulator's logcat cleared before", () => {
    const [ios] = planRuns("ipad", { root: ROOT, stack: STACK, captures: "compare", referenceExists: present });
    expect(ios!.logs).toEqual(["xcrun", "simctl", "spawn", "booted", "log", "show", "--last", "30m", "--style", "compact", "--predicate", 'process == "Jobbbox"']);
    const [android] = planRuns("android-tablet", { root: ROOT, stack: STACK, captures: "compare", referenceExists: present });
    expect(android!.setup).toContainEqual(["adb", "logcat", "-c"]);
    expect(android!.logs).toEqual(["adb", "logcat", "-d"]);
    expect(ios!.prepare("someone@e2e.jobbbox.test", "/out/ipad-landscape-light")).toContain("--test-output-dir=/out/ipad-landscape-light/prepare");
  });

  it("compares the key screens with their references when they exist", () => {
    const [first] = planRuns("ipad", { root: ROOT, stack: STACK, captures: "compare", referenceExists: present });
    expect(first!.captures).toEqual({ mode: "compare", missing: [], dir: "ipad-landscape/light" });
  });

  it("draws a run's missing references, and says which, so the run fails as a missing web baseline does", () => {
    const [first] = planRuns("ipad", { root: ROOT, stack: STACK, captures: "compare", referenceExists: (path) => !path.endsWith("agenda.png") });
    expect(first!.captures).toEqual({ mode: "record", missing: [`${ROOT}/captures/ipad-landscape/light/agenda.png`], dir: "ipad-landscape/light" });
    expect(envOf(first!.prepare("someone@e2e.jobbbox.test", "/out")).CAPTURES).toBe("record");
  });

  it("draws every reference again on purpose (`record`), and skips them (`off`)", () => {
    expect(planRuns("ipad", { root: ROOT, stack: STACK, captures: "record", referenceExists: present })[0]!.captures).toMatchObject({ mode: "record", missing: [] });
    expect(planRuns("ipad", { root: ROOT, stack: STACK, captures: "off", referenceExists: missing })[0]!.captures).toMatchObject({ mode: "off", missing: [] });
  });

  it("takes the screenshots a `record` run took from Maestro's output to the references beside the flows", () => {
    const out = "/out/ipad-landscape-dark";
    expect(
      recordedCaptures(
        [`${out}/report.xml`, `${out}/2026-11-06_101112/takeScreenshot/record/ipad-landscape/dark/accueil.png`, `${out}/record/ipad-landscape/dark/agenda.png`, `${out}/record/ipad-portrait/dark/agenda.png`],
        ROOT,
        "ipad-landscape/dark",
      ),
    ).toEqual([
      [`${out}/2026-11-06_101112/takeScreenshot/record/ipad-landscape/dark/accueil.png`, `${ROOT}/captures/ipad-landscape/dark/accueil.png`],
      [`${out}/record/ipad-landscape/dark/agenda.png`, `${ROOT}/captures/ipad-landscape/dark/agenda.png`],
    ]);
  });
});

describe("a device's set-up, tried again while the device does not take it", () => {
  it("is tried again after a wait, a bounded number of times", () => {
    const waits: number[] = [];
    const answers = [false, false, true];
    expect(settled(() => answers.shift()!, { pause: (seconds) => waits.push(seconds) })).toBe(true);
    expect(waits).toEqual([10, 10]);
  });

  it("fails once its tries are spent, without a last wait", () => {
    const waits: number[] = [];
    let tried = 0;
    expect(settled(() => (tried++, false), { tries: 3, pause: (seconds) => waits.push(seconds) })).toBe(false);
    expect(tried).toBe(3);
    expect(waits).toHaveLength(2);
  });
});

describe("a Maestro command that does not end (run 43182114920: 2 h 06 min, until the job's limit)", () => {
  it("is stopped past its time, and has not ended well", () => {
    const started = Date.now();
    expect(ran(["sleep", "20"], { timeoutMs: 300 })).toBe(false);
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it("ends well, or not, as the command does", () => {
    expect(ran(["true"], { timeoutMs: 5_000 })).toBe(true);
    expect(ran(["false"])).toBe(false);
  });

  it("gives the preparation 15 minutes and a run's flows an hour, within the job's own limit", () => {
    expect(PREPARE_TIMEOUT_MS).toBe(15 * 60_000);
    expect(FLOWS_TIMEOUT_MS).toBe(60 * 60_000);
  });
});
