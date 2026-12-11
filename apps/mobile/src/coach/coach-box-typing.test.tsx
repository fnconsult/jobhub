import { screen, userEvent, within } from "@testing-library/react-native";
import { AccessibilityInfo, Text } from "react-native";
import { Shell } from "../shell/Shell";
import { renderInApp, setWindow } from "../testing";
import { CoachConversation } from "./CoachConversation";
import { fakeCoachWeb } from "./testing";

/**
 * React Native's TextInput as it keeps a controlled value (react-native 0.88, TextInput.js): each keystroke updates its
 * own state (the text native has); in the commit that follows, a `value` that differs is written back to native, the
 * keystroke's event count with it, so native takes it. A `value` a commit late writes the keystroke away: on CI's iPhones
 * « E2E Depuis la fiche » typed in the box at the Fiche's foot became « E2E Depuis la fihec » (#1333, run 48669239736).
 * Jest's own mock keeps no such state: this one does, and lists what it wrote back.
 */
jest.mock("react-native/Libraries/Components/TextInput/TextInput", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const writtenBack: string[] = [];
  const TextInput = React.forwardRef(function TextInput(props: { value?: string; onChangeText?: (text: string) => void; [prop: string]: unknown }, ref) {
    const [lastNativeText, setLastNativeText] = React.useState(props.value);
    React.useImperativeHandle(ref, () => ({ focus() {}, blur() {}, clear() {}, isFocused: () => false }));
    React.useLayoutEffect(() => {
      if (typeof props.value === "string" && props.value !== lastNativeText) {
        writtenBack.push(props.value);
        setLastNativeText(props.value);
      }
    }, [props.value, lastNativeText]);
    const onChangeText = (text: string) => {
      setLastNativeText(text);
      props.onChangeText?.(text);
    };
    return React.createElement("TextInput", { ...props, onChangeText });
  });
  return { __esModule: true, default: Object.assign(TextInput, { writtenBack }) };
});

const writtenBack = (jest.requireMock("react-native/Libraries/Components/TextInput/TextInput") as { default: { writtenBack: string[] } }).default.writtenBack;

beforeEach(() => {
  writtenBack.length = 0;
  jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

const PHONE = { width: 390, height: 844 };

async function renderApplication() {
  setWindow(PHONE);
  await renderInApp(
    <Shell page={{ key: "/candidatures/a1", pane: "fiche", title: "Aéroline" }} paneContent={<Text>Contenu de la Fiche</Text>} sidebar={() => null} onNewConversation={() => {}}>
      <CoachConversation conversationId={null} subject={{ kind: "application", id: "a1" }} route="/candidatures/a1" />
    </Shell>,
    fakeCoachWeb().client,
  );
}

describe("typing in an object's coach box (#1333)", () => {
  it("never writes a keystroke away in the conversation", async () => {
    await renderApplication();
    await userEvent.setup().type(screen.getByLabelText("Votre message"), "E2E Depuis la fiche");
    expect(screen.getByLabelText("Votre message")).toHaveDisplayValue("E2E Depuis la fiche");
    expect(writtenBack).toEqual([]);
  });

  it("never writes a keystroke away at the foot of the Fiche, the help's suggestions coming as it is typed", async () => {
    await renderApplication();
    const user = userEvent.setup();
    await user.press(screen.getByRole("button", { name: "Fiche" }));
    const foot = await screen.findByTestId("column-foot");
    await user.type(within(foot).getByLabelText("Votre message"), "E2E Depuis la fiche");
    expect(await within(foot).findByText("Dans l'aide, sans IA")).toBeOnTheScreen();
    expect(within(foot).getByLabelText("Votre message")).toHaveDisplayValue("E2E Depuis la fiche");
    expect(writtenBack).toEqual([]);
  });
});
