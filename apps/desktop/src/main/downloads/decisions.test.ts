import assert from "node:assert/strict";
import { test } from "node:test";
import type { MissingTrack, YtDownloadTags, YtSong } from "@wave/core";
import { createAnswers, type AnswerDeps, type DownloadClaim } from "./decisions.ts";

const song: YtSong = {
  videoId: "abcdefghijk",
  title: "Águas de Março",
  artists: ["Elis Regina", "Tom Jobim"],
  album: "Elis & Tom",
  durationMs: 212_000,
  artworkUrl: "https://lh3.googleusercontent.com/cover=w120-h120",
  explicit: false,
  videoType: "MUSIC_VIDEO_TYPE_ATV",
};

const track: MissingTrack = {
  id: 42,
  title: "Chega de Saudade",
  artist: "João Gilberto",
  artists: ["João Gilberto"],
  album: "Chega de Saudade",
  albumArtist: "João Gilberto",
  year: 1959,
  trackNumber: 1,
  discNumber: null,
  genre: "Bossa Nova",
  durationMs: 120_000,
  videoId: "zyxwvutsrqp",
  releaseDate: null,
};

/** What the tests read of an answer. */
interface Answer {
  readonly source?: string;
  readonly video?: string;
  readonly targetPath?: string;
  readonly tags: YtDownloadTags;
  readonly failure?: string;
  readonly failurePlan?: unknown;
  readonly acceptable?: boolean;
  readonly cause: string;
}

const imported: {
  path: string;
  videoId: string | null;
  videoType: string | null;
  fills: number | null;
}[] = [];
const deps = (change: Partial<AnswerDeps> = {}): AnswerDeps => ({
  policy: async () => ({
    roots: [{ path: "C:/Music", isDefault: true }],
    excludedFolders: [],
    revision: 7,
  }),
  ytMusicOn: () => true,
  watchSong: async () => ({ albumId: "MPREb_album", lyricsBrowseId: null }),
  album: async () => ({
    title: "Elis & Tom",
    artists: ["Elis Regina", "Tom Jobim"],
    year: 1974,
    artworkUrl: "https://lh3.googleusercontent.com/album=w120-h120",
    tracks: [],
  }),
  ytLyrics: async () => null,
  ytSearch: async () => [],
  lookUp: async () => ({
    lyrics: { synced: false, text: "É pau, é pedra" },
    genre: "MPB",
    trackNumber: 1,
    discNumber: 1,
    year: 1974,
    explicit: "clean",
  }),
  missingSongs: (ids) => (ids.includes(42) ? [track] : []),
  importFile: async (path, made) => {
    imported.push({ path, ...made });
  },
  ...change,
});

const claim = (fields: Partial<DownloadClaim>): DownloadClaim => ({
  id: song.videoId,
  song,
  generation: 1,
  token: "t",
  decision: "prepare",
  phase: "preparing",
  ...fields,
});

test("a YT Music song is prepared from YouTube, tagged from its album page and the lookups", async () => {
  const answer = (await createAnswers(deps()).answer(claim({}))) as Answer;
  assert.equal(answer["source"], "youtube");
  assert.equal(
    answer["targetPath"],
    "C:/Music/Elis Regina & Tom Jobim/Elis & Tom/01 Águas de Março.m4a",
  );
  assert.equal(answer["tags"].album, "Elis & Tom");
  assert.equal(answer["tags"].year, 1974);
  assert.equal(answer["tags"].genre, "MPB");
  assert.equal(answer["tags"].lyrics, "É pau, é pedra");
});

test("disabled downloads can retry after enabling YouTube without a provider session", async () => {
  let enabled = false;
  const answers = createAnswers(deps({ ytMusicOn: () => enabled }));
  assert.equal(((await answers.answer(claim({}))) as Answer).failure, "noSource");
  enabled = true;
  const answer = (await answers.answer(claim({}))) as Answer;
  assert.equal(answer.source, "youtube");
  assert.equal("fallback" in answer, false);
});

test("a queued request without a known video or missing Track remains retryable", async () => {
  const answers = createAnswers(deps());
  const answer = (await answers.answer(claim({ song: { ...song, videoId: "" } }))) as Answer;
  assert.equal(answer.failure, "notFound");
});

