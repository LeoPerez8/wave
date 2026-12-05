/// <reference types="node" />
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/**
 * Content sits on the screen, not in a filled box (DESIGN.md, #1691): Genius's About and its
 * annotations, the signed-out invitation in their place, an artist's About, the private-copy
 * notice, the invite link and the join card's placeholder are flat sections under catalog lines
 * and hairlines, and New releases names a release's kind in its caption, not over the cover.
 * Floating things (chrome, overlay cards, toasts) keep their surfaces.
 */
const src = fileURLToPath(new URL("..", import.meta.url));
const CONTENT = [
  "nowPlaying/GeniusAbout.tsx",
  "nowPlaying/GeniusAnnotations.tsx",
  "sync/WaveSignInButton.tsx",
  "library/ArtistAbout.tsx",
  "library/collaborativePlaylists.tsx",
  "collaboration/collaborativePlaylists.tsx",
  "sync/inviteJoin.tsx",
  "home/NewReleases.tsx",
];

/** A filled surface: a surface, fill or background class, or the theme's fill read for a box. */
const FILLED = /\bbg-(surface|fill|background)\b|useThemeColor\([^)]*"fill"/;

test("content blocks draw no filled box", () => {
  const found = CONTENT.flatMap((path) =>
    readFileSync(join(src, path), "utf8")
      .split("\n")
      .flatMap((line, index) =>
        FILLED.test(line) ? [`${path}:${index + 1}: ${line.trim()}`] : [],
      ),
  );
  assert.deepEqual(found, []);
});

test("New releases puts nothing over a release's cover and names its kind in the caption", () => {
  const tile = readFileSync(join(src, "home/NewReleases.tsx"), "utf8");
  assert.doesNotMatch(tile, /className="absolute bottom/);
  assert.match(tile, /releaseCaptionLine\(/);
});
