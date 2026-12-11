import { describe, expect, it } from "vitest";
import { snapshotOfSettings } from "../platform-settings/resolver";
import { emailIntakeDomain, emailIntakeLimits } from "./domain";

const setBy = { updatedBy: "ops@jobbbox.ai", updatedAt: new Date("2026-10-27T10:00:00Z") };

describe("the Email intake domain new Forwarding addresses are on (EMAIL_INTAKE_DOMAIN, #441)", () => {
  it("is alertes.jobbbox.ai while nothing sets it", () => {
    expect(emailIntakeDomain(snapshotOfSettings({}, {}))).toBe("alertes.jobbbox.ai");
  });

  it("is the Back Office's, over env's, in lower case", () => {
    expect(emailIntakeDomain(snapshotOfSettings({ EMAIL_INTAKE_DOMAIN: "alertes.example.test" }, { EMAIL_INTAKE_DOMAIN: { value: "Alertes.Staging.Jobbbox.ai", ...setBy } }))).toBe(
      "alertes.staging.jobbbox.ai",
    );
    expect(emailIntakeDomain(snapshotOfSettings({ EMAIL_INTAKE_DOMAIN: " alertes.example.test " }, {}))).toBe("alertes.example.test");
  });

  it("is the default when env's is not a domain name", () => {
    expect(emailIntakeDomain(snapshotOfSettings({ EMAIL_INTAKE_DOMAIN: "https://alertes.example.test" }, {}))).toBe("alertes.jobbbox.ai");
  });
});

describe("Email intake's limits (#442)", () => {
  it("are 50 emails read a day per Linked mailbox, « filtre trop large » from 20, and the private networks the MTA posts from, while nothing sets them", () => {
    expect(emailIntakeLimits(snapshotOfSettings({}, {}))).toEqual({
      dailyCap: 50,
      broadFilterThreshold: 20,
      mtaIpRanges: ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"],
      employerLookups: { perMailbox: 30, platform: 1000, fantasticJobsMax: 5 },
    });
  });

  it("are the Back Office's, over env's", () => {
    const limits = emailIntakeLimits(
      snapshotOfSettings(
        { EMAIL_INTAKE_DAILY_CAP: "80", EMAIL_INTAKE_MTA_IP_RANGES: "127.0.0.1/32, ::1" },
        { EMAIL_INTAKE_DAILY_CAP: { value: "30", ...setBy }, EMAIL_INTAKE_BROAD_FILTER_THRESHOLD: { value: "12", ...setBy } },
      ),
    );

    expect(limits).toEqual({ dailyCap: 30, broadFilterThreshold: 12, mtaIpRanges: ["127.0.0.1/32", "::1"], employerLookups: { perMailbox: 30, platform: 1000, fantasticJobsMax: 5 } });
  });

  it("cap the Employer lookups a day per Linked mailbox and for the platform (ADR-0136), the Back Office's over env's", () => {
    const limits = emailIntakeLimits(
      snapshotOfSettings({ EMAIL_INTAKE_EMPLOYER_LOOKUPS_PER_DAY: "10", EMAIL_INTAKE_EMPLOYER_LOOKUPS_PLATFORM_PER_DAY: "0" }, { EMAIL_INTAKE_EMPLOYER_LOOKUPS_PER_DAY: { value: "5", ...setBy } }),
    );

    // A platform cap of 0 is out of bounds: its default.
    expect(limits.employerLookups).toEqual({ perMailbox: 5, platform: 1000, fantasticJobsMax: 5 });
  });

  it("ask Fantastic.jobs, the Employer lookup's last resort (#1318), for no more jobs than EMAIL_INTAKE_EMPLOYER_LOOKUP_FANTASTIC_MAX", () => {
    expect(emailIntakeLimits(snapshotOfSettings({ EMAIL_INTAKE_EMPLOYER_LOOKUP_FANTASTIC_MAX: "3" }, {})).employerLookups.fantasticJobsMax).toBe(3);
    expect(emailIntakeLimits(snapshotOfSettings({ EMAIL_INTAKE_EMPLOYER_LOOKUP_FANTASTIC_MAX: "3" }, { EMAIL_INTAKE_EMPLOYER_LOOKUP_FANTASTIC_MAX: { value: "2", ...setBy } })).employerLookups.fantasticJobsMax).toBe(2);
    // None asked is out of bounds: its default.
    expect(emailIntakeLimits(snapshotOfSettings({ EMAIL_INTAKE_EMPLOYER_LOOKUP_FANTASTIC_MAX: "0" }, {})).employerLookups.fantasticJobsMax).toBe(5);
  });

  it("keep the defaults for a value that does not read: a cap out of bounds, IP ranges with none that reads", () => {
    const limits = emailIntakeLimits(snapshotOfSettings({ EMAIL_INTAKE_DAILY_CAP: "0", EMAIL_INTAKE_MTA_IP_RANGES: "mta, partout" }, {}));

    expect(limits.dailyCap).toBe(50);
    expect(limits.mtaIpRanges).toEqual(["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"]);
  });
});
