import { artistReleasesLookup } from "@wave/client/follows/artistReleases";
import * as Effect from "effect/Effect";
import { LibraryStore } from "@/library/LibraryStore";
import { freeTurnEffect, settledTurnEffect } from "@/lib/backgroundWork";
import { namedWork } from "@/lib/stepped";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { withSearchTurn } from "@/ytmusic/searchAllowance";
import { YtMusic, type YtMusicError } from "@/ytmusic/YtMusic";

/** The shared release lookup for any artist (`@wave/client`) over the phone's settings. */
const lookup = artistReleasesLookup<YtMusicError>({
  ytEnabled: ytMusicEnabled,
  offline: (error) => error.reason === "offline",
  settle: settledTurnEffect.pipe(namedWork("Release lookup")),
  answered: freeTurnEffect.pipe(namedWork("Release lookup")),
  // Its Albums searches and album pages share the search allowance, last in line, as the
  // Follows check's do.
  ytTurn: (query, read) => withSearchTurn("newReleases", query, read),
});

/**
 * [artists]' recent releases, followed or not (New releases for you): an artist not followed is
 * looked up when due after 24 hours and kept on the phone, unsynced; a followed one costs nothing.
 */
export const lookUpArtistReleases = (artists: readonly { readonly name: string }[]) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const yt = yield* YtMusic;
    return yield* lookup(store, yt, artists);
  }).pipe(namedWork("release lookup"));
