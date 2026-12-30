import { Storage } from "expo-sqlite/kv-store";

// Expo Image keeps the bytes. Remember which address belongs to each artist so
// reopening a shelf does not require a new search before it can draw those bytes.
const KEY = "artistPortraits.v1";
const LIMIT = 128;
const WEEK = 7 * 24 * 60 * 60 * 1000;
const entries = new Map<string, { url: string; expires: number }>();
let loading: Promise<void> | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let generation = 0;
let writes = Promise.resolve();

export const restorePortraits = () => {
  const token = generation;
  return (loading ??= Storage.getItem(KEY)
    .then((raw) => {
      if (!raw || generation !== token) return;
      const saved: unknown = JSON.parse(raw);
      if (!Array.isArray(saved)) return;
      for (const row of saved.slice(-LIMIT)) {
        if (!Array.isArray(row)) continue;
        const [name, url, expires] = row;
        if (
          typeof name === "string" &&
          typeof url === "string" &&
          url.startsWith("https://") &&
          typeof expires === "number" &&
          expires > Date.now() &&
          !entries.has(name)
        )
          entries.set(name, { url, expires });
      }
    })
    .catch(() => {}));
};

export const knownPortrait = (name: string) => {
  const row = entries.get(name);
  return row && row.expires > Date.now() ? row.url : undefined;
};

/** A lookup started before Clear must not repopulate the cache. */
export const portraitWriter = (name: string) => {
  const token = generation;
  return (url: string) => {
    if (generation !== token) return;
    entries.delete(name);
    entries.set(name, { url, expires: Date.now() + WEEK });
    if (entries.size > LIMIT) entries.delete(entries.keys().next().value!);
    if (timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      const data = JSON.stringify(Array.from(entries, ([key, row]) => [key, row.url, row.expires]));
      writes = writes.then(() => Storage.setItem(KEY, data)).catch(() => {});
    }, 500);
  };
};

export const forgetPortraits = () => {
  generation++;
  entries.clear();
  clearTimeout(timer);
  timer = undefined;
  writes = writes.then(() => Storage.removeItem(KEY)).catch(() => {});
  return writes;
};
