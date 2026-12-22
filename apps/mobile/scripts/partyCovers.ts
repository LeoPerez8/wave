/**
 * What the phone answers: JPEGs in base64 by song, the songs worth asking for again, and those
 * held until the owner's mobile data choice lets it download them.
 */
export interface CoverAnswer {
  readonly covers: Readonly<Record<string, string>>;
  readonly later: readonly string[];
  readonly held: readonly string[];
}

interface Song {
  readonly id: string;
  readonly tiles: Map<string, HTMLElement>;
  image?: string;
  /** The phone has no cover for it. */
  none?: boolean;
  tries: number;
  /** Not asked for again before this time. */
  due: number;
  /** The permission (`allowed`) this song was held under. A newer one lets it be asked for. */
  held?: number;
}

/** The phone answers at most this many covers a request (`PartyCovers.BATCH`). */
const BATCH = 24;
const TRIES = 4;
/** Songs remembered after their rows are gone, and covers held, the last ones near the screen. */
const KEPT = 300;
const MINUTE = 60_000;
const NOTE = "\u266b";

/**
 * The page's covers. `art` gives a song's tile, a note until its cover arrives. Rows near the
 * screen are asked for in batches, topped up with the rows after them, one request at a time and
 * at most `perMinute` a minute, retries included.
 */
export const createCovers = (
  ask: (ids: readonly string[]) => Promise<CoverAnswer | null>,
  perMinute: () => number,
) => {
  const songs = new Map<string, Song>();
  const owners = new WeakMap<Element, Song>();
  const near = new Set<Element>();
  /** Songs with a cover, the longest away from the screen first. */
  const loaded = new Set<Song>();
  const asked: number[] = [];
  let permission = 0;
  let busy = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const blank = () => {
    const tile = document.createElement("i");
    tile.className = "art";
    tile.textContent = NOTE;
    tile.setAttribute("aria-hidden", "true");
    return tile;
  };
  const paint = (tile: HTMLElement, image?: string) => {
    tile.textContent = image ? "" : NOTE;
    tile.style.backgroundImage = image ? `url("data:image/jpeg;base64,${image}")` : "";
  };
  const drawn = (song: Song) => [...song.tiles.values()].some((tile) => tile.isConnected);
  const wanted = (song: Song) =>
    !song.image && !song.none && song.held !== permission && song.tries < TRIES;
  const nearSongs = () =>
    new Set([...near].filter((tile) => tile.isConnected).map((tile) => owners.get(tile)!));

  const forget = (seen: ReadonlySet<Song>) => {
    for (const song of loaded) {
      if (loaded.size <= KEPT) break;
      if (seen.has(song)) continue;
      loaded.delete(song);
      delete song.image;
      for (const tile of song.tiles.values()) paint(tile);
    }
    for (const song of songs.values()) {
      if (songs.size <= KEPT) return;
      if (drawn(song)) continue;
      for (const tile of song.tiles.values()) {
        observer.unobserve(tile);
        near.delete(tile);
      }
      songs.delete(song.id);
      loaded.delete(song);
    }
  };

  const load = async (): Promise<void> => {
    clearTimeout(timer);
    if (busy) return;
    const onScreen = nearSongs();
    forget(onScreen);
    const now = Date.now();
    const seen = new Set([...onScreen].filter(wanted));
    if (!seen.size) return;
    while (asked.length && asked[0]! <= now - MINUTE) asked.shift();
    const free = asked.length < perMinute() ? now : asked[0]! + MINUTE;
    const start = Math.max(free, Math.min(...[...seen].map((song) => song.due)));
    if (start > now) {
      timer = setTimeout(() => void load(), start - now);
      return;
    }
    const ready = [...songs.values()].filter(
      (song) => wanted(song) && song.due <= now && drawn(song),
    );
    const first = ready.filter((song) => seen.has(song));
    const at = ready.indexOf(first[0]!);
    const batch = [
      ...new Set([...first, ...ready.slice(at), ...ready.slice(0, at).reverse()]),
    ].slice(0, BATCH);
    busy = true;
    asked.push(now);
    const under = permission;
    const answer = await ask(batch.map((song) => song.id)).catch(() => null);
    busy = false;
    for (const song of batch) {
      const image = answer?.covers[song.id];
      if (image) {
        song.image = image;
        song.tries = 0;
        loaded.add(song);
        for (const tile of song.tiles.values()) paint(tile, image);
      } else if (answer?.held.includes(song.id)) song.held = under;
      else if (answer && !answer.later.includes(song.id)) song.none = true;
      else song.due = Date.now() + 1000 * 2 ** ++song.tries;
    }
    return load();
  };

  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        const song = owners.get(target)!;
        if (isIntersecting) near.add(target);
        else near.delete(target);
        if (loaded.delete(song)) loaded.add(song);
      }
      void load();
    },
    { rootMargin: "300px" },
  );

  return {
    /**
     * The tile of song `id`, the same one on every redraw of `place`. A song shown twice on the
     * page needs a place for each.
     */
    art(id: string | null | undefined, place = "list"): HTMLElement {
      if (!id) return blank();
      const song: Song = songs.get(id) ?? { id, tiles: new Map(), tries: 0, due: 0 };
      // The order songs were last drawn in is the order they load ahead and are forgotten.
      songs.delete(id);
      songs.set(id, song);
      let tile = song.tiles.get(place);
      if (!tile) {
        tile = blank();
        song.tiles.set(place, tile);
        owners.set(tile, song);
        if (song.image) paint(tile, song.image);
        observer.observe(tile);
      }
      return tile;
    },
    /** The phone may download covers now, so the ones it held are worth asking for. */
    allowed() {
      permission++;
      void load();
    },
    /** Asks again for the covers given up on, once the connection is back. */
    retry() {
      for (const song of songs.values()) {
        song.tries = 0;
        song.due = 0;
      }
      void load();
    },
  };
};
