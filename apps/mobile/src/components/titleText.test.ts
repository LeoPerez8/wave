import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createElement, type ReactElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// What large text does to titles, placeholders and messages (#2750), on a phone that enlarges big
// text by less than the font scale, as Android 14 and later do.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const phone = globalThis as {
  waveFontScale?: number;
  waveDrawnTextSizes?: readonly number[];
  __language?: string;
  __portrait?: string;
  __capture?: boolean;
};

const [{ Text }, { ArtistImage }, { RecommendationsFailed }] = await loadWithStubs<
  [
    typeof import("./Text.tsx"),
    typeof import("../catalog/ArtistImage.tsx"),
    typeof import("./RecommendationsFailed.tsx"),
  ]
>(
  [
    import.meta.resolve("./Text.tsx"),
    import.meta.resolve("../catalog/ArtistImage.tsx"),
    import.meta.resolve("./RecommendationsFailed.tsx"),
  ],
  {
    ...nativeStubs(),
    "@/localisation/localisation": stubModule(`
      import { catalogueOf } from ${JSON.stringify(import.meta.resolve("@wave/core"))};
      const language = () => globalThis.__language ?? "en";
      export const useLocalisation = () => ({ language: language(), strings: catalogueOf(language()) });
    `),
    "@/library/artistPhotos": stubModule(
      "export const useArtistPhoto = () => ({path:globalThis.__portrait});",
    ),
    "@/share/imageCapture": stubModule(`
      export const useInCapture = () => !!globalThis.__capture;
      export const useCapturedImage = uri => useInCapture() && uri ? () => {} : undefined;
    `),
    "@/theme/useThemeColor": stubModule(`
      export const useThemeColor = (name) => (Array.isArray(name) ? name : String(name));
    `),
    "@tabler/icons-react-native/IconUser": stubModule(`export default "user-icon";`),
    "expo-image": stubModule(`export const Image = "image";`),
    "@/motion/Crossfade": stubModule('export const Crossfade = "fade";'),
    "@/motion/Press": stubModule(`export const Press = "press";`),
  },
);

/** Android 15's own sizes at font scale 2.0, 0 to 34 sp. */
const AT_2 = [
  0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 25, 26, 27, 28, 29, 30, 32, 34, 34.5, 35, 35.5, 36,
  36.33, 36.67, 37, 37.33, 37.67, 38, 38.89, 39.77, 40.66, 41.54,
];
const large = () => Object.assign(phone, { waveFontScale: 2, waveDrawnTextSizes: AT_2 });
afterEach(() => {
  delete phone.waveFontScale;
  delete phone.waveDrawnTextSizes;
  delete phone.__language;
});

/** The text drawn in [element], with its flattened style. */
const texts = (element: ReactElement) => {
  let tree: ReactTestRenderer | undefined;
  act(() => {
    tree = create(element);
  });
  const found = tree!.root
    .findAll((node) => (node.type as unknown) === "text")
    .map((node) => ({
      words: node.props.children as unknown,
      style: Object.assign({}, ...[node.props.style].flat(9).filter(Boolean)) as Record<
        string,
        number
      >,
    }));
  act(() => tree!.unmount());
  return found;
};

test("a title's line has room for the foot of its letters at 2.0, and is its role's own at 1", () => {
  const line = (animated: boolean) =>
    texts(createElement(Text, { variant: "title3", animated }, "Gypsy"))[0]!.style.lineHeight!;
  for (const animated of [false, true]) {
    assert.equal(line(animated), 26);
    large();
    // Title 3 draws at 34 dp; Inter needs 1.21 of that, 41.1 dp, which 34 sp gives and 26 doesn't.
    assert.ok(line(animated) > 33.6, `${line(animated)}`);
    delete phone.waveFontScale;
    delete phone.waveDrawnTextSizes;
  }
});

test("a row's text sets no line of its own", () => {
  large();
  assert.equal(
    texts(createElement(Text, { variant: "body" }, "Gypsy"))[0]!.style.lineHeight,
    undefined,
  );
});

test("an artist without a picture shows the first letter of the name on screen", () => {
  const letter = (name: string, square = false) =>
    texts(
      createElement(ArtistImage, {
        artist: { name, thumbPath: null, artworkPath: null },
        size: 300,
        square,
      }),
    )[0]!.words;
  assert.equal(letter("Unknown Artist"), "U");
  phone.__language = "pt-BR";
  for (const square of [false, true]) {
    assert.equal(letter("Unknown Artist", square), "A");
    assert.equal(letter("Unknown Mortal Orchestra", square), "U");
  }
});

test("a failed read's message keeps room for its longest word, or Try Again goes under it", () => {
  large();
  phone.__language = "pt-BR";
  const [message] = texts(
    createElement(RecommendationsFailed, {
      onRetry: () => {},
      message: "Não foi possível carregar",
    }),
  );
  // "carregar" is 4.02 em wide in Inter, drawn at 27 dp.
  assert.ok(message!.style.flexBasis! >= 4.02 * 27, `${message!.style.flexBasis}`);
  assert.equal(message!.style.flexGrow, 1);
  // Yoga, unlike a browser, drops the basis of a row's only child that grows and shrinks.
  assert.equal(message!.style.flexShrink, undefined);
  // A title without spaces, as in Japanese, can be longer than the row.
  assert.equal(message!.style.maxWidth, "100%");
});

test("a shared portrait waits for a loaded bitmap, including when a file replaces an online image", () => {
  phone.__capture = true;
  const readiness: (string | undefined)[] = [];
  const onReady = (uri: string | undefined) => {
    readiness.push(uri);
  };
  const picture = (awaitingPhoto: boolean, imageUrl?: string) =>
    createElement(ArtistImage, {
      artist: { name: "Ana", thumbPath: null, artworkPath: null, imageUrl },
      size: 300,
      shareScale: true,
      awaitingPhoto,
      onReady,
    });
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(picture(true));
  });
  try {
    assert.deepEqual(readiness, [undefined]);
    act(() => tree.update(picture(false, "https://portrait")));
    const bitmap = () => tree.root.find((node) => typeof node.props.onLoadEnd === "function");
    act(() => bitmap().props.onLoadEnd());
    assert.equal(readiness.at(-1), undefined, "a failed image is still eligible for retry");
    phone.__portrait = "/photo.jpg";
    act(() => tree.update(picture(false, "https://portrait")));
    assert.equal(readiness.at(-1), undefined);
    act(() => bitmap().props.onLoad());
    assert.equal(readiness.at(-1), "file:///photo.jpg");
    delete phone.__portrait;
    act(() => tree.update(picture(false)));
    assert.equal(readiness.at(-1), "Ana", "a confirmed miss can print the initial");
  } finally {
    delete phone.__capture;
    delete phone.__portrait;
    act(() => tree.unmount());
  }
});

test("only the artist hero changes picture when the downloaded photo replaces an initial", () => {
  const artist = { name: "Ana", thumbPath: null, artworkPath: null };
  const picture = (large: boolean) =>
    createElement(ArtistImage, { artist, size: 300, large, square: large });
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(picture(true));
  });
  try {
    const portrait = tree.root.findByType("fade" as never);
    const initial = portrait.props.swapKey;
    phone.__portrait = "/photo.jpg";
    act(() => tree.update(picture(true)));
    assert.notEqual(portrait.props.swapKey, initial);
    assert.equal(tree.root.findByType("image" as never).props.source.uri, "file:///photo.jpg");
    act(() => tree.update(picture(false)));
    assert.equal(tree.root.findAllByType("fade" as never).length, 0);
  } finally {
    delete phone.__portrait;
    act(() => tree.unmount());
  }
});
