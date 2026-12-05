// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderInFrench } from "@/design/testing";
import { SignInForm } from "./SignInForm";
import { SignInMethods } from "./SignInMethods";

vi.mock("@/auth/client", () => ({ authClient: { signIn: { magicLink: vi.fn(), emailOtp: vi.fn(), social: vi.fn() }, linkSocial: vi.fn() } }));

const PROVIDERS = [
  { id: "google", displayName: "Google" },
  { id: "apple", displayName: "Apple" },
  { id: "microsoft", displayName: "Microsoft" },
];

/** No image, no Entity Logo, no drawing in the buttons: their name in text only. */
function expectNoLogo(button: HTMLElement) {
  expect(button.querySelector("img, svg, .ds-entity-logo, .ds-entity-name"), button.textContent!).toBeNull();
}

// The product owner's decision Q1 (ADR-0126 point 5, #1271): vendors' logos everywhere but on the sign-in buttons.
describe("the sign-in buttons keep their name alone, with no logo (ADR-0126 point 5)", () => {
  it("« Continuer avec Google / Apple / Microsoft » on the sign-in page", () => {
    renderInFrench(<SignInForm providers={PROVIDERS} callbackURL="/compte" errorURL="/connexion" />);
    for (const name of ["Google", "Apple", "Microsoft"]) expectNoLogo(screen.getByRole("button", { name: `Continuer avec ${name}` }));
  });

  it("the providers a Candidate may link, on Compte › Connexion", () => {
    renderInFrench(<SignInMethods linked={[PROVIDERS[0]!]} linkable={PROVIDERS.slice(1)} failed={false} />);
    const buttons = screen.getAllByRole("button");
    expect(buttons.length).toBeGreaterThanOrEqual(2);
    for (const button of buttons) expectNoLogo(button);
    expect(document.querySelector(".ds-entity-logo")).toBeNull();
  });
});
