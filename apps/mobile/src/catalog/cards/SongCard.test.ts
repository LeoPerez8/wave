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
    "react-native": stubModule('export const Platform={OS:"android"},View="View";'),
    "@tabler/icons-react-native/IconPlayerPlay": stubModule('export default "IconPlay";'),
    "@/components/Text": stubModule('export const Text="Text";'),
    "@/theme/useThemeColor": stubModule('export const useThemeColor=()=>"black";'),
    "../Artwork": stubModule('export const Artwork="Artwork";'),
    "../CheckCell": stubModule('export const TileCheck="TileCheck";'),
    "@/localisation/localisation": stubModule(
      'export const useLocalisation=()=>({strings:{library:{songLabel:(a,b)=>a+", "+b}}});',
    ),
    "./CardParts": stubModule(
      'export const CAPTION_TOP=12,CardTile="CardTile",CardTitle="CardTitle",CardDetail="CardDetail";',
    ),
  },
);

test("square grid cards give the title two lines and the credit one while preserving the full spoken label", () => {
  const title = "A song title that needs a second line";
  const artist = "One long artist credit with several names";
  let view: ReturnType<typeof create> | undefined;
  act(() => {
    view = create(
      createElement(SongCard, {
        title,
        artist,
        size: 100,
        overlay: true,
        checked: true,
        onPress: () => {},
      }),
    );
  });
  try {
    const tile = view!.root.findByType("CardTile" as never);
    assert.equal(tile.props.label, title + ", " + artist);
    const cover = tile.findByType("View" as never);
    assert.equal(cover.props.style.width, 100);
    assert.equal(cover.props.style.height, 100);
    assert.deepEqual(
      cover.findAllByType("Text" as never).map((t) => [t.props.children, t.props.numberOfLines]),
      [
        [title, 2],
        [artist, 1],
      ],
    );
    assert.equal(tile.findByType("TileCheck" as never).props.checked, true);
  } finally {
    act(() => view?.unmount());
  }
});
