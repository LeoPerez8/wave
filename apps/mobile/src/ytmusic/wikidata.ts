/**
 * Wikidata's public SPARQL endpoint, asked straight from the phone with no key and no Worker, for
 * the artist pages' Awards (docs/spec.md › Artist page, › YT Music artist page, › Security). Core
 * writes the queries and reads the answers (`lookUpWikidataAwards`); this only sends them.
 */
import { wikidataQueryUrl, type WikidataAsk } from "@wave/core";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";

/** Why a Wikidata request got no answer: it couldn't be sent, or Wikidata didn't answer. */
export class WikidataRequestError extends Data.TaggedError("WikidataRequestError")<{
  readonly reason: "offline" | "failed";
}> {}

/** Says who asks, as Wikimedia's policy wants, with nothing about the owner. */
const HEADERS = {
  Accept: "application/sparql-results+json",
  "User-Agent": "Wave/1.0 (music player)",
};

/**
 * One SPARQL [query], sent once [canSend] still holds (checked as it runs): one that can't be sent
 * fails as offline and sends nothing, and one Wikidata doesn't answer with a 200 fails.
 * Interrupted, the request stops.
 */
const askOnce = (query: string, canSend: () => boolean) =>
  Effect.gen(function* () {
    if (!canSend()) return yield* new WikidataRequestError({ reason: "offline" });
    const response = yield* Effect.tryPromise({
      try: (signal) => fetch(wikidataQueryUrl(query), { headers: HEADERS, signal }),
      catch: () => new WikidataRequestError({ reason: "failed" }),
    });
    if (response.status !== 200) return yield* new WikidataRequestError({ reason: "failed" });
    return yield* Effect.tryPromise({
      try: (): Promise<unknown> => response.json(),
      catch: () => new WikidataRequestError({ reason: "failed" }),
    });
  });

/**
 * Core's port for the lookup (`WikidataAsk`): each query sent by `askOnce`, stopped by [signal].
 * A request that gets no answer rejects with its `WikidataRequestError`.
 */
export const askWikidata =
  (canSend: () => boolean, signal: AbortSignal): WikidataAsk =>
  (query) =>
    Effect.runPromise(askOnce(query, canSend), { signal });
