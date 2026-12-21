import {
  coverCandidates,
  coverKeys,
  coverSource,
  preferCover,
  savedArtwork,
  type CoverIdentity,
  type StoredCover,
  type KnownArtwork,
} from "@wave/core";
export type { CoverIdentity, StoredCover } from "@wave/core";
interface Ports {
  allowed(): boolean;
  read(key: string): Promise<StoredCover | undefined>;
  save(key: string, value: StoredCover): Promise<void>;
  find(identity: CoverIdentity, url: string | undefined): Promise<KnownArtwork>;
  search(identity: CoverIdentity): Promise<string | undefined>;
  cache(url: string): Promise<string>;
}

export const coverRecovery = (ports: Ports) => {
  // Different screens request the same record at different sizes. Serialize only the
  // read/compare/write step so a slow thumbnail cannot undo a completed upgrade.
  let writes = Promise.resolve();
  const keep = (keys: Set<string>, cover: StoredCover) => {
    const done = writes.then(async () => {
      await Promise.all(
        Array.from(keys, async (key) => {
          const current = await ports.read(key);
          if (preferCover(cover, current)) {
            await ports.save(key, cover);
          }
        }),
      );
    });
    writes = done.catch(() => {});
    return done;
  };
  return async (
    url: string | undefined,
    song: CoverIdentity,
    pixels: number,
  ): Promise<string | undefined> => {
    const keys = coverKeys(song, url);
    const saved = await Promise.all(Array.from(keys, ports.read));
    const { answer, stored, fallback } = savedArtwork(song, url, pixels, saved, ports.allowed());
    if (answer) return answer;
    const known = await ports.find(song, url);
    const choice = coverSource(song, url, stored, known);
    let source = choice.source;
    if (source && !/^https?:/i.test(source)) return source;
    if (!ports.allowed()) return stored?.path;
    if (!known.eligible) return source;
    if (choice.search) {
      source = await ports.search(song);
    }
    if (!source) return undefined;
    const remote = source;
    keys.add("u:" + remote);
    for (const { address, size } of coverCandidates(source, pixels)) {
      if (!ports.allowed()) break;
      try {
        const path = await ports.cache(address);

        if (stored && stored.pixels > size) return stored.path;
        await keep(keys, { path, url: remote, pixels: size });
        return path;
      } catch {
        // A video's larger thumbnail is not always available.
      }
    }
    return fallback?.path ?? (ports.allowed() ? source : undefined);
  };
};
