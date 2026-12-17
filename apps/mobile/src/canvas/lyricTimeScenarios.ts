/**
 * Search's Lyrics results with the found line's time (canvas scenarios). The snapshot's lyrics
 * index keeps plain text, as every index does before the update re-reads the Library, so the
 * scenario times its lines in this page's database: each song's lines spread evenly over its
 * length, as an LRC file would. One song stays plain, the one not re-read yet. Nothing here
 * reaches the snapshot file, and no lyric text is invented.
 */
import { formatDuration, normalizeSearchText } from "@wave/core";

import type { CanvasScenario } from "./scenarios";
import { waitForControl } from "./waitFor";

const waitFor = <T>(found: () => T | null | undefined): Promise<T> =>
  waitForControl(found, "Lyric time scenario");

/** An LRC stamp, `[mm:ss.xx]`. */
const stamp = (ms: number): string => {
  const minutes = Math.floor(ms / 60_000);
  const seconds = (ms % 60_000) / 1000;
  return `[${String(minutes).padStart(2, "0")}:${seconds.toFixed(2).padStart(5, "0")}]`;
};

/** [lyrics]' lines timed over [durationMs], from 10 s in to 10 s before the end. */
const timed = (lyrics: string, durationMs: number): string => {
  const lines = lyrics.split("\n");
  const span = Math.max(durationMs - 20_000, lines.length * 1000);
  return lines
    .map((line, index) => `${stamp(10_000 + Math.round((span * index) / lines.length))}${line}`)
    .join("\n");
};

interface Indexed {
  readonly trackId: number;
  readonly lyrics: string;
  readonly durationMs: number;
}

/** Words a person would search a lyric by, tried first; most snapshots hold one of them. */
const PREFERRED = ["never", "nothing", "amor", "love", "coração", "heart"];

/**
 * The query: the first preferred word found in three indexed songs or more, else the word of
 * five letters or more found in the most (ties by alphabet), so Lyrics has several results on
 * any snapshot.
 */
const commonWord = (rows: readonly Indexed[]): string => {
  const counts = new Map<string, number>();
  for (const row of rows)
    for (const word of new Set(normalizeSearchText(row.lyrics).split(" ")))
      if (word.length >= 4) counts.set(word, (counts.get(word) ?? 0) + 1);
  const preferred = PREFERRED.find((word) => (counts.get(normalizeSearchText(word)) ?? 0) >= 3);
  if (preferred !== undefined) return preferred;
  return (
    [...counts]
      .filter(([word]) => word.length >= 5)
      .sort(([a, m], [b, n]) => n - m || a.localeCompare(b))
      .at(0)?.[0] ?? "love"
  );
};

/**
 * Times the indexed lyrics in this page's database ([reread]: all of them, or all but the one
 * with the most lines) and answers the query to search for.
 */
const seedLyricTimes = async (reread: "all" | "allButOne" | "none"): Promise<string> => {
  // Loaded on use: the registry's test reads the scenarios without the canvas's database.
  const { canvasDatabase } = await import("./canvasDatabase");
  const { lyricsSearchIndex, tracks } = await import("@wave/client/db/schema");
  const { eq } = await import("drizzle-orm");
  const { db } = canvasDatabase();
  const rows: Indexed[] = db
    .select({
      trackId: lyricsSearchIndex.trackId,
      lyrics: lyricsSearchIndex.lyrics,
      durationMs: tracks.durationMs,
    })
    .from(lyricsSearchIndex)
    .innerJoin(tracks, eq(tracks.id, lyricsSearchIndex.trackId))
    .all()
    .filter((row) => row.lyrics.trim() !== "" && !row.lyrics.trimStart().startsWith("["));
  const query = commonWord(rows);
  const plain =
    reread === "allButOne"
      ? rows
          .filter((row) => normalizeSearchText(row.lyrics).split(" ").includes(query))
          .reduce<Indexed | null>(
            (most, row) =>
              most === null || row.lyrics.split("\n").length > most.lyrics.split("\n").length
                ? row
                : most,
            null,
          )?.trackId
      : undefined;
  if (reread !== "none")
    for (const row of rows) {
      if (row.trackId === plain) continue;
      db.update(lyricsSearchIndex)
        .set({ lyrics: timed(row.lyrics, row.durationMs) })
        .where(eq(lyricsSearchIndex.trackId, row.trackId))
        .run();
    }
  const { notifyLyricsSearchIndexChanged } = await import("@/library/lyricsSearchVersion");
  notifyLyricsSearchIndexChanged();
  return query;
};

const buttons = () => [...document.querySelectorAll<HTMLElement>('[role="button"]')];

/** Searches [query] with the Lyrics pill on, and waits for a lyric result to show. */
const searchLyrics = async (query: string): Promise<void> => {
  const { openSearch } = await import("@/search/queryRequest");
  const { currentLocalisation } = await import("@/localisation/localisation");
  openSearch(query);
  (await waitFor(() => document.querySelector<HTMLInputElement>("input"))).blur();
  const lyrics = currentLocalisation().strings.playbackText.lyricsSearchSection;
  const pill = await waitFor(() =>
    [...document.querySelectorAll<HTMLElement>('[role="button"], [role="switch"], [role="checkbox"]')].find(
      (node) => node.textContent?.trim() === lyrics,
    ),
  );
  pill.click();
  await waitFor(() => buttons().find((node) => node.getAttribute("aria-label")?.includes(". ")));
};

/** Waits for a time button, whose label carries a formatted time. */
const timeShown = () =>
  waitFor(() => buttons().find((node) => /\d:\d\d/.test(node.getAttribute("aria-label") ?? "")));

export const LYRIC_TIME_SCENARIOS: readonly CanvasScenario[] = [
  {
    name: "search-lyrics-times",
    shows: "Search's Lyrics results with each found line's time; one song not re-read yet.",
    route: "/search",
    target: null,
    open: async () => {
      await searchLyrics(await seedLyricTimes("allButOne"));
      await timeShown();
    },
  },
  {
    name: "search-lyrics-no-times",
    shows: "Search's Lyrics results right after the update: no song re-read, no times yet.",
    route: "/search",
    target: null,
    open: async () => searchLyrics(await seedLyricTimes("none")),
  },
  {
    name: "search-lyrics-selecting",
    shows: "Search's Lyrics results while songs are selected: the times do nothing.",
    route: "/search",
    target: null,
    open: async () => {
      await searchLyrics(await seedLyricTimes("allButOne"));
      const time = await timeShown();
      // Selection starts as the menu's Select starts it, on the first lyric result's song.
      const { currentLocalisation } = await import("@/localisation/localisation");
      const row = await waitFor(() =>
        buttons().find((node) => node.getAttribute("aria-label")?.includes(". ")),
      );
      row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
      void time;
      void currentLocalisation;
    },
  },
];

/** The time a scenario's button shows, for the gallery's notes. */
export const lyricTimeLabel = formatDuration;
