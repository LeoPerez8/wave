/** What the phone answers: JPEGs in base64 by song, and the songs worth asking for again. */
export interface CoverAnswer {
  readonly covers: Readonly<Record<string, string>>;
  readonly later: readonly string[];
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
}

/** The phone answers at most this many covers a request (`PartyCovers.BATCH`). */
const BATCH = 24;
const TRIES = 4;
/** Songs remembered after their rows are gone. */
const KEPT = 300;
const MINUTE = 60_000;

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
  const asked: number[] = [];
  let busy = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const blank = () => {
    const tile = document.createElement("i");
    tile.className = "art";
    tile.textContent = "\u266b";
    tile.setAttribute("aria-hidden", "true");
    return tile;
  };
  const paint = (tile: HTMLElement, image: string) => {
    tile.textContent = "";
    tile.style.backgroundImage = `url("data:image/jpeg;base64,${image}")`;
    observer.unobserve(tile);
    near.delete(tile);
  };
  const drawn = (song: Song) => [...song.tiles.values()].some((tile) => tile.isConnected);
  const wanted = (song: Song) => !song.image && !song.none && song.tries < TRIES;

  const forget = () => {
    for (const song of songs.values()) {
      if (songs.size <= KEPT) return;
      if (drawn(song)) continue;
      for (const tile of song.tiles.values()) {
        observer.unobserve(tile);
        near.delete(tile);
      }
      songs.delete(song.id);
    }
  };

  const load = async (): Promise<void> => {
    clearTimeout(timer);
    if (busy) return;
    forget();
    const now = Date.now();
    const seen = new Set([...near].map((tile) => owners.get(tile)!).filter(wanted));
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
      ...new Set([...first, ...ready.slice(at), ...ready.slice(0, Math.max(at, 0)).reverse()]),
    ].slice(0, BATCH);
    if (!batch.length) return;
    busy = true;
    asked.push(now);
    const answer = await ask(batch.map((song) => song.id)).catch(() => null);
    busy = false;
    for (const song of batch) {
      const image = answer?.covers[song.id];
      if (image) {
        song.image = image;
        for (const tile of song.tiles.values()) paint(tile, image);
      } else if (answer && !answer.later.includes(song.id)) song.none = true;
      else song.due = Date.now() + 1000 * 2 ** ++song.tries;
    }
    return load();
  };

  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting) near.add(target);
        else near.delete(target);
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
        else observer.observe(tile);
      }
      return tile;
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
