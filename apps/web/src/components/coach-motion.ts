import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

/**
 * The conversation's motion on a phone (#1330, ADR-0138), where a column (the side panel or the Work Pane) opens over it,
 * full screen: `rise`, closing a column toward the coach, the conversation, its Top Bar and its box rising from the bottom
 * over the column, which stays still under it; `fall`, opening the side panel again from the Top Bar, the conversation
 * going down to show the column under it. app.css draws them, on <html data-coach-motion>: 240 ms and 200 ms, a 120 ms
 * fade alone under reduced motion.
 */
export type CoachMotion = "rise" | "fall";

/**
 * Long enough for the longest motion, and a late frame: when no `animationend` comes (no CSS, or none applied). Counted
 * from the first frame drawn once the motion is set, not from the call: opening the side panel mounts it in the same task
 * that plays « fall », and on a slow device that task can outlast this delay; counted from the call, the motion would be
 * gone before any frame drew it, and never play.
 */
export const SETTLE_MS = 400;
/**
 * The keyframes app.css plays for each motion, with and without reduced motion: only their end ends it. Not any `coach-…`
 * name: a reply's word reveal (`coach-word-in`, #788) keeps running in the conversation behind the column, its events
 * bubbling up to <html>, and the motion this one replaced fires its own `animationcancel` once this one has started.
 */
const KEYFRAMES: Record<CoachMotion, readonly string[]> = {
  rise: ["coach-rise", "coach-fade-in"],
  fall: ["coach-fall", "coach-fade-out"],
};

/** What follows the motion playing: told each time one starts or ends. */
const watchers = new Set<() => void>();
const tell = () => {
  for (const watcher of watchers) watcher();
};
const watch = (watcher: () => void) => {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
};
const playing = (): CoachMotion | null => (document.documentElement.dataset.coachMotion as CoachMotion | undefined) ?? null;
const atRest = () => null;

/**
 * The motion playing, null at rest: for what moves with the conversation rather than with the column, the coach box held
 * at a column's foot (#1331), which goes back to the conversation while it rises or falls.
 */
export function useCoachMotion(): CoachMotion | null {
  return useSyncExternalStore(watch, playing, atRest);
}

/** Stops the motion playing, if one is, without what was to follow it. */
let stopPlaying: (() => void) | null = null;

/**
 * Plays `motion` on <html>; once it has played, `then` runs, its React updates drawn before the conversation leaves its
 * place over the column, so no frame shows the column back over it. Another motion stops this one, `then` left out.
 * Returns what stops it.
 */
export function playCoachMotion(motion: CoachMotion, then?: () => void): () => void {
  stopPlaying?.();
  const root = document.documentElement;
  root.dataset.coachMotion = motion;
  tell();
  const detach = () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    root.removeEventListener("animationend", ended);
    root.removeEventListener("animationcancel", ended);
    if (stopPlaying === cancel) stopPlaying = null;
  };
  const leave = () => {
    if (root.dataset.coachMotion !== motion) return;
    delete root.dataset.coachMotion;
    tell();
  };
  const finish = () => {
    detach();
    if (then) flushSync(then);
    leave();
  };
  const cancel = () => {
    detach();
    leave();
  };
  const ended = (event: AnimationEvent) => {
    if (KEYFRAMES[motion].includes(event.animationName)) finish();
  };
  root.addEventListener("animationend", ended);
  root.addEventListener("animationcancel", ended);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const frame = requestAnimationFrame(() => {
    timer = setTimeout(finish, SETTLE_MS);
  });
  stopPlaying = cancel;
  return () => {
    if (stopPlaying === cancel) cancel();
  };
}
