/**
 * Followed artists mix: the playable releases of the artists the owner follows, newest first, each
 * one's songs in album order. Its page is a Discover mix's, under `FOLLOWED_MIX_ID`.
 */
import { followPlaySources, homeFollowCards, type FollowRelease } from "@wave/core";
import { useEffect, useMemo, useRef, useState } from "react";

import { useScreenSettled } from "@/lib/screenTiming";
import { online } from "@/native/waveNative";
import { currentFollowCountry } from "@/settings/followCountry";
import { dontPlayExplicit } from "@/settings/dontPlayExplicit";
import { followedArtistsEnabled } from "@/settings/followedArtists";
import { ytMusicEnabled } from "@/settings/ytMusic";
import type { ListedSong } from "@/songs/mixedSongs";
import { useBeenOnline } from "@/ytmusic/beenOnline";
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

type Read = readonly (readonly ListedSong[] | undefined)[];

/** Every song of [cards]' releases, reading the ones not kept; one that can't be read is left out. */
export const readFollowedMix = async (cards: readonly FollowRelease[]): Promise<ListedSong[]> => {
  const songs: ListedSong[] = [];
  for (const entry of sourcesOf(cards))
    songs.push(...(keptSongs(entry) ?? (await songsRead(entry)) ?? []));
  return songs;
};

/**
 * The mix as its page opened it: the releases stay while it's open, and those not kept on the phone
 * join in their place as they're read: the Library's offline too, YouTube Music's once the phone is
 * online. [loading] while one is still to answer.
 */
export const useFollowedMix = () => {
  const settled = useScreenSettled();
  const connected = useBeenOnline();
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
        const songs = (await songsRead(entry)) ?? [];
        if (!current) return;
        answered.current.add(place);
        setRead((before) => before.map((had, index) => (index === place ? songs : had)));
      }
    })();
    return () => {
      current = false;
    };
  }, [entries, settled, connected]);
  const listed = useMemo(() => read.flatMap((songs) => songs ?? []), [read]);
  return { artists, artworkUrl, listed, loading: connected && read.includes(undefined) };
};
