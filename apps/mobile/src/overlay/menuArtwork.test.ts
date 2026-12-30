import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const state = globalThis as unknown as {
  __viewer?: { uri: string; title: string; pageSide: number };
};
const [{ MenuArtwork, MenuArtistPortrait }] = await loadWithStubs<
  [typeof import("./MenuArtwork.tsx")]
>([import.meta.resolve("./MenuArtwork.tsx")], {
  ...nativeStubs("android"),
  "./HeldPart": stubModule("export const HeldPart = ({ children }) => children;"),
  "@/catalog/ArtistImage": stubModule('export const ArtistImage = "portrait"'),
  "@/library/artistPhotos": stubModule(
    'export const useArtistPhoto = name => name === "Saved" ? {path:"/saved.jpg"} : null',
  ),
  "@/catalog/Artwork": stubModule('export const Artwork = "artwork"'),
  "@/catalog/CoverViewer": stubModule(
    "export const openCoverViewer = request => {globalThis.__viewer = request}",
  ),
  "@/theme/useThemeColor": stubModule('export const useThemeColor = () => "#107975"'),
  "@/pageGradient/coverPalette": stubModule(
    'export const useCoverPalette = path => path === "/cover.jpg" ? {vibrant:"#ff6610"} : null',
  ),
});

test("the compact heading opens the original cover and falls back to the theme for a placeholder", () => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      createElement(MenuArtwork, { title: "Song", uri: "file:///cover.jpg", path: "/cover.jpg" }),
    );
  });
  const tint = () =>
    tree.root.find((node) => node.props.style?.experimental_backgroundImage !== undefined).props
      .style.experimental_backgroundImage;
  assert.match(tint(), /#ff6610/);
  const button = () =>
    tree.root
      .findAllByType("pressable" as never)
      .filter(
        (node) =>
          node.props.accessibilityRole === "button" &&
          node.props.accessibilityLabel === "View cover of Song",
      );
  assert.equal(button().length, 1);
  assert.equal(tree.root.findByType("artwork" as never).props.size, 44);
  act(() => button()[0]!.props.onPress({ currentTarget: 1 }));
  assert.deepEqual(state.__viewer, {
    uri: "file:///cover.jpg",
    title: "Song",
    pageSide: 44,
    from: null,
    tapToClose: true,
  });
  act(() => tree.update(createElement(MenuArtwork, { title: "Song", uri: undefined })));
  assert.match(tint(), /#107975/);
  assert.equal(button().length, 0);
  act(() => tree.unmount());
});

test("artist menus preview the displayed portrait and keep initials inert", () => {
  let tree!: ReactTestRenderer;
  const render = (name: string, imageUrl?: string) =>
    createElement(MenuArtistPortrait, {
      artist: { name, imageUrl, thumbPath: null, artworkPath: null },
    });
  act(() => {
    tree = create(render("Saved", "https://example.org/image.jpg"));
  });
  const buttons = () => tree.root.findAllByProps({ accessibilityRole: "button" });
  assert.equal(tree.root.findByType("portrait" as never).props.size, 44);
  act(() => buttons()[0]!.props.onPress({ currentTarget: 1 }));
  assert.equal(state.__viewer?.uri, "file:///saved.jpg");
  act(() => tree.update(render("Online", "https://example.org/image.jpg")));
  act(() => buttons()[0]!.props.onPress({ currentTarget: 1 }));
  assert.equal(state.__viewer?.uri, "https://example.org/image.jpg");
  act(() => tree.update(render("Initials")));
  assert.equal(buttons().length, 0);
  assert.match(
    tree.root.findByType("view" as never).props.style.experimental_backgroundImage,
    /#107975/,
  );
  act(() => tree.unmount());
});
