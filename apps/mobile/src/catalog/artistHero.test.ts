import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { flyingPortrait, heroPhoto, OVER_PHOTO } from "./artistHero.ts";

const PHOTO = { path: "/photos/artist.jpg", thumbPath: "/photos/artist_thumb.jpg" };

test("only a photo kept on the phone flies", () => {
  assert.ok(flyingPortrait({ photo: PHOTO } as never, 1080));
  assert.equal(flyingPortrait({} as never, 1080), undefined);
  assert.equal(flyingPortrait({ imageUrl: "https://example.com/a.jpg" } as never, 1080), undefined);
  assert.equal(flyingPortrait({ photo: PHOTO, placeholder: true } as never, 1080), undefined);
});

test("the hero cuts the square photo as much above as below", () => {
  const { height, top } = heroPhoto(400);
  assert.ok(height < 400);
  assert.equal(top + 400 - height, -top);
});

// Going back, the photo covers the name, Play, Shuffle and Follow while the page fades, then shrinks
// off them. Android hides what carries this mark as it starts to.
test("what lies over the photo is marked for Android to hide once the photo covers it", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const hero = read("../library/ArtistTabs.tsx");
  const [, over] = hero.split("</FlightEnd>\n      <View\n        nativeID={OVER_PHOTO}");
  assert.ok(over, "right after the photo, the hero's words and buttons");
  assert.match(over, /^\s+collapsable=\{false\}/, "Android has a view of its own for it");
  assert.match(over.split("\n}\n")[0]!, /part="name"[\s\S]*<PlayShuffle/);
  assert.match(read("./ArtistPage.tsx"), /<ScreenHeader[^/]*rowID=\{OVER_PHOTO\}/);
  assert.match(read("../components/ScreenHeader.tsx"), /nativeID=\{rowID\}/);
  const patch = read("../../../../patches/react-native-screens@4.28.0.patch");
  assert.ok(patch.includes(`OVER_IT = "${OVER_PHOTO}"`));
});
