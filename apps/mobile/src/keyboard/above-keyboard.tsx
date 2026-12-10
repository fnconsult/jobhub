import { useRef, useState, type ComponentRef, type ReactNode } from "react";
import { KeyboardAvoidingView, View, type LayoutChangeEvent } from "react-native";

/**
 * The content laid out again in the room left above the keyboard, on both systems: Android draws the app edge to edge
 * (Android 15, React Native's default), under the keyboard, which then no longer resizes the window; on the Android
 * tablet the conversation's box and its « Envoyer » stayed under the keyboard while a message was typed (#705).
 */
const BEHAVIOR = "padding";

/**
 * What stays above the system's keyboard while it is up. The signed-in app's pages (src/app/_layout.tsx) and the screens
 * before them, sign-in and its second step (GateScreen), so a field and the button after it are never under the keyboard.
 *
 * React Native's KeyboardAvoidingView reckons the keyboard's overlap from its own frame, relative to what holds it, and
 * the keyboard's top, in the window: the pages sit under the Top Bar, and it left the keyboard as much of them as the
 * bar is high (an iPhone SE's conversation box went half under the keyboard). Its offset is where it sits in the window.
 * `fill`: it takes the room it is given (a page); without, only its content's (the coach box at a full page's foot, #1333),
 * and gives some back when that is more than the room left above the keyboard: the box's own `aboveBox` (the help's
 * articles found while typing) then scrolls and shrinks, and the box and its « Envoyer » stay on the screen. Grown
 * freely, the articles found for « fiche » pushed the box under a folded foldable's keyboard (#1333, Maestro).
 */
export function AboveKeyboard({ testID, fill = true, children }: { testID?: string; fill?: boolean; children: ReactNode }) {
  const frame = useRef<ComponentRef<typeof View>>(null);
  const [offset, setOffset] = useState(0);
  const placed = (event: LayoutChangeEvent) => {
    const { y } = event.nativeEvent.layout;
    frame.current?.measureInWindow((_x, top) => setOffset((current) => (current === top - y ? current : top - y)));
  };
  return (
    <View ref={frame} style={fill ? FILL : SHRINK}>
      <KeyboardAvoidingView testID={testID} style={fill ? FILL : SHRINK} behavior={BEHAVIOR} keyboardVerticalOffset={offset} onLayout={placed}>
        {children}
      </KeyboardAvoidingView>
    </View>
  );
}
const FILL = { flex: 1 } as const;
const SHRINK = { flexShrink: 1 } as const;
