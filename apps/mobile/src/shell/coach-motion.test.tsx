import { act, renderHook, waitFor } from "@testing-library/react-native";
import { AccessibilityInfo, Animated, Easing } from "react-native";
import { coachMotionTiming, useConversationMotion, useReduceMotion } from "./coach-motion";

afterEach(() => jest.restoreAllMocks());

describe("the conversation's motion on a phone (ADR-0138, #1333)", () => {
  it("rises in 240 ms on cubic-bezier(.2, .8, .2, 1) and falls in 200 ms on cubic-bezier(.4, 0, 1, 1)", () => {
    const rise = coachMotionTiming("rise", false);
    const fall = coachMotionTiming("fall", false);
    expect(rise).toMatchObject({ duration: 240, moves: "translate" });
    expect(fall).toMatchObject({ duration: 200, moves: "translate" });
    // The same curves as Easing.bezier's, sampled.
    for (const t of [0.1, 0.25, 0.5, 0.75, 0.9]) {
      expect(rise.easing(t)).toBeCloseTo(Easing.bezier(0.2, 0.8, 0.2, 1)(t), 5);
      expect(fall.easing(t)).toBeCloseTo(Easing.bezier(0.4, 0, 1, 1)(t), 5);
    }
  });

  it("fades in 120 ms with « Réduire les animations », both ways", () => {
    expect(coachMotionTiming("rise", true)).toMatchObject({ duration: 120, moves: "opacity" });
    expect(coachMotionTiming("fall", true)).toMatchObject({ duration: 120, moves: "opacity" });
  });

  it("follows the system's « Réduire les animations », as it is and as it changes", async () => {
    jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(true);
    let changed: ((reduced: boolean) => void) | undefined;
    jest.spyOn(AccessibilityInfo, "addEventListener").mockImplementation((event, handler) => {
      if (event === "reduceMotionChanged") changed = handler as (reduced: boolean) => void;
      return { remove: () => {} } as ReturnType<typeof AccessibilityInfo.addEventListener>;
    });
    const { result } = await renderHook(() => useReduceMotion());
    await waitFor(() => expect(result.current).toBe(true));
    await act(() => changed?.(false));
    expect(result.current).toBe(false);
  });

  it("plays a motion, then what follows it; the conversation is drawn over the column meanwhile only", async () => {
    jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(false);
    const timing = jest.spyOn(Animated, "timing");
    const { result } = await renderHook(() => useConversationMotion(844));
    expect(result.current.playing).toBeNull();
    expect(result.current.style).toBeNull();

    const then = jest.fn();
    await act(() => result.current.play("rise", then));
    expect(timing).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ duration: 240, toValue: 1 }));
    await waitFor(() => expect(then).toHaveBeenCalledTimes(1));
    expect(result.current.playing).toBeNull();
    expect(result.current.style).toBeNull();
  });

  it("starts the rise from below the screen, or transparent with reduced motion", async () => {
    const reduced = jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(false);
    const playingStyle = async () => {
      const { result } = await renderHook(() => useConversationMotion(844));
      await act(async () => {});
      // Held at its start: a motion never ends here.
      jest.spyOn(Animated, "timing").mockReturnValueOnce({ start: () => {}, stop: () => {}, reset: () => {} } as unknown as Animated.CompositeAnimation);
      await act(() => result.current.play("rise"));
      expect(result.current.playing).toBe("rise");
      return JSON.parse(JSON.stringify(result.current.style)) as Record<string, unknown>;
    };
    expect(await playingStyle()).toMatchObject({ transform: [{ translateY: 844 }] });
    reduced.mockResolvedValue(true);
    const faded = await playingStyle();
    expect(faded).toMatchObject({ opacity: 0 });
    expect(faded.transform).toBeUndefined();
  });
});
