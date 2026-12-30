import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const native = stubModule(`
  import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
  export const ScrollView = "scroll-view", View = "view", Pressable = "pressable";
  export const ToastAndroid = { show() {} };
  export const Animated = {
    Value: class { constructor(value) { this.value = value; } },
    createAnimatedComponent: component => component,
    timing(value, config) { globalThis.__errorMotions.push(config); return { start() {} }; },
  };
  export const AccessibilityInfo = {
    isReduceMotionEnabled: async () => globalThis.__errorReduced,
    addEventListener: (_, listener) => {
      globalThis.__errorReduceListener = listener;
      return { remove() { globalThis.__errorReduceListener = undefined; } };
    },
  };
`);

const [{ ErrorScreen }] = await loadWithStubs<[typeof import("./ErrorScreen.tsx")]>(
  [import.meta.resolve("./ErrorScreen.tsx")],
  {
    "react-native": native,
    "@/components/Text": stubModule(`
      import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
      export const Text = props => createElement("text", props, props.children);
    `),
    "@/localisation/localisation": stubModule(`
      export const useLocalisation = () => ({ strings: { settings: {
        somethingWentWrong: "Something went wrong", waveNotedWhatHappenedSaveLogs: "Save logs",
        couldntSendTheLogsTryAgain: "Try again", tryAgain: "Try again", saveLogs: "Save logs",
        sendToLeo: "Send to Leo", savedToDownloadsWave: "Saved", couldntSaveTheLogs: "Could not save",
      } } });
    `),
    "./appLog": stubModule(
      `export const saveAppLog = async () => {}; export const exportAppLog = async () => {};`,
    ),
  },
);

test("error actions stay native, accessible buttons and honor live reduced motion", async () => {
  const scope = globalThis as typeof globalThis & {
    __errorMotions: { duration: number; useNativeDriver: boolean }[];
    __errorReduced: boolean;
    __errorReduceListener?: (enabled: boolean) => void;
  };
  scope.__errorMotions = [];
  scope.__errorReduced = true;
  let retries = 0;
  let tree!: ReturnType<typeof create>;
  await act(async () => {
    tree = create(
      createElement(ErrorScreen, {
        retry: () => {
          retries++;
        },
      } as never),
    );
    await Promise.resolve();
  });
  const buttons = tree.root.findAllByType("pressable" as never);
  assert.equal(buttons.length, 3);
  assert.equal(buttons[0]!.props.accessibilityRole, "button");
  await act(() => buttons[0]!.props.onPressIn());
  assert.deepEqual(scope.__errorMotions.at(-1), {
    toValue: 0.65,
    duration: 0,
    useNativeDriver: true,
  });
  await act(() => buttons[0]!.props.onPress());
  assert.equal(
    retries,
    1,
    "keyboard and accessibility activation still use the Pressable onPress path",
  );

  await act(() => scope.__errorReduceListener?.(false));
  await act(() => buttons[0]!.props.onPressOut());
  assert.deepEqual(scope.__errorMotions.at(-1), {
    toValue: 1,
    duration: 140,
    useNativeDriver: true,
  });
  await act(() => tree.unmount());
});
