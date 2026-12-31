/**
 * The playlist items waiting for their song (`playlist_items.song_id` null), linked a few at a
 * time with the result of linking all of them at once (#3362).
 *
 * What linking gives depends on the order and on which items go together: items of one video in
 * one run of `ITEMS_AT_ONCE` link once, by the first's credit, and in two runs link twice, the
 * later credit replacing the earlier. So the runs are fixed before any item is linked, and kept
 * (`playlist_link_runs`) until each is done: a step links a few of the first run's items, and the
 * app closing half way, or items linked out of turn, move no run's limits.
 *
 * Whatever is about to use a waiting item's song (a file landing, a play, a star, a search's
 * answer rewriting the item, a merge) has it linked first (`linkWaitingItemsOf`), with every other
 * waiting item that could share a song with it, in the runs' order. Items share a song only
 * through an alias, so linking those before the rest changes nothing for the rest but the ids
 * songs take, which stay on this phone.
 */
import { joinArtists, readPlaylistEntrySong, songAliases } from "@wave/core";
import { eq, gt, sql, type SQL } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import { keyMatchTitlesNow } from "./playlistMatchTitles.ts";
import { playlistItems, playlistLinkRuns, videoIdIn } from "./schema.ts";
import { snapshotCandidate, streamCandidate, type SongLink } from "./songCandidates.ts";

/** Items a run holds: each video or listed song links once a run. */
const ITEMS_AT_ONCE = 100;

/** How much one call links: so many links, and so many of them joining songs there are. */
export interface LinkLimits {
  readonly links: number;
  readonly joins: number;
}

/** What a step links: on a phone, a statement is about half a millisecond. */
const STEP: LinkLimits = { links: 25, joins: 2 };

/** What linking some links did: how many, from the first, and the songs merged, each into which. */
export interface LinkedSongs {
  readonly count: number;
  readonly merged: ReadonlyMap<number, number>;
}

/** `songs.ts`' linking (`songLinker`), given by the callers: that module calls this one. */
export interface SongLinker {
  readonly songs: (
    db: LibraryDatabase,
    links: readonly SongLink[],
    linked: (songs: readonly { readonly at: number; readonly songId: number }[]) => void,
    limits?: LinkLimits,
  ) => LinkedSongs;
  /** Links those of the Library files given that have no song; returns how many. */
  readonly files: (db: LibraryDatabase, trackIds: readonly number[]) => number;
}

/** An item without a song, as linking reads it. */
interface WaitingItem {
  readonly id: number;
  readonly trackId: number | null;
  readonly ytSong: string | null;
  readonly libraryEntry: string | null;
}

const readWaiting = (db: LibraryDatabase, where: SQL, limit?: number): WaitingItem[] =>
  db.all<WaitingItem>(
    sql`SELECT id AS "id", track_id AS "trackId", yt_song AS "ytSong",
        library_entry AS "libraryEntry"
      FROM playlist_items WHERE song_id IS NULL AND ${where} ORDER BY id
      ${limit === undefined ? sql`` : sql`LIMIT ${limit}`}`,
  );

const listed = (values: readonly (number | string)[]) =>
  sql`(SELECT value FROM json_each(${JSON.stringify(values)}))`;

const recordingKeyOf = (libraryEntry: string | null): string | null => {
  if (libraryEntry === null) return null;
  try {
    const { songId } = JSON.parse(libraryEntry) as { songId?: unknown };
    return typeof songId === "string" ? songId : null;
  } catch {
    return null;
  }
};

/**
 * The song a stored entry is, to link: a YT Music song by its video, an unsearched or
 * unavailable one by what was listed (a play's snapshot credit, Core's `c:` and `k:` aliases);
 * null for one that can't be read. [group]: what its run links once.
 */
