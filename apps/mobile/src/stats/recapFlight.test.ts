import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement, useLayoutEffect } from "react";
import { act, create } from "react-test-renderer";

import { flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const scope = { ready: true };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __recapFlight: scope });
const [
  { useRecapFlight, POSTER_PART },
  { FlightEnd, FlightLayer },
  { FlightStage },
  { withFlight },
  { endFlight, flights },
] = await loadWithStubs<
  [
    typeof import("./recapFlight.tsx"),
    typeof import("../motion/FlightLayer.tsx"),
    typeof import("../motion/flightScene.tsx"),
    typeof import("../motion/pageFlight.ts"),
    typeof import("../motion/flight.ts"),
  ]
>(
  [
    "./recapFlight.tsx",
    "../motion/FlightLayer.tsx",
    "../motion/flightScene.tsx",
    "../motion/pageFlight.ts",
    "../motion/flight.ts",
  ].map((path) => import.meta.resolve(path)) as never,
  {
    ...flightStubs,
    "expo-router": stubModule("export const useLocalSearchParams = () => ({});"),
    "@/components/Text": stubModule(`export const Text = "Text";`),
    "@/library/routes": stubModule(`export const recapSubject = () => "recap";`),
    "./preparedRecap": stubModule(
      "export const preparedRecap = () => (globalThis.__recapFlight.ready ? {} : undefined);",
    ),
  },
);

const period = { kind: "month", year: 2026, month: 12 } as const;
const window = { left: 0, top: 0, right: 384, bottom: 832 };
let poster = { left: 12, top: 80, right: 372, bottom: 720 };
const face = { art: createElement("art"), words: createElement("words") };

const mount = async () => {
  let fly!: () => void;
  let away = false;
  let flight = "";
  function Home() {
    const own = useRecapFlight(period, "December", "#fff", face);
    useLayoutEffect(() => {
      fly = own.fly;
      away = own.away;
    });
    return createElement(
      "home",
      null,
      createElement("card", { ref: own.card as never }),
      createElement("headline", { ref: own.title as never }),
    );
  }
  const app = () =>
    createElement(
      "app",
      null,
      createElement(Home),
      flight !== "" && [
        createElement(FlightStage, { key: "stage", flight }),
        createElement(FlightEnd, { key: "poster", flight, part: POSTER_PART, stays: true }),
      ],
      createElement(FlightLayer),
    );
  let tree!: ReturnType<typeof create>;
  await act(async () => {
    tree = create(app(), {
      createNodeMock: ({ type, props }) => {
        const { style } = props as { style?: unknown };
        const first = (Array.isArray(style) ? style[0] : undefined) as { width?: number };
        return viewAt(() =>
          type === ("card" as never)
            ? { left: 24, top: 120, right: 360, bottom: 312 }
            : type === ("headline" as never)
              ? { left: 40, top: 200, right: 300, bottom: 264 }
              : first?.width === 384
                ? window
                : poster,
        );
      },
    });
  });
  const show = async (key: string) => {
    flight = key;
    await act(async () => tree.update(app()));
  };
  return {
    tree,
    tap: async () => {
      act(() => fly());
      await show(decodeURIComponent(withFlight("", "recap").slice("?flight=".length)));
      return flight;
    },
    close: () => show(""),
    away: () => away,
    art: () => tree.root.findAllByType("art" as never).length,
  };
};
const pass = (ms: number) =>
  act(async () => {
    for (const run of phone.running.values()) run(ms);
  });
beforeEach(() => {
  phone.scale = 1;
  scope.ready = true;
  poster = { left: 12, top: 80, right: 372, bottom: 720 };
  for (const key of flights.get().keys()) endFlight(key);
});

test("the card grows into the poster and comes home as the Recap closes, even half way", async () => {
  const { tree, tap, close, away, art } = await mount();
  const key = await tap();
  assert.equal(art(), 1);
  assert.equal(away(), true);
  await pass(350);
  await close();
  assert.equal(flights.get().get(key)?.progress.get(), 0.5, "it turns round where it was");
  await pass(350);
  assert.equal(art(), 0);
  assert.equal(away(), false);
  await act(async () => tree.unmount());
});

test("closing from another poster leaves the card where it is", async () => {
  const { tree, tap, close, away } = await mount();
  await tap();
  await pass(700);
  poster = { ...poster, left: -372, right: -12 };
  await close();
  assert.equal(away(), false);
  assert.equal(flights.get().size, 0);
  await act(async () => tree.unmount());
});

test("a Recap still being read, or no animations, opens as usual", async () => {
  const { tree, tap } = await mount();
  scope.ready = false;
  assert.equal(await tap(), "");
  scope.ready = true;
  phone.scale = 0;
  assert.equal(await tap(), "");
  await act(async () => tree.unmount());
});
