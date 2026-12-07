// Preloaded into the worker's `logos:fetch` CLI (NODE_OPTIONS=--import, #1277) to stand in for the sites it reads and for
// Logo.dev's API: the suite's machines have no outbound network, and the fetcher refuses private addresses, so a fake
// site on localhost cannot be read. Nothing reaches the real ones. What each domain does is set by FAKE_LOGO_DEV_PLAN,
// a JSON object { "<domain>": { site: "icon" | "none" | "down", logoDev: "found" | "not_found" | "error" } }; a domain
// the plan does not name has no icon on its site and is not found by Logo.dev. Every request to Logo.dev is appended
// as a JSON line { url, authorization } to FAKE_LOGO_DEV_LOG; a request to any other host is not logged.
import { appendFileSync } from "node:fs";
import sharp from "sharp";

const plan = JSON.parse(process.env.FAKE_LOGO_DEV_PLAN ?? "{}");
const log = process.env.FAKE_LOGO_DEV_LOG;
const png = (side) => sharp({ create: { width: side, height: side, channels: 4, background: { r: 200, g: 60, b: 30, alpha: 1 } } }).png().toBuffer();
const isLogoDev = (host) => host === "logo.dev" || host.endsWith(".logo.dev");

globalThis.fetch = async (input, init) => {
  const request = input instanceof Request ? input : null;
  const url = new URL(request ? request.url : String(input));
  const headers = new Headers(init?.headers ?? request?.headers);
  if (isLogoDev(url.hostname)) {
    if (log) appendFileSync(log, `${JSON.stringify({ url: url.toString(), authorization: headers.get("authorization") })}\n`);
    if (url.hostname === "api.logo.dev" && url.pathname === "/v2/brands/logo") {
      const behaviour = plan[url.searchParams.get("domain") ?? ""]?.logoDev;
      if (behaviour === "found") return Response.json({ data: { url: `https://files.logo.dev/sealed/${url.searchParams.get("domain")}.png`, status: "ok" } });
      if (behaviour === "error") return new Response("upstream error", { status: 500 });
      return Response.json({ error: "not_found" }, { status: 404 });
    }
    if (url.hostname === "files.logo.dev") return new Response(await png(256), { status: 200, headers: { "content-type": "image/png" } });
    return new Response("", { status: 404 });
  }
  // A site: only the domains the plan names have anything.
  const site = plan[url.hostname.replace(/^www\./, "")]?.site;
  if (site === "down") throw new TypeError("fetch failed");
  if (site !== "icon") return new Response("", { status: 404 });
  if (url.pathname === "/robots.txt") return new Response("User-agent: *\nAllow: /\n", { headers: { "content-type": "text/plain" } });
  if (url.pathname === "/") return new Response('<!doctype html><html><head><link rel="apple-touch-icon" href="/apple.png"></head><body>Site</body></html>', { headers: { "content-type": "text/html; charset=utf-8" } });
  if (url.pathname === "/apple.png") return new Response(await png(180), { headers: { "content-type": "image/png" } });
  return new Response("", { status: 404 });
};
