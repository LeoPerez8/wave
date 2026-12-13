import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement, Fragment, Suspense, useLayoutEffect, type ReactNode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { reactCompilerBuilds } from "../perf/reactCompilerBuilds.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// Uniwind is the native boundary. Keep its values mutable to exercise theme changes.
const boundary = `data:text/javascript,${encodeURIComponent(`
  import { useSyncExternalStore } from ${JSON.stringify(import.meta.resolve("react"))};
  let revision = 0;
  const listeners = new Set();
  export const change = (next) => {
    Object.assign(values, next);
    revision++;
    for (const listener of listeners) listener();
  };
  const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
  export let values = { "--color-accent": "#14b7a6", "--color-fill": 42 };
  export const reads = [];
  export const useCSSVariable = (names) => {
    useSyncExternalStore(subscribe, () => revision);
    reads.push(names);
    return Array.isArray(names) ? names.map(name => values[name]) : values[names];
  };
`)}`;
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    return specifier === "uniwind"
      ? { url: boundary, shortCircuit: true }
      : nextResolve(specifier, context);
  },
});
const { useThemeColor, useThemeColorSource } = await import("./useThemeColor.ts");
const { THEME_COLOUR_NAMES } = await import("@wave/core");
const native = await import(boundary);
hooks.deregister();

/** The root layout's part: the source first, then what it renders. */
function Root({ children }: { children?: ReactNode }) {
  useThemeColorSource();
  return createElement(Fragment, null, children);
}

/** react-freeze's suspender: a frozen subtree keeps its tree and renders nothing until shown. */
const never = new Promise<never>(() => {});
function Freeze({ frozen, children }: { frozen: boolean; children?: ReactNode }) {
  if (frozen) throw never;
  return createElement(Fragment, null, children);
}

test("a mounted tuple stays stable when other readers cycle through the cache", () => {
  const answers: string[][] = [];
  function Probe() {
    answers.push(useThemeColor(["fill", "accent"]));
    return null;
  }
  function Other({ size }: { size: number }) {
    useThemeColor(Array<"accent">(size).fill("accent"));
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(
        createElement(
          Root,
          null,
          createElement(Probe),
          ...Array.from({ length: 70 }, (_, i) => createElement(Other, { key: i, size: i + 1 })),
        ),
      );
    });
    act(() => native.change({ "--color-background": "#123456" }));
    assert.equal(answers.length, 1);
  } finally {
    act(() => renderer?.unmount());
  }
});

test("reads several native colours together, preserving order and transparent fallbacks", () => {
  native.change({ "--color-accent": "#14b7a6" });
  let colors: readonly string[] = [];
  function Probe() {
    const current = useThemeColor(["accent", "fill", "tertiary", "accent"]);
    useLayoutEffect(() => {
      colors = current;
    });
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(createElement(Root, null, createElement(Probe)));
    });
    assert.deepEqual(colors, ["#14b7a6", "transparent", "transparent", "#14b7a6"]);
    act(() => native.change({ "--color-accent": "#11695f" }));
    assert.equal(colors[0], "#11695f");
  } finally {
    act(() => renderer?.unmount());
  }
});

test("keeps the scalar API and accepts readonly tuples or an empty batch", () => {
  native.change({ "--color-accent": "#14b7a6" });
  let scalar = "";
  let missing = "";
  let tuple: [string, string] = ["", ""];
  let empty: [] = [];
  function Probe() {
    const currentScalar = useThemeColor("accent");
    const currentMissing = useThemeColor("tertiary");
    const currentTuple: [string, string] = useThemeColor(["accent", "fill"] as const);
    const currentEmpty: [] = useThemeColor([]);
    useLayoutEffect(() => {
      scalar = currentScalar;
      missing = currentMissing;
      tuple = currentTuple;
      empty = currentEmpty;
    });
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(createElement(Root, null, createElement(Probe)));
    });
    assert.equal(scalar, "#14b7a6");
    assert.equal(missing, "transparent");
    assert.deepEqual(tuple, ["#14b7a6", "transparent"]);
    assert.deepEqual(empty, []);
  } finally {
    act(() => renderer?.unmount());
  }
});

