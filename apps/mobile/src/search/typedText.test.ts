import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useLayoutEffect, useState } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { LegendList } from "../perf/phoneLegendList.ts";
import { useTypedText } from "./useTypedText.ts";

/** Every text the field was given, each of which React Native writes over what was typed. */
let given: string[] = [];
let type: (text: string) => void;
let own: (text: string) => void;

function Field({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const [shown, change] = useTypedText(value, onChange);
  // React Native's own field draws again on each letter, whatever its owner does.
  const [, setCount] = useState(0);
  useLayoutEffect(() => {
    given.push(shown);
  });
  useLayoutEffect(() => {
    type = (text) => {
      change(text);
      setCount((count) => count + 1);
    };
  }, [change]);
  return null;
}

/** Find in artist's place: a row of the list its words narrow. */
function Page() {
  const [query, setQuery] = useState("");
  useLayoutEffect(() => {
    own = setQuery;
  }, []);
  return createElement(LegendList<string>, {
    data: ["find", "song"],
    keyExtractor: (row) => row,
    estimatedItemSize: 56,
    extraData: query,
    renderItem: ({ item }) =>
      item === "find" ? createElement(Field, { value: query, onChange: setQuery }) : null,
  });
}

test("a field in a list's row is never given a text from before the last letter (#3358)", async () => {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(createElement(Page));
  });
  try {
    for (const text of ["a", "ab", "a", "", "a", ""]) {
      given = [];
      await act(async () => type(text));
      assert.deepEqual([...new Set(given)], [text]);
    }
    // Two letters before the list has drawn its rows for the first.
    given = [];
    await act(async () => {
      type("a");
      type("ab");
    });
    assert.deepEqual([...new Set(given)], ["ab"]);
    // The owner's own change shows: another tab empties Find.
    await act(async () => own(""));
    assert.equal(given.at(-1), "");
    await act(async () => own("ab"));
    assert.equal(given.at(-1), "ab");
  } finally {
    await act(async () => tree.unmount());
  }
});
