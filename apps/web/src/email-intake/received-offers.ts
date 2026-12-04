/**
 * What Email intake tells a Candidate of their forwarding, and gives their Job Digests (#447): the emails it ignored this
 * week and whether their filter is too broad, for Mon compte › Réception par email (ADR-0124); and, for the Job Digest,
 * the Job Offers it gave one Profile. The Job Offers themselves are Offer box entries, under « Email » (#1234).
 *
 *   const received = createReceivedOffers(database);
 *   await received.standing(candidateId, { broadFilterThreshold }); // Mon compte › Réception par email
 *   await received.givenTo(candidateId, profileId, since, until);   // the Job Digest's: Job Offer ids, newest first
 *
 * « Cette semaine » is the week in France, from Monday 00:00 Paris time, as for Plan Quotas. Nothing here reads or
 * returns an email's content: an ignored email is its reason, its sender's domain and its date.
 */
import type { Pool } from "pg";

const TIME_ZONE = "Europe/Paris";
/** Monday 00:00 Paris time of the week of `$n`, as a timestamptz. */
const weekStart = (param: string) => `(date_trunc('week', ${param}::timestamptz AT TIME ZONE '${TIME_ZONE}') AT TIME ZONE '${TIME_ZONE}')`;

/** Why an email gave the Candidate nothing (« mails ignorés »): « autre », unrecognised sender, « pas un transfert » (#1203), a Guardrail, « échec ». */
export type IgnoredReason = "other" | "unrecognised_sender" | "not_a_forward" | "guardrail" | "failed";
const IGNORED_REASONS: readonly IgnoredReason[] = ["other", "unrecognised_sender", "not_a_forward", "guardrail", "failed"];

/** An email ignored this week: never its content. */
export interface IgnoredEmail {
  reason: IgnoredReason;
  senderDomain: string;
  receivedAt: Date;
}

/** How the Candidate's forwarding fared this week, for Mon compte › Réception par email (ADR-0124): never an offer. */
export interface EmailIntakeWeek {
  /** The emails ignored this week, newest first. */
  ignored: IgnoredEmail[];
  /** « Filtre trop large »: the latest day this week (Paris, `YYYY-MM-DD`) that many emails reached the Forwarding address, from the threshold up; null when none did. */
  tooBroad: { day: string; count: number } | null;
}

export interface ReceivedOffers {
  /** The emails ignored this week and « Filtre trop large ». `broadFilterThreshold`: EMAIL_INTAKE_BROAD_FILTER_THRESHOLD in use. */
  standing(candidateId: string, settings: { broadFilterThreshold: number }): Promise<EmailIntakeWeek>;
  /**
   * The Job Offers Email intake gave the Profile from the emails read after `since`, up to `until`, newest first:
   * what the Profile's Job Digest adds to the Job Offers stored since its previous one. Whether the Candidate may
   * still see each is the Job Digest's to check, as for any id.
   */
  givenTo(candidateId: string, profileId: string, since: Date, until: Date): Promise<string[]>;
}

export interface ReceivedOffersDeps {
  now?: () => Date;
}

export function createReceivedOffers(database: Pool, deps: ReceivedOffersDeps = {}): ReceivedOffers {
  const now = deps.now ?? (() => new Date());

  async function ignoredOf(candidateId: string, at: Date): Promise<IgnoredEmail[]> {
    const { rows } = await database.query<IgnoredEmail>(
      `SELECT outcome AS reason, sender_domain AS "senderDomain", received_at AS "receivedAt" FROM received_offer_email
        WHERE candidate_id = $1 AND outcome = ANY($2::text[]) AND received_at >= ${weekStart("$3")}
        ORDER BY received_at DESC, id`,
      [candidateId, IGNORED_REASONS, at],
    );
    return rows;
  }

  /** The latest Paris day this week whose emails reached `threshold`; Gmail's forwarding confirmation is not one. */
  async function tooBroadOf(candidateId: string, at: Date, threshold: number): Promise<EmailIntakeWeek["tooBroad"]> {
    const { rows } = await database.query<{ day: string; count: number }>(
      `SELECT to_char((received_at AT TIME ZONE '${TIME_ZONE}')::date, 'YYYY-MM-DD') AS day, count(*)::int AS count FROM received_offer_email
        WHERE candidate_id = $1 AND outcome <> 'forwarding_confirmation' AND received_at >= ${weekStart("$2")}
        GROUP BY 1 HAVING count(*) >= $3 ORDER BY 1 DESC LIMIT 1`,
      [candidateId, at, threshold],
    );
    return rows[0] ?? null;
  }

  return {
    async standing(candidateId, { broadFilterThreshold }) {
      const at = now();
      const [ignored, tooBroad] = await Promise.all([ignoredOf(candidateId, at), tooBroadOf(candidateId, at, broadFilterThreshold)]);
      return { ignored, tooBroad };
    },

    async givenTo(candidateId, profileId, since, until) {
      const { rows } = await database.query<{ id: string }>(
        `SELECT offer.job_offer_id AS id
           FROM received_offer_email_offer offer JOIN received_offer_email email ON email.id = offer.received_offer_email_id
          WHERE offer.candidate_id = $1 AND offer.profile_id = $2 AND offer.disposition = 'new'
            AND email.read_at > $3 AND email.read_at <= $4
          ORDER BY email.read_at DESC, offer.position`,
        [candidateId, profileId, since, until],
      );
      return [...new Set(rows.map((row) => row.id))];
    },
  };
}
