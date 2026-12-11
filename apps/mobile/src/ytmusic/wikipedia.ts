/**
 * English Wikipedia's public API, asked straight from the phone with no key and no Worker, for
 * the artist pages' Awards (docs/spec.md › Artist page, › YT Music artist page, › Security). Core
 * finds the awards list's title and reads the page (`lookUpArtistAwards`); this only sends the
 * title.
 */
import { wikipediaAwardsUrl, type WikipediaAsk } from "@wave/core";
import * as Effect from "effect/Effect";

import { WikidataRequestError } from "@/ytmusic/wikidata";

/** Says who asks, as Wikimedia's policy wants, with nothing about the owner. */
const HEADERS = { Accept: "application/json", "User-Agent": "Wave/1.0 (music player)" };

/**
 * One page [title], asked once [canSend] still holds (checked as it runs): one that can't be sent
 * fails as offline and sends nothing, and one Wikipedia doesn't answer with a 200 fails.
 * Interrupted, the request stops.
 */
const askOnce = (title: string, canSend: () => boolean) =>
  Effect.gen(function* () {
    if (!canSend()) return yield* new WikidataRequestError({ reason: "offline" });
    const response = yield* Effect.tryPromise({
      try: (signal) => fetch(wikipediaAwardsUrl(title), { headers: HEADERS, signal }),
      catch: () => new WikidataRequestError({ reason: "failed" }),
    });
    if (response.status !== 200) return yield* new WikidataRequestError({ reason: "failed" });
    return yield* Effect.tryPromise({
      try: (): Promise<unknown> => response.json(),
      catch: () => new WikidataRequestError({ reason: "failed" }),
    });
  });

/**
 * Core's port for the awards list (`WikipediaAsk`): each title sent by `askOnce`, stopped by
 * [signal]. A request that gets no answer rejects with its `WikidataRequestError`.
 */
export const askWikipedia =
  (canSend: () => boolean, signal: AbortSignal): WikipediaAsk =>
  (title) =>
    Effect.runPromise(askOnce(title, canSend), { signal });
