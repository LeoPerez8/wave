import { expiredArtwork, type StoredCover } from "@wave/core";
import { Storage } from "expo-sqlite/kv-store";
import { runSteps, namedWork } from "@/lib/stepped";
import { freeTurn, freeTurnEffect } from "@/lib/backgroundWork";
import { appLog } from "@/log/appLog";
import { WaveNative } from "@/native/waveNative";
import { queueTracks } from "@/playback/queueTracks";
import { artistPhotosExpired } from "./artistPhotos";
import { libraryChangeVersion } from "./libraryChanges";
import { LibraryStore } from "./LibraryStore";
import { appRuntime } from "./runtime";

const DAY = 86_400_000;
const LAST = "artwork.lastCleanup";
const PREFIX = "covers.saved.";
const turn = () => freeTurn("artwork expiry");

async function clean() {
  const now = Date.now();
  if (!WaveNative.oldArtwork || !WaveNative.pruneArtwork) return;
  const last = Number(await Storage.getItem(LAST));
  if (last <= now && now - last < DAY) return;
  const before = now - 7 * DAY;
  const old = await WaveNative.oldArtwork(before);
  const names = await Storage.getAllKeys();
  const paths = new Map<string, string>();
  for (let i = 0; i < names.length; i += 64) {
    await turn();
    const batch = names.slice(i, i + 64).filter((key) => key.startsWith(PREFIX));
    if (!batch.length) continue;
    for (const [key, value] of await Storage.multiGet(batch)) {
      if (value) paths.set(key.slice(PREFIX.length), (JSON.parse(value) as StoredCover).path);
    }
  }
  await turn();
  const version = libraryChangeVersion();
  const refs = await appRuntime.runPromise(
    // oxlint-disable-next-line react/rules-of-hooks -- Effect resolves the service.
    LibraryStore.use((store) => store.artworkReferences(now - 30 * DAY)),
  );
  const queue = queueTracks.get();
  function* queuePaths() {
    yield* refs.queue;
    for (const track of queue.values()) yield track.artworkPath;
  }
  const { covers, keys } = await appRuntime.runPromise(
    runSteps(
      expiredArtwork(now, old, paths, refs.keys, refs.hashes, queuePaths()),
      freeTurnEffect,
    ).pipe(namedWork("artwork expiry")),
  );
  const changed = () => libraryChangeVersion() !== version || queueTracks.get() !== queue;
  // Drop aliases first. A crash can leave an orphan, never a pointer to a deleted file.
  for (let i = 0; i < keys.length; i += 32) {
    await turn();
    if (changed()) return;
    for (const key of keys.slice(i, i + 32)) {
      const raw = Storage.getItemSync(PREFIX + key);
      if (raw && (JSON.parse(raw) as StoredCover).path === paths.get(key))
        Storage.removeItemSync(PREFIX + key);
    }
  }
  if (changed()) return;
  await appRuntime.runPromise(
    // oxlint-disable-next-line react/rules-of-hooks -- Effect resolves the service.
    LibraryStore.use((store) => store.forgetArtwork(covers, now - 30 * DAY)),
  );
  artistPhotosExpired();
  if (changed()) return;
  const bytes = await WaveNative.pruneArtwork(covers, refs.photos, before, now - 30 * DAY);
  appLog("info", "Artwork", "Reclaimed " + bytes + " bytes");
  await Storage.setItem(LAST, String(now));
}

let scheduled = false;
export function startArtworkExpiry() {
  if (scheduled) return;
  scheduled = true;
  const run = () =>
    void turn()
      .then(clean)
      .catch(() => appLog("warn", "Artwork", "Cleanup incomplete"))
      .finally(() => setTimeout(run, DAY));
  run();
}
