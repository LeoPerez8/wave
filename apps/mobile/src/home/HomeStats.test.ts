import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement, type ComponentType } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const scope = { pushed: [] as string[], flown: 0, read: false };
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
    /^(?:react|@wave\/core|@wave\/client\/externalStore|@\/library\/routes|\.\/HomeSectionSpace|\.\/statsTitleAction)$/,
    {
      "react-native": {
        View: `"view"`,
        useWindowDimensions: `() => ({ fontScale: 1, width: 400 })`,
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
      "@/motion/pageFlight": { withFlight: `(query) => query` },
      "@/motion/MotionSwap": { MotionSwap: `"swap"` },
      "@/motion/motionDuration": { useReducedMotion: `() => false` },
      "@/catalog/grid": { CELL: "8", grid: "{ margin: 24 }" },
      "@/catalog/TitledSection": { TitledSection: `"section"` },
      "@/components/Text": { Text: `"text"` },
      "@/stats/hooks": { useStatsListening: `() => undefined` },
      "@/stats/weekFlight": {
        useWeekFlight: `() => ({ bar: () => null, fly: () => { globalThis.__homeStats.flown++; } })`,
      },
      "./homeOpening": { homePlaceholderHeight: `() => 80` },
      "./homeSnapshot": {
        useSnapshotted: `() => globalThis.__homeStats.read
          ? { period: "week", plays: 0, listenedMs: 0, spans: [] }
          : undefined`,
      },
    },
  ),
);

beforeEach(() => {
  Object.assign(scope, { pushed: [], flown: 0 });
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

test("Home's week opens Stats on its seven days", () => {
  scope.read = true;
  tapTitle();
  assert.deepEqual(scope.pushed, ["/library/stats?period=week"]);
  assert.equal(scope.flown, 1);
});

test("with no week on Home yet, Stats opens on its own period", () => {
  scope.read = false;
  tapTitle();
  assert.deepEqual(scope.pushed, ["/library/stats"]);
});