const itemLink = (item: WaitingItem): { group: string; link: SongLink } | null => {
  const stored = item.ytSong === null ? null : readPlaylistEntrySong(item.ytSong);
  if (stored === null) return null;
  const recordingKey = recordingKeyOf(item.libraryEntry);
  if (stored.source === "stream")
    return { group: `v:${stored.song.videoId}`, link: streamCandidate(stored.song, recordingKey) };
  const { title, artists, album, durationMs, artworkUrl } = stored.song;
  return {
    group: JSON.stringify([recordingKey, title, artists, album, durationMs]),
    link: snapshotCandidate({
      recordingKey,
      title,
      artist: joinArtists(artists),
      album,
      durationMs,
      artworkUrl,
    }),
  };
};

/**
 * The Library entries of the files [trackIds] that wait for a song take their file's, linked first
 * if it has none. Returns whether any file was.
 */
const takeFileSongs = (
  db: LibraryDatabase,
  trackIds: readonly number[],
  linker: SongLinker,
): boolean => {
  if (trackIds.length === 0) return false;
  const filed = linker.files(db, trackIds) > 0;
  db.run(sql`UPDATE playlist_items
    SET song_id = (SELECT song_id FROM song_files WHERE track_id = playlist_items.track_id)
    WHERE song_id IS NULL AND track_id IN ${listed(trackIds)}`);
  return filed;
};

/**
 * Links the items [items] of one run: Library entries take their file's song, stored songs link
 * once per video or listed song. Returns whether none is left ([limits] can leave some), and the
 * songs merged.
 */
const linkItems = (
  db: LibraryDatabase,
  items: readonly WaitingItem[],
  linker: SongLinker,
  limits?: LinkLimits,
): { readonly done: boolean; readonly filed: boolean; readonly merged: LinkedSongs["merged"] } => {
  const filed = takeFileSongs(
    db,
    items.flatMap((item) => (item.trackId === null ? [] : [item.trackId])),
    linker,
  );
  const groups = new Map<string, { link: SongLink; ids: number[] }>();
  for (const item of items) {
    const found = item.trackId === null ? itemLink(item) : null;
    if (found === null) continue;
    const group = groups.get(found.group);
    if (group === undefined) groups.set(found.group, { link: found.link, ids: [item.id] });
    else group.ids.push(item.id);
  }
  const linking = [...groups.values()];
  if (linking.length === 0) return { done: true, filed, merged: new Map() };
  const { count, merged } = linker.songs(
    db,
    linking.map((group) => group.link),
    (linked) => {
      const songs = linked.flatMap(({ at, songId }) => linking[at]!.ids.map((id) => [id, songId]));
      db.run(sql`
        WITH linked(id, song_id) AS (
          SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]')
          FROM json_each(${JSON.stringify(songs)}))
        UPDATE playlist_items SET song_id = linked.song_id FROM linked
        WHERE playlist_items.id = linked.id`);
    },
    limits,
  );
  return { done: count === linking.length, filed, merged };
};

/** Links every waiting item, a run after another, in the caller's transaction. */
export const linkEveryItem = (db: LibraryDatabase, linker: SongLinker): void => {
  for (let after = 0; ;) {
    const items = readWaiting(db, sql`id > ${after}`, ITEMS_AT_ONCE);
    const last = items.at(-1);
    if (last === undefined) return;
    linkItems(db, items, linker);
    after = last.id;
  }
};

type LinkRun = typeof playlistLinkRuns.$inferSelect;

/** The runs still to link, in order; null before the migration that keeps them. */
const linkRuns = (db: LibraryDatabase): LinkRun[] | null => {
  try {
    return db
      .select()
      .from(playlistLinkRuns)
      .where(gt(playlistLinkRuns.lastItemId, 0))
      .orderBy(playlistLinkRuns.lastItemId)
      .all();
  } catch {
    return null;
  }
};

/** Fixes the runs of the items waiting after [after], unless there are none; true when it did. */
const fixRuns = (db: LibraryDatabase, after: number, late: boolean): boolean => {
  const waiting = sql`FROM playlist_items WHERE song_id IS NULL AND id > ${after}`;
  if (db.all(sql`SELECT 1 ${waiting} LIMIT 1`).length === 0) return false;
  // Read from the song index alone, in id order.
  db.run(sql`INSERT INTO playlist_link_runs (last_item_id, late)
    SELECT id, ${late ? 1 : 0} FROM (SELECT id, row_number() OVER (ORDER BY id) AS nth ${waiting})
      WHERE nth % ${ITEMS_AT_ONCE} = 0
    UNION SELECT max(id), ${late ? 1 : 0} ${waiting}`);
  return true;
};

