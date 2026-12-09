// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HEADER_FOLD_KEYS, useHeaderFold, useOfferBoxHeaderFold } from "./header-fold";

/** A screen `width` px wide (1rem = 16px), its media queries answered as the browser would. */
function screenOf(width: number) {
  vi.stubGlobal("matchMedia", (query: string) => {
    const rem = Number(/width < (\d+)rem/.exec(query)?.[1]);
    return { matches: Number.isFinite(rem) && width < rem * 16, addEventListener: () => {}, removeEventListener: () => {} };
  });
}

describe("the Boîte de réception's header folded behind the filter icon on a computer or an iPad (#1312)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("is folded by default on an iPad held upright, unfolded on a computer or an iPad held sideways", () => {
    screenOf(768);
    expect(renderHook(() => useOfferBoxHeaderFold("c1")).result.current.fold).toBe("folded");
    screenOf(1024);
    expect(renderHook(() => useOfferBoxHeaderFold("c1")).result.current.fold).toBe("unfolded");
    screenOf(1440);
    expect(renderHook(() => useOfferBoxHeaderFold("c1")).result.current.fold).toBe("unfolded");
  });

  it("toggles, and the Candidate's choice is kept on this device from one visit to the next, whatever the width", () => {
    screenOf(1440);
    const first = renderHook(() => useOfferBoxHeaderFold("c1"));
    act(() => first.result.current.toggle());
    expect(first.result.current.fold).toBe("folded");
    first.unmount();

    expect(renderHook(() => useOfferBoxHeaderFold("c1")).result.current.fold).toBe("folded");
    screenOf(768);
    const upright = renderHook(() => useOfferBoxHeaderFold("c1"));
    act(() => upright.result.current.toggle());
    expect(upright.result.current.fold).toBe("unfolded");
    screenOf(1440);
    expect(renderHook(() => useOfferBoxHeaderFold("c1")).result.current.fold).toBe("unfolded");
  });

  it("is each Candidate's own on a shared device", () => {
    screenOf(1440);
    const ines = renderHook(() => useOfferBoxHeaderFold("ines"));
    act(() => ines.result.current.toggle());

    expect(renderHook(() => useOfferBoxHeaderFold("ines")).result.current.fold).toBe("folded");
    expect(renderHook(() => useOfferBoxHeaderFold("paul")).result.current.fold).toBe("unfolded");
  });

  it("with this browser's storage blocked, the choice holds until the page is left", () => {
    screenOf(1440);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const blocked = renderHook(() => useOfferBoxHeaderFold("blocked"));
    act(() => blocked.result.current.toggle());
    expect(blocked.result.current.fold).toBe("folded");
  });

  it("is not known in the server's HTML, which leaves it to the screen's width (OfferBox.css)", () => {
    let seen: string | null = "none";
    function Probe() {
      seen = useOfferBoxHeaderFold("c1").fold;
      return null;
    }
    renderToString(createElement(Probe));
    expect(seen).toBeNull();
  });
});

describe("Mes candidatures' header folded behind its filter icon (#1314)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  it("is kept apart from the Boîte de réception's, under a key of its own", () => {
    screenOf(1440);
    const applications = renderHook(() => useHeaderFold(HEADER_FOLD_KEYS.applications("c1")));
    act(() => applications.result.current.toggle());

    expect(applications.result.current.fold).toBe("folded");
    expect(window.localStorage.getItem("jobbbox.applicationsHeader.c1")).toBe("folded");
    expect(renderHook(() => useOfferBoxHeaderFold("c1")).result.current.fold).toBe("unfolded");
  });
});
