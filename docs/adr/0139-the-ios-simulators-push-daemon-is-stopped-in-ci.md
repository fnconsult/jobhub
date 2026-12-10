# The iOS simulator's push daemon is stopped in CI

Status: accepted (#1326). Applies to the `mobile-e2e` workflow only; nothing changes for the app or for Candidates.

On GitHub's macOS runner the simulator cannot get its push daemon, `apsd`, a push certificate (« Client is not supported »). `apsd` then reconnects to Apple's push servers about 3.3 times a second and writes some 780 log lines a second, which `diagnosticd`, `log` and `notifyd` relay: the 3-core runner had no idle CPU 74 to 83 % of the time. The iPad stalled for tens of seconds, so the Maestro flows failed at random (a screen not reached in 30 s, Maestro's XCTest driver lost).

## Decision

At the start of each iOS run's set-up, `STOP_PUSH_DAEMON` (`apps/mobile/maestro/devices.ts`) disables `apsd`, stops it and checks it is gone; it runs again after a simulator reboot. No test, wait or assertion is loosened to absorb the load.

## Considered options

- **Longer waits and retries**: hides the cause and slows every run.
- **A larger runner**: costs more and does not stop the loop.

## Consequences

- The flows must not rely on push notifications; the app's push registration is tested elsewhere (#699).
- `host-load.sh` and `server-timing.mjs` stay on to show the next stall; how to read them is in `docs/ops/mobile.md`.
