import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { songFileLines } from "./songFile.ts";

const file = {
  path: "/storage/emulated/0/Music/Wave/Song.flac",
  bitrateKbps: 912,
  sizeBytes: 32_400_000,
};

describe("a song's file, as Song Details says it", () => {
  test("its format, bitrate and size on one line, its folder from the storage's root on the next", () => {
    assert.deepEqual(songFileLines(file, "en"), {
      facts: "FLAC · 912 kbps · 32.4 MB",
      folder: "Music/Wave",
    });
    assert.deepEqual(songFileLines(file, "pt-BR"), {
      facts: "FLAC · 912 kbps · 32,4 MB",
      folder: "Music/Wave",
    });
  });

  test("an unknown bitrate is left out", () => {
    for (const bitrateKbps of [null, 0])
      assert.equal(songFileLines({ ...file, bitrateKbps }, "en").facts, "FLAC · 32.4 MB");
  });

  test("until the file is read, the format and folder its path tells", () => {
    assert.deepEqual(songFileLines({ path: file.path }, "en"), {
      facts: "FLAC",
      folder: "Music/Wave",
    });
  });

  test("a small file keeps a tenth of a MB, a large one goes to GB", () => {
    const facts = (sizeBytes: number) =>
      songFileLines({ ...file, bitrateKbps: null, sizeBytes }, "en").facts;
    assert.equal(facts(20_000), "FLAC · 0.1 MB");
    assert.equal(facts(5_000_000), "FLAC · 5 MB");
    assert.equal(facts(999_960_000), "FLAC · 1 GB");
    assert.equal(facts(1_250_000_000), "FLAC · 1.3 GB");
  });

  test("a file at the storage's root says the storage, an SD card's its own folder", () => {
    const folder = (path: string, language: "en" | "pt-BR" = "en") =>
      songFileLines({ path }, language).folder;
    assert.equal(folder("/storage/emulated/0/Song.mp3", "pt-BR"), "Armazenamento interno");
    assert.equal(folder("/storage/12AB-34CD/Rock/Song.mp3"), "Rock");
  });
});
