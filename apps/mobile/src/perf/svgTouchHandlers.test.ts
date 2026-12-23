import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { createElement, type ComponentType } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { stubModule } from "./renderHarness.ts";

// #2696: react-native-svg bound some 30 touch handlers to every shape it drew. Wave's patch binds
// them once a shape has a press prop. This loads the package's source, which Metro builds.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const packageJson = createRequire(import.meta.url).resolve("react-native-svg/package.json");
const bundle = await build({
  entryPoints: [fileURLToPath(new URL("src/elements/Path.tsx", `file:///${packageJson}`))],
  bundle: true,
  write: false,
  format: "esm",
  jsx: "automatic",
  logLevel: "silent",
  plugins: [
    {
      name: "stubs",
      setup({ onResolve, onLoad }) {
        onResolve({ filter: /^react(\/.*)?$/ }, ({ path }) => ({
          path: import.meta.resolve(path),
          external: true,
        }));
        onResolve({ filter: /^react-native$|\/fabric\// }, ({ path }) => ({
          path,
          namespace: "stub",
        }));
        onLoad({ filter: /.*/, namespace: "stub" }, ({ path }) => ({
          contents:
            path === "react-native"
              ? `
                const Mixin = {
                  touchableGetInitialState: () => ({ touchable: {} }),
                  touchableHandleStartShouldSetResponder: () => true,
                  touchableHandleResponderTerminationRequest: () => true,
                  touchableHandleResponderGrant() {},
                  touchableHandleResponderMove() {},
                  touchableHandleResponderRelease(event) { this.touchableHandlePress(event); },
                  touchableHandleResponderTerminate() {},
                };
                export const Touchable = { Mixin };
                export const PanResponder = { create: () => ({ panHandlers: {} }) };
                export const processColor = colour => colour;
                export const findNodeHandle = () => null;
                export const Platform = { OS: "android" };
                export const StyleSheet = { flatten: style => style };
              `
              : `export default "NativePath";`,
        }));
      },
    },
  ],
});
const { default: Path } = (await import(stubModule(bundle.outputFiles[0]!.text))) as {
  default: ComponentType<{ d: string; onPress?: (event: unknown) => void }>;
};

const bound = (renderer: ReactTestRenderer) =>
  Object.keys(renderer.root.findByType(Path).instance as object).filter((key) =>
    key.startsWith("touchable"),
  );
const native = (renderer: ReactTestRenderer) =>
  renderer.root.find((node) => (node.type as unknown) === "NativePath").props;

test("a shape binds touch handlers only once it has a press prop, then answers presses", async () => {
  let renderer!: ReactTestRenderer;
  await act(() => {
    renderer = create(createElement(Path, { d: "M0 0h1" }));
  });
  try {
    assert.deepEqual(bound(renderer), [], "a shape nobody presses binds nothing");
    assert.equal(native(renderer).onResponderRelease, undefined);

    const pressed: unknown[] = [];
    const onPress = (event: unknown) => pressed.push(event);
    await act(() => renderer.update(createElement(Path, { d: "M0 0h1", onPress })));
    assert.equal(native(renderer).responsible, true);
    native(renderer).onResponderRelease("lift");
    assert.deepEqual(pressed, ["lift"], "the press prop it gained is called");

    const release = native(renderer).onResponderRelease;
    await act(() => renderer.update(createElement(Path, { d: "M0 0h2", onPress })));
    assert.equal(native(renderer).onResponderRelease, release, "it binds once");
  } finally {
    await act(() => renderer.unmount());
  }
});
