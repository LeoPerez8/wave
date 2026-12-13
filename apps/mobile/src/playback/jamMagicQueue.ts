/**
 * DJ Jam's Play (docs/spec.md, DJ Jam; spec #2118): a Magic Queue whose taste
 * members are the people picked. Core gives its seeds (`jamQueueSeeds`):
 * every account member's orbit songs, and the owner's In your orbit songs
 * when the owner is in, each tagged with whose it is so batches take turns
 * (`magicBatchRadios`). Each seed plays as an orbit's does: the Library's
 * file, else its stream, else a YouTube Music search. It opens on Core's
 * first song (`jamFirstSong`: the one most of them share), else the next seed
 * that plays, never a disliked or explicit-filtered one (`jamOpeners`), and
 * keeps DJ's Adjust choices.
 */
import {
  explicitPassOver,
  inYourOrbitSongs,
  jamOpeners,
  jamQueueSeeds,
  jamSeed,
  magicSessionDisliked,
  settleUnsearched,
  ytTrackId,
  type DjSettings,
  type ExplicitFlag,
  type MagicTasteAccount,
  type MagicTasteMember,
  type OrbitQueueSeed,
  type YtSong,
} from "@wave/core";
import * as Effect from "effect/Effect";

import { readMostListenedRecently } from "@/home/mostListenedRecentlyRead";
import { dislikedSongsNow } from "@/library/dislikes";
import { LibraryStore } from "@/library/LibraryStore";
import { currentLocalisation } from "@/localisation/localisation";
import { dontPlayExplicit } from "@/settings/dontPlayExplicit";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { searchRecordingInTurn } from "@/ytmusic/askYtMusic";

import { startMagicQueue, type DjStart } from "./MagicQueue";
import { orbitLibraryId, readOrbitLibrary, sessionOrbitLibraryId } from "./orbitLibrary";
import { MAGIC_RADIO_DEADLINE_MS } from "./songRadioSession";
import { latestTasteProfile } from "./TasteProfile";

/** A seed's YouTube Music song: its stream, or what a search for it found; null otherwise. */
const streamOf = (seed: OrbitQueueSeed) =>
  Effect.gen(function* () {
    if (seed.from === "stream") return seed.song;
    if (seed.from !== "search") return null;
    const answer = yield* Effect.tryPromise(() => searchRecordingInTurn("playing", seed.song)).pipe(
      Effect.orElseSucceed(() => null),
    );
    if (answer === null) return null;
    const settled = settleUnsearched(seed.song, answer);
    return settled.kind === "found" ? settled.becomes.song : null;
  });

/** The owner's In your orbit songs, as a Jam's seeds: the Library's files and streams. */
const ownOrbit = (store: LibraryStore["Service"]) =>
  Effect.gen(function* () {
    const tiles = inYourOrbitSongs(
      yield* readMostListenedRecently(store, Date.now(), dontPlayExplicit()),
    );
    return tiles.map((tile): OrbitQueueSeed =>
      tile.source === "library"
        ? { from: "library", trackId: tile.song.id, title: tile.song.title }
        : { from: "stream", song: tile.song },
    );
  }).pipe(Effect.orElseSucceed((): readonly OrbitQueueSeed[] => []));

/**
 * Starts a Jam of [members] (2 to 6, in the order picked), ranked with DJ's
 * Adjust [settings]. Searches for seeds without a video answer within DJ's
 * deadline, or are left out. Nothing starts when DJ closed meanwhile
 * ([closed]) or no seed can play.
 */
export const startJamMagicQueue = (
  members: readonly MagicTasteMember[],
  settings: DjSettings,
  closed?: AbortSignal,
) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const accounts = members.filter((member): member is MagicTasteAccount => !("owner" in member));
    yield* Effect.forEach(accounts, (account) => readOrbitLibrary(account), { discard: true });
    const own = members.some((member) => "owner" in member) ? yield* ownOrbit(store) : [];
    const disliked = magicSessionDisliked(
      { tasteMembers: members },
      dislikedSongsNow(),
      sessionOrbitLibraryId({ tasteMembers: members }),
    );
    const seeds = jamQueueSeeds(members, {
      playableId: (account) => orbitLibraryId(account, true),
      ytMusic: ytMusicEnabled(),
      ownOrbit: own,
      ownTaste: latestTasteProfile(),
      disliked,
    });
    const libraryIds = [
      ...new Set(
        seeds.flatMap(({ seed }) => (seed.from === "library" ? [Number(seed.trackId)] : [])),
      ),
    ];
    const rows = libraryIds.length === 0 ? [] : yield* store.songsByIds(libraryIds);
    // The searches run together, within the deadline DJ's start keeps.
    const found = yield* Effect.forEach(
      seeds,
      ({ seed }) =>
        seed.from === "library"
          ? Effect.succeed(null)
          : streamOf(seed).pipe(
              Effect.timeout(MAGIC_RADIO_DEADLINE_MS),
              Effect.orElseSucceed(() => null),
            ),
      { concurrency: "unbounded" },
    );
    if (closed?.aborted === true) return "failed" satisfies DjStart;
    // Each seed's queue track id, in the seeds' order: the first song first.
    const trackIds = seeds.map(({ seed }, at) =>
      seed.from === "library"
        ? String(seed.trackId)
        : found[at] === null || found[at] === undefined
          ? null
          : ytTrackId(found[at].videoId),
    );
    const seedMembers = new Map<string, readonly string[]>();
    seeds.forEach(({ members: of }, at) => {
      const id = trackIds[at];
      if (id === null || id === undefined) return;
      seedMembers.set(id, [...new Set([...(seedMembers.get(id) ?? []), ...of])]);
    });
    const streamed = [
      ...new Map(
        found.flatMap((song): [string, YtSong][] => (song === null ? [] : [[song.videoId, song]])),
      ).values(),
    ];
    const explicitOf = new Map<string, ExplicitFlag | boolean>([
      ...rows.map((row) => [String(row.id), row.explicit] as const),
      ...streamed.map((song) => [ytTrackId(song.videoId), song.explicit] as const),
    ]);
    const openers = jamOpeners(trackIds, {
      disliked,
      passOver: explicitPassOver({ on: dontPlayExplicit(), flagOf: (id) => explicitOf.get(id) }),
    });
    // Nothing it may open on: a disliked or explicit-filtered song never opens a Jam.
    if (openers.length === 0) return "empty" satisfies DjStart;
    const started = yield* startMagicQueue(
      jamSeed(members, currentLocalisation().strings),
      rows,
      streamed,
      undefined,
      {
        tasteMembers: members,
        first: openers,
        dj: settings,
        seedMembers,
        ...(closed === undefined ? {} : { closed }),
      },
    );
    return (started ? "started" : "failed") satisfies DjStart;
  });
