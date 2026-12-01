/**
 * Ordered radio pages accompany the candidate catalog's artist evidence. Local, bounded, unsynced.
 * One row per radio: a lookup reads its own radios' rows, never every cached radio (#1580).
 */
import {
  CATALOG_UNSEEN_MS,
  radioCacheFresh,
  radioPagesTrim,
  readRadioPage,
  writeRadioPage,
  type RadioPageRow,
} from "@wave/core";
import * as Effect from "effect/Effect";
import type { SongRadioPage } from "../playback/songRadioSession.ts";

/** A cached radio's stored row (`writeRadioPage`'s text as [page]). */
export interface StoredRadioPage {
  readonly id: string;
  readonly at: number;
  readonly page: string;
}

/** Where the rows live: the app's own SQLite file (`radioPageRows.ts`), or memory. */
export interface RadioPageRows {
  /** The rows of [ids] read after [after], in one read. */
  readonly read: (ids: readonly string[], after: number) => Promise<StoredRadioPage[]>;
  /** Saves [row], replacing the radio's earlier one. */
  readonly write: (row: StoredRadioPage & { readonly count: number }) => Promise<void>;
  /** Every row without its page, newest first. */
  readonly index: () => Promise<RadioPageRow[]>;
  readonly remove: (ids: readonly string[]) => Promise<void>;
}

/** Rows kept in memory, where there's no database file (tests). */
export const memoryRadioPageRows = (): RadioPageRows => {
  // Newest first, as saved.
  let rows: (StoredRadioPage & { readonly count: number })[] = [];
  return {
    read: async (ids, after) => rows.filter((row) => ids.includes(row.id) && row.at > after),
    write: async (row) => {
      rows = [row, ...rows.filter((kept) => kept.id !== row.id)];
    },
    index: async () =>
      [...rows].sort((a, b) => b.at - a.at).map(({ id, at, count }) => ({ id, at, count })),
    remove: async (ids) => {
      rows = rows.filter((row) => !ids.includes(row.id));
    },
  };
};

export const createRadioPageCatalog = (rows: RadioPageRows, now = Date.now) => {
  // Saves run one at a time, and a read waits for the saves before it.
  let saving: Promise<void> = Promise.resolve();
  const pagesOf = (ids: readonly string[], fresh: boolean) =>
    Effect.promise(async (): Promise<ReadonlyMap<string, SongRadioPage>> => {
      const pages = new Map<string, SongRadioPage>();
      if (ids.length === 0) return pages;
      try {
        await saving;
        const at = now();
        for (const row of await rows.read([...new Set(ids)], at - CATALOG_UNSEEN_MS)) {
          if (fresh && !radioCacheFresh(row.at, at)) continue;
          const page = readRadioPage(row.page);
          if (page !== null) pages.set(row.id, page);
        }
      } catch {
        /* A cache that can't be read is empty. */
      }
      return pages;
    });
  const save = async (id: string, page: SongRadioPage): Promise<void> => {
    const at = now();
    const { stored, count } = writeRadioPage(page);
    await rows.write({ id, at, count, page: stored });
    const { remove, trim } = radioPagesTrim(await rows.index(), at);
    if (remove.length > 0) await rows.remove(remove);
    if (trim === null) return;
    const [cut] = await rows.read([trim.id], -Infinity);
    const kept = cut === undefined ? null : readRadioPage(cut.page);
    if (cut === undefined || kept === null) return await rows.remove([trim.id]);
    const cutPage = writeRadioPage({ ...kept, songs: kept.songs.slice(0, trim.count) });
    await rows.write({ id: cut.id, at: cut.at, count: cutPage.count, page: cutPage.stored });
  };
  return {
    /** Ordered radios of [ids] read strictly less than seven days ago, in one read. */
    getFreshMany: (ids: readonly string[]) => pagesOf(ids, true),
    /** Ordered radios of [ids] the cache still keeps, fresh or not (offline mixes), in one read. */
    getMany: (ids: readonly string[]) => pagesOf(ids, false),
    /** Ordered radio read strictly less than seven days ago; other catalog writes don't renew it. */
    getFresh: (id: string): Effect.Effect<SongRadioPage | null> =>
      Effect.map(pagesOf([id], true), (pages) => pages.get(id) ?? null),
    get: (id: string): Effect.Effect<SongRadioPage | null> =>
      Effect.map(pagesOf([id], false), (pages) => pages.get(id) ?? null),
    /** Saves [page] as [id]'s, read now. Never fails: the cache is best effort. */
    put: (id: string, page: SongRadioPage): Effect.Effect<void> =>
      Effect.promise(() => {
        saving = saving
          .then(() => save(id, page))
          .catch(() => {
            /* Best effort cache. */
          });
        return saving;
      }),
  };
};

export type RadioPageCatalog = ReturnType<typeof createRadioPageCatalog>;
