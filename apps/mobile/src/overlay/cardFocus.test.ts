import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// What closing a card does to the keyboard (#2740), over a stand-in for Android's focus: removing
// the focused field from the window hands the focus to the screen's first field, keyboard and all.

interface Field {
  readonly name: string;
  isConnected: boolean;
  focus: () => void;
  blur: () => void;
}
const phone: { focused: Field | undefined; keyboard: boolean } = {
  focused: undefined,
  keyboard: false,
};
Object.assign(globalThis, { __cardFocusTest: phone });

const field = (name: string): Field => {
  const self: Field = {
    name,
    isConnected: true,
    focus: () => Object.assign(phone, { focused: self, keyboard: true }),
    blur: () => {
      if (phone.focused === self) Object.assign(phone, { focused: undefined, keyboard: false });
    },
  };
  return self;
};

const [overlay, { followCardFocus }] = await loadWithStubs<
  [typeof import("./overlay.ts"), typeof import("./cardFocus.ts")]
>([import.meta.resolve("./overlay.ts"), import.meta.resolve("./cardFocus.ts")], {
  ...nativeStubs(),
  "react-native": stubModule(`
      const phone = globalThis.__cardFocusTest;
      export const AppState = { currentState: "active", addEventListener: () => ({ remove() {} }) };
      export const Keyboard = { isVisible: () => phone.keyboard };
      export const TextInput = { State: { currentlyFocusedInput: () => phone.focused } };
    `),
});

// As the mounted host does.
followCardFocus();

/** The screen's first field, which Android falls back to. */
const find = field("Find in Playlist");

/** Opens a card whose field takes the focus, as `autoFocus` does. */
const openPrompt = (name = "Name") => {
  const input = field(name);
  const handle = overlay.openOverlay({ label: name, align: "top", render: () => null });
  const entry = overlay.hostCards().entries.at(-1)!;
  input.focus();
  return { input, handle, entry };
};
/** The host takes the faded card, and its field, off the window. */
const remove = ({ input, entry }: Pick<ReturnType<typeof openPrompt>, "input" | "entry">) => {
  const held = phone.focused === input;
  input.isConnected = false;
  overlay.removeOverlay(entry.id);
  if (held) find.focus();
};

afterEach(() => {
  for (const { id } of overlay.hostCards().entries) overlay.removeOverlay(id);
  find.isConnected = true;
  Object.assign(phone, { focused: undefined, keyboard: false });
});

const closings = {
  Cancel: ({ handle }: ReturnType<typeof openPrompt>) => handle.close(),
  Back: () => void overlay.dismissTopOverlay(),
  "a tap outside": ({ entry }: ReturnType<typeof openPrompt>) => overlay.dismissOverlay(entry),
};
for (const [how, close] of Object.entries(closings)) {
  test(`${how} leaves the keyboard closed when it was closed before the card`, () => {
    const prompt = openPrompt();
    close(prompt);
    remove(prompt);
    assert.equal(phone.focused, undefined);
    assert.equal(phone.keyboard, false);
  });

  test(`${how} gives the focus back to the field that was being typed in`, () => {
    // Not the screen's first field: Android alone would pick the wrong one.
    const query = field("Second field");
    query.focus();
    const prompt = openPrompt();
    close(prompt);
    remove(prompt);
    assert.equal(phone.focused, query);
    assert.equal(phone.keyboard, true);
  });
}

test("a field that left the screen under the card gets no focus back", () => {
  const query = field("Query");
  query.focus();
  const prompt = openPrompt();
  query.isConnected = false;
  prompt.handle.close();
  remove(prompt);
  assert.equal(phone.focused, undefined);
});

test("a card closing under another leaves the front card's field alone", () => {
  const under = openPrompt("Under");
  const front = openPrompt("Front");
  under.handle.close();
  remove(under);
  assert.equal(phone.focused, front.input);
});
