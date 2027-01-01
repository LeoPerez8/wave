import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { loadWithStubs, nativeStubs, stubModule } from "../../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ SongCard }] = await loadWithStubs<[typeof import("./SongCard.tsx")]>(
  [import.meta.resolve("./SongCard.tsx")],
  {
    ...nativeStubs(),
    "react-native": stubModule(
      'export const Platform={OS:"android"},View="View",useWindowDimensions=()=>({fontScale:1});',
    ),
    "@tabler/icons-react-native/IconPlayerPlay": stubModule('export default "IconPlay";'),
    "@/components/Text": stubModule('export const Text="Text";'),
    "@/theme/useThemeColor": stubModule('export const useThemeColor=()=>"black";'),
    "../Artwork": stubModule('export const Artwork="Artwork";'),
    "../CheckCell": stubModule(
      'export const TileCheck="TileCheck",CheckSpace="CheckSpace",useCheck=checked=>checked===undefined?undefined:{checked},useRowCheck=()=>({});',
    ),
    "@/localisation/localisation": stubModule(
      'export const useLocalisation=()=>({strings:{library:{songLabel:(a,b)=>a+", "+b}}});',
    ),
    "@/motion/Press": stubModule('export const Press="Press";'),
  },
);

for (const overlay of [true, "compact"] as const) {
  test(`grid overlay ${overlay} truncates captions but preserves the full spoken label`, () => {
    const title = "A song title that needs a second line";
    const artist = "One long artist credit with several names";
    let view: ReturnType<typeof create> | undefined;
    act(() => {
      view = create(
        createElement(SongCard, {
          title,
          artist,
          size: 100,
          overlay,
          checked: true,
          onPress: () => {},
        }),
      );
    });
    try {
      const tile = view!.root.findByType("Press" as never);
      assert.equal(tile.props.accessibilityLabel, title + ", " + artist);
      const cover = tile.findByType("View" as never);
      assert.equal(cover.props.style.width, 100);
      assert.equal(cover.props.style.height, 100);
      assert.deepEqual(
        cover
          .findAllByType("Text" as never)
          .map((t) => [t.props.children, t.props.numberOfLines, t.props.ellipsizeMode]),
        [
          [title, overlay === "compact" ? 1 : 2, "tail"],
          [artist, 1, "tail"],
        ],
      );
      assert.equal(tile.findByType("TileCheck" as never).props.check.checked, true);
    } finally {
      act(() => view?.unmount());
    }
  });
}

test("a short drag inside an Orbit tile does not replace playback even when only the lift moves", () => {
  let plays = 0;
  let menus = 0;
  let view: ReturnType<typeof create> | undefined;
  act(() => {
    view = create(
      createElement(SongCard, {
        title: "Song",
        artist: "Artist",
        overlay: true,
        cancelOnDrag: true,
        onPress: () => plays++,
        onLongPress: () => menus++,
      }),
    );
  });
  try {
    const tile = view!.root.findByType("Press" as never).props;
    const at = (pageX: number) => ({ nativeEvent: { pageX, pageY: 400 } });
    tile.onTouchStart?.(at(310));
    tile.onPress(at(293));
    assert.equal(plays, 0);
    // A drag that turns back before the lift is still a drag.
    tile.onTouchStart?.(at(310));
    tile.onTouchMove?.(at(293));
    tile.onPress(at(310));
    assert.equal(plays, 0);
    tile.onTouchStart?.(at(310));
    tile.onPress(at(307));
    assert.equal(plays, 1);
    tile.onTouchEnd();
    tile.onTouchStart(at(310));
    tile.onLongPress(at(310));
    tile.onTouchEnd();
    assert.equal(menus, 1);
    // Accessibility can activate the card without a touch.
    tile.onPress();
    assert.equal(plays, 2);
  } finally {
    act(() => view?.unmount());
  }
});

test("recent shortcuts and ordinary shelves both show the song title with its artist beneath", () => {
  for (const shortcut of [true, false]) {
    let view: ReturnType<typeof create> | undefined;
    act(() => {
      view = create(
        createElement(SongCard, {
          title: "Song",
          artist: "Artist",
          shortcut,
          size: shortcut ? 36 : 104,
          onPress: () => {},
        }),
      );
    });
    try {
      const tile = view!.root.findByType("Press" as never);
      assert.equal(tile.props.accessibilityLabel, "Song, Artist");
      if (shortcut) {
        const row = tile.findByType("View" as never);
        assert.equal(row.props.style.minHeight, 54);
        assert.equal(row.findByType("Artwork" as never).props.size, 36);
      }
      assert.deepEqual(
        tile.findAllByType("Text" as never).map((text) => text.props.children),
        ["Song", "Artist"],
      );
      assert.equal(tile.findAllByType("IconPlay" as never).length, 1);
    } finally {
      act(() => view?.unmount());
    }
  }
});
