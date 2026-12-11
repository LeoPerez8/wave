/**
 * Wikidata's public SPARQL endpoint and English Wikipedia's API, asked straight from the phone
 * with no key and no Worker, for the artist pages' Awards (docs/spec.md › Artist page, › YT Music
 * artist page, › Security). Core writes the queries, finds the awards list's title and reads the
 * answers (`lookUpArtistAwards`); this only sends them.
 */
import {
  wikidataQueryUrl,
  wikipediaAwardsUrl,
  type WikidataAsk,
  type WikipediaAsk,
} from "@wave/core";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";

/** Why a Wikidata or Wikipedia request got no answer: it couldn't be sent, or none came. */
export class WikidataRequestError extends Data.TaggedError("WikidataRequestError")<{
  readonly reason: "offline" | "failed";
}> {}

/** Says who asks, as Wikimedia's policy wants, with nothing about the owner. */
const USER_AGENT = "Wave/1.0 (music player)";

/**
 * One request to [url], sent once [canSend] still holds (checked as it runs): one that can't be
 * sent fails as offline and sends nothing, and one not answered with a 200 fails. Interrupted, the
 * request stops.
 */
const askOnce = (url: string, accept: string, canSend: () => boolean) =>
  Effect.gen(function* () {
    if (!canSend()) return yield* new WikidataRequestError({ reason: "offline" });
    const response = yield* Effect.tryPromise({
      try: (signal) =>
        fetch(url, { headers: { Accept: accept, "User-Agent": USER_AGENT }, signal }),
      catch: () => new WikidataRequestError({ reason: "failed" }),
    });
    if (response.status !== 200) return yield* new WikidataRequestError({ reason: "failed" });
    return yield* Effect.tryPromise({
      try: (): Promise<unknown> => response.json(),
      catch: () => new WikidataRequestError({ reason: "failed" }),
    });
  });

/**
 * Core's port for Wikidata (`WikidataAsk`): each query sent by `askOnce`, stopped by [signal].
 * A request that gets no answer rejects with its `WikidataRequestError`.
 */
export const askWikidata =
  (canSend: () => boolean, signal: AbortSignal): WikidataAsk =>
  (query) =>
    Effect.runPromise(
      askOnce(wikidataQueryUrl(query), "application/sparql-results+json", canSend),
      { signal },
    );

/**
 * Core's port for Wikipedia (`WikipediaAsk`): each page title sent by `askOnce`, stopped by
 * [signal]. A request that gets no answer rejects with its `WikidataRequestError`.
 */
export const askWikipedia =
  (canSend: () => boolean, signal: AbortSignal): WikipediaAsk =>
  (title) =>
    Effect.runPromise(askOnce(wikipediaAwardsUrl(title), "application/json", canSend), {
      signal,
    });
