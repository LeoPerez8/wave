import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import {
  Activity,
  createElement,
  memo,
  StrictMode,
  type ComponentProps,
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { appSrc } from "../perf/reactCompilerBuilds.ts";
import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

// #2698: uniwind gave every View and Text a reducer, a layout effect and a subscription. Wave's
// patch follows the theme once, in `UniwindRoot`, and each element reads that through context.
// These load the package's source, which Metro builds for Android, with the app's own compiled
// global.css, and hold every way an element's style can change.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const packageJson = createRequire(import.meta.url).resolve("uniwind/package.json");
const uniwindRequire = createRequire(packageJson);
const uniwind = fileURLToPath(new URL(".", pathToFileURL(packageJson)));

/** Modules of uniwind's source as one; React stays the test's. */
const load = async <M>(contents: string, reactNative = ""): Promise<M> => {
  const bundle = await build({
    stdin: { contents, resolveDir: uniwind, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    jsx: "automatic",
    logLevel: "silent",
    alias: { "@": join(uniwind, "src") },
    resolveExtensions: [".native.tsx", ".native.ts", ".tsx", ".ts", ".js"],
    define: { __DEV__: "false" },
    plugins: [
      {
        name: "packages",
        setup({ onResolve, onLoad }) {
          onResolve({ filter: /^react-native$/ }, ({ path }) => ({ path, namespace: "stub" }));
          onLoad({ filter: /.*/, namespace: "stub" }, () => ({
            contents: reactNative,
            resolveDir: uniwind,
          }));
          onResolve({ filter: /^react(\/.*)?$/ }, ({ path }) => ({
            path: import.meta.resolve(path),
            external: true,
          }));
          // Native addons and what loads them: required as they are, from uniwind.
          onResolve({ filter: /^(lightningcss|@tailwindcss\/.*)$/ }, ({ path }) => ({
            path,
            namespace: "addon",
          }));
          onLoad({ filter: /.*/, namespace: "addon" }, ({ path }) => ({
            contents: `module.exports = process.getBuiltinModule("node:module")
              .createRequire(${JSON.stringify(packageJson)})(${JSON.stringify(path)});`,
          }));
        },
      },
    ],
  });
  return (await import(stubModule(bundle.outputFiles[0]!.text))) as M;
};

interface Style {
  readonly className: string;
  readonly active: boolean | null;
  readonly focus: boolean | null;
  readonly disabled: boolean | null;
  readonly dataAttributes: object | null;
}
type Sheet = (runtime: unknown) => { readonly stylesheet: Record<string, readonly Style[]> };

const css = await load<{
  compileNativeCSS: (config: unknown, tailwind: string) => string;
  UniwindBundlerConfig: { fromMetroConfig: (config: object, platform: string) => unknown };
  generateCSSForThemes: (themes: string[], file: string) => Promise<string>;
  VARIANTS_CSS: string;
  INSETS_CSS: string;
}>(`
  export { compileNativeCSS } from "./src/bundler/css-compiler/compileNativeCSS";
  export { UniwindBundlerConfig } from "./src/bundler/config";
  export { generateCSSForThemes } from "./src/bundler/artifacts/css/themes";
  export { VARIANTS_CSS } from "./src/bundler/artifacts/css/variants";
  export { INSETS_CSS } from "./src/bundler/artifacts/css/insets";
`);
// uniwind's own dependencies, not the app's: typed by what is used here.
const { compile } = (await import(
  pathToFileURL(uniwindRequire.resolve("@tailwindcss/node")).href
)) as {
  compile: (
    css: string,
    options: { base: string; onDependency: (path: string) => void },
  ) => Promise<{ build: (classes: string[]) => string }>;
};
const { Scanner } = uniwindRequire("@tailwindcss/oxide") as {
  Scanner: new (options: object) => {
    scanFiles: (files: { content: string; extension: string }[]) => string[];
  };
};

const THEMES = ["light", "dark"];
const file = fileURLToPath(new URL("../global.css", appSrc));
// Metro writes this into the installed uniwind.css as it builds, so a fresh install lacks it.
const uniwindCss = [css.VARIANTS_CSS, css.INSETS_CSS, await css.generateCSSForThemes(THEMES, file)];
const globalCss = [
  readFileSync(file, "utf8").replace('@import "uniwind";', ""),
  ...uniwindCss,
].join("\n");

/** [classes] as the Android build compiles them with the app's global.css. */
const sheetOf = async (classes: string[]): Promise<Sheet> => {
  const compiler = await compile(globalCss, {
    base: fileURLToPath(new URL("..", appSrc)),
    onDependency: () => {},
  });
  const config = css.UniwindBundlerConfig.fromMetroConfig({ cssEntryFile: file }, "android");
  const code = css.compileNativeCSS(config, compiler.build(classes));
  // The code Metro hands `Uniwind.__reinit`.
  return new Function("rt", `return ${code}`) as Sheet;
};

type Element = ComponentType<Record<string, unknown> & { children?: ReactNode }>;
interface Phone {
  scheme: "light" | "dark";
  schemeChanged: Set<(event: { colorScheme: string }) => void>;
  resized: Set<(event: { window: { width: number; height: number } }) => void>;
}
const phone: Phone = { scheme: "light", schemeChanged: new Set(), resized: new Set() };
Object.assign(globalThis, { __uniwindPhone: phone });

const { Uniwind, UniwindListener, UniwindRoot, ScopedTheme, View, Text, Pressable, withUniwind } =
  await load<{
    Uniwind: {
      __reinit: (sheet: Sheet, themes: string[]) => void;
      setTheme: (theme: string) => void;
      updateCSSVariables: (theme: string, variables: Record<string, string>) => void;
      updateInsets: (insets: { top: number }) => void;
    };
    UniwindListener: { subscribe: (...args: unknown[]) => () => void };
    UniwindRoot: ComponentType<{ children?: ReactNode }>;
    ScopedTheme: ComponentType<{ theme: string; children?: ReactNode }>;
    View: Element;
    Text: Element;
    Pressable: Element;
    withUniwind: (component: Element) => Element;
  }>(
    `
      export * from "./src/index";
      export { UniwindListener } from "./src/core/listener";
      export { View } from "./src/components/native/View";
      export { Text } from "./src/components/native/Text";
      export { Pressable } from "./src/components/native/Pressable";
    `,
    `
      import { createElement } from "react";
      const phone = globalThis.__uniwindPhone;
      const host = name => props => createElement(name, props);
      export const View = host("view"), Text = host("text"), Pressable = host("pressable");
      export const Appearance = {
        getColorScheme: () => phone.scheme,
        setColorScheme() {},
        addChangeListener: listener => phone.schemeChanged.add(listener),
      };
      export const Dimensions = {
        get: () => ({ width: 400, height: 800 }),
        addEventListener: (_, listener) => phone.resized.add(listener),
      };
      export const I18nManager = { isRTL: false };
      export const PixelRatio = { get: () => 3, getFontScale: () => 1 };
      export const StyleSheet = { hairlineWidth: 1 };
      export const Platform = { OS: "android" };
    `,
  );

const CLASSES = ["bg-background", "text-foreground", "p-4", "landscape:p-8", "w-screen", "pt-safe"];
Uniwind.__reinit(await sheetOf(CLASSES), THEMES);
const colours = (background: string, foreground: string) => ({
  "--color-background": background,
  "--color-foreground": foreground,
});
const mounted = new Set<ReactTestRenderer>();
/** Nothing mounted, a light phone held upright. */
const reset = async () => {
  for (const renderer of mounted) await act(() => renderer.unmount());
  mounted.clear();
  Uniwind.setTheme("light");
  Uniwind.updateCSSVariables("light", colours("#aaaaaa", "#111111"));
  Uniwind.updateCSSVariables("dark", colours("#222222", "#eeeeee"));
  Uniwind.updateInsets({ top: 0 });
  rotate(400, 800);
};
const rotate = (width: number, height: number) => {
  for (const listener of phone.resized) listener({ window: { width, height } });
};
await reset();

const Wrapped = withUniwind(((props) => createElement("wrapped", props)) as Element);
/** A row that never renders again by itself. */
const Row = memo(function Row() {
  return createElement(
    View,
    { className: "bg-background" },
    createElement(Text, { className: "text-foreground" }, "Song"),
    createElement(Pressable, { className: "bg-background" }),
    createElement(Wrapped, { className: "bg-background" }),
  );
});

const mount = async (element: ReactElement, Root: ComponentType | null = UniwindRoot) => {
  let renderer!: ReactTestRenderer;
  await act(() => {
    renderer = create(Root === null ? element : createElement(Root, null, element));
  });
  mounted.add(renderer);
  return renderer;
};
after(reset);

const flat = (style: unknown): Record<string, unknown> =>
  typeof style === "function"
    ? flat(style({ pressed: false }))
    : Array.isArray(style)
      ? Object.assign({}, ...style.map(flat))
      : ((style ?? {}) as Record<string, unknown>);
const styleOf = (renderer: ReactTestRenderer, host: string) =>
  flat(renderer.root.find((node) => (node.type as unknown) === host).props.style);
/** The colours a mounted [Row] shows: its view, text, pressable and wrapped component. */
const shown = (renderer: ReactTestRenderer) => [
  styleOf(renderer, "view").backgroundColor,
  styleOf(renderer, "text").color,
  styleOf(renderer, "pressable").backgroundColor,
  styleOf(renderer, "wrapped").backgroundColor,
];
const LIGHT = ["#aaaaaa", "#111111", "#aaaaaa", "#aaaaaa"];
const DARK = ["#222222", "#eeeeee", "#222222", "#222222"];

for (const [where, Root] of [
  ["under the root", UniwindRoot],
  // The error screen draws in place of the root layout.
  ["with no root above it", null],
] as const) {
  test(`a memoised row ${where} follows the chosen theme and Android's`, async () => {
    await reset();
    const row = await mount(createElement(Row), Root);
    assert.deepEqual(shown(row), LIGHT);
    await act(() => Uniwind.setTheme("dark"));
    assert.deepEqual(shown(row), DARK);
    await act(() => Uniwind.setTheme("system"));
    assert.deepEqual(shown(row), LIGHT);
    await act(() => {
      for (const listener of phone.schemeChanged) listener({ colorScheme: "dark" });
    });
    assert.deepEqual(shown(row), DARK);
  });

  test(`a memoised row ${where} follows custom colours`, async () => {
    await reset();
    const row = await mount(createElement(Row), Root);
    await act(() => Uniwind.updateCSSVariables("light", colours("#abcdef", "#fedcba")));
    assert.deepEqual(shown(row), ["#abcdef", "#fedcba", "#abcdef", "#abcdef"]);
    await act(() => Uniwind.updateCSSVariables("light", { "--color-foreground": "#123456" }));
    assert.equal(shown(row)[1], "#123456");
  });

  test(`a memoised element ${where} follows rotation, the window's size and insets`, async () => {
    await reset();
    const Page = memo(() => createElement(View, { className: "p-4 landscape:p-8 w-screen" }));
    const Bar = memo(() => createElement(Text, { className: "pt-safe" }));
    const page = await mount(
      createElement("page", null, createElement(Page), createElement(Bar)),
      Root,
    );
    const padding = () => Object.values(styleOf(page, "view")).filter((v) => v !== undefined);
    assert.deepEqual(padding(), [16, 400]);
    await act(() => rotate(800, 400));
    assert.deepEqual(padding(), [32, 800]);
    await act(() => Uniwind.updateInsets({ top: 24 }));
    assert.equal(styleOf(page, "text").paddingTop, 24);
  });

  test(`an element ${where} keeps following after its class comes and goes`, async () => {
    await reset();
    const view = (className?: string) =>
      createElement(StrictMode, null, createElement(View, { className }));
    const row = await mount(view(), Root);
    const host = () => row.root.find((node) => (node.type as unknown) === "view");
    const under = (className?: string) =>
      Root === null ? view(className) : createElement(Root, null, view(className));
    const before = host().instance as unknown;
    await act(() => row.update(under("bg-background")));
    assert.equal(styleOf(row, "view").backgroundColor, "#aaaaaa");
    await act(() => Uniwind.setTheme("dark"));
    assert.equal(styleOf(row, "view").backgroundColor, "#222222");
    await act(() => row.update(under()));
    assert.deepEqual(styleOf(row, "view"), {});
    assert.equal(host().instance as unknown, before, "its native view stayed");
  });
}

// The app's own scope for each screen, inside the freeze react-native-screens puts around it.
const pageGradient = import.meta.resolve("../pageGradient/PageGradient.tsx");
Object.assign(globalThis, { __uniwindRoot: UniwindRoot });
const [{ PageGradientScope }] = await loadWithStubs<
  [typeof import("../pageGradient/PageGradient.tsx")]
>([pageGradient], {
  ...stubImports([pageGradient], /^(react|\.\/pageScroll|@wave\/core)$/, {
    "react-native-reanimated": { useSharedValue: "() => ({})" },
    "@/settings/pageGradient": { usePageGradient: '() => "off"' },
    "@/catalog/SwipeableRow": { ClearRowsContext: "({ children }) => children" },
  }),
  uniwind: stubModule("export const UniwindRoot = globalThis.__uniwindRoot;"),
});
const { default: DelayedFreeze } = createRequire(import.meta.url)(
  "react-native-screens/lib/commonjs/components/helpers/DelayedFreeze.js",
) as { default: ComponentType<{ freeze: boolean; children?: ReactNode }> };
const hiders: Record<string, (hidden: boolean) => ReactElement> = {
  "frozen tab": (hidden) =>
    createElement(
      DelayedFreeze,
      { freeze: hidden },
      createElement(PageGradientScope, null, createElement(Row)),
    ),
  "hidden screen": (hidden) =>
    createElement(
      Activity,
      { mode: hidden ? "hidden" : "visible" } as ComponentProps<typeof Activity>,
      createElement(Row),
    ),
};
for (const [name, tab] of Object.entries(hiders))
  test(`a ${name} shows again in the theme and colours chosen meanwhile`, async () => {
    await reset();
    const update = (hidden: boolean) => createElement(UniwindRoot, null, tab(hidden));
    const screen = await mount(tab(false));
    await act(() => screen.update(update(true)));
    // The freeze comes a timer after the tab hides.
    await act(() => new Promise<void>((done) => setTimeout(done, 5)));
    await act(() => Uniwind.setTheme("dark"));
    await act(() => Uniwind.updateCSSVariables("dark", { "--color-foreground": "#777777" }));
    await act(() => screen.update(update(false)));
    assert.deepEqual(shown(screen), ["#222222", "#777777", "#222222", "#222222"]);
    // And it follows what comes next.
    await act(() => Uniwind.setTheme("light"));
    assert.deepEqual(shown(screen), LIGHT);
  });

test("a theme changed while the first screen mounts reaches it", async () => {
  await reset();
  let changed = false;
  const Changes = () => {
    if (!changed) {
      changed = true;
      Uniwind.setTheme("dark");
    }
    return null;
  };
  const screen = await mount(
    createElement("screen", null, createElement(Row), createElement(Changes)),
  );
  assert.deepEqual(shown(screen), DARK);
});

test("a scoped theme keeps its own theme and follows its colours", async () => {
  await reset();
  const Scoped = memo(() => createElement(ScopedTheme, { theme: "dark" }, createElement(Row)));
  const row = await mount(createElement(Scoped));
  await act(() => Uniwind.updateCSSVariables("dark", { "--color-foreground": "#777777" }));
  assert.deepEqual(shown(row), ["#222222", "#777777", "#222222", "#222222"]);
});

test("under the root an element makes no subscription, and one with no class keeps its props", async (t) => {
  await reset();
  // Styles compiled already: what's left to count is the elements' own.
  await mount(createElement(Row));
  const subscribe = t.mock.method(UniwindListener, "subscribe");
  const style = { opacity: 0.5 };
  await mount(
    createElement(
      "screen",
      null,
      Array.from({ length: 20 }, (_, key) => createElement(Row, { key })),
    ),
  );
  assert.equal(subscribe.mock.callCount(), 1, "the root's");

  const bare = await mount(
    createElement(
      View,
      { style },
      createElement(Text, { style, numberOfLines: 1 }, "Song"),
      createElement(Wrapped, { style }),
    ),
  );
  for (const host of ["view", "text", "wrapped"]) {
    const { children: _, ...props } = bare.root.find((node) => (node.type as unknown) === host)
      .props as Record<string, unknown>;
    assert.deepEqual(props, host === "text" ? { style, numberOfLines: 1 } : { style });
    assert.equal(props.style, style);
  }
});

test("an element's own style goes over its class", async () => {
  await reset();
  const row = await mount(
    createElement(View, { className: "bg-background p-4", style: { backgroundColor: "red" } }),
  );
  assert.equal(styleOf(row, "view").backgroundColor, "red");
  assert.equal(styleOf(row, "view").paddingTop ?? styleOf(row, "view").padding, 16);
});

/** The classes in [sources] whose style waits for a press, a focus, `disabled` or a data attribute. */
const stateClasses = async (sources: readonly string[]): Promise<string[]> => {
  const scanner = new Scanner({});
  const classes = scanner.scanFiles(sources.map((content) => ({ content, extension: "tsx" })));
  const { stylesheet } = (await sheetOf(classes))({ screen: {}, insets: {} });
  return Object.entries(stylesheet)
    .filter(([, styles]) =>
      styles.some((style) =>
        [style.active, style.focus, style.disabled, style.dataAttributes].some((on) => on !== null),
      ),
    )
    .map(([name]) => name);
};

test("no class of the app waits for a press, a focus, disabled or a data attribute", async () => {
  const sources = readdirSync(appSrc, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .map((file) => readFileSync(new URL(file.replaceAll("\\", "/"), appSrc), "utf8"));
  assert.ok(sources.length > 300, "the app's files are found");
  assert.deepEqual(
    await stateClasses(sources),
    [],
    "View, Text and withUniwind don't follow these (patches/uniwind): use Press, or pick the class from a prop",
  );
});

test("the guard sees each class it rejects", async () => {
  const rejected = ["active:p-4", "focus:p-4", "disabled:p-4", "data-[on=true]:p-4"];
  const found = await stateClasses([
    `<View className="p-4 ${rejected.slice(0, 2).join(" ")}" />`,
    `const LIT = "bg-background ${rejected.slice(2).join(" ")}";`,
  ]);
  assert.deepEqual(found.sort(), rejected.toSorted());
});
