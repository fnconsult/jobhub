import { fireEvent, screen, userEvent } from "@testing-library/react-native";
import type { TestInstance } from "test-renderer";
import { ActionSheetIOS } from "react-native";

/**
 * iOS's action sheet, which the compact Top Bar's « … » opens (#899), answered as a person would: `choose`, one of its
 * entries' words, or nothing (it stays open). Returns what each sheet offered, its « Annuler » last.
 */
export function answerActionSheet(choose?: string): string[][] {
  const offered: string[][] = [];
  jest.spyOn(ActionSheetIOS, "showActionSheetWithOptions").mockImplementation((options, callback) => {
    offered.push(options.options);
    if (choose !== undefined && options.options.includes(choose)) callback(options.options.indexOf(choose));
  });
  return offered;
}

/** Chooses `label` under the compact Top Bar's « … » (« Autres actions »), on iOS. */
export async function chooseFromMoreActions(label: string) {
  const offered = answerActionSheet(label);
  await userEvent.setup().press(screen.getByRole("button", { name: "Autres actions" }));
  expect(offered.at(-1)).toContain(label);
}

/**
 * A finger on `element` moved `dy` points down (up when negative) and lifted, as React Native's responder system tells a
 * PanResponder: its grant, one move and its release, each with the touch history it reads.
 */
export async function swipe(element: TestInstance, dy: number) {
  const touch = (y: number, at: number, previous: { y: number; at: number }) => ({
    touchActive: true,
    startPageX: 100,
    startPageY: 500,
    startTimeStamp: 1,
    currentPageX: 100,
    currentPageY: y,
    currentTimeStamp: at,
    previousPageX: 100,
    previousPageY: previous.y,
    previousTimeStamp: previous.at,
  });
  const history = (y: number, at: number, previous: { y: number; at: number }) => ({
    touchHistory: { numberActiveTouches: 1, indexOfSingleActiveTouch: 0, mostRecentTimeStamp: at, touchBank: [touch(y, at, previous)] },
    nativeEvent: { pageX: 100, pageY: y, touches: [], changedTouches: [] },
  });
  const start = { y: 500, at: 1 };
  await fireEvent(element, "startShouldSetResponder", history(500, 1, start));
  await fireEvent(element, "responderGrant", history(500, 1, start));
  await fireEvent(element, "responderMove", history(500 + dy, 2, start));
  await fireEvent(element, "responderRelease", { ...history(500 + dy, 3, { y: 500 + dy, at: 2 }), touchHistory: { ...history(500 + dy, 3, { y: 500 + dy, at: 2 }).touchHistory, numberActiveTouches: 0 } });
}
