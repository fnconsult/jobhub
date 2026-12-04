# A Company Dossier and Enriched Contacts are shared by every Candidate, kept by company, never by Application

Status: accepted (2026-12-02, product owner; drafted in #1216), except the sharing of contacts, which waits on #1217. Amends ADR-0015.

A Company Dossier (`company_dossier`, keyed by `application_id`) and Enriched Contacts (`enriched_contact.application_id`) only existed inside an Application. A Target Company therefore needed a Spontaneous Application first (#409, #1157). The product owner no longer wants looking at a company to create an Application. He also wants a company another Candidate already studied to cost the next one nothing.

## Decision

1. **One company, shared.** `company(company_key PRIMARY KEY, siren, name, updated_at)`. The key is `siren:<SIREN>` when the company register gives one, else `name:<nameKey>`. When a `name:` key gets a SIREN, it is merged into the `siren:` key: its dossiers, contacts and links follow, and the newer wins. A company holds no Candidate's data.
2. **The shared dossier.** It belongs to the company key and holds:
   - the public facts, the Suggested Contact Roles and the Company News;
   - its Provenance (the register and web steps, never the offer read);
   - `built_at`.

   It still names no private person (CONTEXT.md). What is an Application's own stays on it: the Presumed Employer, the agency, the confirmation, and the « offer read » step of its Provenance. An Application reads the shared dossier of its confirmed employer.
3. **Shared contacts.**
   - A person found or revealed belongs to the company: `company_contact(company_key, provider, provider_person_id, name, job_title, emails, phones, found_at, retrieved_at)`, unique on (provider, provider's id, company).
   - A Candidate reaches one through `candidate_contact(candidate_id, company_contact_id, revealed_at, shown_at)`.
   - A Candidate's private notes on a contact, if any are added, live on that link only: never in the shared base, never read by another Candidate's AI Coach.
4. **Freshness.** A dossier is fresh for 90 days and a contact for 180 days. Past that, it is shown with its date and « Mettre à jour ». A search or a build running for a company is the only one: a second Candidate sees « Recherche en cours » and calls nothing.
5. **Plan Quotas.**
   - Building a dossier still counts against no Plan Quota.
   - A Reveal that calls the provider counts 1 Enriched Contact to the Candidate who starts it.
   - Showing a contact already revealed and still fresh counts nothing and calls no provider. It is a « Afficher » gesture, free and recorded in `candidate_contact`, for Plans that include Enriched Contacts (Premium) only.
   - A refresh is paid by whoever starts it.
6. **No Application.** « Dossier entreprise » and « Contacts enrichis » of a Target Company open in the Profile's Work Pane. A Spontaneous Application is created only on « Préparer une candidature spontanée ».
7. **Coach Actions (#1157).**
   - `propose_target_company_dossier` and `propose_target_contact_search` act on the company, without preparing an Application.
   - `read_target_companies` reads the shared dossier and contacts (names counted, never their details).
   - An Application's `read_company_dossier` and `read_enriched_contacts` read its employer's shared base.
   - The AI Coach never reads another Candidate's private notes.
8. **Data export.** It holds the shared dossier of the Candidate's companies (their Target Companies and their Applications' employers) and the contacts they reached, with the date of their gesture. The rest of the shared base is not in it.
9. **Account deletion.** The Candidate's `candidate_contact` links and notes are deleted. The shared base stays: contacts are not the Candidate's data, and they follow their own retention (180 days after the last Reveal or « Afficher », then purged). It keeps no trace of the Candidate who paid.
10. **Third parties' GDPR requests.** They are handled on the shared base: erasure or objection removes the person for every Candidate, and an objection list keeps them from being revealed again.
11. **Taking over.** Existing `company_dossier` and `enriched_contact` rows move by confirmed employer, with one `candidate_contact` link per Candidate. With duplicates, the newer wins. Existing Spontaneous Applications stay.

## Delivery

1. **Shared Company Dossier** (#1218). It names no person and does not wait on #1217.
   - A Target Company's « Dossier entreprise » opens without creating an Application.
   - The dossier Coach Actions go through the company.
   - Existing dossiers are taken over.

   As delivered: `company` (a `name:` key merged into its SIREN stays as its alias, `merged_into`), `company_dossier_shared` (the dossier, its register and web Provenance, `built_at`) and `company_dossier_build` (the company key and start time of the build running; a build that crashed holds it 10 minutes at most). `company_dossier` keeps the Application's own part and the `company_key` it reads. The dossier still counts in the Consumption of the Candidate whose build made it, never of one who reads it.
2. **Shared Enriched Contacts** (#1219), behind the flag `SHARED_ENRICHED_CONTACTS`, off while #1217 is open.
   - Flag off: contacts stay per Candidate, attached to the company rather than to an Application. No Application is created, and nothing reaches another Candidate.

   As delivered: `company_contact` holds the person and the newest details any Reveal got; each `candidate_contact` link also keeps the Candidate's own copy (the name and role their search found, the details and retrieval date their own Reveal or « Afficher » gave). Flag off, a Candidate reads only their copy, so another Candidate's Reveal or refresh neither changes nor refreshes it; flag on, they read the shared row. A third party's erasure by address looks in both.

   Also as delivered:
   - A found person shows under the name and role the Candidate's own search returned, never under the full name another Candidate's Reveal gave.
   - The search hold (`company_contact_search`) is per company when the flag is on, and per Candidate within a company when it is off; 5 minutes at most. Another Candidate meanwhile sees « Recherche en cours », with no call and nothing counted.
   - The Data export's contacts moved from `applications[].enrichedContacts` to a top-level `enrichedContacts`, by company.
   - A third party's erasure or objection goes through a command-line script (`npm run db:contact-person-request -- --email … [--object]`), not a screen.

## Consequences

- Fewer provider calls and less cost. A Candidate sees at once what another already got.
- Contacts become a processing of Jobbbox's own, no longer « for a Candidate's Application »: purpose, legal basis (legitimate interest to weigh again), retention and the information of the people concerned change. See the « Légal : » issue (#1217).
- It depends on the providers' terms (a licence per user or per account). If they forbid handing data to other users, only the dossier is shared.
- More tables, a SIREN / name merge to maintain, and a data migration.

## Options rejected

- **Keep the Spontaneous Application and open the dossier in a pane.** The Application is still created, which is not what was asked.
- **Dossier and contacts per Candidate, without an Application** (keyed by Candidate and company). Simpler and with no new legal stake, but nothing shared: rejected by the product owner.
- **Share by name alone.** Namesakes would merge: the SIREN comes first.
