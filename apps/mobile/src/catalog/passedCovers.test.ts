import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { iconStubs, loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
const [{ Artwork }, { ArtistImage }] = await loadWithStubs<
  [typeof import("./Artwork.tsx"), typeof import("./ArtistImage.tsx")]
>([import.meta.resolve("./Artwork.tsx"), import.meta.resolve("./ArtistImage.tsx")], {
  ...nativeStubs("android"),
  ...iconStubs({ IconMusic: "note", IconUser: "person" }),
  "expo-image": stubModule(`
    import { createElement } from ${react};
    export const Image = props => createElement("image", props);
  `),
  "./songArtwork": stubModule(`export const useShownCover = uri => ({ uri, stored: uri });`),
  "@/library/artistPhotos": stubModule(`export const useArtistPhoto = () => undefined;`),
  "@/motion/Crossfade": stubModule(`export const Crossfade = ({ children }) => children;`),
  "@/components/Text": stubModule(
    `import { createElement } from ${react}; export const Text = props => createElement("initial", props);`,
  ),
  "@/share/imageCapture": stubModule(
    `export const useInCapture = () => false, useCapturedImage = () => undefined;`,
  ),
  "@/theme/useThemeColor": stubModule(
    `export const useThemeColor = names => (Array.isArray(names) ? names.map(() => "#000") : "#000");`,
  ),
});

const file = (name: string) => `file:///artwork/${name}.jpg`;
const cover = (name: string, waiting: boolean) =>
  createElement(Artwork, {
    identity: { title: name, artist: "Someone" },
    uri: file(name),
    size: 48,
    waiting,
  });
const artist = (name: string, waiting: boolean) =>
  createElement(ArtistImage, {
    artist: { name, thumbPath: file(name), artworkPath: null },
    size: 48,
    waiting,
  });

for (const [kind, of, ground] of [
  ["a song's cover", cover, "note"],
  ["an artist's photo", artist, "initial"],
] as const)
  test(`${kind} passed by waits on its placeholder and fades in over it; one in memory is there`, () => {
    let tree!: ReactTestRenderer;
    const show = (name: string, waiting: boolean) =>
      act(() => {
        const element = of(`${kind} ${name}`, waiting);
        if (tree === undefined) tree = create(element);
        else tree.update(element);
      });
    const images = () => tree.root.findAllByType("image" as never);
    const grounds = () => tree.root.findAllByType(ground as never).length;
    const load = () => act(() => images()[0]!.props["onLoad"]({ source: {}, cacheType: "disk" }));

    show("a", true);
    assert.deepEqual([images().length, grounds()], [0, 1]);
    show("b", true);
    show("b", false);
    assert.deepEqual([images().length, grounds()], [1, 1], "the placeholder stays under it");
    assert.ok(images()[0]!.props["transition"].duration > 1, "and it fades in");
    load();
    show("c", true);
    assert.deepEqual([images().length, grounds()], [0, 1]);
    show("b", true);
    assert.deepEqual([images().length, grounds()], [1, 0], "drawn a moment ago: there at once");
    assert.equal(images()[0]!.props["transition"], undefined);
    act(() => tree.unmount());
  });
