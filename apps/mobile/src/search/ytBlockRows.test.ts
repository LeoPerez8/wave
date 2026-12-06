import assert from "node:assert/strict";
import { test } from "node:test";

import { ytBlockRows } from "./rows.ts";

// Search lost its Library | Online toggle (#1814): with nothing online, one quiet line says why.

test("offline, the line says only the Library shows", () => {
  assert.deepEqual(ytBlockRows("offline"), [
    { type: "note", key: "note:ytBlock", text: "You're offline, so only your Library shows." },
  ]);
});

test("on mobile data with the switch off, the line names the switch's reason", () => {
  assert.deepEqual(ytBlockRows("mobileData", "pt-BR"), [
    {
      type: "note",
      key: "note:ytBlock",
      text: "Os dados móveis estão desativados para o YT Music, então só a sua Biblioteca aparece.",
    },
  ]);
});

test("nothing stops it, or YT Music is off: no line", () => {
  assert.deepEqual(ytBlockRows(null), []);
});
