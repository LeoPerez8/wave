/** A cover already drawn stays drawn while its address changes (#2611). */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { createElement, Fragment } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/** An `ExpoImageViewWrapper` on Android, as far as what it draws. */
interface NativeImage {
  uri: string;
  key: string;
  drawn: string | undefined;
  onError: (() => void) | undefined;
  onLoad: ((event?: { cacheType: string; source: { url: string } }) => void) | undefined;
  transition: { duration: number; skipOnCacheHit?: string } | undefined;
  /** When the last fade over this view ends: until then the view behind it is still going out. */
  fadesUntil: number;
  /** Whether the picture shows, its fades over. */
  visible: boolean;
}
const phone = {
  images: new Set<NativeImage>(),
  /** Every address a view was asked to load, in order. */
  loads: [] as string[],
  /** The covers kept on the device: the uri of each, by the stored address. */
  kept: new Map<string, string>(),
  ytMusic: true,
  /** What the key-value store holds, which a restart keeps. */
  stored: new Map<string, string>(),
  /** Images the artwork provider can't draw. */
  broken: new Set<string>(),
  /** The album cover known for a video thumbnail, by its address. */
  albumCovers: new Map<string, string>(),
  /** The settled turn cover recovery waits for. */
  turn: Promise.withResolvers<void>(),
  /** The phone's clock, in ms. */
  now: 0,
};
Object.assign(globalThis, { __phone: phone });

