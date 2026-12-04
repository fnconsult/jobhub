import { describe, expect, it, vi } from "vitest";

const redirect = vi.hoisted(() =>
  vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  }),
);
vi.mock("next/navigation", () => ({ redirect, permanentRedirect: redirect }));

import JobDigestsPage from "./page";

describe("/job-digests (ADR-0124, #1235)", () => {
  it("leads to Mon compte's « Job Digests » Section", () => {
    expect(() => JobDigestsPage()).toThrow("NEXT_REDIRECT /compte/job-digests");
    expect(redirect).toHaveBeenCalledWith("/compte/job-digests");
  });
});
