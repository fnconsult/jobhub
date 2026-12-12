import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createThrowawayDatabase } from "../test-support/throwaway-database";
import { createJobOffers, migrateJobOffers, type JobOffers } from "./index";
import { repairedContent, repairJobOfferMarkup } from "./markup-repair";

const connectionString = process.env.DATABASE_URL;

/** Invented: a posting's text as it was stored before #1353, read from a description whose HTML was escaped. */
const WITH_TAGS =
  "<p>Société Imaginaire recrute un contrôleur de gestion.</p><br /><p><b>Finalité du poste : </b></p>" +
  "<ul><li>Piloter le budget &amp; les clôtures</li><li>Budget &lt; 2 M€</li></ul>";
const REPAIRED = "Société Imaginaire recrute un contrôleur de gestion.\n\nFinalité du poste :\n\n• Piloter le budget & les clôtures\n• Budget < 2 M€";
const CLEAN = "Vous pilotez la paie de trois sites.\n\nProfil : cinq ans d'expérience.";
const BRACKETS = "Salaire < 50 k€ selon profil.\n\nC++ et C# appréciés ; si a<b et c>d, vous savez pourquoi.";

describe("the content a Job Offer's text is repaired to (#1353)", () => {
  it("is its text read once more when it holds HTML tags in clear: its paragraphs, no tag", () => {
    expect(repairedContent(WITH_TAGS)).toBe(REPAIRED);
  });

  it("is none for a text with no tag, or that only speaks of angle brackets", () => {
    expect(repairedContent(CLEAN)).toBeNull();
    expect(repairedContent(BRACKETS)).toBeNull();
    expect(repairedContent(REPAIRED)).toBeNull();
  });

  it("is none when reading it once more would leave no text at all", () => {
    expect(repairedContent("<p></p><br />")).toBeNull();
  });
});

describe.skipIf(!connectionString)("repairing the Job Offers stored with HTML tags in clear (#1353; needs Postgres: DATABASE_URL)", () => {
  let throwaway: Awaited<ReturnType<typeof createThrowawayDatabase>>;
  let jobOffers: JobOffers;
  let ids: { withTags: string; clean: string; brackets: string; privateWithTags: string };

  async function stored(n: number, content: string, privateTo?: string): Promise<string> {
    const captured = await jobOffers.capture(
      { source: { url: `https://carrieres.societe-imaginaire.example/offres/${n}` }, title: `Poste fictif ${n}`, content: `Texte fictif ${n}.`, employer: "Société Imaginaire" },
      "candidate",
      privateTo ? { privateTo } : {},
    );
    if (!captured.ok) throw new Error("fixture Job Offer refused");
    // As it was stored before #1353, whatever a Capture would check today.
    await throwaway.pool.query("UPDATE job_offer SET content = $2 WHERE id = $1", [captured.jobOffer.id, content]);
    return captured.jobOffer.id;
  }
  const rowOf = async (id: string) => (await throwaway.pool.query("SELECT * FROM job_offer WHERE id = $1", [id])).rows[0] as Record<string, unknown>;

  beforeEach(async () => {
    throwaway = await createThrowawayDatabase("test_markup_repair");
    await throwaway.pool.query("CREATE TABLE IF NOT EXISTS candidate (id text PRIMARY KEY)");
    await throwaway.pool.query("INSERT INTO candidate (id) VALUES ('candidate-1')");
    await migrateJobOffers(throwaway.pool);
    jobOffers = createJobOffers(throwaway.pool);
    ids = {
      withTags: await stored(1, WITH_TAGS),
      clean: await stored(2, CLEAN),
      brackets: await stored(3, BRACKETS),
      privateWithTags: await stored(4, WITH_TAGS.replace("contrôleur", "comptable"), "candidate-1"),
    };
  });
  afterEach(async () => {
    await throwaway.drop();
  });

  it("lists, in a dry run, the Job Offers whose text holds tags, quoting none of it, and changes nothing", async () => {
    const lines: string[] = [];

    const report = await repairJobOfferMarkup(throwaway.pool, { apply: false, onProgress: (line) => lines.push(line) });

    expect(report).toEqual({
      applied: false,
      repairs: [
        { jobOfferId: ids.withTags, charsBefore: WITH_TAGS.length, charsAfter: REPAIRED.length },
        { jobOfferId: ids.privateWithTags, charsBefore: WITH_TAGS.length - 1, charsAfter: REPAIRED.length - 1 },
      ],
    });
    expect(lines).toHaveLength(2);
    expect(lines.join("\n")).toContain(ids.withTags);
    expect(lines.join("\n")).not.toMatch(/Imaginaire|budget/i);
    expect((await rowOf(ids.withTags)).content).toBe(WITH_TAGS);
  });

  it("rewrites their text alone when applied, and finds nothing more to repair run again", async () => {
    const before = await rowOf(ids.withTags);
    const untouched = { clean: await rowOf(ids.clean), brackets: await rowOf(ids.brackets) };

    const applied = await repairJobOfferMarkup(throwaway.pool, { apply: true });

    expect(applied.repairs.map((repair) => repair.jobOfferId)).toEqual([ids.withTags, ids.privateWithTags]);
    expect(await rowOf(ids.withTags)).toEqual({ ...before, content: REPAIRED });
    expect((await rowOf(ids.privateWithTags)).content).toBe(REPAIRED.replace("contrôleur", "comptable"));
    expect(await rowOf(ids.clean)).toEqual(untouched.clean);
    expect(await rowOf(ids.brackets)).toEqual(untouched.brackets);

    expect(await repairJobOfferMarkup(throwaway.pool, { apply: true })).toEqual({ applied: true, repairs: [] });
  });
});
