/**
 * Followed artists mix: the playable releases of the artists the owner follows, newest first, each
 * one's songs in album order. Its page is a Discover mix's, under `FOLLOWED_MIX_ID`.
 */
import {
  discoverTrackId,
  followPlaySources,
  homeFollowCards,
  recordingKeyOf,
  type FollowRelease,
} from "@wave/core";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { useScreenSettled } from "@/lib/screenTiming";
import { currentDislikedSongs, useDislikedSongs } from "@/library/dislikes";
import { online, subscribeConnectivity } from "@/native/waveNative";
import { currentFollowCountry } from "@/settings/followCountry";
import { dontPlayExplicit } from "@/settings/dontPlayExplicit";
import { followedArtistsEnabled } from "@/settings/followedArtists";
import { ytMusicEnabled } from "@/settings/ytMusic";
import type { ListedSong } from "@/songs/mixedSongs";
import { knownHomeFollow } from "./knownHomeFollow";
import { releaseSongsOf } from "./playNewReleases";

/** The mix's releases now, as Home's card shows them. */
const releasesNow = (): readonly FollowRelease[] =>
  homeFollowCards(knownHomeFollow.get(), {
    now: Date.now(),
    enabled: followedArtistsEnabled(),
    ytMusic: ytMusicEnabled(),
    blockExplicit: dontPlayExplicit(),
    country: currentFollowCountry(),
  }).releaseCards;

const sourcesOf = (cards: readonly FollowRelease[]) =>
  followPlaySources(cards, { ytMusic: ytMusicEnabled() }).map((source) => ({
    source,
    card: cards.find((card) => card.key === source.key)!,
  }));

/** The songs a release check already kept, so most of the mix draws in the first frame. */
const keptSongs = ({ source, card }: ReturnType<typeof sourcesOf>[number]) =>
  source.kind === "library" || !card.songs?.length
    ? undefined
    : card.songs.map((song): ListedSong => ({
        source: "stream",
        song: {
          ...song,
          album: card.title,
          albumId: source.browseId,
          artworkUrl: song.artworkUrl ?? card.artworkUrl,
          explicit: card.explicit,
        },
      }));

/** One release's songs as read now; null when it couldn't be, so the others still show. */
const songsRead = ({ source, card }: ReturnType<typeof sourcesOf>[number]) =>
  releaseSongsOf(source, card.title).catch(() => null);

/** Undefined until a release is read, null when the read failed. */
type Read = readonly (readonly ListedSong[] | null | undefined)[];

/**
 * What the mix keeps of each release it is given, in order: no [disliked] song, and none an
 * earlier release already gave (a single that is also on the album). Songs of one release are only
 * the same by id: its "Part 1" and "Part 2" share a recording key.
 */
const mixPick = (disliked: ReadonlySet<string>) => {
  const seen = new Set<string>();
  return (songs: readonly ListedSong[]): ListedSong[] => {
    const recordings: string[] = [];
    const picked = songs.filter((entry) => {
      const id = discoverTrackId(entry);
      const { title, album, credit } =
        entry.source === "library"
          ? { ...entry.track, credit: entry.track.artist }
          : { ...entry.song, credit: entry.song.artists.join(", ") };
      const recording = recordingKeyOf({ title, album, credit });
      if (seen.has(id) || (recording !== null && seen.has(recording))) return false;
      seen.add(id);
      if (recording !== null) recordings.push(recording);
      return !disliked.has(id);
    });
    for (const recording of recordings) seen.add(recording);
    return picked;
  };
};

/** One read per release of [cards], for a play that starts with the first and adds the rest. */
export const followedMixReads = async (cards: readonly FollowRelease[]) => {
  const pick = mixPick(await currentDislikedSongs());
  return sourcesOf(cards).map((entry) => async () => {
    const songs = keptSongs(entry) ?? (await songsRead(entry));
    return songs === null ? null : pick(songs);
  });
};

/** Every song of [cards]' releases, reading the ones not kept; one that can't be read is left out. */
export const readFollowedMix = async (cards: readonly FollowRelease[]): Promise<ListedSong[]> => {
  const songs: ListedSong[] = [];
  for (const read of await followedMixReads(cards)) songs.push(...((await read()) ?? []));
  return songs;
};

/**
 * The mix as its page opened it: the releases stay while it's open, and those not kept on the phone
 * join in their place as they're read: the Library's offline too, YouTube Music's once the phone is
 * online. One that failed is read again when the phone comes back online. [loading] while one is
 * still to answer, [gone] when the mix has no release left.
 */
export const useFollowedMix = () => {
  const settled = useScreenSettled();
  const connected = useSyncExternalStore(subscribeConnectivity, online);
  const disliked = useDislikedSongs();
  const answered = useRef(new Set<number>());
  const [{ entries, artists, artworkUrl }] = useState(() => {
    const cards = releasesNow();
    const names = new Map(knownHomeFollow.get()?.follows.map((f) => [f.key, f.name]));
    return {
      entries: sourcesOf(cards),
      artists: [...new Set(cards.flatMap((card) => names.get(card.artistKey) ?? []))],
      artworkUrl: cards.find((card) => card.artworkUrl !== null)?.artworkUrl ?? null,
    };
  });
  const [read, setRead] = useState<Read>(() => entries.map(keptSongs));
  useEffect(() => {
    if (!settled) return;
    let current = true;
    void (async () => {
      for (const [place, entry] of entries.entries()) {
        if (answered.current.has(place) || keptSongs(entry) !== undefined) continue;
        if (entry.source.kind === "yt" && !online()) continue;
        // One that failed before is loading again.
        setRead((before) =>
          before[place] === null
            ? before.map((had, index) => (index === place ? undefined : had))
            : before,
        );
        const songs = await songsRead(entry);
        if (!current) return;
        if (songs !== null) answered.current.add(place);
        setRead((before) => before.map((had, index) => (index === place ? songs : had)));
      }
    })();
    return () => {
      current = false;
    };
  }, [entries, settled, connected]);
  const listed = useMemo(() => {
    const pick = mixPick(disliked);
    return read.flatMap((songs) => pick(songs ?? []));
  }, [read, disliked]);
  // Offline, only the Library's releases can still answer.
  const loading = entries.some(
    ({ source }, place) => read[place] === undefined && (connected || source.kind === "library"),
  );
  return { artists, artworkUrl, listed, loading, gone: entries.length === 0 };
};
