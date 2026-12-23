/** A cover already drawn stays drawn while its address changes (#2611). */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/** An `ExpoImageViewWrapper` on Android, as far as what it draws. */
interface NativeImage {
  uri: string;
  key: string;
  drawn: string | undefined;
  onError: (() => void) | undefined;
  onLoad: (() => void) | undefined;
}
const phone = {
  images: new Set<NativeImage>(),
  /** Every address a view was asked to load, in order. */
  loads: [] as string[],
  /** The covers kept on the device: the uri of each, by the stored address. */
  kept: new Map<string, string>(),
  ytMusic: true,
  /** The album cover known for a video thumbnail, by its address. */
  albumCovers: new Map<string, string>(),
  /** The settled turn cover recovery waits for. */
  turn: Promise.withResolvers<void>(),
};
Object.assign(globalThis, { __phone: phone });

const react = JSON.stringify(import.meta.resolve("react"));
const [{ Mosaic }, { Artwork }] = await loadWithStubs<
  [typeof import("./Mosaic.tsx"), typeof import("./Artwork.tsx")]
>([import.meta.resolve("./Mosaic.tsx"), import.meta.resolve("./Artwork.tsx")], {
  ...nativeStubs("android"),
  // expo-image 58's `rerenderIfNeeded`: a new source loads while the drawn one stays, unless
  // `recyclingKey` changed with it (`clearViewBeforeChangingSource`). A new view starts blank.
  "expo-image": stubModule(`
    import { useLayoutEffect, useRef } from ${react};
    const phone = globalThis.__phone;
    export const Image = ({ source: { uri }, recyclingKey: key, onError, onLoad }) => {
      const view = useRef(null);
      useLayoutEffect(() => {
        const image = (view.current ??= {});
        phone.images.add(image);
        return () => { phone.images.delete(image); view.current = null; };
      }, []);
      useLayoutEffect(() => {
        const image = view.current;
        if (image.uri !== uri) {
          if (image.key !== key) image.drawn = undefined;
          phone.loads.push(uri);
        }
        Object.assign(image, { uri, key, onError, onLoad });
      });
      return null;
    };
  `),
  "expo-sqlite/kv-store": stubModule(`
    const { kept } = globalThis.__phone;
    export const Storage = {
      getItem: async key => {
        const url = key.slice("covers.saved.u:".length);
        const path = kept.get(url);
        return path === undefined ? null : JSON.stringify({ path, url, pixels: 1200 });
      },
    };
  `),
  "@/lib/backgroundWork": stubModule(`
    import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
    export const settledTurnEffect = Effect.promise(() => globalThis.__phone.turn.promise);
  `),
  "@/lib/stepped": stubModule(`export const namedWork = () => effect => effect;`),
  "@/library/libraryChanges": stubModule(`export const onLibraryChange = () => () => {};`),
  "@/library/LibraryStore": stubModule(`export const LibraryStore = { use: () => {} };`),
  "@/library/runtime": stubModule(
    `export const appRuntime = { runPromise: async () => ({ eligible: false, artworkUrl: null, videoId: null }) };`,
  ),
  "@/native/waveNative": stubModule(
    `export const online = () => true, subscribeConnectivity = () => () => {};`,
  ),
  "@/native/waveYtMusic": stubModule(`export const WaveYtMusic = {};`),
  "@/settings/ytMusic": stubModule(
    `export const ytMusicEnabled = () => globalThis.__phone.ytMusic, useYtMusicEnabled = ytMusicEnabled;`,
  ),
  "@/ytmusic/askYtMusic": stubModule(`export const searchRecordingInTurn = async () => null;`),
  "./videoAlbumCovers": stubModule(
    `export const useVideoAlbumCover = url => globalThis.__phone.albumCovers.get(url);`,
  ),
  "@/share/imageCapture": stubModule(
    `export const useInCapture = () => false, useCapturedImage = () => undefined;`,
  ),
  "@/theme/useThemeColor": stubModule(
    `export const useThemeColor = names => (Array.isArray(names) ? names.map(() => "#000") : "#000");`,
  ),
});

const url = (name: string, side = 120) =>
  `https://lh3.googleusercontent.com/${name}=w${side}-h${side}`;
const file = (name: string) => `file:///data/covers/${name}.jpg`;

/** What each view shows, in drawing order: undefined is blank. */
const drawn = () => Array.from(phone.images, (image) => image.drawn);
/** The images asked for so far arrive. */
const arrive = () => {
  for (const image of phone.images) {
    if (image.drawn === image.uri) continue;
    image.drawn = image.uri;
    image.onLoad?.();
  }
};
const fail = (uri: string) =>
  act(() => {
    for (const image of phone.images) if (image.uri === uri) image.onError?.();
  });
