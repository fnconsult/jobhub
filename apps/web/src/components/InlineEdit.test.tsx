// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GrowingTextarea } from "./InlineEdit";

/** jsdom lays nothing out: a text measures 7px per character, as a browser's span would give it a width. */
function measureSevenPerCharacter() {
  return vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return { width: (this.textContent ?? "").length * 7, height: 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
  });
}

describe("GrowingTextarea", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("with fitWidth, gives its title field and itself the width of its text on one line, its padding and borders added", () => {
    measureSevenPerCharacter();
    render(
      <div className="title-field">
        <h1>
          <GrowingTextarea aria-label="Nom" fitWidth value="HEAD OF BU / PROFESSIONAL SERVICES" style={{ padding: "4px 8px", border: "1px solid" }} onChange={() => {}} />
        </h1>
      </div>,
    );

    // 34 characters × 7px, 2 × 8px of padding, 2 × 1px of border, and a pixel for rounding.
    const field = screen.getByRole("textbox", { name: "Nom" });
    expect(field.style.getPropertyValue("--fit-width")).toBe("257px");
    expect(field.closest<HTMLElement>(".title-field")!.style.getPropertyValue("--fit-width")).toBe("257px");
  });

  it("follows the text as it changes", () => {
    measureSevenPerCharacter();
    const { rerender } = render(<GrowingTextarea aria-label="Nom" fitWidth value="Courte" onChange={() => {}} />);
    rerender(<GrowingTextarea aria-label="Nom" fitWidth value="Un nom bien plus long" onChange={() => {}} />);

    expect(screen.getByRole("textbox", { name: "Nom" }).style.getPropertyValue("--fit-width")).toBe(`${21 * 7 + 1}px`);
  });

  it("without fitWidth, leaves its width to the page", () => {
    measureSevenPerCharacter();
    render(<GrowingTextarea aria-label="Résumé" value="Un texte" onChange={() => {}} />);

    expect(screen.getByRole("textbox", { name: "Résumé" }).style.getPropertyValue("--fit-width")).toBe("");
  });
});