/** Whether a run is still to link. */
export const linksWaiting = (db: LibraryDatabase): boolean => (linkRuns(db)?.length ?? 0) > 0;

/**
 * Fixes the runs of the items waiting for a song as the Library opens, before anything writes:
 * they link later, as they would now. Runs a closed app left are kept.
 */
export const fixPlaylistLinkRuns = (db: LibraryDatabase): void => {
  if (linkRuns(db)?.length === 0) fixRuns(db, 0, false);
};

/** The song [video] (an SQL expression) belongs to, the oldest if several, as the triggers give it. */
const songOfVideo = (video: SQL) =>
  sql`(SELECT min(song_id) FROM song_aliases WHERE alias = 'v:' || ${video})`;

const video = videoIdIn(playlistItems.ytSong);

/**
 * One step of linking the waiting items, in the caller's transaction: a few of the first run's,
 * after [after] (where the step before left off, 0 at first). Null when none was left.
 */
export const linkWaitingStep = (
  db: LibraryDatabase,
  after: number,
  linker: SongLinker,
): { readonly after: number; readonly merged: boolean } | null => {
  const run = linkRuns(db)?.[0];
  if (run === undefined) return fixRuns(db, after, after > 0) ? { after, merged: false } : null;
  const inRun = sql`id > ${after} AND id <= ${run.lastItemId}`;
  if (run.late)
    db.run(sql`UPDATE playlist_items SET song_id = ${songOfVideo(video)}
      WHERE song_id IS NULL AND ${inRun} AND yt_song IS NOT NULL`);
  const { done, filed, merged } = linkItems(db, readWaiting(db, inRun), linker, STEP);
  // A file just linked can merge songs too.
  const moved = filed || merged.size > 0;
  if (!done) return { after, merged: moved };
  db.delete(playlistLinkRuns).where(eq(playlistLinkRuns.lastItemId, run.lastItemId)).run();
  return { after: Math.max(after, run.lastItemId), merged: moved || run.merged };
};

/** What is about to be used, whose waiting items link first. */
interface WaitingFor {
  readonly aliases?: readonly string[];
  readonly itemIds?: readonly number[];
  readonly songIds?: readonly number[];
  readonly trackIds?: readonly number[];
}

/** The video or the match title (Core's `recordingMatchTitle`) an alias of `songAliases` names. */
const namedBy = (alias: string): { video: string } | { title: string } | null => {
  const rest = alias.slice(2);
  if (alias.startsWith("v:")) return { video: rest };
  if (alias.startsWith("c:")) return { title: rest.slice(0, rest.indexOf("\u001f")) };
  if (alias.startsWith("r:")) return { title: rest.slice(rest.lastIndexOf("\u001f") + 1) };
  return null;
};

/**
 * The waiting items up to [last] that could share a song with [aliases], and every alias they and
 * the songs there are lead to: each item's aliases find songs, whose others find more items.
 */