/** The screen settles: what the device keeps is read. */
const settle = () =>
  act(async () => {
    phone.turn.resolve();
    phone.turn = Promise.withResolvers();
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
  });

let screen: ReactTestRenderer;
const show = (element: ReturnType<typeof createElement>) =>
  act(() => {
    if (screen) screen.update(element);
    else screen = create(element);
  });
beforeEach(() => {
  phone.images.clear();
  phone.loads.length = 0;
  phone.kept.clear();
  phone.albumCovers.clear();
  phone.ytMusic = true;
});
afterEach(async () => {
  await act(() => screen.unmount());
  screen = undefined as never;
});

const NAMES = ["a", "b", "c", "d"];
const provided = (name: string) =>
  `content://dev.leoperez.wave.artwork/${name.charCodeAt(0).toString(16).repeat(20)}`;
const mosaicOf = (paths: readonly string[], size = 40) => createElement(Mosaic, { paths, size });
const views = () => Array.from(phone.images);
const isMosaic = ({ uri }: NativeImage) => uri.includes("/mosaic/");

test("a playlist's cover is one image, from its first frame", async () => {
  await show(mosaicOf(NAMES.map(provided)));
  assert.equal(phone.images.size, 1);
  assert.ok(isMosaic(views()[0]!));
  arrive();
  await settle();
  assert.equal(phone.loads.length, 1);
});

test("a mosaic stays drawn while its covers move to the files kept on the device", async () => {
  for (const name of NAMES) phone.kept.set(url(name), provided(name));
  await show(mosaicOf(NAMES.map((name) => url(name))));
  arrive();
  const [before] = drawn();
  assert.ok(before);
  await settle();
  assert.equal(phone.images.size, 1);
  assert.notEqual(views()[0]!.uri, before, "it asked for the mosaic of the files");
  assert.deepEqual(drawn(), [before], "and shows the one it has until that arrives");
  assert.ok(phone.loads.length <= 5, "no more loads than a mosaic and its files");
});

test("a mosaic that can't be drawn shows its four covers, which leave only once it is", async () => {
  await show(mosaicOf(NAMES.map((name) => url(name))));
  const [mosaic] = views();
  await fail(mosaic!.uri);
  const tiles = () => views().filter((image) => !isMosaic(image));
  assert.deepEqual(
    tiles().map(({ uri }) => uri),
    NAMES.map((name) => url(name)),
  );
  for (const tile of tiles()) tile.drawn = tile.uri;
  // The device's files are found, and make a mosaic that can be drawn.
  for (const name of NAMES) phone.kept.set(url(name), provided(name));
  await settle();
  assert.equal(tiles().length, 4, "the covers stay while it loads");
  assert.ok(tiles().every((tile) => tile.drawn !== undefined));
  await act(() => arrive());
  assert.equal(phone.images.size, 1);
  assert.equal(drawn()[0], views()[0]!.uri);
});

test("a mosaic missing a cover shows the ones it has, then one image when it turns up", async () => {
  phone.ytMusic = false;
  phone.kept.set(url("d"), provided("d"));
  await show(mosaicOf([...NAMES.slice(0, 3).map(provided), url("d")]));
  assert.deepEqual(
    views().map(({ uri }) => uri),
    NAMES.slice(0, 3).map((name) => provided(name).replace("artwork/", "artwork/thumbnail/")),
    "no address is asked for with YT Music off",
  );
  await act(() => arrive());
  await settle();
  assert.equal(views().filter(isMosaic).length, 1);
  assert.equal(phone.images.size, 5, "the covers stay under it");
  await act(() => arrive());
  assert.equal(phone.images.size, 1);
});

test("an edit that swaps one cover keeps the mosaic drawn, another playlist's starts blank", async () => {
  await show(mosaicOf(NAMES.map(provided)));
  arrive();
  const before = drawn();
  await show(mosaicOf(["e", "a", "b", "c"].map(provided)));
  assert.equal(phone.loads.length, 2);
  assert.deepEqual(drawn(), before);
  arrive();
  await show(mosaicOf(["f", "g", "h", "i"].map(provided)));
  assert.deepEqual(drawn(), [undefined]);
});

test("a mosaic larger than any the device draws shows its four covers", async () => {
  await show(mosaicOf(NAMES.map(provided), 600));
  assert.equal(phone.images.size, 4);
  assert.ok(!views().some(isMosaic));
});

