import assert from "node:assert/strict";
import { test } from "node:test";
import { registerHooks } from "node:module";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

type Harness = {
  focus: unknown[][];
  mixes: unknown[][];
  queue: unknown[][];
  sections: string[];
  artistValue: { kind: string };
  queueValue: { shown: { kind: string } };
};

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const h: Harness = {
  focus: [],
  mixes: [],
  queue: [],
  sections: [],
  artistValue: { kind: "artist" },
  queueValue: { shown: { kind: "queue" } },
};
Object.assign(globalThis, { __homeDiscoverRows: h });
const harness = `globalThis.__homeDiscoverRows`;
const stub = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (!context.parentURL?.includes("/homeDiscoverRows.ts")) return next(specifier, context);
    if (specifier === "./discoverMixes.ts")
      return {
        url: stub(
          `const h = ${harness}; export const useDiscoverMixesFocus = (...a) => { h.focus.push(a); }; export const useDiscoverMixes = (...a) => { h.mixes.push(a); return h.artistValue; };`,
        ),
        shortCircuit: true,
      };
    if (specifier === "./magicQueueSection.ts")
      return {
        url: stub(
          `const h = ${harness}; export const useMagicQueueSection = (...a) => { h.queue.push(a); return h.queueValue; };`,
        ),
        shortCircuit: true,
      };
    if (specifier === "./homeArrangementSetting.ts")
      return {
        url: stub(
          `const h = ${harness}; export const useHomeArrangement = () => ({ sections: h.sections, discoverRows: ["magic-queue", "artist-mixes"].filter((id) => h.sections.includes(id) || (id === "artist-mixes" && h.sections.includes("most-played"))) });`,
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

/** Renders a Home whose sections each read their slice, and returns what each received. */
const renderHome = (sections: string[]) => {
  Object.assign(h, { focus: [], mixes: [], queue: [], sections });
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
      sections.includes("magic-queue") && createElement(Section, { value: rows.magicQueue }),
      sections.includes("artist-mixes") && createElement(Section, { value: rows.artistMixes }),
    );
  }
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(createElement(Home));
  });
  act(() => renderer?.unmount());
  return received;
};

test("Home computes its shared mix rows once for both section consumers", () => {
  const received = renderHome(["magic-queue", "artist-mixes"]);
  assert.deepEqual([h.focus.length, h.mixes.length, h.queue.length], [1, 1, 1]);
  assert.deepEqual(received, [h.queueValue, h.artistValue]);
});

test("Magic Queue keeps its focus and rows with Artist mixes hidden", () => {
  const received = renderHome(["magic-queue"]);
  assert.equal(h.focus[0]?.[0], true);
  assert.equal(h.queue[0]?.[0], true);
  // Artist mixes isn't drawn, so nothing of it is fetched ahead.
  assert.equal(h.mixes[0]?.[3], false);
  assert.deepEqual(received, [h.queueValue]);
});

test("Artist mixes keeps its focus and rows with Magic Queue hidden", () => {
  const received = renderHome(["artist-mixes"]);
  assert.equal(h.focus[0]?.[0], true);
  assert.deepEqual(h.mixes[0]?.slice(2), [true, true]);
  assert.equal(h.queue[0]?.[0], false);
  assert.deepEqual(received, [h.artistValue]);
});

test("with neither row on Home, nothing focuses or builds", () => {
  renderHome(["recently-added"]);
  assert.equal(h.focus[0]?.[0], false);
  assert.deepEqual(h.mixes[0]?.slice(2), [false, false]);
  assert.equal(h.queue[0]?.[0], false);
});

test("Most played offers artist mixes without prefetching the hidden shelf", () => {
  renderHome(["most-played"]);
  assert.equal(h.focus[0]?.[0], true);
  assert.deepEqual(h.mixes[0]?.slice(2), [true, false]);
  assert.equal(h.queue[0]?.[0], false);
});
