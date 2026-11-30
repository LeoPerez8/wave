/**
 * The artist graph's build, kept between reads (#1587). It takes in what was
 * written instead of being built again from every row: a play (`plays`; the
 * plays still going on as `tentativePlays`, taken back out before the next
 * ones), the catalog's changed songs (`syncCatalog`), and the saved pages
 * again (`resetPages`, `pages`). A change it can't take in one at a time (a
 * song's credits) starts its plays over (`resetPlays`). `graph()` hands out
 * the graph as it is now: an artist's edges are combined the first time they
 * are asked for, and a later write never changes a graph already handed out.
 * Taken in the same rows, it gives the graph `artistGraph` gives.
 */
import { catalogSeedKeys, type CatalogSong } from "./candidateCatalog.ts";
import {
  ARTIST_GRAPH_WEIGHTS,
  ARTIST_SESSION_GAP_MS,
  type ArtistGraph,
  type ArtistGraphPlay,
  type ArtistGraphSources,
  type ArtistGraphWeights,
} from "./artistGraph.ts";
import { tastePlaySignal } from "./tasteProfile.ts";

export type ArtistGraphCatalogEntry = {
  readonly song: Pick<CatalogSong["song"], "artists">;
  readonly radios: CatalogSong["radios"];
};

type Counts = Map<string, Map<string, number>>;

/** A count of [n] pieces of evidence as a closeness: one is half, each more halves the rest. */
const saturated = (n: number): number => 1 - 0.5 ** n;

const add = (counts: Counts, a: string, b: string, by: number): void => {
  let of = counts.get(a);
  if (of === undefined) counts.set(a, (of = new Map()));
  const n = (of.get(b) ?? 0) + by;
  if (n > 0) of.set(b, n);
  else {
    of.delete(b);
    if (of.size === 0) counts.delete(a);
  }
};

/** One source's value of a key as one graph saw it: what is written after it stays out. */
class Seen<V> {
  readonly frozen = new Map<string, V | undefined>();
  rest: (key: string) => V | undefined;
  constructor(rest: (key: string) => V | undefined) {
    this.rest = rest;
  }
  get = (key: string): V | undefined =>
    this.frozen.has(key) ? this.frozen.get(key) : this.rest(key);
}

/**
 * A source's values by key, read through [live] from what the build keeps
 * now, with what each graph handed out saw: before a key is written, its
 * value as the latest graph saw it is kept for that graph (`touch`). Older
 * graphs ask the next one for keys written after them.
 */
class Versioned<V> {
  private seen: Seen<V> | null = null;
  private touched = false;
  private live: (key: string) => V | undefined;
  constructor(live: (key: string) => V | undefined) {
    this.live = live;
  }
  touch(key: string): void {
    const seen = this.seen;
    if (seen !== null && !seen.frozen.has(key)) seen.frozen.set(key, this.live(key));
    this.touched = true;
  }
  /** The source is kept anew from here ([live] reads the new one); the old one is never written again. */
  replace(live: (key: string) => V | undefined): void {
    this.live = live;
    this.seen = null;
  }
  capture(): Seen<V> {
    if (this.seen !== null && !this.touched) return this.seen;
    const seen = new Seen<V>(this.live);
    if (this.seen !== null) this.seen.rest = seen.get;
    this.seen = seen;
    this.touched = false;
    return seen;
  }
}

/** A read-only map over [keys] whose values [get] works out when asked. */
class LazyMap<V> implements ReadonlyMap<string, V> {
  private readonly keyList: readonly string[];
  readonly get: (key: string) => V | undefined;
  constructor(keyList: readonly string[], get: (key: string) => V | undefined) {
    this.keyList = keyList;
    this.get = get;
  }
  has(key: string): boolean {
    return this.get(key) !== undefined;
  }
  get size(): number {
    let size = 0;
    for (const key of this.keyList) if (this.get(key) !== undefined) size++;
    return size;
  }
  *entries(): MapIterator<[string, V]> {
    for (const key of this.keyList) {
      const value = this.get(key);
      if (value !== undefined) yield [key, value];
    }
  }
  *keys(): MapIterator<string> {
    for (const [key] of this.entries()) yield key;
  }
  *values(): MapIterator<V> {
    for (const [, value] of this.entries()) yield value;
  }
  [Symbol.iterator](): MapIterator<[string, V]> {
    return this.entries();
  }
  forEach(each: (value: V, key: string, map: ReadonlyMap<string, V>) => void): void {
    for (const [key, value] of this.entries()) each(value, key, this);
  }
}

