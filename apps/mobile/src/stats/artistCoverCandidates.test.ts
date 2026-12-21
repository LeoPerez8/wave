import assert from "node:assert/strict";
import { test } from "node:test";
import { artistCoverCandidates } from "./artistCoverCandidates.ts";

test("an artist poster keeps known covers first and can recover missing art by credit", () => {
  const song = { identity: { title: "First", artist: "A" }, cover: undefined, credits: ["A"] };
  const other = { identity: { title: "Other", artist: "B" }, cover: "unrelated", credits: ["B"] };
  const known = { ...song, cover: "existing" };
  const album = { title: "Record", artist: "A", isAlbum: true };
  assert.deepEqual(
    artistCoverCandidates("A", [song, other, known, known], album, undefined, undefined),
    [known, song, { identity: album, cover: undefined }],
  );
  assert.deepEqual(artistCoverCandidates("B", [song, other], album, "existing", "unrelated"), []);
});
