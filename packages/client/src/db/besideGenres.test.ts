/// <reference types="node" />
/** #2835: the reads that give Magic Queue and the mixes the precise genre beside a song's tag. */
import assert from "node:assert/strict";
import { test } from "node:test";

import type { BesideGenre } from "@wave/core";
import { sql } from "drizzle-orm";
import { keepTaggedTrackDecision, withBesideGenres } from "./genreClassifications.ts";
import { mixSongs, mixSongsInOrder, mixSongsPage } from "./mixInputs.ts";
import { addTrack, openTestDatabase, type TestDatabase } from "./testDatabase.ts";
import { selectSongGenres } from "./tracks.ts";

const decide = (db: TestDatabase, id: number, confirmed: boolean, replacesTag = false) =>
  keepTaggedTrackDecision(db, id, {
    recording: `recording ${id}`,
    rules: "rules",
    beside: { genre: "Nu Metal", confirmed, origin: "wikidata" },
    replacesTag,
  });

type Read = readonly { readonly id: number; readonly besideGenre?: BesideGenre }[];
const besidesOf = (songs: Read) =>
  Object.fromEntries(songs.flatMap((s) => (s.besideGenre ? [[s.id, s.besideGenre]] : [])));

test("every read of the mixes' songs gives the genre beside the tag, and none a stale one", async () => {
  const db = await openTestDatabase();
  const add = (title: string, genre?: string) =>
    addTrack(db, { title, artist: "Aurora Lane", ...(genre === undefined ? {} : { genre }) });
  const [confirmed, probable, replaced, stale, plain, untagged] = [
    add("One", "Rock"),
    add("Two", "Rock"),
    add("Three", "Rock"),
    add("Four", "Rock"),
    add("Five", "Rock"),
    add("Six"),
  ] as const;
  decide(db, confirmed, true);
  decide(db, probable, false);
  decide(db, replaced, true, true);
  decide(db, stale, true);
  decide(db, untagged, false);
  // A tag the song got since: the decision was about "Rock".
  db.run(sql`UPDATE tracks SET genres = '["Jazz","Rock"]' WHERE id = ${stale}`);
  const wanted = {
    [confirmed]: { genre: "Nu Metal", confirmed: true, replacesTag: false },
    [probable]: { genre: "Nu Metal", confirmed: false, replacesTag: false },
    [replaced]: { genre: "Nu Metal", confirmed: true, replacesTag: true },
  };
  assert.deepEqual(besidesOf(mixSongs(db)), wanted);
  assert.deepEqual(besidesOf(mixSongsInOrder(db)), wanted);
  assert.deepEqual(besidesOf(mixSongsPage(db, 0)), wanted);
  assert.deepEqual(besidesOf(mixSongsPage(db, 0, { genres: false })), wanted);
  const ids = [confirmed, probable, replaced, stale, plain, untagged].map((id) => ({ id }));
  assert.deepEqual(besidesOf(withBesideGenres(db, ids)), wanted);
  assert.deepEqual(withBesideGenres(db, [{ id: plain }]), [{ id: plain }]);
  // What Stats reads never has it.
  assert.ok(!JSON.stringify(selectSongGenres(db)).includes("Nu Metal"));
});

test("a Library's mix songs take the same reads whatever its size", async () => {
  const reads = async (count: number) => {
    const db = await openTestDatabase();
    for (let at = 0; at < count; at++)
      decide(db, addTrack(db, { title: `Song ${at}`, artist: "Aurora Lane", genre: "Rock" }), true);
    let made = 0;
    const counting = new Proxy(db, {
      get(target, key) {
        const value = Reflect.get(target, key, target) as unknown;
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => {
          made++;
          return Reflect.apply(value, target, args) as unknown;
        };
      },
    });
    assert.equal(Object.keys(besidesOf(mixSongsInOrder(counting))).length, count);
    return made;
  };
  assert.equal(await reads(40), await reads(2));
});
