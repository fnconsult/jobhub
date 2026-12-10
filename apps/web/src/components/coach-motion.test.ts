// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type CoachMotion, playCoachMotion, SETTLE_MS, useCoachMotion } from "./coach-motion";

const root = () => document.documentElement;
const motion = () => root().dataset.coachMotion;
/** The first frame after the motion is set (the fake timers draw one every 16 ms), then the fallback's whole delay. */
const FRAME_THEN_SETTLE_MS = 16 + SETTLE_MS;

/** An `animationend` or `animationcancel` of `name`, fired on `target` and bubbling up to <html>, as a browser does. */
function animation(type: "animationend" | "animationcancel", name: string, target: Element) {
  const event = new Event(type, { bubbles: true });
  Object.defineProperty(event, "animationName", { value: name });
  target.dispatchEvent(event);
}

/** The keyframes app.css plays for each motion, with and without reduced motion. */
const KEYFRAMES: Record<CoachMotion, readonly string[]> = {
  rise: ["coach-rise", "coach-fade-in"],
  fall: ["coach-fall", "coach-fade-out"],
};

describe("playCoachMotion: only the motion's own keyframes end it (#1330, ADR-0138)", () => {
  let page: HTMLElement;
  let word: HTMLElement;

  beforeEach(() => {
    vi.useFakeTimers();
    page = document.createElement("main");
    page.className = "page";
    word = document.createElement("span");
    word.className = "coach-word";
    page.append(word);
    document.body.append(page);
  });
  afterEach(() => {
    vi.useRealTimers();
    page.remove();
    delete root().dataset.coachMotion;
  });

  for (const played of ["rise", "fall"] as const) {
    for (const type of ["animationend", "animationcancel"] as const)
      it(`a reply's word reveal (coach-word-in) behind the column, its ${type}, does not end « ${played} »`, () => {
        const then = vi.fn();
        playCoachMotion(played, then);

        animation(type, "coach-word-in", word);

        expect(then).not.toHaveBeenCalled();
        expect(motion()).toBe(played);
      });

    for (const name of KEYFRAMES[played])
      it(`« ${played} » ends on its own ${name}, then runs what follows`, () => {
        const then = vi.fn();
        playCoachMotion(played, then);

        animation("animationend", name, page);

        expect(then).toHaveBeenCalledOnce();
        expect(motion()).toBeUndefined();
      });
  }

  it("the cancel of the motion it replaces does not end the new one: « fall » outlives the cancelled coach-rise", () => {
    const thenRise = vi.fn();
    const thenFall = vi.fn();
    playCoachMotion("rise", thenRise);
    playCoachMotion("fall", thenFall);

    animation("animationcancel", "coach-rise", page);

    expect(thenRise).not.toHaveBeenCalled();
    expect(thenFall).not.toHaveBeenCalled();
    expect(motion()).toBe("fall");
  });

  it("with no animationend at all, the motion still ends once it has had time to play", () => {
    const then = vi.fn();
    playCoachMotion("rise", then);

    vi.advanceTimersByTime(FRAME_THEN_SETTLE_MS);

    expect(then).toHaveBeenCalledOnce();
    expect(motion()).toBeUndefined();
  });

  it("a long task before the first frame (the side panel mounting as « fall » starts) does not end it unplayed", () => {
    let drawFrame: FrameRequestCallback = () => {};
    const frames = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      drawFrame = callback;
      return 1;
    });
    const then = vi.fn();
    playCoachMotion("fall", then);

    // No frame drawn yet: however long it takes, the motion is still there for the first frame to start it.
    vi.advanceTimersByTime(SETTLE_MS * 3);
    expect(then).not.toHaveBeenCalled();
    expect(motion()).toBe("fall");

    drawFrame(performance.now());
    vi.advanceTimersByTime(SETTLE_MS);
    expect(then).toHaveBeenCalledOnce();
    expect(motion()).toBeUndefined();
    frames.mockRestore();
  });
});

describe("useCoachMotion: the motion playing, for what moves with the conversation (#1331)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    delete root().dataset.coachMotion;
  });

  it("is null at rest, the motion while it plays, null again once it has played", () => {
    const { result } = renderHook(() => useCoachMotion());
    expect(result.current).toBeNull();

    act(() => {
      playCoachMotion("rise");
    });
    expect(result.current).toBe("rise");

    act(() => {
      vi.advanceTimersByTime(FRAME_THEN_SETTLE_MS);
    });
    expect(result.current).toBeNull();
  });

  it("follows a motion replaced by another, and one stopped", () => {
    const { result } = renderHook(() => useCoachMotion());

    act(() => {
      playCoachMotion("rise");
    });
    let stop = () => {};
    act(() => {
      stop = playCoachMotion("fall");
    });
    expect(result.current).toBe("fall");

    act(() => stop());
    expect(result.current).toBeNull();
  });
});
