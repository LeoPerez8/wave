import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  APPLE_GENRE_SOURCE,
  EMPTY_QUEUE,
  GENRE_FAMILIES,
  MAGIC_QUEUE_CONTEXT,
  NOISE_FAMILY,
  artistMixSeeds,
  catalogueOf,
  classifyGenre,
  discoverMixFamiliarPool,
  djGrid,
  genreFamily,
  genreFamilyName,
  genreMixDjCandidates,
  genreMixSeeds,
  isNoiseRecording,
  magicArtistKey,
  magicStandIn,
  mixKnownSongs,
  playDownloadedSongs,
  playDownloadedSongsShows,
  rankRadioSongs,
  reduceQueue,
  shownGenresOf,
  startMagicQueue,
  startStreamedMagicQueue,
  type GenreSourceAnswer,
  type MagicSong,
  type NoiseCandidate,
  type QueueContext,
  type YtAlbumSong,
} from "./index.ts";

const recording = (title: string, credit: string, album: string | null = null): NoiseCandidate => ({
  title,
  credit,
  album,
});

describe("isNoiseRecording", () => {
  test("a noise title by an artist named after noise or sleep is noise, in three languages", () => {
    for (const [title, credit] of [
      ["Deep Brown Noise", "Sleepy Harbour"],
      ["Pink Noise for the Nursery", "Noise Cottage"],
      ["Brown Heavenly Noise", "Doctor Hum"],
      ["White Noise for Babies", "Baby Sleep Sounds"],
      ["White Noise", "Baby Sleep Sounds"],
      ["Rain Sounds for Sleep", "Nature Sounds"],
      ["Heavy Rain", "Rain Sounds"],
      ["Weißes Rauschen zum Einschlafen", "Schlafmusik Insel"],
      ["Regengeräusche", "Naturgeräusche zum Einschlafen"],
      ["Braunes Rauschen", "Schlaf Geräusche"],
      ["Gewitter", "Regen Geräusche"],
      ["Ruído Branco para Dormir", "Sono do Bebê"],
      ["Ruído Marrom", "Ruídos para Dormir"],
      ["Barulho de Chuva", "Sons da Natureza"],
      ["Chuva Forte", "Sons de Chuva"],
      ["Som do Mar para Dormir", "Sons da Natureza"],
    ] as const)
      assert.equal(isNoiseRecording(recording(title, credit)), true, `${title} by ${credit}`);
  });

  test("the artist's other songs say it when the name doesn't; the album when the title doesn't", () => {
    const others = [
      recording("Soft Pink Noise", "Marla Quill"),
      recording("Brown Noise for Sleep", "Marla Quill"),
    ];
    assert.equal(isNoiseRecording(recording("Deep Brown Noise", "Marla Quill")), false);
    assert.equal(isNoiseRecording(recording("Deep Brown Noise", "Marla Quill"), others), true);
    assert.equal(isNoiseRecording(recording("White Noise", "Marla Quill"), others), true);
    assert.equal(
      isNoiseRecording(recording("Orbit", "Marla Quill", "Lunar Pink Noise"), others),
      true,
    );
    // Another artist's, or the song itself again, says nothing.
    assert.equal(isNoiseRecording(recording("Deep Brown Noise", "Someone Else"), others), false);
    const itself = recording("Deep Brown Noise", "Marla Quill");
    assert.equal(isNoiseRecording(itself, [itself]), false);
    // One noise track among an artist's songs doesn't make the others noise.
    const songs = ["One", "Two", "Three"].map((title) => recording(title, "Marla Quill"));
    assert.equal(
      isNoiseRecording(recording("Deep Brown Noise", "Marla Quill"), [others[0]!, ...songs]),
      false,
    );
  });

  test("songs called Noise, White Noise or Rain by a band stay music", () => {
    for (const [title, credit, album] of [
      ["Noise", "Nightwish", "Human. :II: Nature."],
      ["White Noise", "PVRIS", "White Noise"],
      ["My House", "PVRIS", "White Noise"],
      ["White Noise", "Disclosure", "Settle"],
      ["White Noise", "The White Noise", "AM/PM"],
      ["Rain", "White Noise", null],
      ["White Noise", "Sleep Token", null],
      ["Rain", "Sleep Token", "Take Me Back to Eden"],
      ["Rain", "The Beatles", "Past Masters"],
      ["Pink Noise", "Laura Mvula", "Pink Noise"],
      ["Safe Passage", "Laura Mvula", "Pink Noise"],
      ["Sleep in the Rain", "Sleeping With Sirens", null],
      ["The Sound of Rain", "Dream Theater", null],
      ["Rain", "Deep Sleep", null],
      ["Chuva", "Som da Noite", null],
      ["Barulho", "Banda do Mar", null],
      ["Chuva de Arroz", "Luan Santana", null],
      ["Regen", "Die Ärzte", null],
      ["Meeresrauschen", "Die Schlagerfreunde", null],
      // English sons are nobody's sounds.
      ["Rain", "Sons of the Sea", null],
      ["Sons of the Sea", "Rain Sounds", null],
      ["Come Together", "Sons of the Sea", "Sons of the Sea"],
      ["The Ocean", "Storm Sons", null],
      ["Deep Brown Noise", "Harlow & Sons", null],
    ] as const)
      assert.equal(
        isNoiseRecording(recording(title, credit, album)),
        false,
        `${title} by ${credit}`,
      );
    const album = ["White Noise", "White Noise II", "My House", "Rain"];
    assert.equal(
      isNoiseRecording(
        recording("White Noise", "PVRIS", "White Noise"),
        album.map((title) => recording(title, "PVRIS")),
      ),
      false,
    );
  });

  test("an ambient artist's short weather and sleep titles stay music", () => {
    const titles = ["rain", "sleep", "sleepless", "ocean", "drizzle", "storm", "noise", "lullaby"];
    for (const credit of ["velvet moth", "sleepy cloud", "quiet ocean", "rainwave"]) {
      const songs = titles.map((title) => recording(title, credit, "rain songs"));
      for (const song of songs)
        assert.equal(isNoiseRecording(song, songs), false, `${song.title} by ${credit}`);
    }
  });
});

