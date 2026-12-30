import assert from "node:assert/strict";
import { test } from "node:test";

import { flyingPortrait, heroPlaces, pageShown } from "./artistHero.ts";

const PHOTO = { path: "/photos/artist.jpg", thumbPath: "/photos/artist_thumb.jpg" };

test("only a photo kept on the phone flies", () => {
  assert.ok(flyingPortrait({ photo: PHOTO } as never, 1080));
  assert.equal(flyingPortrait({} as never, 1080), undefined);
  assert.equal(flyingPortrait({ imageUrl: "https://example.com/a.jpg" } as never, 1080), undefined);
  assert.equal(flyingPortrait({ photo: PHOTO, placeholder: true } as never, 1080), undefined);
});

test("the scrim sits on the hero's foot, across the screen", () => {
  const { height, photoTop, scrim } = heroPlaces(400);
  assert.equal(scrim.bottom, height);
  assert.equal(scrim.right, 400);
  // The square photo is centred on the shorter hero.
  assert.equal(photoTop + 400 - height, -photoTop);
});

test("the page waits for the photo to be most of the way there", () => {
  assert.equal(pageShown(0), 0);
  assert.equal(pageShown(0.5), 0);
  assert.ok(pageShown(0.7) > 0 && pageShown(0.7) < 1);
  assert.equal(pageShown(0.9), 1);
  assert.equal(pageShown(1), 1);
});
