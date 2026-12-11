// @vitest-environment jsdom
import { createI18n } from "@jobhub/shared/i18n";
import { describe, expect, it, vi } from "vitest";
import { inOfferBoxNotice } from "./offer-box-notice";

const WEB_ORIGIN = "https://app.jobbbox.example";

describe("« déjà dans votre Boîte de réception » in the Side Panel (ADR-0136, #1319)", () => {
  it("says the Job Offer captured is already in the Boîte de réception, and offers to open it there or follow it", () => {
    const follow = vi.fn();
    const notice = inOfferBoxNotice(document, { t: createI18n("fr").t, webOrigin: WEB_ORIGIN, jobOfferId: "jo-1", follow });

    expect(notice.getAttribute("role")).toBe("status");
    expect(notice.textContent).toContain("Cette offre est déjà dans votre Boîte de réception");
    const open = notice.querySelector("a")!;
    expect(open.textContent).toBe("Ouvrir dans la Boîte de réception");
    expect(open.href).toBe(`${WEB_ORIGIN}/recherches?offre=jo-1`);
    expect(open.target).toBe("_blank");
    const followButton = [...notice.querySelectorAll("button")].find((node) => node.textContent === "Suivre")!;
    expect(followButton).toBeDefined();

    followButton.click();

    expect(follow).toHaveBeenCalledOnce();
  });

  it("offers only to open it when it cannot be followed from here (no Profile to follow it with yet)", () => {
    const notice = inOfferBoxNotice(document, { t: createI18n("fr").t, webOrigin: WEB_ORIGIN, jobOfferId: "jo-1" });

    expect(notice.querySelector("a")?.textContent).toBe("Ouvrir dans la Boîte de réception");
    expect(notice.querySelector("button")).toBeNull();
  });

  it("speaks the Candidate's language", () => {
    const notice = inOfferBoxNotice(document, { t: createI18n("en").t, webOrigin: WEB_ORIGIN, jobOfferId: "jo-1", follow: () => {} });

    expect(notice.textContent).toContain("This job offer is already in your Inbox");
    expect(notice.querySelector("a")?.textContent).toBe("Open in your Inbox");
    expect(notice.querySelector("button")?.textContent).toBe("Follow");
  });
});
