/** Library › Genres on the desktop (#2857): the phone's families, from the same shared code. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Database } from "@wave/client";
import { addTrack, type TestDatabase } from "@wave/client/testing";
import { keepTaggedTrackDecision } from "@wave/client/db/genreClassifications";
import { deleteTracksById } from "@wave/client/db/tracks";
import type { LibraryDatabase } from "@wave/client/db/database";
import * as Effect from "effect/Effect";
import * as ManagedRuntime from "effect/ManagedRuntime";
import type { BrowseRow, BrowseScope } from "../../shared/browse.ts";
import { libraryLayer } from "../database.ts";
import { migratedLibraryFile } from "../testLibrary.ts";
import { browseLetter, browseLibrary, browseRowIds, browseTrackIds } from "./browse.ts";
import { toggleBrowseSort } from "./browseSort.ts";
import {
  collectionMenu,
  collectionSongs,
  runSelectionAction,
  selectionMenu,
} from "./collectionActions.ts";

const withLibrary = async (run: (db: LibraryDatabase) => void) => {
  const folder = mkdtempSync(join(tmpdir(), "wave-genre-page-"));
  const runtime = ManagedRuntime.make(libraryLayer(await migratedLibraryFile(folder)));
  try {
    run(
      (await runtime.runPromise(
        Effect.gen(function* () {
          return yield* Database;
        }),
      )) as unknown as LibraryDatabase,
    );
  } finally {
    await runtime.dispose();
    rmSync(folder, { recursive: true, force: true });
  }
};

/** Adds [title] tagged [genre], with [beside] kept beside the tag. */
const add = (
  db: LibraryDatabase,
  title: string,
  genre: string,
  beside?: string,
  artist = "Night Ferry",
): number => {
  const id = addTrack(db as unknown as TestDatabase, { title, artist, genre });
  if (beside !== undefined)
    keepTaggedTrackDecision(db, id, {
      recording: `r${id}`,
      rules: "1",
      beside: { genre: beside, confirmed: false, origin: "wikidata" },
    });
  return id;
};

/** Three metal songs, one of them in two metal genres; a bossa nova; one with no known family. */
const library = (db: LibraryDatabase) => ({
  anvil: add(db, "Anvil", "Metal", "Nu Metal"),
  brass: add(db, "Brass", "Metal"),
  coral: add(db, "Coral", "Nu Metal"),
  delta: add(db, "Delta", "Bossa Nova"),
  ember: add(db, "Ember", "Moon Genre"),
});

const FAMILIES: BrowseScope = { kind: "genres", view: "families" };
const GENRES: BrowseScope = { kind: "genres", view: "genres" };

const rows = (db: LibraryDatabase, scope: BrowseScope) => browseLibrary(db, scope, 0, 100).items;
const family = (db: LibraryDatabase, title: string): BrowseRow =>
  rows(db, FAMILIES).find((row) => row.title === title)!;
/** Each row as `kind name count (line)`. */
const shown = (db: LibraryDatabase, scope: BrowseScope) =>
  rows(db, scope).map((row) =>
    row.listed?.kind === "play"
      ? "play"
      : `${row.listed?.kind} ${row.title} ${row.count}${row.listed?.line == null ? "" : ` (${row.listed.line})`}`,
  );

test("Genres lists the families, each with its songs once and its genres named", () =>
  withLibrary((db) => {
    library(db);
    assert.deepEqual(shown(db, FAMILIES), [
      "family Jazz 1 (Bossa Nova)",
      "family Metal 3 (Metal, Nu Metal)",
      "family Moon Genre 1",
    ]);
    const page = browseLibrary(db, FAMILIES, 0, 100);
    assert.deepEqual(page.genres, {
      families: 3,
      genres: 4,
      entries: page.items.map((row) => row.id),
    });
  }));

test("a family unfolds in place into Play and its genres; one of one genre has nothing to unfold", () =>
  withLibrary((db) => {
    library(db);
    const metal = family(db, "Metal");
    const scope = { ...FAMILIES, open: [metal.id] };
    assert.deepEqual(shown(db, scope), [
      "family Jazz 1 (Bossa Nova)",
      "family Metal 3",
      "play",
      "familyGenre Metal 2",
      "familyGenre Nu Metal 2",
      "family Moon Genre 1",
    ]);
    assert.deepEqual(
      rows(db, scope).map((row) => row.listed?.open),
      [null, true, undefined, undefined, undefined, null],
    );
    // A family of one genre is that genre's row; Select All checks the families alone.
    const jazz = rows(db, scope)[0]!;
    assert.deepEqual(browseTrackIds(db, { kind: "genre", id: jazz.id }).length, 1);
    assert.equal(browseLibrary(db, scope, 0, 100).genres?.entries.length, 3);
    // The rows' ids are the page's, wherever it is cut.
    assert.deepEqual(browseRowIds(db, scope, 1, 3), {
      items: rows(db, scope)
        .slice(1, 4)
        .map((row) => row.id),
      offset: 1,
      total: 6,
    });
  }));