test("a missing song with its own video downloads that video with its Track's tags", async () => {
  const answer = (await createAnswers(deps()).answer(
    claim({ id: "missing:42", song: { ...song, videoId: "missing:42" } }),
  )) as Answer;
  assert.equal(answer["source"], "youtube");
  assert.equal(answer["video"], "zyxwvutsrqp");
  assert.equal(answer["tags"].title, "Chega de Saudade");
  assert.equal(answer["tags"].genre, "Bossa Nova");
  assert.equal(answer["tags"].year, 1959);
});

test("no folder to download into fails the prepare with its plan", async () => {
  const answer = (await createAnswers(
    deps({ policy: async () => ({ roots: [], excludedFolders: [], revision: 1 }) }),
  ).answer(claim({}))) as Answer;
  assert.equal(answer["failure"], "noFolder");
  assert.ok(answer["failurePlan"] !== undefined);
});

test("YouTube audio of another length is turned down; the song's length is accepted", async () => {
  const answers = createAnswers(deps());
  const audio = {
    partPath: "x.part",
    bytes: 1,
    mimeType: "audio/mp4",
    itag: 140,
    bitrate: 128_000,
  };
  assert.deepEqual(
    await answers.answer(
      claim({ decision: "confirm", receiptId: "r", audio: { ...audio, durationMs: 212_500 } }),
    ),
    { receiptId: "r", acceptable: true },
  );
  const wrong = (await answers.answer(
    claim({ decision: "confirm", receiptId: "r", audio: { ...audio, durationMs: 300_000 } }),
  )) as Answer;
  assert.equal(wrong["acceptable"], false);
  assert.match(wrong["cause"], /long/);
});

test("publish names the place in the Library's folders at the policy's revision", async () => {
  const answer = await createAnswers(deps()).answer(
    claim({
      decision: "publish",
      source: "youtube",
      tags: {
        title: "Águas de Março",
        artist: "Elis Regina",
        album: "Elis & Tom",
        albumArtist: "Elis Regina",
        year: 1974,
        trackNumber: 1,
        discNumber: null,
        genre: null,
        lyrics: null,
        artworkUrl: null,
        advisory: null,
      },
    }),
  );
  assert.deepEqual(answer, {
    targetPath: "C:/Music/Elis Regina/Elis & Tom/01 Águas de Março.m4a",
    revision: 7,
  });
});

test("import puts a Windows path the JVM saved with backslashes in the Library with forward slashes", async () => {
  imported.length = 0;
  const answers = createAnswers(deps({ platform: "win32" }));
  const saved = String.raw`C:\Music\x.m4a`;
  assert.deepEqual(
    await answers.answer(claim({ decision: "import", source: "youtube", saved: { path: saved } })),
    // The JVM matches its answer against the path it saved.
    { path: saved },
  );
  assert.deepEqual(imported, [
    { path: "C:/Music/x.m4a", videoId: "abcdefghijk", videoType: "song", fills: null },
  ]);
});

test("import puts the file in the Library with its video, and a missing song fills its Track", async () => {
  imported.length = 0;
  const answers = createAnswers(deps());
  const path = "C:/Music/x.m4a";
  assert.deepEqual(
    await answers.answer(claim({ decision: "import", source: "youtube", saved: { path } })),
    { path },
  );
  await answers.answer(
    claim({
      id: "missing:42",
      song: { ...song, videoId: "missing:42" },
      decision: "import",
      source: "youtube",
      video: "zyxwvutsrqp",
      saved: { path },
    }),
  );
  assert.deepEqual(imported, [
    { path, videoId: "abcdefghijk", videoType: "song", fills: null },
    { path, videoId: "zyxwvutsrqp", videoType: null, fills: 42 },
  ]);
});

test("import keeps the kind of video YouTube said it served", async () => {
  imported.length = 0;
  const answers = createAnswers(deps());
  const path = "C:/Music/x.m4a";
  await answers.answer(
    claim({
      decision: "import",
      source: "youtube",
      audio: { durationMs: 250_000, videoType: "MUSIC_VIDEO_TYPE_OMV" },
      saved: { path },
    }),
  );
  await answers.answer(claim({ decision: "import", source: "mp3", saved: { path } }));
  assert.deepEqual(imported, [
    { path, videoId: "abcdefghijk", videoType: "omv", fills: null },
    { path, videoId: null, videoType: null, fills: null },
  ]);
});