test("a sharpened cover stays sharp while it moves to the file kept on the device", async () => {
  phone.kept.set(url("a"), file("a"));
  await show(createElement(Mosaic, { paths: [url("a")], size: 200 }));
  arrive();
  assert.deepEqual(drawn(), [url("a"), url("a", 600)]);
  await settle();
  assert.equal(drawn().at(-1), url("a", 600), "the sharp cover waits for the file");
  arrive();
  assert.equal(drawn().at(-1), file("a"));
  assert.deepEqual(phone.loads, [url("a"), url("a", 600), file("a")]);
});

test("a kept file that can't load gives way to the sharper address, then the stored cover", async () => {
  phone.kept.set(url("a"), file("a"));
  await show(createElement(Mosaic, { paths: [url("a")], size: 200 }));
  arrive();
  await settle();
  await fail(file("a"));
  arrive();
  assert.deepEqual(drawn(), [url("a"), url("a", 600)]);
  await fail(url("a", 600));
  assert.deepEqual(drawn(), [url("a")]);
});

test("a video's cover stays drawn while its album's replaces it", async () => {
  const thumbnail = "https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg";
  const mosaic = () => createElement(Mosaic, { paths: [thumbnail], size: 200 });
  await show(mosaic());
  arrive();
  assert.equal(phone.images.size, 2, "sharpened");
  phone.albumCovers.set(thumbnail, url("album", 1200));
  await show(mosaic());
  assert.ok(phone.loads.includes(url("album", 1200)));
  assert.equal(drawn()[0], thumbnail, "drawn until the album cover arrives");
  arrive();
  assert.deepEqual(drawn(), [url("album", 1200)]);
  // And back, where the sharper addresses appear.
  phone.albumCovers.clear();
  await show(mosaic());
  assert.equal(drawn()[0], url("album", 1200));
});

test("a sharpened cover is ready when the address it shows has loaded, whichever image loads it", async () => {
  phone.kept.set(url("a"), file("a"));
  const ready: (string | undefined)[] = [];
  const onReady = (uri: string | undefined) => ready.push(uri);
  await show(
    createElement(Artwork, {
      uri: url("a"),
      identity: { title: "One", artist: "x" },
      size: 200,
      sharp: true,
      onReady,
    }),
  );
  // The device's file is found before the stored cover has arrived.
  await settle();
  const [stored, kept] = Array.from(phone.images);
  assert.deepEqual([stored?.uri, kept?.uri], [url("a"), file("a")]);
  stored?.onLoad?.();
  assert.equal(ready.at(-1), undefined, "the stored cover isn't the one it shows");
  kept?.onLoad?.();
  assert.equal(ready.at(-1), file("a"));
});

test("a sharper cover that fails leaves the stored one, and its file still replaces it", async () => {
  phone.kept.set(url("a"), file("a"));
  await show(createElement(Mosaic, { paths: [url("a")], size: 200 }));
  arrive();
  await fail(url("a", 600));
  assert.deepEqual(drawn(), [url("a")]);
  await settle();
  arrive();
  assert.equal(drawn().at(-1), file("a"));
});

test("a recycled row never shows the previous row's cover", async () => {
  for (const size of [40, 200]) {
    await show(createElement(Mosaic, { paths: [url("a")], size }));
    arrive();
    await settle();
    arrive();
    await show(createElement(Mosaic, { paths: [url("b")], size }));
    assert.ok(phone.images.size > 0);
    assert.ok(
      drawn().every((cover) => cover === undefined),
      `blank at ${size}`,
    );
  }
});

test("a recycled song row starts blank when both songs carry one address", async () => {
  const song = (title: string) =>
    createElement(Artwork, { uri: url("shared"), identity: { title, artist: "x" }, size: 40 });
  phone.kept.set(url("shared"), file("shared"));
  await show(song("One"));
  await settle();
  arrive();
  await show(song("Two"));
  assert.deepEqual(drawn(), [undefined]);
});

test("a Library cover stays drawn while another size of it loads", async () => {
  const uri = `content://dev.leoperez.wave.artwork/${"0".repeat(40)}`;
  await show(createElement(Artwork, { uri, size: 40 }));
  arrive();
  const small = drawn();
  await show(createElement(Artwork, { uri, size: 200 }));
  assert.equal(phone.loads.length, 2);
  assert.deepEqual(drawn(), small);
});

test("with YT Music off a kept file shows and its online address is never asked for", async () => {
  phone.ytMusic = false;
  phone.kept.set(url("a"), file("a"));
  await show(createElement(Mosaic, { paths: [url("a")], size: 200 }));
  await settle();
  assert.deepEqual(phone.loads, [file("a")]);
  await fail(file("a"));
  assert.deepEqual(phone.loads, [file("a")], "not even once the file can't load");
});
