import assert from "node:assert/strict";
import { test } from "node:test";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import { createSongRadioSession, type SongRadioPage } from "./songRadioSession.ts";
const song = {
  videoId: "v",
  title: "Seed",
  artists: ["Seed artist"],
  album: null,
  albumId: null,
  durationMs: 180000,
  artworkUrl: null,
  explicit: false,
};
const seed = {
  id: "track:1",
  title: "Seed",
  artists: ["Seed artist"],
  videoId: "seed",
  durationMs: 180000,
};
const page: SongRadioPage = { songs: [song], continuation: "next" };
test("reads the song radio once, and its continuation only when low", async () => {
  const reads: string[] = [];
  const session = createSongRadioSession(seed, {
    cached: null,
    radio: (id) =>
      Effect.sync(() => {
        reads.push(id);
        return page;
      }),
    search: () => Effect.succeed([]),
    artist: () => Effect.succeed(null),
    more: (token) =>
      Effect.sync(() => {
        reads.push(token);
        return { songs: [{ ...song, videoId: "v2" }], continuation: null };
      }),
    save: () => Effect.void,
    fallback: () => {},
  });
  await Effect.runPromise(session.read({ online: true, low: false }));
  await Effect.runPromise(session.read({ online: true, low: false }));
  assert.deepEqual(reads, ["seed"]);
  const grown = await Effect.runPromise(session.read({ online: true, low: true }));
  assert.deepEqual(reads, ["seed", "next"]);
  assert.deepEqual(
    grown?.songs.map((s) => s.videoId),
    ["v", "v2"],
  );
});
test("a cached first batch returns while the live first page is pending", async () => {
  let finish!: (value: typeof page) => void;
  const pending = new Promise<typeof page>((resolve) => {
    finish = resolve;
  });
  const saved: string[] = [];
  const session = createSongRadioSession(seed, {
    cached: page,
    radio: () => Effect.promise(() => pending),
    search: () => Effect.succeed([]),
    artist: () => Effect.succeed(null),
    more: () => Effect.die("not low"),
    save: (p) =>
      Effect.sync(() => {
        saved.push(p.songs[0]!.videoId);
      }),
    fallback: () => {},
  });
  assert.equal(await Effect.runPromise(session.read({ online: true, low: false })), page);
  finish({ songs: [{ ...song, videoId: "live" }], continuation: null });
  for (let i = 0; i < 20 && saved.length === 0; i++)
    await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(saved, ["live"]);
  assert.equal(session.current()?.songs[0]?.videoId, "live");
});
test("search matches a Library seed, and no match falls back to its main artist with a log", async () => {
  for (const match of [true, false]) {
    const reads: string[] = [];
    const session = createSongRadioSession(
      { ...seed, videoId: undefined },
      {
        cached: null,
        search: (query) =>
          Effect.sync(() => {
            reads.push(query);
            return match ? [song] : [];
          }),
        radio: (id) =>
          Effect.sync(() => {
            reads.push(`song:${id}`);
            return page;
          }),
        artist: (name) =>
          Effect.sync(() => {
            reads.push(`artist:${name}`);
            return page;
          }),
        more: () => Effect.die("not low"),
        save: () => Effect.void,
        fallback: (name) => reads.push(`fallback:${name}`),
      },
    );
    assert.ok(await Effect.runPromise(session.read({ online: true, low: false })));
    assert.deepEqual(
      reads,
      match
        ? ["Seed Seed artist", "song:v"]
        : ["Seed Seed artist", "fallback:Seed artist", "artist:Seed artist"],
    );
  }
});
/** A music video's radio, as YouTube Music answers one: every entry another music video. */
const videos: SongRadioPage = {
  songs: ["o1", "o2", "o3"].map((videoId) => ({ ...song, videoId, video: true })),
  continuation: "more videos",
};
test("a seed whose radio brings only videos reads the radio of its audio track", async () => {
  const reads: string[] = [];
  const audio = { ...song, videoId: "audio" };
  // A music video's title can carry its note; the audio track's doesn't.
  const session = createSongRadioSession(
    { ...seed, title: "Seed (Official Audio)" },
    {
      cached: null,
      radio: (id) =>
        Effect.sync(() => {
          reads.push(`song:${id}`);
          return id === "seed" ? videos : page;
        }),
      search: (query) =>
        Effect.sync(() => {
          reads.push(query);
          return [audio];
        }),
      artist: () => Effect.die("the audio track has a radio"),
      more: () => Effect.die("not low"),
      save: () => Effect.void,
      fallback: () => assert.fail("the audio track has a radio"),
    },
  );
  const read = await Effect.runPromise(session.read({ online: true, low: false }));
  assert.deepEqual(reads, ["song:seed", "Seed (Official Audio) Seed artist", "song:audio"]);
  assert.deepEqual(
    read?.songs.map((s) => s.videoId),
    ["v"],
  );
});
test("a seed whose radio brings only videos and whose audio track isn't found reads its main artist's radio", async () => {
  const reads: string[] = [];
  const session = createSongRadioSession(seed, {
    cached: null,
    radio: (id) =>
      Effect.sync(() => {
        reads.push(`song:${id}`);
        return videos;
      }),
    search: () => Effect.succeed([]),
    artist: (name) =>
      Effect.sync(() => {
        reads.push(`artist:${name}`);
        return page;
      }),
    more: () => Effect.die("not low"),
    save: () => Effect.void,
    fallback: (name) => reads.push(`fallback:${name}`),
  });
  const read = await Effect.runPromise(session.read({ online: true, low: false }));
  assert.deepEqual(reads, ["song:seed", "fallback:Seed artist", "artist:Seed artist"]);
  assert.deepEqual(
    read?.songs.map((s) => s.videoId),
    ["v"],
  );
});
test("a cached page of videos alone isn't a first batch: the first read waits for the live radio", async () => {
  const session = createSongRadioSession(seed, {
    cached: videos,
    radio: (id) => Effect.succeed(id === "seed" ? videos : page),
    search: () => Effect.succeed([{ ...song, videoId: "audio" }]),
    artist: () => Effect.die("the audio track has a radio"),
    more: () => Effect.die("not low"),
    save: () => Effect.void,
    fallback: () => {},
  });
  const read = await Effect.runPromise(session.read({ online: true, low: false }));
  assert.deepEqual(
    read?.songs.map((s) => s.videoId),
    ["v"],
  );
});
test("offline uses the cached radio without any network read", async () => {
  const session = createSongRadioSession(seed, {
    cached: page,
    radio: () => Effect.die("offline"),
    search: () => Effect.die("offline"),
    artist: () => Effect.die("offline"),
    more: () => Effect.die("offline"),
    save: () => Effect.void,
    fallback: () => {
      assert.fail("offline");
    },
  });
  assert.equal(await Effect.runPromise(session.read({ online: false, low: true })), page);
});
test("a live refresh retains cached continuation songs without duplicating recordings", async () => {
  const cached = { songs: [song, { ...song, videoId: "continued" }], continuation: "old-next" };
  const saved: SongRadioPage[] = [];
  const session = createSongRadioSession(seed, {
    cached,
    radio: () =>
      Effect.succeed({ songs: [{ ...song, title: "Updated" }], continuation: "live-next" }),
    search: () => Effect.succeed([]),
    artist: () => Effect.succeed(null),
    more: () =>
      Effect.succeed({
        songs: [
          { ...song, videoId: "continued" },
          { ...song, videoId: "new" },
        ],
        continuation: null,
      }),
    save: (p) =>
      Effect.sync(() => {
        saved.push(p);
      }),
    fallback: () => {},
  });
  await Effect.runPromise(session.read({ online: true, low: false }));
  for (let i = 0; i < 20 && saved.length === 0; i++)
    await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(
    session.current()?.songs.map((s) => s.videoId),
    ["v", "continued"],
  );
  assert.equal(session.current()?.songs[0]?.title, "Updated");
  assert.deepEqual(
    saved[0]?.songs.map((s) => s.videoId),
    ["v", "continued"],
  );
  const grown = await Effect.runPromise(session.read({ online: true, low: true }));
  assert.deepEqual(
    grown?.songs.map((s) => s.videoId),
    ["v", "continued", "new"],
  );
});
test("the network deadline cancels a stalled first read", async () => {
  let cancelled = false;
  const session = createSongRadioSession(seed, {
    cached: null,
    deadlineMs: 5,
    radio: () =>
      Effect.never.pipe(
        Effect.ensuring(
          Effect.sync(() => {
            cancelled = true;
          }),
        ),
      ),
    search: () => Effect.succeed([]),
    artist: () => Effect.succeed(null),
    more: () => Effect.die("no continuation"),
    save: () => Effect.void,
    fallback: () => {},
  });
  assert.equal(await Effect.runPromise(session.read({ online: true, low: false })), null);
  assert.equal(cancelled, true);
});
test("a read given a shared deadline gets only the time left of it", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const session = createSongRadioSession(seed, {
    cached: null,
    radio: () => Effect.never,
    search: () => Effect.succeed([]),
    artist: () => Effect.succeed(null),
    more: () => Effect.die("no continuation"),
    save: () => Effect.void,
    fallback: () => {},
  });

  // Most of the 8 seconds went on reading something else first.
  const pending = Effect.runPromise(
    session.read({ online: true, low: false, deadlineAt: Date.now() + 20 }),
  );
  await new Promise<void>((resolve) => setImmediate(resolve));
  t.mock.timers.tick(19);
  const stillReading = new Promise<string>((resolve) => setImmediate(resolve, "pending"));
  assert.equal(await Promise.race([pending, stillReading]), "pending");
  t.mock.timers.tick(1);
  assert.equal(await pending, null);
});
test("a read that decides later reads the continuation once its plan says low (#1584)", async () => {
  const reads: string[] = [];
  const session = createSongRadioSession(seed, {
    cached: null,
    radio: (id) =>
      Effect.sync(() => {
        reads.push(id);
        return page;
      }),
    search: () => Effect.succeed([]),
    artist: () => Effect.succeed(null),
    more: (token) =>
      Effect.sync(() => {
        reads.push(token);
        return { songs: [{ ...song, videoId: "v2" }], continuation: null };
      }),
    save: () => Effect.void,
    fallback: () => {},
  });
  const plan = Effect.runSync(Deferred.make<boolean>());
  // The first page doesn't wait for the plan.
  const first = await Effect.runPromise(session.read({ online: true, low: Deferred.await(plan) }));
  assert.deepEqual(reads, ["seed"]);
  assert.equal(first?.songs.length, 1);
  const later = Effect.runPromise(session.read({ online: true, low: Deferred.await(plan) }));
  // A read while the plan is pending answers with the page it holds.
  const meanwhile = await Effect.runPromise(session.read({ online: true, low: true }));
  assert.equal(meanwhile?.songs.length, 1);
  assert.deepEqual(reads, ["seed"]);
  Effect.runSync(Deferred.succeed(plan, true));
  const grown = await later;
  assert.deepEqual(reads, ["seed", "next"]);
  assert.deepEqual(
    grown?.songs.map((s) => s.videoId),
    ["v", "v2"],
  );
});
test("a read whose plan isn't low reads no continuation (#1584)", async () => {
  const reads: string[] = [];
  const session = createSongRadioSession(seed, {
    cached: page,
    radio: (id) =>
      Effect.sync(() => {
        reads.push(id);
        return page;
      }),
    search: () => Effect.succeed([]),
    artist: () => Effect.succeed(null),
    more: (token) =>
      Effect.sync(() => {
        reads.push(token);
        return page;
      }),
    save: () => Effect.void,
    fallback: () => {},
  });
  await Effect.runPromise(session.read({ online: true, low: Effect.succeed(true) }));
  await Effect.runPromise(Effect.yieldNow);
  const again = await Effect.runPromise(session.read({ online: true, low: Effect.succeed(false) }));
  assert.deepEqual(reads, ["seed"]);
  assert.equal(again?.songs.length, 1);
});