type Before = { readonly endedAt: number; readonly artists: readonly string[] };
/** A play's artists worked out once per credit list: their keys, and each name as it sets its key. */
type Credited = { readonly keys: readonly string[]; readonly named: readonly [string, string][] };

/** How a catalog song is kept: its row, its place among the songs, the sync that last saw it. */
type CatalogRecord = { entry: ArtistGraphCatalogEntry; order: number; pass: number };

/** Whether [a] and [b] say the same to the graph: the same credits and the same radios. */
const sameEvidence = (a: ArtistGraphCatalogEntry, b: ArtistGraphCatalogEntry): boolean => {
  if (a.song.artists.length !== b.song.artists.length || a.radios.length !== b.radios.length)
    return false;
  for (let i = 0; i < a.song.artists.length; i++)
    if (a.song.artists[i] !== b.song.artists[i]) return false;
  for (let i = 0; i < a.radios.length; i++)
    if (a.radios[i]!.seed !== b.radios[i]!.seed || a.radios[i]!.seedName !== b.radios[i]!.seedName)
      return false;
  return true;
};

/**
 * A build kept between reads. Each next() takes one catalog song, page or
 * play: a step per Map operation costs the slice more than the operation.
 */
export const createArtistGraphBuild = (weights: ArtistGraphWeights = ARTIST_GRAPH_WEIGHTS) => {
  // Each distinct name is worked out once for the build's life.
  const seedKey = catalogSeedKeys();

  // Radio co-occurrence: songs a seed's radio brought, by seed then artist, and back.
  const radioOut: Counts = new Map();
  const radioIn: Counts = new Map();
  const radio = new Versioned<Map<string, number>>((key) => {
    const out = radioOut.get(key);
    const back = radioIn.get(key);
    if (out === undefined && back === undefined) return undefined;
    const most = new Map<string, number>(out);
    for (const [other, n] of back ?? []) most.set(other, Math.max(most.get(other) ?? 0, n));
    for (const [other, n] of most) most.set(other, saturated(n));
    return most;
  });
  // A saved page's similar artists: the closer evidence stands, both ways.
  let similar: Counts = new Map();
  const similarLive = (of: Counts) => (key: string) => {
    const evidence = of.get(key);
    return evidence === undefined ? undefined : new Map(evidence);
  };
  const similarSeen = new Versioned(similarLive(similar));
  // The owner's sessions: each pair's count, both ways.
  let sessions: Counts = new Map();
  const sessionLive = (of: Counts) => (key: string) => {
    const counts = of.get(key);
    if (counts === undefined) return undefined;
    const evidence = new Map<string, number>();
    for (const [other, n] of counts) evidence.set(other, saturated(n));
    return evidence;
  };
  const session = new Versioned(sessionLive(sessions));

  // Names as last seen in each source; plays come after pages, pages after the catalog.
  // The catalog's: each key's name in each song that names it, by the song's place.
  const catalogNames = new Map<string, Map<number, string>>();
  const catalogTop = new Map<string, number>();
  const catalogName = new Versioned<string>((key) => {
    const top = catalogTop.get(key);
    return top === undefined ? undefined : catalogNames.get(key)!.get(top);
  });
  let pageNames = new Map<string, string>();
  const namesLive = (of: Map<string, string>) => (key: string) => of.get(key);
  const pageName = new Versioned<string>(namesLive(pageNames));
  let playNames = new Map<string, string>();
  const playName = new Versioned<string>(namesLive(playNames));

  // Every key some source names, for a graph's keys.
  let keys = new Set<string>();
  let keyList: readonly string[] | null = null;
  const known = (key: string): void => {
    if (keys.has(key)) return;
    keys.add(key);
    keyList = null;
  };
  const forget = (key: string): void => {
    if (catalogTop.has(key) || pageNames.has(key) || playNames.has(key)) return;
    if (keys.delete(key)) keyList = null;
  };
  const rekey = (): void => {
    keys = new Set([...catalogTop.keys(), ...pageNames.keys(), ...playNames.keys()]);
    keyList = null;
  };

  // The catalog.
  const songs = new Map<string, CatalogRecord>();
  let nextOrder = 0;
  let pass = 0;
  const nameInCatalog = (key: string, name: string, order: number): void => {
    catalogName.touch(key);
    let of = catalogNames.get(key);
    if (of === undefined) catalogNames.set(key, (of = new Map()));
    of.set(order, name);
    if (order >= (catalogTop.get(key) ?? -1)) catalogTop.set(key, order);
    known(key);
  };
  const unnameInCatalog = (key: string, order: number): void => {
    const of = catalogNames.get(key);
    if (of === undefined || !of.has(order)) return;
    catalogName.touch(key);
    of.delete(order);
    if (of.size === 0) {
      catalogNames.delete(key);
      catalogTop.delete(key);
      forget(key);
    } else if (catalogTop.get(key) === order) catalogTop.set(key, Math.max(...of.keys()));
  };
  /** [entry]'s evidence in or out ([by] 1 or -1), at the catalog's [order]. */
  const takeCatalog = (entry: ArtistGraphCatalogEntry, order: number, by: 1 | -1): void => {
    const artists = new Set<string>();
    for (const name of entry.song.artists) {
      const key = seedKey(name);
      if (key === null) continue;
      artists.add(key);
      if (by === 1) nameInCatalog(key, name, order);
      else unnameInCatalog(key, order);
    }
    for (const { seed, seedName } of entry.radios) {
      if (seedKey(seedName) === null) continue;
      if (by === 1) nameInCatalog(seed, seedName, order);
      else unnameInCatalog(seed, order);
      for (const artist of artists) {
        if (artist === seed) continue;
        radio.touch(seed);
        radio.touch(artist);
        add(radioOut, seed, artist, by);
        add(radioIn, artist, seed, by);
      }
    }
  };

  // Pages.
  const notePage = (a: string, b: string, closeness: number): void => {
    for (const [from, to] of [
      [a, b],
      [b, a],
    ] as const) {
      similarSeen.touch(from);
      let of = similar.get(from);
      if (of === undefined) similar.set(from, (of = new Map()));
      of.set(to, Math.max(of.get(to) ?? 0, closeness));
    }
  };
  const namePage = (key: string, name: string): void => {
    pageName.touch(key);
    pageNames.set(key, name);
    known(key);
  };

  // Plays.
  let before: Before | null = null;
  let credited = new WeakMap<readonly string[], Credited>();
  const creditsOf = (artists: readonly string[]): Credited => {
    let of = credited.get(artists);
    if (of === undefined) {
      const keyed = new Set<string>();
      const named: [string, string][] = [];
      for (const name of artists) {
        const key = seedKey(name);
        if (key === null) continue;
        keyed.add(key);
        named.push([key, name]);
      }
      of = { keys: [...keyed], named };
      credited.set(artists, of);
    }
    return of;
  };
  /** What the plays still going on wrote, to take back out: their pairs, the names they replaced. */
  type Tentative = {
    readonly before: Before | null;
    readonly pairs: [string, string][];
    readonly names: Map<string, string | undefined>;
  };
  let tentative: Tentative | null = null;
  const pair = (a: string, b: string, by: 1 | -1): void => {
    session.touch(a);
    session.touch(b);
    add(sessions, a, b, by);
    add(sessions, b, a, by);
  };
  const namePlay = (key: string, name: string): void => {
    if (tentative !== null && !tentative.names.has(key))
      tentative.names.set(key, playNames.get(key));
    playName.touch(key);
    playNames.set(key, name);
    known(key);
  };
  function* takePlays(plays: Iterable<ArtistGraphPlay>): Generator<void> {
    for (const play of plays) {
      if (tastePlaySignal(play) === "skip") {
        yield;
        continue;
      }
      const { keys: artists, named } = creditsOf(play.artists);
      for (const [key, name] of named) namePlay(key, name);
      if (before !== null && play.startedAt - before.endedAt < ARTIST_SESSION_GAP_MS)
        for (const a of before.artists)
          for (const b of artists)
            if (a !== b) {
              pair(a, b, 1);
              tentative?.pairs.push([a, b]);
            }
      before = { endedAt: play.startedAt + play.listenedMs, artists };
      yield;
    }
  }
  const untakeTentative = (): void => {
    const taken = tentative;
    if (taken === null) return;
    tentative = null;
    for (const [a, b] of taken.pairs) pair(a, b, -1);
    for (const [key, name] of taken.names) {
      playName.touch(key);
      if (name === undefined) {
        playNames.delete(key);
        forget(key);
      } else playNames.set(key, name);
    }
    before = taken.before;
  };

  const total = weights.radio + weights.similar + weights.session;
  return {
    /** Takes in [entries] as songs after those taken in so far (a build from scratch). */
    *catalog(entries: Iterable<ArtistGraphCatalogEntry>): Generator<void> {
      for (const entry of entries) {
        takeCatalog(entry, nextOrder++, 1);
        yield;
      }
    },
    /**
     * Takes in the catalog as [entries] now has it (in its order, new songs
     * last), each song told apart by [idOf]: a song kept as it was costs a
     * lookup; one that changed, came or left is taken out and in again.
     */
    *syncCatalog<E extends ArtistGraphCatalogEntry>(
      entries: Iterable<E>,
      idOf: (entry: E) => string,
    ): Generator<void> {
      pass++;
      let last = -1;
      let seen = 0;
      let quiet = 0;
      for (const entry of entries) {
        const id = idOf(entry);
        const kept = songs.get(id);
        if (kept === undefined) {
          const order = nextOrder++;
          songs.set(id, { entry, order, pass });
          takeCatalog(entry, order, 1);
          last = order;
          seen++;
          yield;
          continue;
        }
        seen++;
        kept.pass = pass;
        if (kept.order < last) {
          // Left and came back: it's a new row, after every song kept.
          takeCatalog(kept.entry, kept.order, -1);
          kept.order = nextOrder++;
          takeCatalog(entry, kept.order, 1);
          kept.entry = entry;
          yield;
        } else if (kept.entry !== entry && !sameEvidence(kept.entry, entry)) {
          takeCatalog(kept.entry, kept.order, -1);
          takeCatalog(entry, kept.order, 1);
          kept.entry = entry;
          yield;
        } else {
          kept.entry = entry;
          if (++quiet % 64 === 0) yield;
        }
        last = kept.order;
      }
      if (seen === songs.size) return;
      for (const [id, kept] of songs)
        if (kept.pass !== pass) {
          takeCatalog(kept.entry, kept.order, -1);
          songs.delete(id);
          yield;
        }
    },
    *pages(pages: Iterable<ArtistGraphSources["pages"][number]>): Generator<void> {
      for (const page of pages) {
        const key = seedKey(page.name);
        if (key === null) {
          yield;
          continue;
        }
        namePage(key, page.name);
        const artists = page.similar ?? [];
        for (let rank = 0; rank < artists.length; rank++) {
          const artist = artists[rank]!;
          const other = seedKey(artist.name);
          if (other !== null && other !== key) {
            namePage(other, artist.name);
            notePage(key, other, 1 - (0.5 * rank) / artists.length);
          }
        }
        yield;
      }
    },
    /** Forgets the pages taken in: `pages` takes them in again. */
    resetPages(): void {
      similar = new Map();
      similarSeen.replace(similarLive(similar));
      pageNames = new Map();
      pageName.replace(namesLive(pageNames));
      rekey();
    },
    /**
     * Takes in [plays], in time order, after every play taken in so far; the
     * tentative ones come out first.
     */
    *plays(plays: Iterable<ArtistGraphPlay>): Generator<void> {
      untakeTentative();
      yield* takePlays(plays);
    },
    /**
     * Takes in [plays] (still going on: they can change) after the others,
     * in place of the tentative plays taken in before.
     */
    *tentativePlays(plays: Iterable<ArtistGraphPlay>): Generator<void> {
      untakeTentative();
      tentative = { before, pairs: [], names: new Map() };
      yield* takePlays(plays);
    },
    /** Forgets the plays taken in: `plays` takes them in again. */
    resetPlays(): void {
      sessions = new Map();
      session.replace(sessionLive(sessions));
      playNames = new Map();
      playName.replace(namesLive(playNames));
      before = null;
      tentative = null;
      credited = new WeakMap();
      rekey();
    },
    /** The graph as taken in so far; later writes leave it as it is. */
    graph(): ArtistGraph {
      const seen = [radio.capture(), similarSeen.capture(), session.capture()] as const;
      const weighted = [weights.radio, weights.similar, weights.session] as const;
      const names = [playName.capture(), pageName.capture(), catalogName.capture()] as const;
      keyList ??= [...keys];
      const combined = new Map<string, ReadonlyMap<string, number> | undefined>();
      const edgesOf = (key: string): ReadonlyMap<string, number> | undefined => {
        if (combined.has(key)) return combined.get(key);
        let edges: Map<string, number> | undefined;
        for (let source = 0; source < 3; source++) {
          const weight = weighted[source]!;
          if (weight <= 0) continue;
          const evidence = seen[source]!.get(key);
          if (evidence === undefined) continue;
          edges ??= new Map();
          for (const [other, closeness] of evidence)
            edges.set(other, (edges.get(other) ?? 0) + (closeness * weight) / total);
        }
        combined.set(key, edges);
        return edges;
      };
      const nameOf = (key: string): string | undefined =>
        names[0].get(key) ?? names[1].get(key) ?? names[2].get(key);
      return { edges: new LazyMap(keyList, edgesOf), names: new LazyMap(keyList, nameOf) };
    },
    /** `graph()`, as a build's last step. */
    // oxlint-disable-next-line require-yield -- kept a generator for the builds that run it in steps
    *finish(): Generator<void, ArtistGraph> {
      return this.graph();
    },
  };
};
