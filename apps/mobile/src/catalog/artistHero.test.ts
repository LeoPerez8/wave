import assert from "node:assert/strict";
import { test } from "node:test";

import { flyingPortrait, heroPhoto } from "./artistHero.ts";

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
