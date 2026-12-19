import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/"))
      specifier = new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href;
    if (specifier.startsWith(".") && existsSync(new URL(`${specifier}.ts`, context.parentURL)))
      specifier += ".ts";
    return nextResolve(specifier, context);
  },
});
const { SELECT_TO_HERE, selectToHereIn, withSelectToHere } = await import("./selectToHere.ts");
const { currentSelection, endSelection, setSelectionOf, startSelection } =
  await import("./selection.ts");
hooks.deregister();

const owner = {};
const keyOf = (row: string) => row;
const select = (...keys: string[]) => {
  startSelection(owner, { items: () => [], keyOf, target: () => null }, keys[0]!);
  for (const key of keys.slice(1))
    setSelectionOf(owner, { keys: new Set([...currentSelection().keys, key]) });
};
const set = (selection: { keys: ReadonlySet<string> }) => setSelectionOf(owner, selection);

test("Select to here checks from the last checked row in the list's order, and says the count", () => {
  select("b");
  const count = selectToHereIn({ rows: ["a", "b", "c", "d", "e"], keyOf, item: "d", set });
  assert.deepEqual([...currentSelection().keys], ["b", "c", "d"]);
  assert.equal(count, 3);
  endSelection();
});

test("a search's rows are the order: hidden rows between stay unchecked", () => {
  select("a");
  const count = selectToHereIn({ rows: ["a", "c", "e"], keyOf, item: "e", set });
  assert.deepEqual([...currentSelection().keys], ["a", "c", "e"]);
  assert.equal(count, 3);
  endSelection();
});

test("rows the list can't check are passed over", () => {
  select("a");
  selectToHereIn({
    rows: ["a", "b", "c"],
    keyOf,
    canCheck: (row) => row !== "b",
    item: "c",
    set,
  });
  assert.deepEqual([...currentSelection().keys], ["a", "c"]);
  endSelection();
});

test("the action joins a row's other TalkBack actions only with a label", () => {
  const moves = [{ name: "moveUp", label: "Move up" }];
  assert.equal(withSelectToHere(moves, undefined), moves);
  assert.deepEqual(withSelectToHere(moves, "Select to here"), [
    ...moves,
    { name: SELECT_TO_HERE, label: "Select to here" },
  ]);
});