const sharingSongs = (db: LibraryDatabase, aliases: Iterable<string>, last: number) => {
  const reached = new Set<string>();
  const items = new Map<number, WaitingItem>();
  const candidates = new Map<number, { item: WaitingItem; aliases: readonly string[] }>();
  for (let fresh = [...new Set(aliases)]; fresh.length > 0;) {
    for (const alias of fresh) reached.add(alias);
    const names = fresh.flatMap((alias) => namedBy(alias) ?? []);
    const videos = names.flatMap((name) => ("video" in name ? [name.video] : []));
    const titles = names.flatMap((name) => ("title" in name ? [name.title] : []));
    // Each arm by its own index.
    const found = readWaiting(
      db,
      sql`id <= ${last} AND id IN (
        SELECT id FROM playlist_items WHERE yt_song IS NOT NULL AND ${video} IN ${listed(videos)}
        UNION SELECT id FROM playlist_items WHERE yt_song IS NOT NULL
          AND match_title IN ${listed(titles)})`,
    );
    for (const item of found) {
      if (items.has(item.id) || candidates.has(item.id)) continue;
      const link = itemLink(item)?.link;
      if (link !== undefined)
        candidates.set(item.id, { item, aliases: songAliases(link.candidate) });
    }
    const next = new Set(
      db
        .all<{ alias: string }>(
          sql`SELECT DISTINCT alias AS "alias" FROM song_aliases WHERE song_id IN (
            SELECT song_id FROM song_aliases WHERE alias IN ${listed(fresh)})`,
        )
        .map((row) => row.alias),
    );
    for (const [id, candidate] of candidates) {
      if (!candidate.aliases.some((alias) => reached.has(alias))) continue;
      items.set(id, candidate.item);
      candidates.delete(id);
      for (const alias of candidate.aliases) next.add(alias);
    }
    fresh = [...next].filter((alias) => !reached.has(alias));
  }
  return { items, aliases: reached };
};

/**
 * Links the waiting items that could share a song with what [uses] names, before it is used, in
 * the runs' order. Does nothing (one read) while no run is fixed. Returns the songs that merged,
 * each with the one it is now.
 */
export const linkWaitingItemsOf = (
  db: LibraryDatabase,
  uses: WaitingFor,
  linker: SongLinker,
): ReadonlyMap<number, number> => {
  const now = new Map<number, number>();
  const runs = linkRuns(db);
  const last = runs?.at(-1)?.lastItemId;
  if (runs === null || last === undefined) return now;
  keyMatchTitlesNow(db);
  takeFileSongs(db, uses.trackIds ?? [], linker);
  const asked =
    uses.itemIds === undefined ? [] : readWaiting(db, sql`id IN ${listed(uses.itemIds)}`);
  const songs = db.all<{ alias: string }>(
    sql`SELECT alias AS "alias" FROM song_aliases WHERE song_id IN (
      SELECT value FROM json_each(${JSON.stringify(uses.songIds ?? [])})
      UNION SELECT song_id FROM song_files WHERE track_id IN ${listed(uses.trackIds ?? [])}
      UNION SELECT song_id FROM playlist_items WHERE id IN ${listed(uses.itemIds ?? [])})`,
  );
  const sharing = sharingSongs(
    db,
    [
      ...(uses.aliases ?? []),
      ...songs.map((row) => row.alias),
      ...asked.flatMap((item) => songAliases(itemLink(item)?.link.candidate ?? NOTHING)),
    ],
    last,
  );
  // One that says too little to share a song has its own.
  for (const item of asked) if (item.id <= last) sharing.items.set(item.id, item);
  const waiting = [...sharing.items.values()].sort((a, b) => a.id - b.id);
  let from = 0;
  for (const run of runs) {
    let to = from;
    while (to < waiting.length && waiting[to]!.id <= run.lastItemId) to += 1;
    if (to === from) continue;
    const { merged } = linkItems(db, waiting.slice(from, to), linker);
    for (const [gone, into] of merged) {
      for (const [id, song] of now) if (song === gone) now.set(id, into);
      now.set(gone, into);
    }
    from = to;
  }
  if (now.size > 0)
    db.update(playlistLinkRuns)
      .set({ merged: true })
      .where(eq(playlistLinkRuns.lastItemId, last))
      .run();
  // An item added since the runs were fixed would have found its video's song as it went in.
  const videos = [...sharing.aliases].flatMap((alias) =>
    alias.startsWith("v:") ? [alias.slice(2)] : [],
  );
  for (const some of chunks(videos))
    db.run(sql`UPDATE playlist_items SET song_id = ${songOfVideo(video)}
      WHERE song_id IS NULL AND id > ${last} AND yt_song IS NOT NULL AND ${video} IN ${listed(some)}`);
  return now;
};

const NOTHING = { durationMs: null };
