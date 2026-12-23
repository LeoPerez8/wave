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
    import { createElement, useLayoutEffect, useState } from ${react};
    const phone = globalThis.__phone;
    export const Image = ({ source: { uri }, recyclingKey: key, onError, onLoad, style }) => {
      const [image] = useState(() => ({}));
      useLayoutEffect(() => {
        phone.images.add(image);
        return () => { phone.images.delete(image); };
      }, []);
      useLayoutEffect(() => {
        if (image.uri !== uri) {
          if (image.key !== key) image.drawn = undefined;
          phone.loads.push(uri);
          // Glide's memory cache: what another view shows is drawn without loading it.
          for (const other of phone.images)
            if (other !== image && other.drawn === uri) image.drawn = uri;
        }
        Object.assign(image, { uri, key, onError, onLoad });
      });
      return createElement("image", { image, style });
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
const hash = (name: string) => name.charCodeAt(0).toString(16).repeat(20);
/** A cover's original on the phone, as a playlist's `artworkPaths` hold it. */
const path = (name: string) => `/data/user/0/dev.leoperez.wave/files/artwork/${hash(name)}.jpg`;
/** The same file as cover recovery answers it. */
const file = (name: string) => `file://${path(name)}`;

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
  await act(() => screen?.unmount());
  screen = undefined as never;
});

const NAMES = ["a", "b", "c", "d"];
const mosaicOf = (paths: readonly string[], size = 40) => createElement(Mosaic, { paths, size });
const views = () => Array.from(phone.images);
const mosaicFor = (names: readonly string[], side = 192) =>
  `content://dev.leoperez.wave.artwork/mosaic/${side}/${names.map(hash).join("/")}`;
const isMosaic = ({ uri }: NativeImage) => uri.includes("/mosaic/");

interface Host {
  readonly props: { readonly image?: NativeImage; readonly style?: unknown; className?: string };
  readonly children: readonly Host[] | null;
}
interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}
const flat = (style: unknown): Partial<Box> & { overflow?: string; backgroundColor?: string } =>
  Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : (style ?? {});

/** The cover on top at each quarter of the mosaic shown, by name; undefined is the plain fill. */
const quarters = (size = 40): (string | undefined)[] => {
  const seen: (string | undefined)[] = [undefined, undefined, undefined, undefined];
  const centres = seen.map((_, at) => [
    ((at % 2) + 0.5) * (size / 2),
    ((at >> 1) + 0.5) * (size / 2),
  ]);
  const inside = ({ left, top, width, height }: Box, [x, y]: readonly number[]) =>
    x! > left && x! < left + width && y! > top && y! < top + height;
  const draw = (host: Host, parent: Box, clips: readonly Box[], at: number) => {
    const { className = "", image } = host.props;
    const style = flat(host.props.style);
    const { width = parent.width, height = parent.height } = style;
    // The four tiles wrap in a row of two; anything else sits where its style says.
    const box = {
      left: parent.left + (style.left ?? (at % 2) * width),
      top: parent.top + (style.top ?? (at >> 1) * height),
      width,
      height,
    };
    for (const [quarter, centre] of centres.entries()) {
      if (![box, ...clips].every((each) => inside(each, centre))) continue;
      if (image?.drawn !== undefined) {
        const hashes = image.drawn.match(/[0-9a-f]{40}/g);
        const part = isMosaic({ ...image, uri: image.drawn })
          ? Number(centre[0]! > box.left + width / 2) +
            2 * Number(centre[1]! > box.top + height / 2)
          : 0;
        seen[quarter] = hashes
          ? String.fromCharCode(Number.parseInt(hashes[part]!.slice(0, 2), 16))
          : new URL(image.drawn).pathname.slice(1).split("=")[0];
      } else if (style.backgroundColor !== undefined || className.includes("bg-fill"))
        seen[quarter] = undefined;
    }
    const within = style.overflow === "hidden" ? [box, ...clips] : clips;
    for (const [index, child] of (host.children ?? []).entries())
      draw(child, box, within, className.includes("flex-wrap") ? index : 0);
  };
  const root = screen.toJSON() as unknown as Host;
  draw(root, { left: 0, top: 0, width: size, height: size }, [], 0);
  return seen;
};

test("a playlist's cover is one image, from its first frame, in a row and on its page", async () => {
  for (const [size, side] of [
    [40, 192],
    [240, 768],
  ] as const) {
    phone.loads.length = 0;
    // The page's `artworkPaths` are originals; rows get thumbnails.
    await show(mosaicOf(NAMES.map(path), size));
    assert.deepEqual(phone.loads, [mosaicFor(NAMES, side)]);
    await act(() => arrive());
    await settle();
    assert.equal(phone.loads.length, 1);
    assert.deepEqual(quarters(size), NAMES);
  }
});

