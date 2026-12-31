import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement, type ComponentType } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const scope = { pushed: [] as string[], read: false, grown: 1 };
Object.assign(globalThis, { __homeStats: scope });

const MODULES = [
  "./HomeStats.tsx",
  "./HomeSectionSpace.tsx",
  "./statsTitleAction.ts",
  "../library/routes.ts",
].map((path) => import.meta.resolve(path));

const [{ HomeStats }] = await loadWithStubs<[typeof import("./HomeStats.tsx")]>(
  [MODULES[0]] as never,
  stubImports(
    MODULES,
    /^(?:react|@wave\/core|@wave\/client\/externalStore|@\/library\/routes|@\/components\/textVariants|\.\/HomeSectionSpace|\.\/statsTitleAction)$/,
    {
      "react-native": {
        View: `"view"`,
        useWindowDimensions: `() => ({ fontScale: globalThis.__homeStats.grown, width: 384 })`,
      },
      "react-native-reanimated": { default: `{ View: "bar" }` },
      "@/localisation/localisation": {
        useLocalisation: `await (async () => {
          const { catalogueOf } = await import(${JSON.stringify(import.meta.resolve("@wave/core"))});
          const localisation = { language: "en", strings: catalogueOf("en") };
          return () => localisation;
        })()`,
      },
      "@/lib/timingRouter": {
        router: `{ push: (href) => globalThis.__homeStats.pushed.push(href) }`,
      },
      "@/motion/pageFlight": { withFlight: `(query) => query + "&flight" ` },
      "@/motion/MotionSwap": { MotionSwap: `"swap"` },
      "@/motion/motionDuration": { useReducedMotion: `() => false` },
      "@/catalog/grid": { CELL: "8", grid: "{ margin: 24 }" },
      "@/catalog/TitledSection": { TitledSection: `"section"` },
      "@/components/Text": { Text: `"text"` },
      "@/native/drawnTextSizes": {
        useDrawnTextSizes: `() => [0, globalThis.__homeStats.grown]`,
      },
      "@/stats/hooks": { useStatsListening: `() => undefined` },
      "./homeOpening": { homePlaceholderHeight: `() => 80` },
      "./homeSnapshot": {
        useSnapshotted: `() => globalThis.__homeStats.read
          ? { period: "week", plays: 0, listenedMs: 63_000_000, spans: Array.from({ length: 7 }, (_, day) => ({
              start: new Date(2026, 11, 21 + day).getTime(),
              listenedMs: 9_000_000,
              plays: 1,
            })) }
          : undefined`,
      },
    },
  ),
);

beforeEach(() => {
  Object.assign(scope, { pushed: [] });
});

const tapTitle = () => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(HomeStats));
  });
  const section = tree.root.findByType("section" as unknown as ComponentType<{ open: unknown }>);
  (section.props.open as { onPress: (event: unknown) => void }).onPress({ nativeEvent: {} });
  act(() => tree.unmount());
};

test("Home's week opens Stats on its seven days, as any page opens", () => {
  scope.read = true;
  tapTitle();
  assert.deepEqual(scope.pushed, ["/library/stats?period=week"]);
});

test("with no week on Home yet, Stats opens on its own period", () => {
  scope.read = false;
  tapTitle();
  assert.deepEqual(scope.pushed, ["/library/stats"]);
});

test("the days' names stay on one line, at large text under the total and no wider than the page", (t) => {
  t.after(() => (scope.grown = 1));
  scope.read = true;
  const chart = (grown: number) => {
    scope.grown = grown;
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(createElement(HomeStats));
    });
    const names = tree.root
      .findAllByType("text" as never)
      .filter(({ props }) => props.variant === "caption");
    const [{ minWidth }] = tree.root
      .findAllByType("view" as never)
      .map(({ props }) => props.style ?? {})
      .filter((style) => style.minWidth !== undefined) as [{ minWidth: number }];
    const size = (names[0]!.props.style?.fontSize as number | undefined) ?? 12 * grown;
    assert.equal(names.length, 7);
    assert.ok(names.every(({ props }) => props.numberOfLines === 1));
    act(() => tree.unmount());
    return { minWidth, size };
  };
  const PAGE = 384 - 2 * 24;
  const usual = chart(1);
  assert.equal(usual.size, 12);
  // Beside "17 h 30 min", 121 dp wide, and the gap.
  assert.ok(usual.minWidth <= PAGE - 121 - 8, String(usual.minWidth));
  assert.ok(chart(1.5).minWidth > PAGE - 121 * 1.5);
  const largest = chart(2);
  assert.ok(largest.minWidth <= PAGE && largest.size > 12 && largest.size < 24);
});
