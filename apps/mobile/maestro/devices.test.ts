import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bootSetup, CI_HARDWARE, DEVICES, runsOn, SIMULATOR, STOP_PUSH_DAEMON, type Run } from "./devices";

const ids = (runs: Run[]) => runs.map((run) => `${run.device.id} ${run.theme} ${run.textSize}`);
const run = (device: string, theme: Run["theme"], textSize: Run["textSize"]) => {
  const found = Object.values(CI_HARDWARE)
    .flatMap((hardware) => runsOn(hardware.id))
    .find((each) => each.device.id === device && each.theme === theme && each.textSize === textSize);
  if (!found) throw new Error(`no run ${device} ${theme} ${textSize}`);
  return found;
};

describe("the devices the Maestro flows run on (#705)", () => {
  it("covers a small phone, a phone with a Dynamic Island, the iPad in landscape and portrait, an Android tablet and a foldable open and closed", () => {
    expect(DEVICES.map((device) => device.id)).toEqual([
      "iphone-se",
      "iphone-15",
      "ipad-landscape",
      "ipad-portrait",
      "android-tablet",
      "foldable-unfolded",
      "foldable-folded",
    ]);
  });

  it("boots one simulator or emulator per CI job, on its platform", () => {
    expect(Object.values(CI_HARDWARE).map(({ id, platform }) => `${platform} ${id}`)).toEqual([
      "ios iphone-se",
      "ios iphone-15",
      "ios ipad",
      "android android-tablet",
      "android android-foldable",
    ]);
    expect(CI_HARDWARE.ipad.model).toBe("iPad Pro 13-inch (M4)");
    expect(CI_HARDWARE["android-foldable"].model).toBe("pixel_fold");
  });

  it("runs every flow once in the light theme, then the key screens again in the dark theme and at the largest system text", () => {
    expect(ids(runsOn("ipad"))).toEqual([
      "ipad-landscape light default",
      "ipad-landscape dark default",
      "ipad-landscape light largest",
      "ipad-portrait light default",
      "ipad-portrait dark default",
      "ipad-portrait light largest",
    ]);
    expect(run("iphone-se", "light", "default").tags).toEqual(["flow", "key-screens"]);
    expect(run("iphone-se", "dark", "default").tags).toEqual(["key-screens"]);
    expect(run("iphone-se", "light", "largest").tags).toEqual(["key-screens"]);
  });

  // Criterion 2 of #1333: « Vers le coach » on an iPhone SE and an iPhone 15, light and dark. The iPhone 15 (a Dynamic
  // Island, a home indicator: the coach box's foot above it) runs that flow alone, in each theme: no key screens, so no
  // reference captures of its own to keep.
  it("runs « Vers le coach » alone on the iPhone 15, in the light theme then the dark", () => {
    expect(CI_HARDWARE["iphone-15"].model).toBe("iPhone 15");
    expect(ids(runsOn("iphone-15"))).toEqual(["iphone-15 light default", "iphone-15 dark default"]);
    expect(run("iphone-15", "light", "default").tags).toEqual(["vers-le-coach"]);
    expect(run("iphone-15", "dark", "default").tags).toEqual(["vers-le-coach"]);
    expect(run("iphone-15", "dark", "default").layout).toBe("fullPage");
  });

  it("runs « Vers le coach » in the dark theme too where the panes open full page, after the key screens", () => {
    expect(run("iphone-se", "dark", "default").also).toEqual(["vers-le-coach"]);
    expect(run("foldable-folded", "dark", "default").also).toEqual(["vers-le-coach"]);
    expect(run("ipad-landscape", "dark", "default").also).toEqual([]);
    expect(run("iphone-se", "light", "largest").also).toEqual([]);
  });

  describe("the layout each run expects, as the shell lays the window out (src/shell/disposition.ts)", () => {
    it.each([
      ["iphone-se", "fullPage"],
      ["iphone-15", "fullPage"],
      ["ipad-landscape", "columns"],
      ["ipad-portrait", "columns"],
      ["android-tablet", "columns"],
      ["foldable-unfolded", "fullPage"],
      ["foldable-folded", "fullPage"],
    ])("%s lays out in %s at the default text size", (device, layout) => {
      expect(run(device, "light", "default").layout).toBe(layout);
    });

    it.each(["ipad-landscape", "ipad-portrait", "android-tablet"])("%s opens its columns full page at the largest text size", (device) => {
      expect(run(device, "light", "largest").layout).toBe("fullPage");
    });
  });

  describe("speaks French once booted, as the flows read the app's French labels", () => {
    it("sets an iOS simulator's language and region, then boots it again to take them, unless it booted in French", () => {
      expect(SIMULATOR).toBe("maestro");
      expect(bootSetup("ipad")).toEqual([
        [
          "sh",
          "-c",
          'if [ "$(xcrun simctl spawn maestro defaults read -g AppleLocale 2>/dev/null)" = fr_FR ] && xcrun simctl spawn maestro defaults read -g AppleLanguages 2>/dev/null | grep -q fr-FR; then exit 0; fi; ' +
            "echo '::warning::The simulator was not French: rebooted for its language, which slows its first run (#1170)' && " +
            "xcrun simctl spawn maestro defaults write -g AppleLanguages -array fr-FR && " +
            "xcrun simctl spawn maestro defaults write -g AppleLocale -string fr_FR && " +
            "xcrun simctl shutdown maestro && xcrun simctl boot maestro && xcrun simctl bootstatus maestro -b",
        ],
      ]);
    });

    it("sets an Android emulator's locale and restarts its framework, then waits for it", () => {
      expect(bootSetup("android-tablet")).toEqual([
        ["sh", "-c", "adb root || true"],
        ["adb", "wait-for-device"],
        ["adb", "shell", "setprop", "persist.sys.locale", "fr-FR"],
        ["adb", "shell", "setprop", "ctl.restart", "zygote"],
        ["adb", "wait-for-device"],
        ["adb", "shell", 'n=0; until [ "$(getprop sys.boot_completed)" = 1 ] && cmd uimode night >/dev/null 2>&1 && wm size >/dev/null 2>&1; do n=$((n + 1)); [ "$n" -gt 180 ] && exit 1; sleep 1; done; sleep 5'],
      ]);
    });
  });

  describe("sets the device up before the run", () => {
    // On the CI runner the simulator's push daemon cannot get its certificate and reconnects to APNs three times a
    // second, logging 780 lines a second, which the system's log daemons relay: a core of the runner's three, and the
    // iPad's stalls (#1326). The flows use no push notifications: it is stopped first, and checked gone, before each run,
    // and so after the reboot of a driver's recovery too (ios-driver-recovery.ts restores the run's set-up).
    it("stops an iOS simulator's push daemon first, then checks it is gone", () => {
      for (const device of ["iphone-se", "ipad-landscape", "ipad-portrait"]) {
        for (const theme of ["light", "dark"] as const) expect(run(device, theme, "default").setup[0]).toEqual(STOP_PUSH_DAEMON);
      }
      expect(STOP_PUSH_DAEMON).toEqual([
        "sh",
        "-c",
        [
          "xcrun simctl spawn booted launchctl disable system/com.apple.apsd",
          "xcrun simctl spawn booted launchctl bootout system/com.apple.apsd 2>/dev/null",
          // Gone: read the simulator's services first, a list that cannot be read failing the check.
          "services=$(xcrun simctl spawn booted launchctl list) && ! printf '%s\\n' \"$services\" | grep -q '[[:space:]]com\\.apple\\.apsd$'",
        ].join("; "),
      ]);
      for (const device of ["android-tablet", "foldable-folded"]) expect(run(device, "light", "default").setup).not.toContainEqual(STOP_PUSH_DAEMON);
    });

    // The command itself, run against a fake `xcrun` whose launchctl answers as the simulator's did on the runner.
    describe("the push daemon's stop, run", () => {
      /** Runs STOP_PUSH_DAEMON: `bootout` answering `bootout`, `list` printing `services` (or failing): its status. */
      function stop({ bootout, services }: { bootout: number; services: string | null }) {
        const dir = mkdtempSync(join(tmpdir(), "apsd-"));
        try {
          const xcrun = join(dir, "xcrun");
          writeFileSync(
            xcrun,
            `#!/bin/bash
case "$5" in
  disable) exit 0 ;;
  bootout) exit ${bootout} ;;
  list) ${services === null ? "exit 1" : `printf '%b\\n' ${JSON.stringify(services)}`} ;;
esac
`,
          );
          chmodSync(xcrun, 0o755);
          return spawnSync(STOP_PUSH_DAEMON[0]!, STOP_PUSH_DAEMON.slice(1), { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` } }).status;
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      }
      const others = "-\t0\tcom.apple.aps.tcpdump.en0\n4276\t0\tcom.apple.Maps.mapssyncd";

      it("ends well once apsd is gone, its other aps services left", () => {
        expect(stop({ bootout: 0, services: others })).toBe(0);
      });

      it("ends well when an earlier run had already stopped it, nothing left to boot out", () => {
        expect(stop({ bootout: 3, services: others })).toBe(0);
      });

      it("fails when apsd is still running", () => {
        expect(stop({ bootout: 0, services: `${others}\n1236\t0\tcom.apple.apsd` })).not.toBe(0);
      });

      it("fails when the simulator's services cannot be read", () => {
        expect(stop({ bootout: 0, services: null })).not.toBe(0);
      });
    });

    it("sets an iOS simulator's theme, text size and status bar", () => {
      expect(run("ipad-landscape", "dark", "default").setup).toEqual([
        STOP_PUSH_DAEMON,
        ["xcrun", "simctl", "ui", "booted", "appearance", "dark"],
        ["xcrun", "simctl", "ui", "booted", "content_size", "large"],
        ["xcrun", "simctl", "status_bar", "booted", "override", "--time", "09:41", "--batteryState", "charged", "--batteryLevel", "100", "--cellularBars", "4", "--wifiBars", "3"],
      ]);
      expect(run("iphone-se", "light", "largest").setup).toContainEqual(["xcrun", "simctl", "ui", "booted", "content_size", "accessibility-extra-extra-extra-large"]);
    });

    it("sets an Android emulator's theme, text size, status bar and fold", () => {
      const folded = run("foldable-folded", "dark", "default").setup;
      expect(folded).toContainEqual(["adb", "shell", "cmd", "uimode", "night", "yes"]);
      expect(folded).toContainEqual(["adb", "shell", "settings", "put", "system", "font_scale", "1.0"]);
      expect(folded).toContainEqual(["adb", "emu", "fold"]);
      expect(folded).toContainEqual(["adb", "shell", "am", "broadcast", "-a", "com.android.systemui.demo", "-e", "command", "clock", "-e", "hhmm", "0941"]);
      expect(run("foldable-unfolded", "light", "largest").setup).toEqual(
        expect.arrayContaining([
          ["adb", "shell", "cmd", "uimode", "night", "no"],
          ["adb", "shell", "settings", "put", "system", "font_scale", "2.0"],
          ["adb", "emu", "unfold"],
        ]),
      );
      expect(run("android-tablet", "light", "default").setup).not.toContainEqual(["adb", "emu", "fold"]);
    });
  });

  describe("what the flows read of the run (maestro --env)", () => {
    it("names the device, its theme, the layout it expects and where its captures are", () => {
      expect(run("ipad-portrait", "dark", "default").env).toEqual({
        DEVICE: "ipad-portrait",
        PLATFORM: "ios",
        THEME: "dark",
        TEXT_SIZE: "default",
        LAYOUT: "columns",
        ORIENTATION: "PORTRAIT",
        WINDOW: "full",
        CAPTURE_DIR: "ipad-portrait/dark",
      });
      expect(run("iphone-se", "light", "largest").env).toMatchObject({ CAPTURE_DIR: "iphone-se/light-largest-text", ORIENTATION: "PORTRAIT" });
      expect(run("android-tablet", "light", "default").env).toMatchObject({ ORIENTATION: "" });
    });
  });

  it("says which store's screenshots each device's captures stand for", () => {
    expect(Object.fromEntries(DEVICES.filter((device) => device.store).map((device) => [device.id, device.store]))).toEqual({
      "iphone-se": "App Store, iPhone 4,7 pouces",
      "ipad-landscape": "App Store, iPad 13 pouces",
      "ipad-portrait": "App Store, iPad 13 pouces",
      "android-tablet": "Google Play, tablette 10 pouces",
      "foldable-folded": "Google Play, téléphone",
    });
  });
});
