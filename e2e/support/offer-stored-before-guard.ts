import { expect } from "@playwright/test";
import pg from "pg";

/**
 * Gives a Job Offer the text it would have had if it was captured before #1303's guard (POSTING_CONTENT_MAX_CHARS): a
 * capture refuses a text that long today, but Job Offers stored before it still have one, and the AI Coach must still
 * cut it to its context limits. Written in the suite's database, the one door left to such a text.
 */
export async function storedBeforeTheGuard(jobOfferId: string, content: string): Promise<string> {
  const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
  await db.connect();
  try {
    const { rowCount } = await db.query("UPDATE job_offer SET content = $2 WHERE id = $1", [jobOfferId, content]);
    expect(rowCount).toBe(1);
  } finally {
    await db.end();
  }
  return jobOfferId;
}
