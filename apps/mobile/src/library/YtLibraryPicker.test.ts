import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import { stubModule } from "../perf/reactCompilerBuilds.ts";

/**
 * From YT Music's picker with its frame stubbed: the library reads as Liked
 * Songs alone (always listed, ticked), and the test decides how
 * `importYtLibrary` settles.
 */
interface PickerTest {
  importing: () => Promise<boolean>;
}
const shared: PickerTest = { importing: async () => true };
Object.assign(globalThis, { pickerTest: shared, IS_REACT_ACT_ENVIRONMENT: true });

const core = JSON.stringify(import.meta.resolve("@wave/core"));
const result = JSON.stringify(import.meta.resolve("effect/Result"));
const stubs: Record<string, string> = {
  "react-native": stubModule(`
    export const ActivityIndicator = "spinner", FlatList = "list", Text = "text", View = "view";
  `),
  "@/catalog/Artwork": stubModule('export const Artwork = "artwork";'),
  "@/catalog/CheckCell": stubModule('export const CheckCell = "check";'),
  "@/components/Text": stubModule('export const Text = "text";'),
  "@/components/TextButton": stubModule('export const TextButton = "button";'),
  "@/components/ThemedSwitch": stubModule('export const ThemedSwitch = "switch";'),
  "@/localisation/localisation": stubModule(`
    import { catalogueOf } from ${core};
    export const currentLocalisation = () => ({ language: "en", strings: catalogueOf("en") });
    export const useLocalisation = currentLocalisation;
  `),
  "@/motion/Press": stubModule('export const Press = "press";'),
  "@/motion/MotionSlot": stubModule("export const enterContent=()=>({}),leaveContent=()=>({});"),
  "@/motion/motionDuration": stubModule("export const useReducedMotion=()=>false;"),
  "react-native-reanimated": stubModule(`
    import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
    export const LayoutAnimationConfig = ({ children }) => children;
    const Animated = { View: ({ children, ...props }) => createElement("animated", props, children) };
    export default Animated;
  `),
  "@/settings/spotifyAccount": stubModule("export const signInToSpotify = async () => false;"),
  "@/settings/ytAccount": stubModule("export const signInToYtMusic = async () => false;"),
  "@/spotify/askSpotify": stubModule("export const askSpotifyAccount = async () => null;"),
  "@/theme/useThemeColor": stubModule('export const useThemeColor = () => "red";'),
  "@/ytmusic/askYtMusic": stubModule(`
    import * as Result from ${result};
    export const askYtMusic = async () => Result.succeed([]);
  `),
  "./PickerSheetFrame": stubModule('export const PickerSheetFrame = "frame";'),
  "./PickerCheckRow": stubModule('export const PickerCheckRow = "pickerRow";'),
  "./ytLibraryImport": stubModule(`
    export const currentYtLibraryOrigins = async () => new Map();
    export const importYtLibrary = () => globalThis.pickerTest.importing();
  `),
};
const expoRequire = createRequire(createRequire(import.meta.url).resolve("expo/package.json"));
const presetRequire = createRequire(expoRequire.resolve("babel-preset-expo"));
const babel = presetRequire("@babel/core");
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const stub = stubs[specifier];
    if (stub !== undefined) return { url: stub, shortCircuit: true };
    if (specifier === "@/catalog/grid") specifier = "../catalog/grid.ts";
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith("/YtLibraryPicker.tsx")) {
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
let sheet: typeof import("./YtLibraryPicker.tsx");
try {
  sheet = await import("./YtLibraryPicker.tsx");
} finally {
  hooks.deregister();
}

interface Frame {
  readonly actions: readonly {
    readonly label: string;
    readonly disabled: boolean;
    readonly afterwards: () => Promise<boolean>;
  }[];
}

/** From YT Music's picker once its library is read: the frame's props. */
const readPicker = async (): Promise<Frame> => {
  let renderer: ReturnType<typeof create> | undefined;
  await act(async () => {
    renderer = create(createElement(sheet.PickerSheet, { service: "ytMusic", onClosed: () => {} }));
  });
  const frame = renderer?.root.findByType("frame" as never).props as Frame;
  act(() => renderer?.unmount());
  return frame;
};

beforeEach(() => {
  shared.importing = async () => true;
});

test("Import says it started once the import has made its playlists", async () => {
  const { actions } = await readPicker();
  for (const action of actions) {
    assert.equal(action.disabled, false, action.label);
    const { promise, resolve: made } = Promise.withResolvers<boolean>();
    shared.importing = () => promise;
    let started: boolean | undefined;
    void action.afterwards().then((answer) => (started = answer));
    await Promise.resolve();
    assert.equal(started, undefined, "the playlists aren't made yet");
    made(true);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(started, true, action.label);
  }
});

test("an Import that fails says it didn't start", async () => {
  shared.importing = async () => false;
  const { actions } = await readPicker();
  for (const action of actions) assert.equal(await action.afterwards(), false, action.label);
});

test("the loaded library fades into the picker", async () => {
  let renderer: ReturnType<typeof create> | undefined;
  await act(async () => {
    renderer = create(createElement(sheet.PickerSheet, { service: "ytMusic", onClosed: () => {} }));
  });
  try {
    const ready = renderer!.root.findByType("animated" as never);
    assert.equal(typeof ready.props.entering, "function");
    assert.equal(typeof ready.props.exiting, "function");
  } finally {
    act(() => renderer?.unmount());
  }
});
