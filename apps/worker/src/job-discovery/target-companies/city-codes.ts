/**
 * The INSEE code of the commune a Search Criteria place names, and its département, from geo.api.gouv.fr
 * (public, no key, in the EU): La Bonne Boite searches a radius around a commune by that code (#406), the
 * company register a département (#1214).
 *
 *   const codes = createCityCodes({ fetch });
 *   await codes.cityCode("Lyon (69)"); // "69123"; null: not a commune, or no answer
 *   await codes.place("Lyon (69)");    // { cityCode: "69123", departement: "69" }; null: neither
 *
 * Only the place's name (or postcode) is sent. A département or région is no commune: La Bonne
 * Boite then reads the place itself. A département named alone ("69", "2A", "974") is read as one
 * without asking; one in brackets ("Rhône (69)") when the place names no commune. Answers are kept
 * for the worker's life, by place.
 */
import { locationKey } from "@jobhub/shared";

export const GEO_API_URL = "https://geo.api.gouv.fr/communes";

/** A place as the searches read it: its commune's INSEE code, its département; either may be unknown. */
export interface Place {
  cityCode: string | null;
  departement: string | null;
}

export interface CityCodes {
  /** The INSEE code of the most populated commune `location` names, or null. Never throws. */
  cityCode(location: string): Promise<string | null>;
  /** That commune's code and its département, or the département `location` names; null when neither is known. Never throws. */
  place(location: string): Promise<Place | null>;
}

const COMMUNE = /^(\d{5}|2[AB]\d{3})$/;
const DEPARTEMENT = /^(\d{2}|2[AB]|97\d)$/;

export function createCityCodes(options: { fetch?: typeof globalThis.fetch; timeoutMs?: number } = {}): CityCodes {
  const fetch = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 5_000;
  const known = new Map<string, Promise<Place | null>>();

  /** The commune geo.api.gouv.fr gives for `location`, and its département; null when it gives none, or cannot answer. */
  async function commune(location: string): Promise<Place | null> {
    const postcode = /\b\d{5}\b/.exec(location)?.[0];
    // "Lyon (69)": the département in brackets is no part of the name.
    const name = location.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
    if (!postcode && !name) return null;
    const params = new URLSearchParams(postcode ? { codePostal: postcode } : { nom: name });
    params.set("boost", "population");
    params.set("fields", "code,nom,codeDepartement");
    params.set("limit", "1");
    try {
      const answer = await fetch(`${GEO_API_URL}?${params}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs) });
      if (!answer.ok) return null;
      const communes: unknown = await answer.json();
      const first = Array.isArray(communes) ? (communes[0] as { code?: unknown; codeDepartement?: unknown } | undefined) : undefined;
      const code = typeof first?.code === "string" && COMMUNE.test(first.code) ? first.code : null;
      if (!code) return null;
      return { cityCode: code, departement: typeof first?.codeDepartement === "string" && DEPARTEMENT.test(first.codeDepartement) ? first.codeDepartement : null };
    } catch {
      return null;
    }
  }

  async function ask(location: string): Promise<Place | null> {
    const alone = location.trim().toUpperCase();
    if (DEPARTEMENT.test(alone)) return { cityCode: null, departement: alone };
    const found = await commune(location);
    if (found) return found;
    const bracketed = /\(\s*(\d{2}|2[AB]|97\d)\s*\)/i.exec(location)?.[1]?.toUpperCase();
    return bracketed ? { cityCode: null, departement: bracketed } : null;
  }

  function place(location: string): Promise<Place | null> {
    const key = locationKey(location);
    let found = known.get(key);
    if (!found) {
      found = ask(location);
      known.set(key, found);
      // An answer missing for want of the API is asked again next time.
      void found.then((answer) => answer?.cityCode ?? known.delete(key));
    }
    return found;
  }

  return {
    place,
    async cityCode(location) {
      return (await place(location))?.cityCode ?? null;
    },
  };
}
