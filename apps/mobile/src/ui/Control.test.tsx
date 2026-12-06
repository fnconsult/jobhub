import { screen } from "@testing-library/react-native";
import { Plus } from "lucide-react-native";
import { StyleSheet } from "react-native";
import { renderInApp, setWindow } from "../testing";
import { Control, PILL } from "./Control";

// A folded foldable at the largest text size: « Ajouter une candidature » ran past the right edge of the suggestions,
// its end cut (#705, the foldable's key screens). Its words wrap within the room it has, as any text does.
describe("Control, its words wider than the room it has (#705)", () => {
  beforeEach(() => setWindow({ width: 412, height: 800, fontScale: 2 }));

  it("is never wider than what holds it, and its words wrap within it", async () => {
    await renderInApp(<Control label="Ajouter une candidature" icon={Plus} look="secondary" onPress={() => {}} />);
    const button = screen.getByRole("button", { name: "Ajouter une candidature" });
    expect(StyleSheet.flatten(button.props.style)).toMatchObject({ maxWidth: "100%" });
    const words = screen.getByText("Ajouter une candidature");
    expect(StyleSheet.flatten(words.parent!.props.style)).toMatchObject({ flexShrink: 1 });
  });

  // « Me connecter avec ce code », on four lines on an iPhone SE at iOS's largest, was drawn as a circle by the pill's
  // 999 radius, the ends of its words outside it, white on white (#705).
  it("keeps a 44 pt pill's ends when its words wrap, not a circle around them", async () => {
    await renderInApp(<Control label="Me connecter avec ce code" look="primary" onPress={() => {}} />);
    const button = screen.getByRole("button", { name: "Me connecter avec ce code" });
    expect(PILL).toBe(22);
    expect(StyleSheet.flatten(button.props.style)).toMatchObject({ borderRadius: PILL, minHeight: 44 });
  });
});

// The Interview form's button is named as the form's title, « Ajouter l'entretien »: the e2e flows find it by its id.
describe("Control, its id for the e2e flows (#705)", () => {
  it("carries the testID its caller gives", async () => {
    await renderInApp(<Control testID="interview-submit" label="Ajouter l'entretien" look="primary" onPress={() => {}} />);
    expect(screen.getByTestId("interview-submit")).toBe(screen.getByRole("button", { name: "Ajouter l'entretien" }));
  });
});

describe("Control naming a site, its logo before its words (ADR-0126, #1267)", () => {
  beforeEach(() => setWindow({ width: 390, height: 844, fontScale: 1 }));

  it("draws the entity's logo where its icon would be, hidden from screen readers", async () => {
    await renderInApp(<Control label="Voir sur indeed.fr" entity={{ name: "indeed.fr", domain: "indeed.fr" }} onPress={() => {}} />);
    expect(screen.getByRole("button", { name: "Voir sur indeed.fr" })).toBeTruthy();
    expect(screen.getByTestId("entity-logo-image", { includeHiddenElements: true }).props.source.uri).toMatch(/\/logos\/d\/indeed\.fr\.png\?s=128$/);
    expect(screen.queryByTestId("entity-logo")).toBeNull();
  });
});
