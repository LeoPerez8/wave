import { artistGraphSourcesChanged } from "@/home/graphSources";
import type { YtArtistSaved } from "@wave/core";
import * as Effect from "effect/Effect";
import type { NativeYtSong } from "@/native/waveYtMusic";
import {
  clearArtistPhotos,
  recordArtistPhoto,
  selectArtistPhotoLookups,
  selectArtistPhotos,
  selectNewestArtist,
  type ArtistPhotoLookups,
  type ArtistPhotoRecord,
  type ArtistPhotoRow,
} from "@wave/client/db/artistPhotos";
import { saveYtArtist, selectYtArtist } from "@wave/client/db/ytArtists";
import type { LibraryStoreAccess, LibraryStoreError } from "./libraryStoreAccess.ts";

/** The Library store's artist photos and saved YT Music sections. */
export interface ArtistPageStore {
  /** The artists whose photo is due for a lookup now (Core's `artistPhotoLookups`), and when others are. */
  readonly artistPhotoLookups: Effect.Effect<ArtistPhotoLookups, LibraryStoreError>;
  /** The artist added last: higher than before only when one was added (`selectNewestArtist`). */
  readonly newestArtist: Effect.Effect<number, LibraryStoreError>;
  /** Records how an artist's photo lookup went, by artist key. */
  readonly recordArtistPhoto: (
    artistKey: string,
    record: ArtistPhotoRecord,
  ) => Effect.Effect<void, LibraryStoreError>;
  /** Every downloaded artist photo. */
  readonly listArtistPhotos: Effect.Effect<readonly ArtistPhotoRow[], LibraryStoreError>;
  /** Forgets every artist photo and miss (the files are deleted by the caller). */
  readonly clearArtistPhotos: Effect.Effect<void, LibraryStoreError>;
  /** What YouTube Music last answered for an artist's page section, by artist key; null for nothing. */
  readonly ytArtist: (
    artistKey: string,
  ) => Effect.Effect<YtArtistSaved<NativeYtSong> | null, LibraryStoreError>;
  /** Saves YouTube Music's answer for an artist's page section, replacing the last one. */
  readonly saveYtArtist: (
    artistKey: string,
    saved: YtArtistSaved<NativeYtSong>,
  ) => Effect.Effect<void, LibraryStoreError>;
}

/** The artist pages' part of the Library store, over its shared reads and writes. */
export const artistPageStore = ({
  db,
  attempt,
  writeAttempt,
}: LibraryStoreAccess): ArtistPageStore => {
  return {
    // The time is taken once: a replayed read must see the same statements on every pass.
    artistPhotoLookups: Effect.suspend(() => {
      const at = Date.now();
      return attempt("list artist photo lookups", (db) => selectArtistPhotoLookups(db, at));
    }),

    newestArtist: attempt("read the newest artist", (db) => selectNewestArtist(db)),

    recordArtistPhoto: (artistKey, record) =>
      writeAttempt("record an artist photo", () => recordArtistPhoto(db, artistKey, record)),

    listArtistPhotos: attempt("list artist photos", (db) => selectArtistPhotos(db)),

    clearArtistPhotos: writeAttempt("clear artist photos", () => clearArtistPhotos(db)),

    ytArtist: (artistKey) =>
      attempt("read an artist's YT Music section", (db) =>
        selectYtArtist<NativeYtSong>(db, artistKey),
      ),

    saveYtArtist: (artistKey, saved) =>
      writeAttempt("save an artist's YT Music section", () => {
        saveYtArtist(db, artistKey, saved);
        artistGraphSourcesChanged("similar");
      }),
  };
};
