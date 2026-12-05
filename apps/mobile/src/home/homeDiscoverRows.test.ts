import assert from "node:assert/strict";
import { test } from "node:test";
import { registerHooks } from "node:module";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(globalThis, {
  __homeDiscoverRows: {
    focus: 0,
    mixes: 0,
    queue: 0,
    artistValue: { kind: "artist" },
    queueValue: { shown: { kind: "queue" } },
  },
});
const state = globalThis as typeof globalThis & {
  __homeDiscoverRows: {
    focus: number;
    mixes: number;
    queue: number;
    artistValue: { kind: string };
    queueValue: { shown: { kind: string } };
  };
};
const harness = `globalThis.__homeDiscoverRows`;
const stub = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (!context.parentURL?.includes("/homeDiscoverRows.ts")) return next(specifier, context);
    if (specifier === "./discoverMixes.ts")
      return {
        url: stub(
          `const h = ${harness}; export const useDiscoverMixesFocus = () => { h.focus++; }; export const useDiscoverMixes = () => { h.mixes++; return h.artistValue; };`,
        ),
        shortCircuit: true,
      };
    if (specifier === "./magicQueueSection.ts")
      return {
        url: stub(
          `const h = ${harness}; export const useMagicQueueSection = () => { h.queue++; return h.queueValue; };`,
        ),
        shortCircuit: true,
      };
    if (specifier === "./homeArrangement.ts")
      return {
        url: stub(
          `export const useHomeArrangement = () => ({ sections: ["magic-queue", "artist-mixes"], discoverRows: ["magic-queue", "artist-mixes"] });`,
        ),
        shortCircuit: true,
      };
    if (specifier === "./homeOpening.ts")
      return {
        url: stub(`export const homeOpeningState = () => ({ played: true, empty: false });`),
        shortCircuit: true,
      };
    if (specifier === "@/settings/ytMusic")
      return { url: stub(`export const useYtMusicEnabled = () => true;`), shortCircuit: true };
    return next(specifier, context);
  },
});
const { useHomeDiscoverRows } = await import(`./homeDiscoverRows.ts?test=${Date.now()}`);
hooks.deregister();

test("Home computes its shared mix rows once for both section consumers", () => {
  Object.assign(state.__homeDiscoverRows, { focus: 0, mixes: 0, queue: 0 });
  const received: unknown[] = [];
  function Section({ value }: { readonly value: unknown }) {
    received.push(value);
    return createElement("span");
  }
  function Home() {
    const rows = useHomeDiscoverRows({});
    return createElement(
      "div",
      null,
      createElement(Section, { value: rows.magicQueue }),
      createElement(Section, { value: rows.artistMixes }),
    );
  }
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(createElement(Home));
    });
    assert.deepEqual(
      [
        state.__homeDiscoverRows.focus,
        state.__homeDiscoverRows.mixes,
        state.__homeDiscoverRows.queue,
      ],
      [1, 1, 1],
    );
    assert.deepEqual(received, [
      state.__homeDiscoverRows.queueValue,
      state.__homeDiscoverRows.artistValue,
    ]);
  } finally {
    act(() => renderer?.unmount());
  }
});
