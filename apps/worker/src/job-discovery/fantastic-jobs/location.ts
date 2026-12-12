/**
 * A Search Criteria location as Fantastic.jobs' `location` filter names places (#1305): since its move to
 * `locations_normalized`, the filter looks places up by their geocode.earth names, which name a place in full,
 * in English where it has an English name, with its country: « Lyon, Auvergne-Rhône-Alpes, France ».
 * A Candidate's location is French, often short (« Lyon », « Lyon (69) », « Rhône », « IDF »): it is named here
 * with its région and France, compared without case, accents or punctuation.
 *
 *   searchLocation("Lyon (69)")  // "Lyon, Auvergne-Rhône-Alpes, France"
 *   searchLocation("Rhône")      // "Rhône, Auvergne-Rhône-Alpes, France"
 *   searchLocation("IDF")        // "Île-de-France, France"
 *   searchLocation("")           // "France"
 *   searchLocation("Genève")     // "Genève": a place it does not know is left as written
 *
 * The régions' English names (Brittany, Normandy, Corsica, Occitania, French Guiana, Réunion) are the ones
 * geocode.earth's Who's On First gives; a city keeps its French name and its accents. See docs/research/issue-1305.md.
 */

import { citiesByKey, DEPARTEMENTS, FRANCE, keyOf, regionOf, regionsByKey, departementsByKey, REGIONS, withDepartement } from "@jobhub/shared/french-places";

/** A place named in full: itself, its région when it has one, and France. */
const inFull = (place: string | undefined, region: string) => [place, REGIONS[region]?.name, FRANCE].filter(Boolean).join(", ");

/** A city, a département or a région, alone, in full; undefined for any other place. */
function known(text: string): string | undefined {
  const key = keyOf(text);
  if (!key) return undefined;
  if (key === keyOf(FRANCE)) return FRANCE;
  const region = regionsByKey.get(key);
  if (region) return inFull(undefined, region);
  const city = citiesByKey.get(key);
  if (city) return inFull(city.name, DEPARTEMENTS[city.departement]![1]);
  const departement = departementsByKey.get(key);
  return departement ? inFull(DEPARTEMENTS[departement]![0], DEPARTEMENTS[departement]![1]) : undefined;
}

/** The `location` searched for a Search Criteria location: in full, with its région and France; France for none. */
export function searchLocation(place: string | undefined): string {
  const written = place?.trim() ?? "";
  // « Lyon, France », « Lyon, Auvergne-Rhône-Alpes, France »: France is the country searched anyway.
  const parts = written.split(",").map((part) => part.trim()).filter(Boolean);
  while (parts.length > 1 && keyOf(parts.at(-1)!) === keyOf(FRANCE)) parts.pop();
  const text = parts.join(", ");
  if (!text) return FRANCE;

  const alone = known(text);
  if (alone) return alone;

  const commune = withDepartement(text);
  if (commune) return inFull(citiesByKey.get(keyOf(commune.name))?.name ?? commune.name, DEPARTEMENTS[commune.departement]![1]);

  // « Écully, Rhône », « Lyon, Auvergne-Rhône-Alpes »: a place followed by its département or its région.
  const [first, ...rest] = parts;
  const regions = rest.map(regionOf);
  const region = regions[0];
  if (first && region && regions.every((each) => each === region)) {
    const city = citiesByKey.get(keyOf(first));
    return inFull(city?.name ?? first, region);
  }
  return written;
}
