/**
 * The pages a web search gave: its sources, then the web addresses its answer writes, each once. The answer only points
 * at pages to read: what is found always comes from a page read. Shared by Job discovery's searches and the Employer
 * lookup's (ADR-0136).
 *
 *   searchResultUrls({ sources: ["https://a.test/1"], answer: "Voir https://b.test/2." }); // ["https://a.test/1", "https://b.test/2"]
 */
export function searchResultUrls(search: { sources: readonly string[]; answer: string }): string[] {
  return [...new Set([...search.sources, ...urlsIn(search.answer)])];
}

/** The web addresses written in a text, in order (a Markdown link's too), without the punctuation that follows them. */
function urlsIn(text: string): string[] {
  return (text.match(/https?:\/\/[^\s<>"'`()[\]{}«»]+/g) ?? []).map((url) => url.replace(/[.,;:!?]+$/, ""));
}
