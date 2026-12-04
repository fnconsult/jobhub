import { describe, expect, it } from "vitest";
import { logoDomain, servedLogoDomain } from "./domain";

describe("the domain a logo is kept under (ADR-0126)", () => {
  it("is the host in lower case, without its www.", () => {
    expect(logoDomain("Acme.FR")).toBe("acme.fr");
    expect(logoDomain("www.acme.fr")).toBe("acme.fr");
    expect(logoDomain("WWW.Acme.co.uk")).toBe("acme.co.uk");
    expect(logoDomain(" careers.acme.fr. ")).toBe("careers.acme.fr");
  });

  it("is read from an address too: its host only", () => {
    expect(logoDomain("https://www.acme.fr/carrieres?x=1")).toBe("acme.fr");
    expect(logoDomain("http://jobs.acme.fr:8080/")).toBe("jobs.acme.fr");
  });

  it("is none for what is not a public DNS name: an IP address, a single label, a bad label, too long", () => {
    for (const input of ["", "localhost", "192.168.1.10", "10.0.0.1", "[::1]", "acme", "acme..fr", "-acme.fr", "acme-.fr", "ac_me.fr", "acme.fr/x y", "acme.123", `${"a".repeat(64)}.fr`, `${"abcdefghi.".repeat(26)}fr`])
      expect(logoDomain(input), input).toBeNull();
  });

  it("is none for a shared sending platform: its logo would stand for every sender on it", () => {
    for (const input of ["jobs2web.com", "career5.jobs2web.com", "mjt.lu", "x.mjt.lu", "sendgrid.net", "em123.sendgrid.net"]) expect(logoDomain(input), input).toBeNull();
  });

  it("is none for Jobbbox's own domains", () => {
    for (const input of ["jobbbox.fr", "app.jobbbox.fr", "jobbbox.ai", "staging.jobbbox.ai", "ai.jobbbox.app", "jobbbox.test"]) expect(logoDomain(input), input).toBeNull();
  });
});

describe("the domain a logo's address names (/logos/d/<domain>.png)", () => {
  it("is a public DNS name already in its kept form, nothing else", () => {
    expect(servedLogoDomain("acme.fr")).toBe("acme.fr");
    expect(servedLogoDomain("careers.acme.co.uk")).toBe("careers.acme.co.uk");
    for (const input of ["Acme.fr", "www.acme.fr", "acme", "..", "../etc/passwd", "acme.fr%00", "127.0.0.1", "x".repeat(300), "jobbbox.fr", "mjt.lu"])
      expect(servedLogoDomain(input), input).toBeNull();
  });
});
