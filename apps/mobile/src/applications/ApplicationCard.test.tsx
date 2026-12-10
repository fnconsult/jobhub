import type { ApplicationRow } from "@jobhub/shared/reads";
import { screen, userEvent, within } from "@testing-library/react-native";
import { Linking } from "react-native";
import { renderInApp } from "../testing";
import { ApplicationCard } from "./ApplicationCard";

const mockNavigate = jest.fn();
jest.mock("expo-router", () => ({ ...jest.requireActual("expo-router"), useRouter: () => ({ navigate: mockNavigate, push: jest.fn(), replace: jest.fn(), back: jest.fn() }) }));

const TODAY = "2026-12-10";

function row(id: string, overrides: Partial<ApplicationRow> = {}): ApplicationRow {
  return {
    id,
    title: `Poste ${id}`,
    employer: "Atlantique Agro",
    employerDomain: null,
    status: "applied",
    matchScore: 72,
    toHandle: null,
    nextDeadline: null,
    expired: false,
    reportedByYou: false,
    archived: false,
    profileId: "p1",
    profileName: "Acheteuse",
    postedAt: "2026-12-03T09:00:00.000Z",
    savedAt: "2026-12-05T10:00:00.000Z",
    url: null,
    site: null,
    ...overrides,
  };
}

describe("an Application's card on Mes candidatures (#1325), as the web's", () => {
  beforeEach(() => mockNavigate.mockClear());

  it("is named by its title, its employer and its status, and opens the Application", async () => {
    await renderInApp(<ApplicationCard row={row("a1", { title: "Acheteuse industrielle" })} today={TODAY} />);

    const card = screen.getByLabelText("Acheteuse industrielle, Atlantique Agro, Postulée");
    expect(within(card).getByText("Match Score 72")).toBeTruthy();
    await userEvent.press(within(card).getByRole("link", { name: "Acheteuse industrielle · Atlantique Agro" }));
    expect(mockNavigate).toHaveBeenCalledWith("/candidatures/a1");
  });

  it("dates it by its Job Offer's publication, else by the day it was saved, then its next Interview, its Profile and what is à traiter", async () => {
    await renderInApp(
      <>
        <ApplicationCard row={row("a1", { title: "Publiée", postedAt: "2026-12-02T23:30:00.000Z", toHandle: "follow_up" })} today={TODAY} />
        <ApplicationCard row={row("a2", { title: "Enregistrée", postedAt: null, status: "interview", nextDeadline: "2026-12-17T13:30:00.000Z", expired: true, reportedByYou: true })} today={TODAY} />
      </>,
    );

    expect(within(screen.getByLabelText("Publiée, Atlantique Agro, Postulée")).getByText("Postulée · publiée le 3 déc. · Acheteuse · Relance prête")).toBeTruthy();
    expect(within(screen.getByLabelText("Enregistrée, Atlantique Agro, Entretien")).getByText("Entretien · enregistrée le 5 déc. · Entretien le 17 déc. · Acheteuse · Signalée indisponible")).toBeTruthy();
  });

  it("opens its offer's own address in the browser", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await renderInApp(<ApplicationCard row={row("a1", { title: "Acheteuse", url: "https://emploi.example.org/offre/1", site: "emploi.example.org" })} today={TODAY} />);

    await userEvent.press(screen.getByRole("button", { name: /emploi\.example\.org/ }));
    expect(open).toHaveBeenCalledWith("https://emploi.example.org/offre/1");
  });
});
