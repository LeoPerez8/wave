/**
 * A Genius result in Search's Lyrics section, resolved as Recognize resolves a
 * heard song (#1097), and its long-press menu: Recognize's result actions for
 * what it resolved to, then Open in Genius (Core's `geniusLyricsResultActions`, #1099).
 */
import {
  geniusLyricsResultActionLabels,
  geniusLyricsResultActions,
  resolveRecognizedSong,
  type Catalogue,
  type GeniusHitFound,
  type GeniusLyricsHit,
  type GeniusLyricsResultAction,
  type RecognizedSong,
  type RecognizeResult,
  type RecognizeResultOptions,
  type RecognizeTrack,
  type YtSong,
  type YtSongSearch,
} from "@wave/core";

import { resolveRecognition, type RecognitionLookup } from "./resolveRecognition.ts";

/** What Recognize's resolver hears for a Genius hit: its title and credit, with its cover. */
export const geniusHitSong = (hit: GeniusLyricsHit): RecognizedSong => ({
  title: hit.title,
  artist: hit.artist,
  album: null,
  coverUrl: hit.artworkUrl,
  isrc: null,
  releaseYear: null,
});

/**
 * The Library song first, then one Songs search with YT Music on. A lookup that
 * fails leaves the hit unsearched, so its menu still offers what needs no video.
 */
export const resolveGeniusHit = async <L extends RecognizeTrack, S extends YtSong>(
  lookup: RecognitionLookup<L, S>,
  hit: GeniusLyricsHit,
  signal: AbortSignal,
): Promise<RecognizeResult<L, S>> => {
  const song = geniusHitSong(hit);
  try {
    return (await resolveRecognition(lookup, song, signal)).result;
  } catch {
    const unsearched = resolveRecognizedSong<L, S>(song, [], { ok: false, reason: "failed" });
    if (unsearched.kind !== "resolved") throw new Error("A failed lookup always resolves");
    return unsearched.result;
  }
};

/** How many answers `rememberingLookup` keeps: a few searches' whole lists. */
const REMEMBERED_ANSWERS = 100;

/**
 * [lookup] keeping its latest answered searches for the session, so a result looked up before it
 * shows isn't searched again by its tap or long press. A failed or abandoned one isn't kept.
 */
export const rememberingLookup = <L extends RecognizeTrack, S extends YtSong>(
  lookup: RecognitionLookup<L, S>,
): RecognitionLookup<L, S> => {
  const answers = new Map<string, YtSongSearch<S>>();
  return {
    ...lookup,
    search: async (asker, query, signal, song) => {
      const key = JSON.stringify([song.title, song.artists]);
      const known = answers.get(key);
      if (known !== undefined) return known;
      const answer = await lookup.search(asker, query, signal, song);
      if (answer?.ok === true) {
        answers.set(key, answer);
        if (answers.size > REMEMBERED_ANSWERS) answers.delete(answers.keys().next().value!);
      }
      return answer;
    },
  };
};

/**
 * Looks [hit]'s song up on YT Music before Search shows it, for a hit the Library is known to lack:
 * it reads nothing from the Library, and gives way to searches someone tapped for.
 */
export const findGeniusHit = async <L extends RecognizeTrack, S extends YtSong>(
  lookup: RecognitionLookup<L, S>,
  hit: GeniusLyricsHit,
  signal: AbortSignal,
): Promise<GeniusHitFound> => {
  const background: RecognitionLookup<L, S> = {
    ytMusic: lookup.ytMusic,
    library: () => Promise.resolve([]),
    search: (_asker, query, own, song) => lookup.search("lyricResults", query, own, song),
  };
  const result = await resolveGeniusHit(background, hit, signal);
  return playableOf(result) !== null
    ? "playable"
    : result.kind === "unavailable"
      ? "missing"
      : "failed";
};

/** A song the menu plays: the Library track or the streamed song. */
export type GeniusHitPlayable<L, S> =
  | { readonly source: "library"; readonly track: L }
  | { readonly source: "stream"; readonly song: S };

/** What [result] plays: the Library track or the streamed song; null when it has neither. */
const playableOf = <L extends RecognizeTrack, S extends YtSong>(
  result: RecognizeResult<L, S>,
): GeniusHitPlayable<L, S> | null =>
  result.kind === "library"
    ? { source: "library", track: result.track }
    : result.kind === "stream"
      ? { source: "stream", song: result.song }
      : null;

