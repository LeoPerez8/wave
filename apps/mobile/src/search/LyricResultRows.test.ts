import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { countingReanimated } from "../perf/renderHarness.ts";
import { stubModule } from "../perf/reactCompilerBuilds.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// The real rows; native views, artwork and what a press starts are stubbed, and each press's
// effect is recorded.
const calls = stubModule("export const calls = [];");
const record = (name: string) =>
  `import { calls } from ${JSON.stringify(calls)};
   export const ${name} = (...args) => void calls.push([${JSON.stringify(name)}, ...args]);`;
const stubs: Record<string, string> = {
  "@/native/drawnTextSizes": stubModule(
    "export const drawnTextSizes = (scale) => [0, scale], useDrawnTextSizes = () => [0, 1];",
  ),
  "@/motion/motionDuration": stubModule(`
    export const motionDuration = ms => ms, layoutDuration = ms => ms;
    export const timingConfig = duration => ({ duration });
    export const useReducedMotion = () => false;
  `),
  "react-native": stubModule(`
    export const Text = "span", View = "div", Pressable = "button";
    export const ActivityIndicator = "spinner";
    export const useWindowDimensions = () =>
      globalThis.lyricRowWindow ?? { width: 384, height: 832, fontScale: 1 };
    export const Platform = { OS: "web" };
    export const AppState = { currentState: "active", addEventListener: () => ({ remove() {} }) };
  `),
  uniwind: stubModule(`
    export const useCSSVariable = names => names.map(() => "#ffffff");
    export const withUniwind = component => component;
  `),
  "@/native/waveAppLog": stubModule("export const WaveAppLog = {};"),
  "@/log/appLog": stubModule("export const appLog = () => {};"),
  "expo-sqlite/kv-store": stubModule(`
    export const Storage = {
      getItemSync: () => null,
      setItemSync: () => {},
      removeItemSync: () => {},
    };
  `),
  "expo-haptics": stubModule(`
    export const selectionAsync = async () => {};
    export const impactAsync = async () => {};
    export const ImpactFeedbackStyle = { Light: "light" };
  `),
  expo: stubModule(`
    export default {};
    export const registerRootComponent = () => {};
    export const NativeModule = class {};
    export const requireOptionalNativeModule = () => null;
  `),
  "expo-modules-core": stubModule(`
    export const requireNativeModule = () => ({});
    export const requireOptionalNativeModule = () => null;
  `),
  "expo-router": stubModule(`
    export const usePathname = () => "/";
    export const useIsFocused = () => true;
    export const useFocusEffect = () => {};
  `),
  // The rows set their text through the real Text, which draws an animated text only on request.
  "react-native-reanimated": stubModule(`
    export * from ${JSON.stringify(countingReanimated)};
    export { default } from ${JSON.stringify(countingReanimated)};
  `),
  "@/catalog/Artwork": stubModule('export const Artwork = "img";'),
  "@wave/client/artworkUri": stubModule("export const artworkUri = () => undefined;"),
  "@/catalog/grid": stubModule(
    "export const CELL = 8; export const grid = { rowCover: 48 }; export const lyricRowHeight = (scale) => 72 * scale; export const twoLineRowHeight = (scale) => 56 * scale;",
  ),
  "@/localisation/localisation": stubModule(`
    export const useLocalisation = () => ({
      strings: {
        playbackText: {
          geniusLyricsResult: (title, artist) => title + ", " + artist,
          playFromLyricTime: (time) => "Play from " + time,
        },
      },
    });
  `),
  // A themed colour comes back as its token's name, so a test sees which tone was drawn.
  "@/theme/useThemeColor": stubModule("export const useThemeColor = (token) => token;"),
  "@/songs/mixedSongs": stubModule(record("openMixedSongActions")),
  // The time's button records the props it was drawn with and draws its content.
  "@/components/TextButton": stubModule(`
    import { calls } from ${JSON.stringify(calls)};
    export const TextButton = (props) => {
      calls.push(["TextButton", props]);
      return props.children("#ffffff");
    };
  `),
  "@tabler/icons-react-native/IconPlayerPlayFilled": stubModule('export default "icon";'),
  "./GeniusHitActions": stubModule(record("openGeniusHitActions")),
};
const expoRequire = createRequire(createRequire(import.meta.url).resolve("expo/package.json"));
const presetRequire = createRequire(expoRequire.resolve("babel-preset-expo"));
const babel = presetRequire("@babel/core");
const src = new URL("../", import.meta.url);
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const stub = stubs[specifier];
    if (stub !== undefined) return { url: stub, shortCircuit: true };
    if (specifier.startsWith("@/")) specifier = new URL(specifier.slice(2), src).href;
    if (specifier.startsWith(".") || specifier.startsWith("file:")) {
      const url = new URL(specifier, context.parentURL);
      if (url.href.startsWith(src.href) && !/\.tsx?$/.test(url.pathname)) {
        for (const ext of [".ts", ".tsx"]) {
          if (existsSync(new URL(`${url.href}${ext}`)))
            return nextResolve(`${url.href}${ext}`, context);
        }
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith("data:text/javascript,"))
      return {
        format: "module",
        source: decodeURIComponent(url.slice("data:text/javascript,".length)),
        shortCircuit: true,
      };
    if (url.startsWith(src.href) && url.endsWith(".tsx")) {
      return {
        format: "module",
        source: babel.transformSync(readFileSync(new URL(url), "utf8"), {
          filename: new URL(url).pathname,
          babelrc: false,
          configFile: false,
          plugins: [
            [presetRequire.resolve("@babel/plugin-transform-typescript"), { isTSX: true }],
            [presetRequire.resolve("@babel/plugin-transform-react-jsx"), { runtime: "automatic" }],
          ],
        }).code,
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});
let rows: typeof import("./LyricResultRows.tsx");
let pressed: unknown[][];
try {
  rows = await import("./LyricResultRows.tsx");
  ({ calls: pressed } = (await import(calls)) as { calls: unknown[][] });
} finally {
  hooks.deregister();
}

const lyric = {
  source: "library" as const,
  song: { id: 5, title: "Teardrop", artist: "Massive Attack" },
  line: "Love, love is a verb",
  timeMs: null,
  ranges: [{ start: 0, end: 4 }],
} as unknown as Parameters<typeof rows.LyricResultRow>[0]["hit"];
const genius = {
  id: 8,
  title: "Teardrop",
  artist: "Massive Attack",
  credit: "Massive Attack",
  url: "https://genius.com/Massive-attack-teardrop-lyrics",
  artworkUrl: null,
};

/** Renders [element] and returns its row's press target. */
const rowOf = async (element: ReturnType<typeof createElement>) => {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(element);
  });
  const [row] = renderer!.root.findAll(
    (node) => typeof node.type === "string" && node.type === "button",
  );
  assert.ok(row);
  return { row, renderer: renderer! };
};