const NIGHT = {
  title: "Deep Brown Noise",
  credit: "Sleepy Harbour",
  album: null,
  durationMs: 180_000,
};
const appleSays = (name: string): GenreSourceAnswer => ({
  source: "apple",
  version: APPLE_GENRE_SOURCE.version,
  checkedAt: 1,
  finding: { trackIds: [1], genreNames: [name] },
});

describe("the Noise category", () => {
  test("a song without a genre is confirmed as Noise, asking nothing, whatever Apple said", () => {
    for (const answers of [[], [appleSays("Ambiente")]]) {
      const { decision, ask } = classifyGenre({ recording: NIGHT, answers });
      assert.deepEqual(shownGenresOf(decision), [NOISE_FAMILY.name]);
      assert.equal(decision.reason, "noise");
      assert.deepEqual(ask, []);
    }
    const ambient = { ...NIGHT, title: "rain", credit: "velvet moth" };
    const { decision } = classifyGenre({ recording: ambient, answers: [appleSays("Ambiente")] });
    assert.deepEqual(decision.genres, ["Ambiente"]);
  });

  test("a file's own tag and the listener's choice win over the rule", () => {
    const tagged = classifyGenre({ recording: NIGHT, fileTag: ["Ambient"], answers: [] });
    assert.deepEqual([tagged.decision.reason, tagged.decision.genres], ["fileTag", ["Ambient"]]);
    const chosen = classifyGenre({ recording: NIGHT, manualPrimary: "Pop", answers: [] });
    assert.deepEqual([chosen.decision.reason, chosen.decision.genres], ["manualPrimary", ["Pop"]]);
  });

  test("it is outside the music families and named by the catalogue", () => {
    assert.ok(!GENRE_FAMILIES.some((family) => family.key === NOISE_FAMILY.key));
    assert.deepEqual(genreFamily(NOISE_FAMILY.name), NOISE_FAMILY);
    // A file's own "Noise" tag is a listener's music genre, not this category.
    assert.notEqual(genreFamily("Noise")?.key, NOISE_FAMILY.key);
    assert.equal(genreFamilyName(NOISE_FAMILY.name, catalogueOf("en")), "Noise");
    assert.equal(genreFamilyName(NOISE_FAMILY.name, catalogueOf("pt-BR")), "Ruído");
  });
});

const NOISE = NOISE_FAMILY.key;
const magicSong = (trackId: string, artist: string, genre: string | null): MagicSong => ({
  trackId,
  artists: [magicArtistKey(artist)],
  genre,
  style: null,
});
const streamed = (videoId: string, artist: string): YtAlbumSong => ({
  videoId,
  title: videoId,
  artists: [artist],
  album: null,
  albumId: null,
  durationMs: 180_000,
  artworkUrl: null,
  explicit: false,
});

const playing = (trackId: string, context: QueueContext) =>
  reduceQueue(EMPTY_QUEUE, { type: "play", trackIds: [trackId], startIndex: 0, context }).state;

