import assert from "node:assert/strict";
import { test } from "node:test";
import {
  homeItems,
  parseMobileHome,
  mobileHomeHidden,
  shortHomeArrangement,
  storedMobileHome,
  editMobileHome,
  catalogueOf,
  mobileHomeSectionTitle,
} from "./index.ts";

test("phone combines each group at its first shown position and retires Community playlists", () => {
  const home = parseMobileHome(
    JSON.stringify({
      shown: [
        "most-played-artists",
        "favorites",
        "other-orbits",
        "community-playlists",
        "from-your-library",
        "most-played",
        "made-for-you",
      ],
      hidden: ["in-your-orbit", "most-played-albums", "stats"],
    }),
  );
  assert.deepEqual(home.sections, ["most-played", "favorites", "in-your-orbit", "made-for-you"]);
  assert.equal(mobileHomeHidden(home).includes("community-playlists"), false);
  assert.equal(mobileHomeHidden(home).includes("other-orbits"), false);
  assert.equal(home.newSections?.includes("stats"), false);
  assert.equal(mobileHomeSectionTitle("in-your-orbit", catalogueOf("pt-BR")), "Órbitas");
});

test("new groups stay off customized Homes, including after unrelated edits, until added once", () => {
  const old = parseMobileHome(
    JSON.stringify({
      shown: ["favorites", "discover"],
      hidden: ["stats"],
      discover: { shown: ["artist-mixes"], hidden: ["magic-queue"] },
    }),
  );
  assert.deepEqual(old.sections, ["favorites", "artist-mixes"]);
  const saved = parseMobileHome(storedMobileHome(editMobileHome(old, { remove: "favorites" })));
  assert.ok(saved.newSections?.includes("upcoming-shows"));
  assert.ok(!saved.newSections?.includes("magic-queue"));
  const accepted = editMobileHome(saved, { add: "upcoming-shows" });
  assert.deepEqual(accepted.sections, ["artist-mixes", "upcoming-shows"]);
  assert.ok(
    !parseMobileHome(
      storedMobileHome(editMobileHome(accepted, { remove: "upcoming-shows" })),
    ).newSections?.includes("upcoming-shows"),
  );
});

test("the shorter preset opts into seven groups without overwriting the original", () => {
  const old = parseMobileHome(JSON.stringify({ shown: ["most-played-albums", "favorites"] }));
  assert.deepEqual(old.firstSources, ["most-played-albums"]);
  const preset = shortHomeArrangement(old);
  assert.deepEqual(preset.sections, [
    "recently-played",
    "dj",
    "magic-queue",
    "new-releases",
    "made-for-you",
    "in-your-orbit",
    "most-played",
  ]);
  assert.deepEqual(parseMobileHome(storedMobileHome(preset)), preset);
  assert.deepEqual(parseMobileHome(storedMobileHome(old)), old);
  assert.deepEqual(preset.discoverRows, ["magic-queue", "artist-mixes"]);
});

test("a fresh install shows one shelf per group and a removed group stays removed", () => {
  const fresh = parseMobileHome(null);
  assert.deepEqual(fresh.sections, [
    "new-releases",
    "upcoming-shows",
    "dj",
    "magic-queue",
    "artist-mixes",
    "in-your-orbit",
    "made-for-you",
    "recently-added",
    "recently-played",
    "most-played",
    "favorites",
    "stats",
  ]);
  const without = editMobileHome(fresh, { remove: "made-for-you" });
  assert.ok(!parseMobileHome(storedMobileHome(without)).sections.includes("made-for-you"));
});

test("empty phone still offers other peoples orbits in the single joined section", () => {
  assert.deepEqual(
    homeItems(parseMobileHome(JSON.stringify({ shown: ["other-orbits", "most-played"] })), {
      empty: true,
      nothingPlayed: true,
      unifiedOrbit: true,
    }),
    [{ section: "in-your-orbit" }],
  );
});