test("while selecting, a lyric row and a Genius row take no tap or long press", async () => {
  pressed.length = 0;
  const tapped: unknown[] = [];
  const onPress = () => void tapped.push("tap");
  for (const element of [
    createElement(rows.LyricResultRow, {
      hit: lyric,
      selecting: true,
      onPress,
      onPlayFrom: () => undefined,
    }),
    createElement(rows.GeniusLyricResultRow, {
      hit: genius,
      selecting: true,
      pending: false,
      onPress,
    }),
  ]) {
    const { row, renderer } = await rowOf(element);
    await act(() => {
      row.props.onPress?.();
      row.props.onLongPress?.();
    });
    await act(() => renderer.unmount());
  }
  assert.deepEqual(pressed, []);
  assert.deepEqual(tapped, []);
});

// What the tap does is `tapResultRow`'s (resultTap.test.ts); the row runs it and opens its menu.
test("out of selection, a row runs its tap and its long press opens its menu", async () => {
  pressed.length = 0;
  const tapped: unknown[] = [];
  const lyricRow = await rowOf(
    createElement(rows.LyricResultRow, {
      hit: lyric,
      selecting: false,
      onPress: () => void tapped.push("lyric"),
      onPlayFrom: () => undefined,
    }),
  );
  await act(() => {
    lyricRow.row.props.onPress();
    lyricRow.row.props.onLongPress();
  });
  await act(() => lyricRow.renderer.unmount());
  const geniusRow = await rowOf(
    createElement(rows.GeniusLyricResultRow, {
      hit: genius,
      selecting: false,
      pending: false,
      onPress: () => void tapped.push("genius"),
    }),
  );
  await act(() => {
    geniusRow.row.props.onPress();
    geniusRow.row.props.onLongPress();
  });
  await act(() => geniusRow.renderer.unmount());
  const song = { source: "library", track: lyric.song };
  assert.deepEqual(pressed, [
    ["openMixedSongActions", song],
    ["openGeniusHitActions", genius],
  ]);
  assert.deepEqual(tapped, ["lyric", "genius"]);
});

test("a Genius row being looked up shows it is busy until it resolves", async () => {
  const props = {
    hit: genius,
    selecting: false,
    onPress: () => undefined,
  };
  const busy = await rowOf(createElement(rows.GeniusLyricResultRow, { ...props, pending: true }));
  assert.equal(busy.row.props.accessibilityState?.busy, true);
  assert.equal(busy.renderer.root.findAllByType("spinner" as never).length, 1);
  await act(() => busy.renderer.unmount());

  const idle = await rowOf(createElement(rows.GeniusLyricResultRow, { ...props, pending: false }));
  assert.notEqual(idle.row.props.accessibilityState?.busy, true);
  assert.equal(idle.renderer.root.findAllByType("spinner" as never).length, 0);
  await act(() => idle.renderer.unmount());
});

/** The props the last drawn time button got, if one was drawn since [from]. */
const timeButton = (from: number) =>
  pressed
    .slice(from)
    .filter((call) => call[0] === "TextButton")
    .at(-1)?.[1] as
    { accessibilityLabel: string; disabled: boolean; onPress: () => void } | undefined;