describe("Noise in what Wave picks", () => {
  const sources = {
    pages: [{ id: "r", artists: ["Seed"], songs: [streamed("hum", "Hum"), streamed("tune", "B")] }],
    library: [magicSong("1", "Seed", NOISE), magicSong("2", "Seed", "rock")],
    streamGenresOf: (id: string) => (id === "hum" ? { genres: [NOISE_FAMILY.name] } : null),
  };
  const ranked = (profile: ReadonlyMap<string, number> | null) =>
    rankRadioSongs({ artists: ["Seed"], profile }, sources, { faithfulness: 5 }).map(
      (song) => song.trackId,
    );

  test("the shared ranking leaves it out at every faithfulness, unless the seed is noise", () => {
    assert.deepEqual(ranked(new Map([["rock", 1]])).sort(), ["2", "yt:tune"]);
    assert.deepEqual(ranked(null).sort(), ["2", "yt:tune"]);
    assert.deepEqual(ranked(new Map([[NOISE, 1]])).sort(), ["1", "2", "yt:hum", "yt:tune"]);
  });

  test("a queue from a streamed noise recording starts from Noise", () => {
    const start = (title: string, artist: string) =>
      startStreamedMagicQueue({ ...streamed("v", artist), title }, { id: "m" }).session.seedProfile;
    assert.deepEqual(start(NIGHT.title, NIGHT.credit), { [NOISE]: 1 });
    assert.equal(start("White Noise", "PVRIS"), null);
  });

  test("Library stand-ins leave it out, unless the session started from it", () => {
    const library = [magicSong("2", "Hum", NOISE), magicSong("3", "Band", "rock")];
    const standIns = (genre: string) => {
      const { session } = startMagicQueue(
        { kind: "track", id: "1", title: "Seed" },
        [magicSong("1", "Seed", genre)],
        { id: "m", random: () => 0, radio: { artists: ["Seed"], profile: new Map([[genre, 1]]) } },
      )!;
      const state = playing("1", { kind: MAGIC_QUEUE_CONTEXT, id: "m" });
      return magicStandIn({ ...session, batches: 1 }, state, library, { picking: true })?.trackIds;
    };
    assert.deepEqual(standIns("rock"), ["3"]);
    assert.deepEqual(standIns(NOISE), ["2", "3"]);
  });

  test("Play Downloaded Songs and its button agree on it", () => {
    const state = playing("s1", { kind: "album", id: "1" });
    const library = [magicSong("2", "Hum", NOISE)];
    for (const [stalled, plays] of [
      ["Band", false],
      ["Hum", true],
    ] as const) {
      const options = { onPhone: () => null, stalledArtists: [stalled] };
      assert.equal(playDownloadedSongsShows(state, library, options), plays, stalled);
      assert.equal(playDownloadedSongs(state, library, options) !== null, plays, stalled);
    }
  });

  const artists = [
    { id: 1, name: "Sleepy Harbour" },
    { id: 2, name: "Bad Omens" },
  ];
  const songs = Array.from({ length: 12 }, (_, at) => ({
    id: at + 1,
    title: `Song ${at + 1}`,
    artist: artists[at % 2]!.name,
    artistIds: [(at % 2) + 1],
    durationMs: 200_000,
    addedAt: at,
    genre: at % 2 === 0 ? NOISE_FAMILY.name : "Metal",
  }));

  test("no Genre mix or Artist mix grows from it, and DJ's grid shows no noise artist", () => {
    const library = { artists, songs };
    assert.deepEqual(
      genreMixSeeds(library).map((seed) => seed.name),
      ["Metal"],
    );
    const played = artists.map((artist) => ({ ...artist, countedPlays: 9 }));
    const seeds = artistMixSeeds(
      { played, profileOf: (name) => new Map([[name === "Bad Omens" ? "metal" : NOISE, 1]]) },
      () => 0,
    );
    assert.deepEqual(
      seeds.map((seed) => seed.name),
      ["Bad Omens"],
    );
    const grid = djGrid({
      artists,
      taste: null,
      played,
      graph: null,
      genreCandidates: genreMixDjCandidates(library),
    });
    assert.deepEqual(
      grid.map((tile) => tile.name),
      ["Bad Omens"],
    );
  });

  test("an artist's mix takes their songs and not their noise", () => {
    const mixed = songs.map((song) => ({ ...song, artistIds: [2], artist: "Bad Omens" }));
    const pool = discoverMixFamiliarPool(
      { kind: "artist", id: "artist:bad omens", name: "Bad Omens", from: "library" },
      {
        radio: [],
        known: mixKnownSongs({
          library: mixed,
          playedRecordingKeys: [],
          streamedPlays: [],
          playlisted: [],
        }),
        library: { artists, songs: mixed },
        taken: { tracks: new Set(), videos: new Set() },
        length: 25,
      },
    );
    assert.deepEqual(
      pool.map((song) => (song.source === "library" ? song.track.id : null)),
      [12, 10, 8, 6, 4, 2],
    );
  });
});
