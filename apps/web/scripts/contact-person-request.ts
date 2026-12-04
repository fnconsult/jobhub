// A third party's request about the Enriched Contacts kept of them (GDPR art. 17, 21; ADR-0122, #1219), answered by the
// Jobbbox team: erases the person for every Candidate, at every company, with every link and note to them; with
// --object, also puts them on the objection list, so no search or reveal keeps them again.
// Usage: npm run db:contact-person-request -- --email claire.martin@acme.fr [--object]
//        npm run db:contact-person-request -- --provider apollo --person-id <provider's id> [--object]
// It prints how many contacts went, never a name or an address.
import { Pool } from "pg";
import { CONTACT_PROVIDERS, eraseContactPerson, type ContactPerson, type ContactProviderId } from "../src/enriched-contacts";

const args = process.argv.slice(2);
const value = (flag: string) => {
  const at = args.indexOf(flag);
  return at >= 0 ? args[at + 1] : undefined;
};
const email = value("--email");
const provider = value("--provider");
const personId = value("--person-id");
const object = args.includes("--object");
const usage = "[contact-person-request] Usage: --email <address> | --provider <lusha|kaspr|apollo> --person-id <id>, then [--object]";
let person: ContactPerson;
if (email && !provider && !personId) person = { email };
else if (!email && provider && personId && (CONTACT_PROVIDERS as readonly string[]).includes(provider)) person = { provider: provider as ContactProviderId, providerPersonId: personId };
else {
  console.error(usage);
  process.exit(2);
}
if (!process.env.DATABASE_URL) {
  console.error("[contact-person-request] Missing environment variable DATABASE_URL");
  process.exit(2);
}
const database = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const { erased } = await eraseContactPerson(database, person, { object, at: new Date() });
  console.info(`[contact-person-request] ${erased} contact(s) effacé(s) pour tous les candidats${object ? ", la personne inscrite sur la liste d'opposition" : ""}.`);
} catch (error) {
  console.error(`[contact-person-request] ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  await database.end();
}