test("a synced result's time plays from its line, and does nothing while selecting", async () => {
  const played: number[] = [];
  const timed = { ...lyric, timeMs: 102_150 };
  for (const lead of [false, true])
    for (const selecting of [false, true]) {
      const from = pressed.length;
      await act(() => {
        create(
          createElement(rows.LyricResultRow, {
            hit: timed,
            lead,
            selecting,
            onPress: () => undefined,
            onPlayFrom: (timeMs: number) => void played.push(timeMs),
          }),
        );
      });
      const time = timeButton(from);
      assert.equal(time?.accessibilityLabel, "Play from 1:42");
      assert.equal(time?.disabled, selecting);
      if (!selecting) await act(() => time?.onPress());
    }
  assert.deepEqual(played, [102_150, 102_150]);
});

test("lyrics without times show no time", async () => {
  const from = pressed.length;
  await act(() => {
    create(
      createElement(rows.LyricResultRow, {
        hit: { ...lyric, timeMs: null },
        selecting: false,
        onPress: () => undefined,
        onPlayFrom: () => undefined,
      }),
    );
  });
  assert.equal(timeButton(from), undefined);
});

test("a Library song without a file here shows no time: its row tap downloads it", async () => {
  const from = pressed.length;
  await act(() => {
    create(
      createElement(rows.LyricResultRow, {
        hit: { ...lyric, song: { ...lyric.song, path: null }, timeMs: 102_150 } as typeof lyric,
        selecting: false,
        onPress: () => undefined,
        onPlayFrom: () => undefined,
      }),
    );
  });
  assert.equal(timeButton(from), undefined);
});

/** The found line as [hit]'s row shows it, in a window at [fontScale]. */
const snippetOf = async (hit: typeof lyric, fontScale: number): Promise<string> => {
  Object.assign(globalThis, { lyricRowWindow: { width: 384, height: 832, fontScale } });
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(rows.LyricResultRow, {
        hit,
        selecting: false,
        onPress: () => undefined,
        onPlayFrom: () => undefined,
      }),
    );
  });
  Object.assign(globalThis, { lyricRowWindow: undefined });
  const marked = renderer!.root.find((node) => node.props.tone === "accent");
  const line = marked.parent!;
  const text = line
    .findAll((node) => node.type === "span" && typeof node.props.children === "string")
    .map((node) => node.props.children as string)
    .join("");
  await act(() => renderer!.unmount());
  return text;
};

test("at a large font scale the time's own width comes off the line, so the match stays", async () => {
  const line = "I'd sacrifice it all to guide you, never have to battle alone";
  const hit = { ...lyric, line, ranges: [{ start: 35, end: 40 }], timeMs: 102_150 } as typeof lyric;
  const lead = (snippet: string) => snippet.slice(0, snippet.indexOf("never"));
  for (const scale of [1.3, 2]) {
    const short = await snippetOf(hit, scale);
    const long = await snippetOf({ ...hit, timeMs: 3_723_000 } as typeof lyric, scale);
    assert.ok(short.startsWith("… ") && short.includes("never"), short);
    // "1:02:03" is wider than "1:42": less of the lead-in fits before the match.
    assert.ok(lead(long).length < lead(short).length, `${long} | ${short}`);
  }
});

test("a disabled time's glyph takes the disabled tone's glyph colour, quieter than its words", async () => {
  const glyphs: Record<string, unknown> = {};
  for (const selecting of [false, true]) {
    let renderer: ReactTestRenderer | undefined;
    await act(() => {
      renderer = create(
        createElement(rows.LyricResultRow, {
          hit: { ...lyric, timeMs: 102_150 },
          selecting,
          onPress: () => undefined,
          onPlayFrom: () => undefined,
        }),
      );
    });
    glyphs[String(selecting)] = renderer!.root.findByType("icon" as never).props.color;
    await act(() => renderer!.unmount());
  }
  // The stubbed button hands its content "#ffffff", its enabled or disabled words' ink.
  assert.deepEqual(glyphs, { false: "#ffffff", true: "tertiary" });
});

test("both rows and the time take their height at the current font scale (#2400)", async () => {
  const props = { selecting: false, onPress: () => undefined, onPlayFrom: () => undefined };
  for (const fontScale of [1, 2]) {
    Object.assign(globalThis, { lyricRowWindow: { width: 384, height: 832, fontScale } });
    for (const [element, height] of [
      [createElement(rows.LyricResultRow, { ...props, hit: { ...lyric, timeMs: 102_150 } }), 72],
      // Genius gives no matched line: a song row's two lines.
      [createElement(rows.GeniusLyricResultRow, { ...props, hit: genius, pending: false }), 56],
    ] as const) {
      const from = pressed.length;
      const { row, renderer } = await rowOf(element);
      assert.equal(row.props.style.height, height * fontScale);
      const time = pressed.slice(from).find((call) => call[0] === "TextButton")?.[1] as
        { style: { height: number } } | undefined;
      if (time !== undefined) assert.equal(time.style.height, 72 * fontScale);
      await act(() => renderer.unmount());
    }
  }
  Object.assign(globalThis, { lyricRowWindow: undefined });
});