const react = JSON.stringify(import.meta.resolve("react"));
const stubs = {
  ...nativeStubs("android"),
  // expo-image 58's `rerenderIfNeeded`: a new source loads while the drawn one stays, unless
  // `recyclingKey` changed with it (`clearViewBeforeChangingSource`). A new view starts blank.
  "expo-image": stubModule(`
    import { createElement, useLayoutEffect, useState } from ${react};
    const phone = globalThis.__phone;
    export const Image = ({ source: { uri }, recyclingKey: key, onError, onLoad, style, transition }) => {
      const [image] = useState(() => ({ fadesUntil: 0, visible: true }));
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
        Object.assign(image, { uri, key, onError, onLoad, transition });
      });
      return createElement("image", { image, style });
    };
    Image.loadAsync = async ({ uri }) => {
      phone.loads.push(uri);
      if (phone.broken.has(uri)) throw new Error("not drawn");
      return { release() {} };
    };
  `),
  "expo-sqlite/kv-store": stubModule(`
    const { kept, stored } = globalThis.__phone;
    export const Storage = {
      getItemSync: key => stored.get(key) ?? null,
      setItem: async (key, value) => void stored.set(key, value),
      removeItem: async key => void stored.delete(key),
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
};
type MosaicModule = typeof import("./Mosaic.tsx");
const [{ Mosaic }, { Artwork }] = await loadWithStubs<
  [MosaicModule, typeof import("./Artwork.tsx")]
>([import.meta.resolve("./Mosaic.tsx"), import.meta.resolve("./Artwork.tsx")], stubs);
/** The mosaic as Wave draws it after a restart: nothing in memory, the same phone. */
const [restarted] = await loadWithStubs<[MosaicModule]>(
  [`${import.meta.resolve("./Mosaic.tsx")}?restarted=.tsx`],
  {
    ...stubs,
    "./composedMosaics": stubModule(
      `export * from ${JSON.stringify(`${import.meta.resolve("./composedMosaics.ts")}?restarted=.ts`)};`,
    ),
  },
);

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
    // `onResourceReady`: the picture goes into the view behind. A fade sends the other view to
    // nothing; with none the new picture is only set opaque, and a fade still running on its view
    // takes it to nothing (expo-image 58 cancels a fade only on the view it empties).
    const fade = image.transition?.duration ?? 0;
    image.visible = fade > 0 || phone.now >= image.fadesUntil;
    if (fade > 0) image.fadesUntil = phone.now + fade;
    image.drawn = image.uri;
    image.onLoad?.({ cacheType: "none", source: { url: image.uri } });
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
  phone.broken.clear();
  phone.albumCovers.clear();
  phone.ytMusic = true;
  phone.now += 10_000;
});
afterEach(async () => {
  await act(() => screen?.unmount());
  screen = undefined as never;
});

const NAMES = ["a", "b", "c", "d"];
const mosaicOf = (paths: readonly string[], size = 40) => createElement(Mosaic, { paths, size });
/** The four images a playlist's cover was before it could be one (#2699). */
const fourOf = (paths: readonly string[], size = 40) =>
  createElement(
    Fragment,
    null,
    paths.map((each) =>
      createElement(Artwork, {
        identity: { title: "", artist: "", isMosaic: true },
        key: each,
        uri: each,
        size: size / 2,
        sharp: true,
      }),
    ),
  );
/** Past the wait before what was drawn is written to the phone. */
const written = () => new Promise<void>((resolve) => setTimeout(resolve, 2050));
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

/** One visit to a playlist's cover, its covers kept on the phone by the end; what it cost. */
const visit = async (element: ReturnType<typeof createElement>, names: readonly string[]) => {
  phone.loads.length = 0;
  await show(element);
  const first = phone.images.size;
  let most = first;
  await act(() => arrive());
  for (const name of names) phone.kept.set(url(name), file(name));
  for (let turn = 0; turn < 2; turn++) {
    await settle();
    most = Math.max(most, phone.images.size);
    await act(() => arrive());
  }
  const cost = { loads: phone.loads.length, first, most };
  await act(() => screen.unmount());
  screen = undefined as never;
  return cost;
};

/** A row's and the page's: the cover's size, its image's, and what four images take on each visit. */
const SIZES = [
  [40, 192, "j", { loads: 8, first: 4, most: 4 }],
  [400, 1536, "n", { loads: 12, first: 8, most: 8 }],
] as const;
const fourFrom = (start: string) =>
  [0, 1, 2, 3].map((at) => String.fromCharCode(start.charCodeAt(0) + at));
const ONE = { loads: 1, first: 1, most: 1 };
for (const [size, side, start, main] of SIZES)
  test(`online covers kept once are one image on every later visit, at ${size}`, async () => {
    const names = fourFrom(start);
    const paths = names.map((name) => url(name));
    const image = mosaicFor(names, side);
    assert.deepEqual(await visit(fourOf(paths, size), names), main, "as four images, first visit");
    assert.deepEqual(await visit(fourOf(paths, size), names), main, "and every one after");
    phone.kept.clear();

    const first = await visit(mosaicOf(paths, size), names);
    assert.deepEqual(first, { ...main, loads: main.loads - 3 });
    assert.equal(phone.loads.at(-1), image, "drawn for the next visit, not shown over the four");
    assert.deepEqual(await visit(mosaicOf(paths, size), names), ONE);
    assert.deepEqual(phone.loads, [image]);
  });

test("the first visit after a restart is one image too", async () => {
  await written();
  for (const [size, side, start] of SIZES) {
    const names = fourFrom(start);
    const paths = names.map((name) => url(name));
    const element = createElement(restarted.Mosaic, { paths, size });
    assert.deepEqual(await visit(element, names), ONE);
    assert.deepEqual(phone.loads, [mosaicFor(names, side)]);
  }
});

test("online covers that didn't arrive show from the phone's files, as four images do", async () => {
  const names = ["r", "s", "t", "u"];
  for (const name of names) phone.kept.set(url(name), file(name));
  await show(mosaicOf(names.map((name) => url(name))));
  await settle();
  assert.deepEqual(phone.loads, [...names.map((name) => url(name)), ...names.map(file)]);
  await act(() => arrive());
  assert.deepEqual(quarters(), names);
});

test("a remembered image that can't load gives way to the four covers, on later visits too", async () => {
  const names = ["v", "w", "x", "y"];
  const paths = names.map((name) => url(name));
  await visit(mosaicOf(paths), names);
  await show(mosaicOf(paths));
  assert.deepEqual(
    views().map(({ uri }) => uri),
    [mosaicFor(names)],
  );
  await fail(mosaicFor(names));
  await act(() => arrive());
  assert.deepEqual(quarters(), names);
  await act(() => screen.unmount());
  screen = undefined as never;
  phone.broken.add(mosaicFor(names));
  assert.equal((await visit(mosaicOf(paths), names)).first, 4);
  await show(mosaicOf(paths));
  assert.equal(phone.images.size, 4, "one that couldn't be drawn isn't remembered");
});

test("with YT Music off a remembered image still shows from the first frame", async () => {
  const names = ["1", "2", "3", "4"];
  const paths = names.map((name) => url(name));
  await visit(mosaicOf(paths), names);
  phone.ytMusic = false;
  assert.deepEqual(await visit(mosaicOf(paths), names), ONE);
});

test("an edit undone before its image loaded leaves the one image", async () => {
  for (const edited of [
    ["a", "b", "c", "e"].map(path),
    [...NAMES.slice(0, 3).map(path), url("e")],
  ]) {
    await show(mosaicOf(NAMES.map(path)));
    await act(() => arrive());
    await show(mosaicOf(edited));
    await show(mosaicOf(NAMES.map(path)));
    assert.deepEqual(
      views().map(({ uri, drawn }) => [uri, drawn]),
      [[mosaicFor(NAMES), mosaicFor(NAMES)]],
    );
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
  assert.ok(!phone.loads.some((uri) => uri.startsWith("http")), "nor once the file can't load");
});

for (const [view, props] of [
  ["a song row's", { identity: { title: "One", artist: "x" }, size: 40, timed: true }],
  ["an album page's", { size: 200 }],
  ["a sharpened", { size: 200, sharp: true }],
] as const)
  test(`${view} cover stays drawn when its kept file lands while it fades in (#3358)`, async () => {
    phone.kept.set(url("a"), file("a"));
    await show(createElement(Artwork, { uri: url("a"), ...props }));
    await act(() => arrive());
    phone.now += 60;
    await settle();
    await act(() => arrive());
    assert.equal(drawn().at(-1), file("a"));
    assert.ok(
      views().every(({ visible }) => visible),
      "the fade it cut short doesn't take it away",
    );
  });

test("a cover found late stays drawn when its file lands while it fades in (#3358)", async () => {
  const identity = { title: "One", artist: "x" };
  await show(createElement(Artwork, { uri: undefined, identity, size: 40 }));
  await show(createElement(Artwork, { uri: url("a"), identity, size: 40 }));
  await act(() => arrive());
  phone.now += 60;
  phone.kept.set(url("a"), file("a"));
  await show(createElement(Artwork, { uri: url("a"), identity, size: 40, retry: 1 }));
  await settle();
  await act(() => arrive());
  assert.deepEqual(drawn(), [file("a")]);
  assert.ok(views().every(({ visible }) => visible));
});

test("a kept file that can't load goes back to the online cover and isn't chosen again (#3358)", async () => {
  phone.kept.set(url("v"), file("v"));
  phone.broken.add(file("v"));
  const row = (key: string) =>
    createElement(Artwork, {
      key,
      uri: url("v"),
      identity: { title: "One", artist: "x" },
      size: 40,
      timed: true,
    });
  await show(row("first"));
  await act(() => arrive());
  await settle();
  assert.deepEqual(
    views().map(({ uri }) => uri),
    [file("v")],
  );
  assert.deepEqual(drawn(), [url("v")], "the old picture stays while the file loads");
  await fail(file("v"));
  await settle();
  assert.deepEqual(
    views().map(({ uri }) => uri),
    [url("v")],
  );
  phone.loads.length = 0;
  await show(row("again"));
  await settle();
  await settle();
  assert.deepEqual(phone.loads, [url("v")]);
});

test("an online cover's late error doesn't give up its good file (#3358)", async () => {
  phone.kept.set(url("w"), file("w"));
  await show(
    createElement(Artwork, { uri: url("w"), identity: { title: "One", artist: "x" }, size: 40 }),
  );
  await settle();
  await fail(file("w"));
  await settle();
  assert.deepEqual(
    views().map(({ uri }) => uri),
    [file("w")],
  );
});
