/**
 * Wikidata's public SPARQL endpoint, asked straight from the phone with no key and no Worker, for
 * the artist page's Awards (docs/spec.md › Artist page, › Security). Core writes the queries and
 * reads the answers (`lookUpWikidataAwards`); this only sends them.
 */
import { wikidataQueryUrl, type WikidataAsk } from "@wave/core";

/** Why a Wikidata request got no answer: it couldn't be sent, or Wikidata didn't answer. */
export class WikidataRequestError extends Error {
  readonly reason: "offline" | "failed";
  constructor(reason: "offline" | "failed") {
    super(`Wikidata request ${reason}`);
    this.reason = reason;
  }
}

/** Says who asks, as Wikimedia's policy wants, with nothing about the owner. */
const HEADERS = {
  Accept: "application/sparql-results+json",
  "User-Agent": "Wave/1.0 (music player)",
};

/**
 * Sends each query once [canSend] still holds (checked as it runs), stopped by [signal]: a query
 * that can't be sent fails as offline and sends nothing, and one Wikidata doesn't answer with a
 * 200 fails.
 */
export const askWikidata =
  (canSend: () => boolean, signal: AbortSignal): WikidataAsk =>
  async (query) => {
    if (!canSend()) throw new WikidataRequestError("offline");
    let response: Response;
    try {
      response = await fetch(wikidataQueryUrl(query), { headers: HEADERS, signal });
    } catch {
      throw new WikidataRequestError("failed");
    }
    if (response.status !== 200) throw new WikidataRequestError("failed");
    return response.json();
  };
