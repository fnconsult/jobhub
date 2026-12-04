// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it } from "vitest";
import { renderInFrench } from "@/design/testing";
import { AiBadge, CoachComposer, SendButton } from "./CoachBox";

describe("the message box's actions (#933, #1249)", () => {
  it("names Send with the page's own words, the Enter key drawn beside them", () => {
    renderInFrench(<SendButton label="Envoyer" />);
    const send = screen.getByRole("button", { name: "Envoyer" });
    expect(send.getAttribute("type")).toBe("submit");
    expect(send.querySelector("svg")).not.toBeNull();
    expect(send.querySelector(".composer-label")?.textContent).toBe("Envoyer");
  });

  it("says « Envoyer au coach » by default", () => {
    renderInFrench(<SendButton />);
    expect(screen.getByRole("button", { name: "Envoyer au coach" })).toBeTruthy();
  });

  it("an AI badge that opens nothing keeps its words for screen readers and « IA » for the eye once shrunk", () => {
    renderInFrench(
      <CoachComposer inputRef={createRef()} writing={false} textarea={<textarea aria-label="Votre message" />} badge={<AiBadge label="Assistant IA" />} action={<SendButton label="Envoyer" />} />,
    );
    const badge = document.querySelector(".coach-panel-composer-inline .coach-panel-badge")!;
    expect(badge.tagName).toBe("SPAN");
    expect(badge.querySelector(".composer-label")?.textContent).toBe("Assistant IA");
    const short = badge.querySelector(".composer-short")!;
    expect(short.textContent).toBe("IA");
    expect(short.getAttribute("aria-hidden")).toBe("true");
  });
});
