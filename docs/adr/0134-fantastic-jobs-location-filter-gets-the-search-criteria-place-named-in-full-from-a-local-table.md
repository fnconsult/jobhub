# Fantastic.jobs' location filter gets the Search Criteria place named in full, from a local table

Fantastic.jobs retires `locations_derived` on 22/02/2027 for `locations_normalized`, and its location filter expects a place named in full (city, region, country). The Search Criteria location is free text ("Lyon", "Lyon (69)", "69", "Rhône", "Bretagne"), which the filter cannot match reliably. We decided (#1305) that `searchLocation(place)` (`apps/worker/src/job-discovery/fantastic-jobs/location.ts`) names it in full before the call: "Lyon (69)" becomes "Lyon, Auvergne-Rhône-Alpes, France", no location becomes "France", and a place the tables do not know is sent as typed.

- **Local tables.** The 18 regions, 101 départements and about 40 large cities, matched ignoring case, accents and punctuation, from a region, a département (name or number), a city, "Ville (69)", a postcode or "Ville, France". No call is made, so it costs no credit: `/v1/location-overrides` is not used.
- **English region names.** Some regions are sent in English (Brittany, Normandy, Corsica, Occitania, French Guiana, Réunion), as the engine expects them. This is unchecked against the real API (no Beta key at the time): a `limit=1` check is listed in `docs/research/issue-1305.md`, and a wrong name is corrected in the tables alone.
- **Location shown.** The Job Offer keeps the "Ville, Région, Pays" string read from `locations_normalized[0]` (then `locations_derived[0]` until the deadline, then `locations_alt[0]`): the format Candidates already saw, and the region keeps a Match Score criterion such as "Île-de-France" matching. `locations_derived` is removed from the reader after 22/02/2027.
- **Stored Job Offers are not migrated.** Their old text matches the same criteria, offers older than 30 days leave the feed well before the deadline, and Jobbbox does not keep Fantastic.jobs job ids.

## Considered Options

- **Sending the place as typed:** the filter then misses "Lyon (69)" or a postcode.
- **`/v1/location-overrides`:** resolves any place, but spends a call per search for what a table answers.
- **Rebuilding the shown location from the structured field:** it has no département number, and the format would change for Candidates.
