import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { makeExternalStore } from "@wave/client/externalStore";

import { flightStubs, phone } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

// The rest of the likeliest artist's name, offered after what is typed and written in only by a
// tap or a swipe.

interface Swipe {
  enabled: boolean;
  onDeactivate: (event: { translationX: number; canceled: boolean }) => void;
}
const keyboard = { converts: false, asked: 0, swipe: null as Swipe | null };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __completion: keyboard });

const url = import.meta.resolve("./SearchField.tsx");
const own = import.meta.resolve("./ArtistCompletion.tsx");
const [{ SearchField }] = await loadWithStubs<
  [typeof import("./SearchField.tsx"), typeof import("./ArtistCompletion.tsx")]
>([url, own], {
  ...flightStubs,
  ...stubImports([url, own], /^react$|^@wave\/|ArtistCompletion$|useTypedText$/, {
    "@/catalog/grid": { CELL: "8", grid: "{ row: 48, stateCell: 32 }" },
    "@/localisation/localisation": {
      useLocalisation:
        "() => ({ strings: { playbackText: { completeWithValue: name => `Complete with ${name}` } } })",
      currentLocalisation: "() => ({ strings: { playbackText: {} } })",
    },
    "@/components/TextField": { TextField: '"field"' },
    "@/components/Text": { Text: '"words"' },
    "@/components/textVariants": { textStyle: "() => ({})" },
    "@/components/IconButton": { IconButton: '"button"' },
    "@/motion/Crossfade": { Crossfade: "({ children }) => children" },
    "@/motion/FlightLayer": {
      FlightEnd: "({ children }) => children",
      useFlightAway: "() => false",
      useFlightProgress: "() => ({ get: () => 1 })",
    },
    "@/motion/Press": { Press: '"press"' },
    "./glyphFlight": { FieldGlyph: "() => null" },
  }),
  ...flightStubs,
  "react-native-gesture-handler": stubModule(`
    export const GestureDetector = ({ children }) => children;
    export const usePanGesture = config => { globalThis.__completion.swipe = config; return config; };
  `),
  "@/native/waveNative": stubModule(`
    export const WaveNative = { keyboardConverts: async () => {
      globalThis.__completion.asked++;
      return globalThis.__completion.converts;
    } };
  `),
});

const completions = makeExternalStore<string | null>(null);
let tree: ReactTestRenderer;
let value: string;

const draw = () =>
  createElement(SearchField, {
    value,
    onChange: (text: string) => {
      value = text;
    },
    completions,
  });
const field = () => tree.root.findByType("field" as never);
const offer = (): string | null =>
  tree.root.findAllByType("press" as never)[0]?.props.accessibilityLabel ?? null;
const redraw = () => act(async () => tree.update(draw()));
const type = async (text: string) => {
  await act(async () => {
    field().props.onChangeText(text);
    select(text.length);
  });
  await redraw();
};
const select = (start: number, end = start) =>
  field().props.onSelectionChange({ nativeEvent: { selection: { start, end } } });
const pass = (ms: number) =>
  act(async () => {
    Array.from(phone.running.values()).forEach((tick) => tick(ms));
  });

beforeEach(async () => {
  phone.scale = 1;
  phone.running.clear();
  Object.assign(keyboard, { converts: false, asked: 0 });
  completions.set("Linkin Park");
  value = "";
  await act(async () => {
    tree = create(draw());
  });
  await act(async () => field().props.onFocus());
});
afterEach(() => act(async () => tree.unmount()));

test("the rest of the name is offered as it's typed, and never written by itself", async () => {
  assert.equal(offer(), null);
  await type("lin");
  assert.equal(offer(), "Complete with Linkin Park");
  assert.equal(value, "lin");
  await type("lil");
  assert.equal(offer(), null);
});

test("a tap writes the name in, its rest turning to ink over the field", async () => {
  await type("lin");
  await act(async () => tree.root.findByType("press" as never).props.onPress());
  await redraw();
  assert.equal(value, "Linkin Park");
  assert.equal(offer(), null);
  const unseen = () => [field().props.style].flat(2).some((style) => style?.color !== undefined);
  assert.equal(unseen(), true);
  await pass(300);
  assert.equal(unseen(), false);
});

test("a swipe right takes it, and a short or cancelled one doesn't", async () => {
  await type("lin");
  const swipe = async (translationX: number, canceled = false) => {
    assert.equal(keyboard.swipe!.enabled, true);
    await act(async () => keyboard.swipe!.onDeactivate({ translationX, canceled }));
    await redraw();
  };
  await swipe(20);
  await swipe(80, true);
  assert.equal(value, "lin");
  await swipe(80);
  assert.equal(value, "Linkin Park");
  assert.equal(keyboard.swipe!.enabled, false);
});

test("it hides with a selection, with the caret inside the text and without the keyboard", async () => {
  await type("lin");
  await act(async () => select(1));
  assert.equal(offer(), null);
  await act(async () => select(3));
  assert.notEqual(offer(), null);
  await act(async () => select(0, 3));
  assert.equal(offer(), null);
  await act(async () => select(3));
  await act(async () => field().props.onBlur());
  assert.equal(offer(), null);
});

test("deleting a letter keeps it, though Android moves the caret first", async () => {
  await type("link");
  await act(async () => {
    select(3);
    field().props.onChangeText("lin");
  });
  await redraw();
  assert.equal(offer(), "Complete with Linkin Park");
});

test("it waits for a keyboard that is drafting other letters", async () => {
  keyboard.converts = true;
  await type("lin");
  assert.equal(offer(), null);
  keyboard.converts = false;
  await type("link");
  assert.notEqual(offer(), null);
});

test("the keyboard is asked nothing while there is no name to offer", async () => {
  await type("xyz");
  assert.equal(keyboard.asked, 0);
});

test("with Remove animations the name is simply there", async () => {
  phone.scale = 0;
  await type("lin");
  await act(async () => tree.root.findByType("press" as never).props.onPress());
  await redraw();
  assert.equal(value, "Linkin Park");
  assert.equal(
    [field().props.style].flat(2).some((style) => style?.color !== undefined),
    false,
  );
});
