import assert from "node:assert/strict";
import { test } from "node:test";
import { displayNames, displayTag, UNKNOWN_ALBUM, UNKNOWN_ARTIST } from "./index.ts";

test("stored missing-tag names are translated for display without changing tagged names", () => {
  assert.equal(displayTag(UNKNOWN_ALBUM, "album", "pt-BR"), "Álbum desconhecido");
  assert.equal(displayTag(UNKNOWN_ARTIST, "artist", "pt-BR"), "Artista desconhecido");
  assert.equal(displayTag(UNKNOWN_ALBUM, "album", "en"), "Unknown Album");
  assert.equal(displayTag("OK Computer", "album", "pt-BR"), "OK Computer");
  assert.equal(displayTag("Unknown Album Live", "album", "pt-BR"), "Unknown Album Live");
  assert.equal(displayTag("", "album", "pt-BR"), "");
});

test("a drawn line shows its missing-tag names in the app's language", () => {
  const pt = (text: string) => displayNames(text, "pt-BR");
  assert.equal(pt("Unknown Album"), "Álbum desconhecido");
  assert.equal(pt("Unknown Artist · Unknown Album"), "Artista desconhecido · Álbum desconhecido");
  assert.equal(pt("Track 01, Unknown Artist, 3:12"), "Track 01, Artista desconhecido, 3:12");
  // Inside a sentence it may be a playlist's own name: the sentence translates an artist or album.
  assert.equal(pt("Adicionada a Unknown Album"), "Adicionada a Unknown Album");
  assert.equal(pt("Apagar “Unknown Album”?"), "Apagar “Unknown Album”?");
  assert.equal(displayNames("Unknown Artist · 2019", "en"), "Unknown Artist · 2019");
});

test("a name that only contains a missing-tag name stays as tagged", () => {
  for (const name of ["Unknown Album Live", "The Unknown Artist", "Unknown Artist One, Lana"])
    assert.equal(displayNames(name, "pt-BR"), name);
});