test("only readers whose resolved colours change render during previews and scheme switches", () => {
  native.change({ "--color-accent": "#111111", "--color-background": "#ffffff" });
  const grounds: string[] = [];
  const pairs: string[][] = [];
  const accents: string[] = [];
  function Ground() {
    grounds.push(useThemeColor("background"));
    return null;
  }
  function Pair() {
    pairs.push(useThemeColor(["background", "secondary"]));
    return null;
  }
  function Accent() {
    accents.push(useThemeColor("accent"));
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(
        createElement(
          Root,
          null,
          createElement(Ground),
          createElement(Pair),
          createElement(Accent),
        ),
      );
    });
    act(() => native.change({ "--color-accent": "#cc3344" }));
    act(() => native.change({ "--color-accent": "#111111" }));
    assert.deepEqual(grounds, ["#ffffff"]);
    assert.deepEqual(pairs, [["#ffffff", "transparent"]]);
    assert.deepEqual(accents, ["#111111", "#cc3344", "#111111"]);
    act(() => native.change({ "--color-background": "#000000", "--color-secondary": "#bbbbbb" }));
    assert.deepEqual(grounds, ["#ffffff", "#000000"]);
    assert.deepEqual(pairs.at(-1), ["#000000", "#bbbbbb"]);
    assert.equal(accents.length, 3);
    act(() => native.change({ "--color-secondary": "#dddddd" }));
    assert.equal(grounds.length, 2);
    assert.equal(pairs.length, 3);
    assert.deepEqual(pairs.at(-1), ["#000000", "#dddddd"]);
  } finally {
    act(() => renderer?.unmount());
  }
});

test("only the root follows Uniwind, reading every token once per render", () => {
  native.change({ "--color-accent": "#14b7a6" });
  function Probe() {
    useThemeColor(["accent", "fill"]);
    useThemeColor("tertiary");
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  try {
    native.reads.length = 0;
    act(() => {
      renderer = create(
        createElement(Root, null, createElement(Probe), createElement(Probe), createElement(Probe)),
      );
    });
    assert.deepEqual(native.reads, [THEME_COLOUR_NAMES.map((name) => `--color-${name}`)]);
  } finally {
    act(() => renderer?.unmount());
  }
});

test("a frozen reader keeps its colour, and shows the theme it missed when it shows again", () => {
  native.change({ "--color-accent": "#14b7a6" });
  let colour = "";
  let renders = 0;
  function Probe() {
    renders++;
    const current = useThemeColor("accent");
    useLayoutEffect(() => {
      colour = current;
    });
    return null;
  }
  const tree = (frozen: boolean) =>
    createElement(
      Root,
      null,
      createElement(
        Suspense,
        { fallback: null },
        createElement(Freeze, { frozen }, createElement(Probe)),
      ),
    );
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(tree(false));
    });
    assert.equal(colour, "#14b7a6");
    act(() => renderer?.update(tree(true)));
    const frozenAt = renders;
    act(() => native.change({ "--color-accent": "#11695f" }));
    assert.equal(colour, "#14b7a6");
    act(() => renderer?.update(tree(false)));
    assert.equal(colour, "#11695f");
    assert.ok(renders > frozenAt);
  } finally {
    act(() => renderer?.unmount());
  }
});

test("a reader shown again without a theme change renders nothing and keeps its colour", () => {
  native.change({ "--color-accent": "#14b7a6" });
  let colour = "";
  let renders = 0;
  function Probe() {
    renders++;
    const current = useThemeColor("accent");
    useLayoutEffect(() => {
      colour = current;
    });
    return null;
  }
  // The probe's element stays the same, so React re-renders it only if its own state changes.
  const probe = createElement(Probe);
  const tree = (frozen: boolean) =>
    createElement(
      Root,
      null,
      createElement(Suspense, { fallback: null }, createElement(Freeze, { frozen }, probe)),
    );
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(tree(false));
    });
    act(() => renderer?.update(tree(true)));
    const before = renders;
    act(() => renderer?.update(tree(false)));
    assert.equal(renders, before);
    assert.equal(colour, "#14b7a6");
  } finally {
    act(() => renderer?.unmount());
  }
});

test("a mounted reader follows a theme change as the React Compiler builds it too (#1786)", async () => {
  const builds = await reactCompilerBuilds<typeof import("./useThemeColor.ts")>(
    import.meta.resolve("./useThemeColor.ts"),
    { uniwind: boundary },
    true,
  );
  for (const [name, build] of Object.entries(builds)) {
    native.change({ "--color-accent": "#14b7a6" });
    let colour = "";
    function Source({ children }: { children?: ReactNode }) {
      build.useThemeColorSource();
      return createElement(Fragment, null, children);
    }
    function Probe() {
      const current = build.useThemeColor("accent");
      useLayoutEffect(() => {
        colour = current;
      });
      return null;
    }
    let renderer: ReactTestRenderer | undefined;
    try {
      act(() => {
        renderer = create(createElement(Source, null, createElement(Probe)));
      });
      assert.equal(colour, "#14b7a6", name);
      act(() => native.change({ "--color-accent": "#11695f" }));
      assert.equal(colour, "#11695f", name);
    } finally {
      act(() => renderer?.unmount());
    }
  }
});
