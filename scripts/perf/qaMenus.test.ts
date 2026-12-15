import assert from "node:assert/strict";
import { test } from "node:test";
import { assertActivityWindow, menuAction } from "./qaMenus.ts";

const window = (
  id: number,
  pkg: string,
  type: string,
  visible = true,
) => `  Window #${id} Window{0b210 u0 test}:
    mOwnerUid=10120 package=${pkg} appop=NONE
    mAttrs={(0,0)(fillxfill) ty=${type} fmt=TRANSLUCENT}
    mHasSurface=${visible} isReadyForDisplay()=${visible}
`;
test("a menu needs exactly one Wave surface, the Activity's base window", () => {
  const wave = window(1, "dev.leoperez.wave", "BASE_APPLICATION");
  const popup = window(2, "dev.leoperez.wave", "APPLICATION");
  assert.doesNotThrow(() => assertActivityWindow(wave + window(3, "android", "INPUT_METHOD")));
  assert.throws(() => assertActivityWindow(wave + popup), /window/i);
  assert.throws(() => assertActivityWindow(popup), /window/i);
  assert.throws(() => assertActivityWindow(""), /window/i);
});
test("the menu target must be visible as a real row, independent of presentation style", () => {
  for (const attr of ["text", "content-desc"])
    assert.deepEqual(
      menuAction(`<node ${attr}="Add to Playlist" bounds="[0,0][80,60]" />`, "Add to Playlist"),
      { x: 40, y: 30 },
    );
  assert.throws(
    () => menuAction('<node text="Add to Playlist" bounds="[0,0][0,0]" />', "Add to Playlist"),
    /Missing/,
  );
});
