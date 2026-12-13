// @vitest-environment jsdom
import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderInFrench } from "@/design/testing";
import { JobOfferActionDock } from "./JobOfferActionDock";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh }) }));

/** The IntersectionObserver jsdom lacks: the test says when the action's place is in sight or out of it. */
let inSight: (visible: boolean) => void = () => {};
let observedRoot: Element | Document | null | undefined;
class FakeIntersectionObserver {
  constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    observedRoot = options?.root;
    inSight = (visible) => act(() => callback([{ isIntersecting: visible } as IntersectionObserverEntry], this as unknown as IntersectionObserver));
  }
  observe() {}
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
  refresh.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderDock(applicationHref: string | null = null) {
  return renderInFrench(
    <div className="work-pane-body">
      <JobOfferActionDock jobOfferId="offer-1" profileId="profile-1" applicationHref={applicationHref}>
        <section>
          <h3>Texte de l'offre</h3>
          <p>Une offre inventée, assez longue pour défiler.</p>
        </section>
      </JobOfferActionDock>
    </div>,
  );
}

const save = () => screen.getByRole("button", { name: /Enregistrer en candidature|Enregistrement/ });
const docked = (element: HTMLElement) => element.closest(".job-offer-action--docked") !== null;

describe("a Job Offer's action docked at the bottom while its text is read (#1377)", () => {
  it("stays in its place under the Match Score, before the text, while that place is in sight", () => {
    const { container } = renderDock();
    inSight(true);

    expect(docked(save())).toBe(false);
    expect(save().compareDocumentPosition(screen.getByText("Texte de l'offre")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelector(".job-offer-action--docked")).toBeNull();
    // It watches what scrolls: the Work Pane's body.
    expect(observedRoot).toBe(container.querySelector(".work-pane-body"));
  });

  it("is docked after the text once its place scrolls out of sight, one action only, and back in its place when it returns", () => {
    renderDock();
    inSight(false);

    expect(screen.getAllByRole("button", { name: "Enregistrer en candidature" })).toHaveLength(1);
    expect(docked(save())).toBe(true);
    expect(screen.getByText("Texte de l'offre").compareDocumentPosition(save()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    inSight(true);
    expect(screen.getAllByRole("button", { name: "Enregistrer en candidature" })).toHaveLength(1);
    expect(docked(save())).toBe(false);
  });

  it("keeps « Enregistrement… » and the error from one place to the other", async () => {
    let answer: (response: Response) => void = () => {};
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => (answer = resolve))));
    renderDock();
    inSight(false);
    await userEvent.setup().click(save());
    expect(save().textContent).toBe("Enregistrement…");

    inSight(true);
    expect(save().textContent).toBe("Enregistrement…");
    expect((save() as HTMLButtonElement).disabled).toBe(true);

    await act(async () => answer(new Response("{}", { status: 500 })));
    inSight(false);
    expect(save().textContent).toBe("Enregistrer en candidature");
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(docked(screen.getByRole("alert"))).toBe(true);
  });

  it("refreshes the page once saved, from the docked action as from its place", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ id: "application-1" }), { status: 201 })));
    renderDock();
    inSight(false);
    await userEvent.setup().click(save());

    expect(refresh).toHaveBeenCalledOnce();
  });

  it("once the Job Offer is followed, docks « Voir ma candidature » the same way", () => {
    renderDock("/candidatures/application-1");
    inSight(false);

    const link = screen.getByRole("link", { name: "Voir ma candidature" });
    expect(link.getAttribute("href")).toBe("/candidatures/application-1");
    expect(docked(link)).toBe(true);
    expect(screen.queryByRole("button", { name: "Enregistrer en candidature" })).toBeNull();
  });

  it("takes the keyboard focus with it from one place to the other", () => {
    renderDock();
    inSight(true);
    save().focus();

    inSight(false);
    expect(docked(save())).toBe(true);
    expect(document.activeElement).toBe(save());

    inSight(true);
    expect(docked(save())).toBe(false);
    expect(document.activeElement).toBe(save());
  });
});
