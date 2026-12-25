/** Undo of a hidden release and of an unfollow, through the store and the toast. */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { catalogueOf, type FollowRelease } from "@wave/core";
import { closeTestDatabase, openTestDatabase, type TestDatabase } from "@wave/client/testing";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { loadLibraryStore } from "../../bench/fastAgain/store.ts";
import { loadWithStubs, nativeStubs, stubImports, stubModule } from "../perf/renderHarness.ts";
import type { LibraryStore } from "./LibraryStore.ts";

const harness: { store: LibraryStore["Service"] | null } = { store: null };
Object.assign(globalThis, { __undoFollowsTest: harness });

const effect = JSON.stringify(import.meta.resolve("effect/Effect"));
const both = (name: string, source: string) => ({
  [`./${name}`]: stubModule(source),
  [`@/library/${name}`]: stubModule(source),
});
const urls = [
  "./follows.ts",
  "../home/followReleases.ts",
  "../madeForYou/releasesForYou.ts",
  "../overlay/toast.ts",
].map((url) => import.meta.resolve(url));
const [follows, { hideRelease }, releasesForYou, toast] = await loadWithStubs<
  [
    typeof import("./follows.ts"),
    typeof import("../home/followReleases.ts"),
    typeof import("../madeForYou/releasesForYou.ts"),
    typeof import("../overlay/toast.ts"),
  ]
>(urls as never, {
  ...stubImports(
    urls,
    /^(effect|react$|@wave)|releasesForYou$|undoToast$|persistedSetting$|waveNative$/,
    {
      "@/overlay/alert": {
        showError: "(title, error) => { throw new Error(title, { cause: error }); }",
      },
    },
  ),
  ...nativeStubs(),
  "@/native/waveNative": stubModule(`export const online = () => false;`),
  ...both(
    "LibraryStore",
    `import * as Effect from ${effect};
     export const LibraryStore = Effect.sync(() => globalThis.__undoFollowsTest.store);`,
  ),
  ...both(
    "runtime",
    `import * as Effect from ${effect};
     export const appRuntime = { runPromise: (work) => Effect.runPromise(work) };`,
  ),
});

const { shows, newReleases, playbackText } = catalogueOf("en");
let db: TestDatabase;
const read = <A>(effectOf: (store: LibraryStore["Service"]) => Effect.Effect<A, unknown>): A =>
  Effect.runSync(effectOf(harness.store!));
const shownToast = () => {
  const { text, action } = toast.currentToast.get()!;
  return [text, action?.label];
};
const undo = async (): Promise<void> => {
  toast.runToastAction(toast.currentToast.get()!.id);
  for (let turn = 0; turn < 10; turn++) await new Promise((resolve) => setImmediate(resolve));
};

beforeEach(async () => {
  db = await openTestDatabase();
  harness.store = await loadLibraryStore(
    fileURLToPath(new URL("../../../../", import.meta.url)),
    db,
  );
  toast.currentToast.set(null);
});
afterEach(() => closeTestDatabase(db));

test("a hidden release comes back on Home and in New releases for you, unless hidden elsewhere since", async () => {
  releasesForYou.keepReleasesForYou({
    ranAt: 1,
    releases: [{ key: "deezer:1" } as FollowRelease],
    hidden: [],
  });
  const hidden = () => [
    read((store) => store.followReleaseCache).hidden,
    releasesForYou.keptReleasesForYouNow()?.hidden,
  ];
  await hideRelease("deezer:1");
  assert.deepEqual(shownToast(), [newReleases.hidden, playbackText.undo]);
  assert.deepEqual(hidden(), [["deezer:1"], ["deezer:1"]]);
  await undo();
  assert.deepEqual(hidden(), [[], []]);

  await hideRelease("deezer:1");
  const { id } = toast.currentToast.get()!;
  // Already hidden: nothing changed, so the first toast stays.
  await hideRelease("deezer:1");
  assert.equal(toast.currentToast.get()!.id, id);
  // Another phone's Hide arrives before the tap.
  db.run(sql`UPDATE hidden_follow_releases SET changed_at = changed_at + 1000, phone_id = 'other'`);
  await undo();
  assert.deepEqual(hidden(), [["deezer:1"], ["deezer:1"]]);
});

for (const text of [shows.unfollowedHere, shows.unfollowed("Night Ferry")])
  test(`"${text}": Undo brings back the follow's level and date, and leaves a newer one alone`, async () => {
    const now = () => read((store) => store.getFollow("Night Ferry"));
    await follows.setArtistFollow({ name: "Night Ferry", deezerId: 7 }, "shows");
    db.run(sql`UPDATE follows SET followed_at = 100`);
    const before = now()!;
    await follows.unfollowWithUndo(before, text);
    assert.deepEqual(shownToast(), [text, playbackText.undo]);
    assert.equal(now(), null);
    await undo();
    assert.deepEqual(now(), before);

    await follows.unfollowWithUndo(before, text);
    await follows.setArtistFollow({ name: "Night Ferry" }, "releases");
    await undo();
    assert.equal(now()?.level, "releases");
    assert.notEqual(now()?.followedAt, 100);
  });
