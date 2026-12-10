import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, type EasingFunction, type ViewStyle } from "react-native";

/**
 * The conversation's motion where the panes open full page (below 64rem, ADR-0138, #1333), as the web's coach-motion.ts:
 * `rise`, a full page closing toward the coach (« Vers le coach », Android's back, Échap, the grab handle, sending from
 * its foot), the conversation and its Top Bar rising from the bottom over the column, which stays still under it until
 * it has risen (ADR-0140); `fall`, the Fiche or Activité opened again from the Top Bar, the conversation going down to
 * show the column under it.
 */
export type CoachMotion = "rise" | "fall";

/** How a motion plays: how long, on which curve, and what moves (the conversation, or only its opacity). */
export type CoachMotionTiming = { duration: number; easing: EasingFunction; moves: "translate" | "opacity" };

const RISE: CoachMotionTiming = { duration: 240, easing: Easing.bezier(0.2, 0.8, 0.2, 1), moves: "translate" };
const FALL: CoachMotionTiming = { duration: 200, easing: Easing.bezier(0.4, 0, 1, 1), moves: "translate" };
/** « Réduire les animations »: nothing slides, a fade. */
const FADE: CoachMotionTiming = { duration: 120, easing: Easing.linear, moves: "opacity" };

/** How `motion` plays: 240 ms up, 200 ms down; a 120 ms fade either way with reduced motion. */
export function coachMotionTiming(motion: CoachMotion, reduced: boolean): CoachMotionTiming {
  return reduced ? FADE : motion === "rise" ? RISE : FALL;
}

/** Whether the system asks for less motion (« Réduire les animations » on iOS, « Supprimer les animations » on Android). */
export function useReduceMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let current = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (current) setReduced(enabled);
    });
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced);
    return () => {
      current = false;
      subscription.remove();
    };
  }, []);
  return reduced;
}

type Playing = { motion: CoachMotion; moves: CoachMotionTiming["moves"] };

/**
 * The conversation's motion: `play` starts one (another one playing stops, what was to follow it left out), then runs
 * `then`; `playing` is the one under way, null at rest; `style`, while one plays, draws the conversation over the column
 * where it is in the motion (`distance`, the window's height, is how far it travels), null at rest. Driven on the native
 * side: what the reply under way does on the JavaScript thread does not hold it up.
 */
export function useConversationMotion(distance: number) {
  const reduced = useReduceMotion();
  const [progress] = useState(() => new Animated.Value(0));
  const [playing, setPlaying] = useState<Playing | null>(null);
  const running = useRef<Animated.CompositeAnimation | null>(null);

  const play = useCallback(
    (motion: CoachMotion, then?: () => void) => {
      running.current?.stop();
      const timing = coachMotionTiming(motion, reduced);
      progress.setValue(0);
      setPlaying({ motion, moves: timing.moves });
      const animation = Animated.timing(progress, { toValue: 1, duration: timing.duration, easing: timing.easing, useNativeDriver: true });
      running.current = animation;
      animation.start(({ finished }) => {
        if (running.current !== animation) return;
        running.current = null;
        if (!finished) return setPlaying(null);
        // Batched with what follows: no frame shows the column back over the conversation.
        setPlaying(null);
        then?.();
      });
    },
    [progress, reduced],
  );
  useEffect(() => () => running.current?.stop(), []);

  const style = useMemo<Animated.WithAnimatedObject<ViewStyle> | null>(() => {
    if (!playing) return null;
    const from = playing.motion === "rise" ? 0 : 1;
    const to = 1 - from;
    if (playing.moves === "opacity") return { opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [from, to] }) };
    return { transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [(1 - from) * distance, (1 - to) * distance] }) }] };
  }, [playing, progress, distance]);

  return { playing: playing?.motion ?? null, play, style };
}