/** What a tap on a Genius result does. */
export interface GeniusHitTapEffects<L, S> {
  readonly play: (song: GeniusHitPlayable<L, S>) => void;
  /** Neither the Library nor YT Music has the hit's song, or the lookup failed: the screen says so (`couldntFindThisSong`). */
  readonly notFound: () => void;
  /** The hit whose song is being looked up, then null once it plays or isn't found. */
  readonly pending: (hit: GeniusLyricsHit | null) => void;
}

/**
 * Taps on Genius results: each resolves as its long press does (`resolveGeniusHit`) and plays
 * the Library song or the streamed one, else says the song wasn't found. A tap never opens
 * Genius; only the long-press menu's Open in Genius does. One at a time: a tap while one
 * resolves is ignored, so a double tap searches YT Music once and plays once.
 */
export const geniusHitOpener = <L extends RecognizeTrack, S extends YtSong>(
  lookup: RecognitionLookup<L, S>,
  effects: GeniusHitTapEffects<L, S>,
): ((hit: GeniusLyricsHit) => Promise<void>) => {
  let opening = false;
  return async (hit) => {
    if (opening) return;
    opening = true;
    effects.pending(hit);
    try {
      const result = await resolveGeniusHit(lookup, hit, new AbortController().signal).catch(
        () => null,
      );
      const playable = result === null ? null : playableOf(result);
      if (playable !== null) effects.play(playable);
      else effects.notFound();
    } finally {
      opening = false;
      effects.pending(null);
    }
  };
};

/** The entries the app runs as the song's own menu does. */
export type GeniusHitSongAction = Extract<
  GeniusLyricsResultAction,
  "addToQueue" | "magicQueue" | "goToAlbum" | "goToArtist" | "related" | "editSong" | "share"
>;

/** What the menu's entries do. */
export interface GeniusHitEffects<L extends RecognizeTrack, S extends YtSong> {
  readonly play: (song: GeniusHitPlayable<L, S>) => void;
  readonly playNext: (song: GeniusHitPlayable<L, S>) => void;
  readonly addToPlaylist: (result: RecognizeResult<L, S>) => void;
  /** Stars ([on]) or unstars the song, with the toast a menu's star shows. */
  readonly favorite: (song: GeniusHitPlayable<L, S>, on: boolean) => void;
  /** Runs a song menu entry of the same name for [result], as that kind of song's menu does. */
  readonly songAction: (action: GeniusHitSongAction, result: RecognizeResult<L, S>) => void;
  readonly download: (song: S) => void;
  readonly cancelDownload: (song: S) => void;
  readonly openUrl: (url: string) => void;
}

export interface GeniusHitMenuEntry {
  readonly action: GeniusLyricsResultAction;
  readonly label: string;
  readonly run: () => void;
}

/** The menu's entries for [hit] resolved to [result], in Core's order and [catalogue]'s language. */
export const geniusHitMenu = <L extends RecognizeTrack, S extends YtSong>(
  hit: GeniusLyricsHit,
  result: RecognizeResult<L, S>,
  options: RecognizeResultOptions,
  catalogue: Catalogue,
  effects: GeniusHitEffects<L, S>,
): readonly GeniusHitMenuEntry[] => {
  const labels = geniusLyricsResultActionLabels(catalogue);
  const playable = playableOf(result);
  const run = (action: GeniusLyricsResultAction): void => {
    switch (action) {
      case "play":
        if (playable !== null) effects.play(playable);
        return;
      case "playNext":
        if (playable !== null) effects.playNext(playable);
        return;
      case "addToPlaylist":
        effects.addToPlaylist(result);
        return;
      case "favorite":
      case "unfavorite":
        if (playable !== null) effects.favorite(playable, action === "favorite");
        return;
      case "addToQueue":
      case "magicQueue":
      case "goToAlbum":
      case "goToArtist":
      case "related":
      case "editSong":
      case "share":
        effects.songAction(action, result);
        return;
      case "download":
      case "retryDownload":
        if (result.kind === "stream") effects.download(result.song);
        return;
      case "cancelDownload":
        if (result.kind === "stream") effects.cancelDownload(result.song);
        return;
      case "openInGenius":
        effects.openUrl(hit.url);
        return;
    }
  };
  return geniusLyricsResultActions(result, options).map((action) => ({
    action,
    label: labels[action],
    run: () => run(action),
  }));
};