test("a family plays, and its menu and a selection act on, each of its songs once", () =>
  withLibrary((db) => {
    const songs = library(db);
    const { id } = family(db, "Metal");
    const each = [songs.anvil, songs.brass, songs.coral];
    assert.deepEqual(browseTrackIds(db, { kind: "genre", id }), each.map(String));
    const target = { kind: "genre", id } as const;
    assert.deepEqual(
      collectionSongs(db, target).map((entry) => entry.source === "library" && entry.track.id),
      each,
    );
    const menu = collectionMenu(db, target, { selectable: true }, false, () => null);
    assert.deepEqual(menu.play.includes("play") && menu.play.includes("shuffle"), true);
    assert.ok(menu.entries.some((entry) => entry.action === "select"));
    assert.equal(
      selectionMenu(db, { collections: [{ kind: "genre", ids: [id, songs.delta] }] }, false).count,
      2,
    );
  }));

test("a selection goes on with what is left of it when a checked family shrinks or a genre goes", () =>
  withLibrary((db) => {
    const songs = library(db);
    const { id } = family(db, "Metal");
    const [bossa, , moon] = rows(db, GENRES);
    const ids = [id, bossa!.id, moon!.id];
    const count = (...pick: number[]) =>
      selectionMenu(db, { collections: [{ kind: "genre", ids: pick }] }, false);
    // Metal is left with one genre, whose row now stands for the family; Bossa Nova has no song.
    deleteTracksById(db, [songs.anvil, songs.coral, songs.delta]);
    const metal = family(db, "Metal");
    assert.ok(metal.id > 0);
    assert.equal(count(...ids).count, 2);
    assert.ok(count(...ids).entries.some((entry) => entry.action === "addToQueue"));
    assert.equal(count(id, metal.id).count, 1, "the family and its only genre are one row");
    assert.deepEqual(
      collectionSongs(db, { kind: "genre", id }).map(
        (entry) => entry.source === "library" && entry.track.id,
      ),
      [songs.brass],
    );
    const rest = { kind: "genre", all: true, except: [id] } as const;
    assert.equal(selectionMenu(db, { collections: [rest] }, false).count, 1);
    // The whole family gone too, and an album that never was.
    deleteTracksById(db, [songs.brass]);
    assert.equal(count(...ids).count, 1);
    const gone = { kind: "album", ids: [9_999] } as const;
    const target = { collections: [gone, { kind: "genre", ids }] } as const;
    assert.equal(selectionMenu(db, target, false).count, 1);
  }));

test("an action on a selection that is all gone fails, so the bar says so", async () => {
  let ran: Promise<unknown>[] = [];
  await withLibrary((db) => {
    const songs = library(db);
    const { id } = family(db, "Metal");
    deleteTracksById(db, Object.values(songs));
    const ports = { db } as Parameters<typeof runSelectionAction>[0];
    const target = { collections: [{ kind: "genre", ids: [id] }] } as const;
    ran = (["addToQueue", "download"] as const).map((action) =>
      assert.rejects(runSelectionAction(ports, target, action), /no longer exists/),
    );
  });
  await Promise.all(ran);
});

test("every genre names its family, unless it has the same name", () =>
  withLibrary((db) => {
    library(db);
    assert.deepEqual(shown(db, GENRES), [
      "genre Bossa Nova 1 (Jazz)",
      "genre Metal 2",
      "genre Moon Genre 1",
      "genre Nu Metal 2 (Metal)",
    ]);
  }));

test("Name, both ways, and Most songs order both views, and letters jump by name alone", () =>
  withLibrary((db) => {
    library(db);
    const names = (scope: BrowseScope) => rows(db, scope).map((row) => row.title);
    const metal = family(db, "Metal").id;
    assert.equal(browseLetter(db, FAMILIES, "m"), 1);
    toggleBrowseSort(db, "genres", "title");
    assert.deepEqual(names(FAMILIES), ["Moon Genre", "Metal", "Jazz"]);
    // A letter goes to its family, past the rows an open one adds.
    assert.equal(browseLetter(db, { ...FAMILIES, open: [metal] }, "j"), 5);
    toggleBrowseSort(db, "genres", "songCount");
    assert.deepEqual(names(FAMILIES), ["Metal", "Jazz", "Moon Genre"]);
    assert.deepEqual(names(GENRES), ["Metal", "Nu Metal", "Bossa Nova", "Moon Genre"]);
    assert.deepEqual(browseLibrary(db, GENRES, 0, 1).sort, { key: "songCount", descending: true });
    assert.equal(browseLetter(db, FAMILIES, "m"), null);
  }));

test("Find reaches every family and genre in both views, and a bar keeps its scale", () =>
  withLibrary((db) => {
    library(db);
    for (const scope of [FAMILIES, GENRES]) {
      assert.deepEqual(shown(db, { ...scope, find: "metal" }), [
        "family Metal 3 (Metal, Nu Metal)",
        "genre Metal 2",
        "genre Nu Metal 2 (Metal)",
      ]);
      const [bossa] = rows(db, { ...scope, find: "bossa" });
      assert.equal(bossa?.listed?.share, 0.5);
    }
  }));

test("Brazilian funk is a family of its own, and Soul & Funk with nothing to say which is a row", () =>
  withLibrary((db) => {
    add(db, "Amber", "Soul & Funk", undefined, "MC Faísca");
    add(db, "Dune", "Funk Carioca", undefined, "MC Faísca");
    add(db, "Fern", "Soul & Funk", undefined, "The Paper Suits");
    add(db, "Gale", "Soul", undefined, "The Paper Suits");
    assert.deepEqual(shown(db, FAMILIES), [
      "family Brazilian Funk 2 (Brazilian Funk, Funk Carioca)",
      "family R&B 1 (Soul)",
      "family Soul & Funk 1",
    ]);
  }));
