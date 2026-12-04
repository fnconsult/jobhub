// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DossierBuildingNotice } from "./DossierBuildingNotice";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const BUILT = { status: "built", dossier: { builtAt: "2026-12-03T10:00:00.000Z" } };

describe("« Recherche en cours » on a Company Dossier being built (#1221 review)", () => {
  let answers: unknown[];
  let asked: string[];

  beforeEach(() => {
    vi.useFakeTimers();
    refresh.mockClear();
    asked = [];
    answers = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(url);
        return new Response(JSON.stringify(answers.shift() ?? { status: "building" }), { status: 200 });
      }),
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const tick = async (ms: number) => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  };

  it("asks the dossier's state while it is built, and shows it once built without reloading the page", async () => {
    answers = [{ status: "building" }, BUILT];
    render(<DossierBuildingNotice url="/api/x/company-dossier" since={null} text="Recherche en cours" />);
    expect(screen.getByRole("status").textContent).toBe("Recherche en cours");

    await tick(3_000);
    expect(asked).toEqual(["/api/x/company-dossier"]);
    expect(refresh).not.toHaveBeenCalled();
    await tick(3_000);
    expect(asked).toHaveLength(2);
    expect(refresh).toHaveBeenCalledTimes(1);
    // Done: asked no more.
    await tick(30_000);
    expect(asked).toHaveLength(2);
  });

  it("waits, for an outdated dossier built again, for a newer one than the one shown", async () => {
    answers = [{ status: "built", dossier: { builtAt: "2026-08-01T10:00:00.000Z" } }, BUILT];
    render(<DossierBuildingNotice url="/api/x/company-dossier" since="2026-08-01T10:00:00.000Z" text="Recherche en cours" />);

    await tick(3_000);
    expect(refresh).not.toHaveBeenCalled();
    await tick(3_000);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("stops asking once it is gone from the page", async () => {
    const { unmount } = render(<DossierBuildingNotice url="/api/x/company-dossier" since={null} text="Recherche en cours" />);
    await tick(3_000);
    unmount();
    await tick(30_000);
    expect(asked).toHaveLength(1);
    expect(refresh).not.toHaveBeenCalled();
  });
});
