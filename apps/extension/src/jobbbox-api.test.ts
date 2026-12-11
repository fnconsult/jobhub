import { API_VERSION, type CvContent, type JobOffer, type MatchScore } from "@jobhub/shared";
import { describe, expect, it } from "vitest";
import { createExtensionUpdate, EXTENSION_VERSION, type UpdateStorage } from "./extension-update";
import { createJobbboxApi } from "./jobbbox-api";

const WEB_ORIGIN = "https://app.jobbbox.fr";
const jobOffer: JobOffer = { id: "jo-1", source: { url: "https://www.apec.fr/offre/1" }, title: "DAF", content: "Poste de DAF." };
const cv = { fullName: "Marie Dupont", skills: ["IFRS"] } as CvContent;
const matchScore = { score: 72 } as MatchScore;

/** The web app's API as the extension reaches it: one canned reply per path. */
function webApp(replies: Record<string, Response | (() => Response)>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    const reply = replies[url.replace(WEB_ORIGIN, "")];
    if (!reply) throw new TypeError("Failed to fetch");
    return typeof reply === "function" ? reply() : reply;
  };
  return { fetch, calls };
}

describe("the Jobbbox API, from the extension", () => {
  it("captures a Job Offer with the browser's session, so a signed-in Candidate keeps it", async () => {
    const app = webApp({ "/api/job-offers": Response.json(jobOffer) });
    const captured = { source: jobOffer.source, title: jobOffer.title, content: jobOffer.content };

    expect(await createJobbboxApi(WEB_ORIGIN, app.fetch).capture(captured)).toEqual({ ok: true, jobOffer });
    expect(app.calls[0]?.init).toMatchObject({ method: "POST", credentials: "include", body: JSON.stringify(captured) });
  });

  it("says when the Job Offer captured is already in the signed-in Candidate's Boîte de réception (#1319), apart from the Job Offer", async () => {
    const app = webApp({ "/api/job-offers": Response.json({ ...jobOffer, inOfferBox: true }) });

    expect(await createJobbboxApi(WEB_ORIGIN, app.fetch).capture({ source: jobOffer.source, title: "DAF", content: "Le texte du job board." })).toEqual({ ok: true, jobOffer, inOfferBox: true });
  });

  // An installation whose chrome-extension:// origin the web app does not list in EXTENSION_ORIGINS (an unpacked zip
  // loaded from another folder, whose id Chrome derives from that folder): its calls are refused with a 403, whatever
  // the page. Not « invalid »: the page is not the problem, and the Side Panel must not say it is.
  it("tells a Capture refused for this installation's origin (403) apart from a posting the web app finds invalid (400)", async () => {
    const refused = webApp({ "/api/job-offers": Response.json({ error: "forbidden" }, { status: 403 }) });
    const invalid = webApp({ "/api/job-offers": Response.json({ errors: [{ field: "title", code: "too_small" }] }, { status: 400 }) });
    const posting = { source: { url: "https://jobs.example.fr/job/account-executive-ia-senior-paris/" }, title: "Account Executive IA", content: "Mission & Résultats attendus." };

    expect(await createJobbboxApi(WEB_ORIGIN, refused.fetch).capture(posting)).toEqual({ ok: false, error: "refused" });
    expect(await createJobbboxApi(WEB_ORIGIN, invalid.fetch).capture(posting)).toEqual({ ok: false, error: "invalid" });
  });

  it("states the API Version it speaks on every call (#564)", async () => {
    const app = webApp({
      "/api/job-offers": () => Response.json(jobOffer),
      "/api/cv/draft": () => Response.json({ masterCv: cv, searchCriteria: {} }),
      "/api/match-score": () => Response.json(matchScore),
      "/api/profiles": () => Response.json([]),
      "/api/applications": () => Response.json({ id: "a-1" }),
    });
    const api = createJobbboxApi(WEB_ORIGIN, app.fetch);
    await api.capture({ source: {}, title: "DAF", content: "Poste." });
    await api.readCv(new File(["%PDF"], "cv.pdf"));
    await api.score("jo-1", { profileId: "p-1" });
    await api.profiles();
    await api.createProfile(cv, { targetRole: "DAF", locations: ["Lyon"] });
    await api.saveApplication("jo-1", "p-1");

    expect(app.calls).toHaveLength(6);
    for (const { init } of app.calls) expect(new Headers(init.headers).get("Jobbbox-Api-Version")).toBe(String(API_VERSION));
    // And the Extension Version (#924), kept with each Extension Event the web app writes.
    for (const { init } of app.calls) expect(new Headers(init.headers).get("Jobbbox-Extension-Version")).toBe(EXTENSION_VERSION);
    // The JSON calls still say what they send.
    expect(new Headers(app.calls[0]?.init.headers).get("content-type")).toBe("application/json");
  });

  it("reads a CV file and scores it against a Job Offer", async () => {
    const app = webApp({
      "/api/cv/draft": Response.json({ masterCv: cv, searchCriteria: { targetRole: "DAF", locations: ["Lyon"] } }),
      "/api/match-score": Response.json(matchScore),
    });
    const api = createJobbboxApi(WEB_ORIGIN, app.fetch);

    expect(await api.readCv(new File(["%PDF"], "cv.pdf"))).toEqual({ ok: true, cv, searchCriteria: { targetRole: "DAF", locations: ["Lyon"] } });
    expect((app.calls[0]?.init.body as FormData).get("cv")).toBeInstanceOf(File);
    expect(await api.score("jo-1", { cv })).toEqual({ ok: true, matchScore });
    expect(JSON.parse(String(app.calls[1]?.init.body))).toEqual({ jobOfferId: "jo-1", cv });
  });

  it("passes the Provenance of a CV the AI read back with the Profile made from it, so it counts as a CV read (#926)", async () => {
    // A signed-in Candidate's CV is read by the AI (cv_parsing): the web app says so in the draft's Provenance.
    const provenance = { v: 1, steps: [{ kind: "ai", activity: "read", task: "cv_parsing", at: "2026-11-09T10:00:00.000Z" }], startedAt: "2026-11-09T10:00:00.000Z" };
    const app = webApp({
      "/api/cv/draft": Response.json({ masterCv: cv, searchCriteria: { targetRole: "DAF", locations: ["Lyon"] }, provenance }),
      "/api/profiles": () => Response.json({ id: "p-1" }, { status: 201 }),
    });
    const api = createJobbboxApi(WEB_ORIGIN, app.fetch);
    const searchCriteria = { targetRole: "DAF", locations: ["Lyon"] };

    const read = await api.readCv(new File(["%PDF"], "cv.pdf"));
    expect(read).toEqual({ ok: true, cv, searchCriteria, provenance });
    if (!read.ok) throw new Error("not read");
    expect(await api.createProfile(read.cv, searchCriteria, read.provenance)).toEqual({ ok: true, profileId: "p-1" });
    expect(JSON.parse(String(app.calls[1]?.init.body))).toEqual({ masterCv: cv, searchCriteria, provenance });
  });

  it("says why a CV could not be read, or a Job Offer scored", async () => {
    const api = createJobbboxApi(
      WEB_ORIGIN,
      webApp({
        "/api/cv/draft": () => Response.json({ error: "empty" }, { status: 400 }),
        "/api/match-score": () => Response.json({ error: "not_found" }, { status: 404 }),
      }).fetch,
    );

    expect(await api.readCv(new File([""], "scan.pdf"))).toEqual({ ok: false, error: "empty" });
    expect(await api.score("jo-gone", { cv })).toEqual({ ok: false, error: "job_offer_gone" });
  });

  it("reads the one place a web app from before ADR-0025 gives a CV draft", async () => {
    const app = webApp({ "/api/cv/draft": Response.json({ masterCv: cv, searchCriteria: { targetRole: "DAF", location: " Lyon " } }) });
    const api = createJobbboxApi(WEB_ORIGIN, app.fetch);

    expect(await api.readCv(new File(["%PDF"], "cv.pdf"))).toEqual({ ok: true, cv, searchCriteria: { targetRole: "DAF", locations: ["Lyon"] } });
  });

  it("scores a CV with the Search Criteria read from it, only when they name a target role and a location", async () => {
    const app = webApp({ "/api/match-score": () => Response.json(matchScore) });
    const api = createJobbboxApi(WEB_ORIGIN, app.fetch);

    await api.score("jo-1", { cv, searchCriteria: { targetRole: "DAF", locations: ["Lyon"] } });
    await api.score("jo-1", { cv, searchCriteria: { targetRole: "DAF", locations: [] } });

    expect(JSON.parse(String(app.calls[0]?.init.body))).toEqual({ jobOfferId: "jo-1", cv, searchCriteria: { targetRole: "DAF", locations: ["Lyon"] } });
    expect(JSON.parse(String(app.calls[1]?.init.body))).toEqual({ jobOfferId: "jo-1", cv });
  });

  it("scores one of the signed-in Candidate's Profiles against a Job Offer, without sending a CV", async () => {
    const app = webApp({ "/api/match-score": () => Response.json(matchScore) });
    const api = createJobbboxApi(WEB_ORIGIN, app.fetch);

    expect(await api.score("jo-1", { profileId: "p-1" })).toEqual({ ok: true, matchScore });
    expect(app.calls[0]?.init).toMatchObject({ method: "POST", credentials: "include" });
    expect(JSON.parse(String(app.calls[0]?.init.body))).toEqual({ jobOfferId: "jo-1", profileId: "p-1" });
  });

  it("says when the Job Offer or the Profile scored is gone, or nobody is signed in any more", async () => {
    const replies = [Response.json({ error: "not_found" }, { status: 404 }), Response.json({ error: "unauthorized" }, { status: 401 })];
    const api = createJobbboxApi(WEB_ORIGIN, webApp({ "/api/match-score": () => replies.shift()! }).fetch);

    expect(await api.score("jo-1", { profileId: "p-gone" })).toEqual({ ok: false, error: "not_found" });
    expect(await api.score("jo-1", { profileId: "p-1" })).toEqual({ ok: false, error: "signed_out" });
  });

  it("passes on the Upgrade Prompt when the Candidate's Plan allows no more Match Scores this week", async () => {
    const prompt = {
      title: "You have reached your Plan's limit",
      message: "You have used the 3 Match Scores included this week in the Free Plan. Upgrade to Standard to use more.",
      upgradeTo: "standard",
      action: "Upgrade to Standard",
      href: "/abonnement",
    };
    const api = createJobbboxApi(
      WEB_ORIGIN,
      webApp({ "/api/match-score": () => Response.json({ error: "quota_exceeded", quota: "matchScores", prompt }, { status: 402 }) }).fetch,
    );

    expect(await api.score("jo-1", { cv })).toEqual({
      ok: false,
      error: "quota_exceeded",
      prompt: { message: prompt.message, action: "Upgrade to Standard", href: "/abonnement" },
    });
  });

  it("passes on a prompt without an action when no Plan offers more", async () => {
    const prompt = { title: "Limit", message: "No Plan includes more.", upgradeTo: null, action: null, href: "/abonnement" };
    const api = createJobbboxApi(WEB_ORIGIN, webApp({ "/api/match-score": () => Response.json({ error: "quota_exceeded", prompt }, { status: 402 }) }).fetch);

    expect(await api.score("jo-1", { cv })).toEqual({ ok: false, error: "quota_exceeded", prompt: { message: "No Plan includes more.", action: null, href: "/abonnement" } });
  });

  it("lists the signed-in Candidate's active Profiles, to choose the one an Application uses", async () => {
    const profiles = [{ id: "p-1", name: "DAF" }, { id: "p-2", name: "Consultante transformation" }];
    const app = webApp({ "/api/profiles": Response.json(profiles) });

    expect(await createJobbboxApi(WEB_ORIGIN, app.fetch).profiles()).toEqual({ ok: true, profiles });
    expect(app.calls[0]?.init).toMatchObject({ credentials: "include" });
  });

  it("is told nobody is signed in any more when the web session has ended", async () => {
    const api = createJobbboxApi(WEB_ORIGIN, webApp({ "/api/profiles": () => Response.json({ error: "unauthorized" }, { status: 401 }) }).fetch);

    expect(await api.profiles()).toEqual({ ok: false, error: "signed_out" });
  });

  it("creates a Profile from a CV and its Search Criteria, then saves a Job Offer as an Application with it", async () => {
    const app = webApp({
      "/api/profiles": () => Response.json({ id: "p-1" }, { status: 201 }),
      "/api/applications": () => Response.json({ id: "a-1" }, { status: 201 }),
    });
    const api = createJobbboxApi(WEB_ORIGIN, app.fetch);
    const searchCriteria = { targetRole: "DAF", locations: ["Lyon"] };

    expect(await api.createProfile(cv, searchCriteria)).toEqual({ ok: true, profileId: "p-1" });
    expect(app.calls[0]?.init).toMatchObject({ method: "POST", credentials: "include", body: JSON.stringify({ masterCv: cv, searchCriteria }) });
    expect(await api.saveApplication("jo-1", "p-1")).toEqual({ ok: true, applicationId: "a-1" });
    expect(app.calls[1]?.init).toMatchObject({ method: "POST", body: JSON.stringify({ jobOfferId: "jo-1", profileId: "p-1" }) });
  });

  it("passes on the Upgrade Prompt when the Candidate's Plan allows no more Profiles", async () => {
    const prompt = { title: "Limit", message: "Your Plan includes 1 Profile.", upgradeTo: "standard", action: "Upgrade to Standard", href: "/abonnement" };
    const api = createJobbboxApi(
      WEB_ORIGIN,
      webApp({ "/api/profiles": () => Response.json({ error: "plan_quota_reached", prompt }, { status: 409 }) }).fetch,
    );

    expect(await api.createProfile(cv, { targetRole: "DAF", locations: ["Lyon"] })).toEqual({
      ok: false,
      error: "plan_quota_reached",
      prompt: { message: prompt.message, action: "Upgrade to Standard", href: "/abonnement" },
    });
  });

  it("says why a Profile or an Application could not be saved", async () => {
    const api = createJobbboxApi(
      WEB_ORIGIN,
      webApp({
        "/api/profiles": () => Response.json({ errors: [{ field: "searchCriteria.locations", code: "required" }] }, { status: 400 }),
        "/api/applications": () => Response.json({ error: "not_found" }, { status: 404 }),
      }).fetch,
    );

    expect(await api.createProfile(cv, { targetRole: "DAF", locations: [] })).toEqual({ ok: false, error: "invalid" });
    expect(await api.saveApplication("jo-gone", "p-1")).toEqual({ ok: false, error: "not_found" });
  });

  it("says when the web app cannot be reached", async () => {
    const api = createJobbboxApi(WEB_ORIGIN, webApp({}).fetch);

    expect(await api.capture({ source: {}, title: "DAF", content: "Poste." })).toEqual({ ok: false, error: "unreachable" });
    expect(await api.readCv(new File(["%PDF"], "cv.pdf"))).toEqual({ ok: false, error: "unreachable" });
    expect(await api.score("jo-1", { cv })).toEqual({ ok: false, error: "unreachable" });
    expect(await api.profiles()).toEqual({ ok: false, error: "unreachable" });
    expect(await api.createProfile(cv, { targetRole: "DAF", locations: ["Lyon"] })).toEqual({ ok: false, error: "unreachable" });
    expect(await api.saveApplication("jo-1", "p-1")).toEqual({ ok: false, error: "unreachable" });
  });

  it("reads the CGU version in effect, or that none is, sending nothing but the question (#550)", async () => {
    const path = "/api/legal/cgu/in-effect";
    const inEffect = webApp({ [path]: () => Response.json({ version: "2026-06-01", url: "/legal/cgu/2026-06-01" }) });
    expect(await createJobbboxApi(WEB_ORIGIN, inEffect.fetch).cguInEffect()).toEqual({ ok: true, cgu: { version: "2026-06-01", url: "/legal/cgu/2026-06-01" } });
    expect(inEffect.calls).toHaveLength(1);
    expect(inEffect.calls[0]).toMatchObject({ url: `${WEB_ORIGIN}${path}`, init: { method: "GET", credentials: "include" } });
    expect(inEffect.calls[0]?.init.body).toBeUndefined();

    expect(await createJobbboxApi(WEB_ORIGIN, webApp({ [path]: () => Response.json({ version: null }) }).fetch).cguInEffect()).toEqual({ ok: true, cgu: null });
    // Not known, rather than none: the box is not dropped because the web app could not say.
    expect(await createJobbboxApi(WEB_ORIGIN, webApp({}).fetch).cguInEffect()).toEqual({ ok: false, error: "unreachable" });
    expect(await createJobbboxApi(WEB_ORIGIN, webApp({ [path]: () => new Response("", { status: 503 }) }).fetch).cguInEffect()).toEqual({ ok: false, error: "unreachable" });
    expect(await createJobbboxApi(WEB_ORIGIN, webApp({ [path]: () => Response.json({ version: 1 }) }).fetch).cguInEffect()).toEqual({ ok: false, error: "unreachable" });
  });

  it("is told to update on a 426, remembers it for the Side Panel, and forgets it once served again (#564)", async () => {
    const items: Record<string, unknown> = {};
    const storage: UpdateStorage = {
      get: async (key) => (key in items ? { [key]: items[key] } : {}),
      set: async (values) => void Object.assign(items, values),
      remove: async (key) => void delete items[key],
    };
    const update = createExtensionUpdate(storage);
    const store = "https://chromewebstore.google.com/detail/jobbbox/abcdefghijklmnopabcdefghijklmnop";
    let outdated = true;
    const answer = () => (outdated ? Response.json({ error: "extension_outdated", storeUrl: store, apiVersion: 2 }, { status: 426 }) : Response.json(jobOffer));
    const api = createJobbboxApi(WEB_ORIGIN, webApp({ "/api/job-offers": answer, "/api/profiles": answer }).fetch, update);

    expect(await api.capture({ source: {}, title: "DAF", content: "Poste." })).toEqual({ ok: false, error: "unreachable" });
    expect(await update.required()).toEqual({ storeUrl: store });
    expect(await api.profiles()).toEqual({ ok: false, error: "unreachable" });
    expect(await update.required()).toEqual({ storeUrl: store });

    outdated = false;
    expect(await api.capture({ source: {}, title: "DAF", content: "Poste." })).toEqual({ ok: true, jobOffer });
    expect(await update.required()).toBeNull();
  });

  it("tells every call that failed, by its route and HTTP status (0: the network), for the extension's error reports (#924)", async () => {
    const failures: { route: string; httpStatus: number }[] = [];
    const app = webApp({
      "/api/job-offers": () => Response.json({ errors: [] }, { status: 500 }),
      "/api/match-score": () => Response.json({ error: "extension_outdated", storeUrl: null }, { status: 426 }),
      "/api/profiles": () => Response.json([]),
    });
    const api = createJobbboxApi(WEB_ORIGIN, app.fetch, undefined, (failure) => failures.push(failure));

    await api.capture({ source: {}, title: "DAF", content: "Poste." });
    await api.saveApplication("jo-1", "p-1"); // not answered: the network
    await api.score("jo-1", { profileId: "p-1" }); // an update asked, said in the Side Panel instead
    await api.profiles();

    expect(failures).toEqual([
      { route: "/api/job-offers", httpStatus: 500 },
      { route: "/api/applications", httpStatus: 0 },
    ]);
  });

  describe("a LinkedIn page read on the Candidate's click (ADR-0119, #1164)", () => {
    const reading = {
      page: { kind: "people" as const, url: "https://www.linkedin.com/company/exemple-industrie-fictive/people/" },
      company: "Exemple Industrie Fictive",
      department: "Achats",
      people: [{ name: "Camille Fictive", role: "Responsable achats", company: "Exemple Industrie Fictive" }],
    };

    it("asks whether it may offer the reading, which a signed-out person, an error or the network turn off", async () => {
      const on = webApp({ "/api/linkedin-readings": Response.json({ enabled: true }) });
      expect(await createJobbboxApi(WEB_ORIGIN, on.fetch).linkedInReading()).toBe(true);
      expect(on.calls[0]?.init).toMatchObject({ method: "GET", credentials: "include" });
      expect(await createJobbboxApi(WEB_ORIGIN, webApp({ "/api/linkedin-readings": Response.json({ enabled: false }) }).fetch).linkedInReading()).toBe(false);
      expect(await createJobbboxApi(WEB_ORIGIN, webApp({ "/api/linkedin-readings": Response.json({ error: "signed_out" }, { status: 401 }) }).fetch).linkedInReading()).toBe(false);
      expect(await createJobbboxApi(WEB_ORIGIN, webApp({}).fetch).linkedInReading()).toBe(false);
    });

    it("sends the Reading, its fields only, and passes on where its people were filed", async () => {
      const filed = { company: "Exemple Industrie Fictive", peopleRead: 1, peopleKept: 1, filedIn: [{ kind: "application", id: "a-1", name: "Acheteur industriel H/F" }] };
      const app = webApp({ "/api/linkedin-readings": Response.json(filed, { status: 201 }) });

      expect(await createJobbboxApi(WEB_ORIGIN, app.fetch).keepLinkedInReading(reading)).toEqual({ ok: true, ...filed });
      expect(app.calls[0]?.init).toMatchObject({ method: "POST", credentials: "include", body: JSON.stringify(reading) });
    });

    it("says why a Reading was not kept: switched off, signed out, refused, or the web app out of reach", async () => {
      const replying = (status: number) => webApp({ "/api/linkedin-readings": Response.json({ error: "x" }, { status }) }).fetch;
      expect(await createJobbboxApi(WEB_ORIGIN, replying(404)).keepLinkedInReading(reading)).toEqual({ ok: false, error: "disabled" });
      expect(await createJobbboxApi(WEB_ORIGIN, replying(401)).keepLinkedInReading(reading)).toEqual({ ok: false, error: "signed_out" });
      expect(await createJobbboxApi(WEB_ORIGIN, replying(403)).keepLinkedInReading(reading)).toEqual({ ok: false, error: "refused" });
      expect(await createJobbboxApi(WEB_ORIGIN, replying(400)).keepLinkedInReading(reading)).toEqual({ ok: false, error: "invalid" });
      expect(await createJobbboxApi(WEB_ORIGIN, webApp({}).fetch).keepLinkedInReading(reading)).toEqual({ ok: false, error: "unreachable" });
    });
  });
});