test("online covers show as four until the phone keeps them all, then the image takes over", async () => {
  for (const visit of ["first", "second"]) {
    phone.loads.length = 0;
    await show(mosaicOf(NAMES.map((name) => url(name))));
    assert.deepEqual(
      phone.loads,
      NAMES.map((name) => url(name)),
      `${visit} visit: its own images, as they always were`,
    );
    await act(() => arrive());
    for (const name of NAMES) phone.kept.set(url(name), file(name));
    await settle();
    assert.ok(phone.loads.includes(mosaicFor(NAMES)), `${visit} visit: the kept files as one`);
    assert.deepEqual(quarters(), NAMES, "the covers stay while it loads");
    await act(() => arrive());
    assert.deepEqual(
      views().map(({ uri }) => uri),
      [mosaicFor(NAMES)],
    );
    assert.deepEqual(quarters(), NAMES);
    await act(() => screen.unmount());
    screen = undefined as never;
  }
});

test("a mosaic with one cover online or missing never asks for the image", async () => {
  const mixed = [...NAMES.slice(0, 3).map(path), url("d")];
  await show(mosaicOf(mixed));
  await act(() => arrive());
  await settle();
  assert.deepEqual(quarters(), NAMES);
  phone.ytMusic = false;
  await show(mosaicOf([...mixed]));
  assert.deepEqual(quarters(), ["a", "b", "c", undefined]);
  assert.ok(!phone.loads.some((uri) => uri.includes("/mosaic/")));
});

test("a mosaic that can't be drawn shows its four covers", async () => {
  await show(mosaicOf(NAMES.map(path)));
  await fail(mosaicFor(NAMES));
  await act(() => arrive());
  assert.deepEqual(quarters(), NAMES);
});

/** Each edit of the mosaic a, b, c, d: the covers after it. */
const EDITS = {
  "one replaced": ["a", "b", "c", "e"],
  "two replaced": ["a", "e", "c", "f"],
  "one added first": ["e", "a", "b", "c"],
  "two added first": ["e", "f", "a", "b"],
  "the first removed": ["b", "c", "d", "e"],
  reordered: ["d", "c", "b", "a"],
};
for (const [edit, after] of Object.entries(EDITS))
  test(`${edit}: the covers it still has stay, and no other playlist's shows`, async () => {
    await show(mosaicOf(NAMES.map(path)));
    await act(() => arrive());
    await show(mosaicOf(after.map(path)));
    const kept = after.map((name) => (NAMES.includes(name) ? name : undefined));
    assert.deepEqual(quarters(), kept, "at once, as when each cover was its own image");
    // The new image fails: nothing of the old one covers the right tiles.
    await fail(mosaicFor(after));
    assert.deepEqual(quarters(), kept);
    for (const image of views()) if (!isMosaic(image)) image.drawn = image.uri;
    await act(() => {
      for (const image of views()) if (!isMosaic(image)) image.onLoad?.();
    });
    assert.deepEqual(quarters(), after);
  });

test("an edited mosaic is one image again once the new one has loaded", async () => {
  await show(mosaicOf(NAMES.map(path)));
  await act(() => arrive());
  const after = ["e", "a", "b", "c"];
  await show(mosaicOf(after.map(path)));
  await act(() => arrive());
  assert.deepEqual(
    views().map(({ uri }) => uri),
    [mosaicFor(after)],
  );
  assert.deepEqual(quarters(), after);
});

test("an online cover added to a drawn mosaic leaves the others drawn", async () => {
  await show(mosaicOf(NAMES.map(path)));
  await act(() => arrive());
  await show(mosaicOf([url("e"), ...NAMES.slice(0, 3).map(path)]));
  assert.deepEqual(quarters(), [undefined, "a", "b", "c"]);
  await act(() => arrive());
  assert.deepEqual(quarters(), ["e", "a", "b", "c"]);
});

test("a recycled row with no cover in common starts blank", async () => {
  await show(mosaicOf(NAMES.map(path)));
  await act(() => arrive());
  const next = ["f", "g", "h", "i"];
  await show(mosaicOf(next.map(path)));
  assert.deepEqual(quarters(), [undefined, undefined, undefined, undefined]);
  assert.equal(phone.images.size, 1);
  await act(() => arrive());
  assert.deepEqual(quarters(), next);
});

test("a mosaic larger than any the device draws shows its four covers", async () => {
  await show(mosaicOf(NAMES.map(path), 600));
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
