import type { CatalogPageSong } from "@wave/core";

/** Only the opted-in worker subscribes. A queue update never waits for a read or request. */
const paths = new Set<string>();
const videos = new Set<string>();
const songs = new Map<string, CatalogPageSong>();
let wake: (() => void) | undefined;

/** Four priority pages. Overflow remains eligible on the ordinary cursor pass. */
export const prioritizeSound = (pending: Set<string>, id: string) => {
  pending.add(id);
  if (pending.size > 160) pending.delete(pending.values().next().value!);
};

export const soundDemand = {
  listen(schedule: (turn: () => void) => void, run: () => void) {
    let queued = false;
    const notify = () => {
      if (queued) return;
      queued = true;
      schedule(() => {
        queued = false;
        if (wake === notify) run();
      });
    };
    wake = notify;
    return () => {
      if (wake !== notify) return;
      wake = undefined;
      songs.clear();
      paths.clear();
      videos.clear();
    };
  },
  fix(songs: readonly { readonly path: string }[] = []) {
    if (!wake) return;
    for (const song of songs) prioritizeSound(paths, song.path);
    wake();
  },
  streams(entries: readonly CatalogPageSong[]) {
    if (!wake) return;
    for (const song of entries) {
      prioritizeSound(videos, song.videoId);
      songs.set(song.videoId, song);
      if (songs.size > 160) songs.delete(songs.keys().next().value!);
    }
    if (entries.length) wake();
  },
  videos(ids: readonly string[]) {
    if (!wake) return;
    for (const id of ids) if (id) prioritizeSound(videos, id);
    if (videos.size) wake();
  },
  take() {
    const demand = { paths: [...paths], videos: [...videos], songs: [...songs.values()] };
    songs.clear();
    paths.clear();
    videos.clear();
    return demand;
  },
};
