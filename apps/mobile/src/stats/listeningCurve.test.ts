import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { listeningSpans } from "@wave/core";
import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

const opened: number[] = [];
const settings = { reduced: true };
Object.assign(globalThis, {
  __curveSettings: settings,
  IS_REACT_ACT_ENVIRONMENT: true,
  __curveOpened: opened,
});
const url = import.meta.resolve("./StatsTotal.tsx");
const curve = import.meta.resolve("./ListeningCurve.tsx");
const [{ StatsTotal }] = await loadWithStubs<[typeof import("./StatsTotal.tsx")]>([url], {
  ...stubImports([url, curve], /^(?:react|@wave\/core|\.\/ListeningCurve)$/, {
    "react-native": {
      Platform: '{OS:"web"}',
      View: '"view"',
      useWindowDimensions: "()=>({width:360,fontScale:1})",
    },
    "@/catalog/grid": { CELL: "8", grid: "{margin:24}" },
    "@/catalog/TitledSection": { TitledSection: '"section"' },
    "@/components/Text": { Text: '"text"' },
    "@/library/routes": { openHistoryAt: "id=>globalThis.__curveOpened.push(id)" },
    "@/motion/Press": { Press: '"press"' },
    "@/motion/MotionSlot": { MotionSlot: '"slot"' },
    "@/motion/motionDuration": {
      useReducedMotion: "()=>globalThis.__curveSettings.reduced",
      motionDuration: "v=>v",
    },
    "@/theme/useThemeColor": { useThemeColor: '()=>"grey"' },
    "@/localisation/localisation": {
      useLocalisation: `await (async()=>{const {catalogueOf}=await import(${JSON.stringify(import.meta.resolve("@wave/core"))});return ()=>({language:"en",strings:catalogueOf("en")})})()`,
    },
    "./ChartParts": { ChartAxis: '"axis"' },
  }),
  "react-native-reanimated": stubModule(
    'export default { View: "rolling" }; export const FadeInDown={ duration:ms=>ms },FadeOutUp=FadeInDown;',
  ),
  "react-native-svg": stubModule(
    'export default "svg"; export const Path="path",Defs="defs",LinearGradient="gradient",Stop="stop",Circle="circle",Line="line",Rect="rect"',
  ),
});
test("drag and hover inspect the curve without opening history, then release and exit restore totals", async () => {
  const spans = listeningSpans("week", new Date(2026, 11, 25).getTime(), null).map((s, i) => ({
    ...s,
    listenedMs: i * 60000,
    latestPlayId: i || null,
  }));
  let r!: ReactTestRenderer;
  await act(() => {
    r = create(
      createElement(StatsTotal, {
        listening: { period: "week", spans, plays: 6, listenedMs: 21 * 60000 },
      }),
    );
  });
  const press = () => r.root.find((node) => String(node.type) === "press").props;
  const event = (locationX: number) => ({
    nativeEvent: {
      locationX,
      locationY: 50,
      offsetX: locationX,
      offsetY: 50,
      pointerType: "mouse",
    },
  });
  const title = () => r.root.find((node) => String(node.type) === "section").props.title;
  const initial = title();
  try {
    await act(() => press().onTouchStart(event(10)));
    await act(() => press().onTouchMove(event(170)));
    assert.equal(title(), "Tuesday, December 22");
    assert.ok(r.root.findByProps({ accessibilityLabel: "Through this day, 6 minutes" }));
    await act(() => {
      press().onTouchEnd();
      press().onPress();
    });
    assert.equal(title(), initial);
    assert.deepEqual(opened, []);
    await act(() => press().onTouchStart(event(170)));
    await act(() => {
      press().onTouchEnd();
      press().onPress();
    });
    assert.deepEqual(opened, [3]);
    await act(() => press().onTouchStart(event(10)));
    await act(() => press().onTouchCancel());
    assert.equal(title(), initial);
    const target = () =>
      r.root.find((node) => String(node.type) === "view" && !!node.props.onPointerLeave).props;
    await act(() => target().onPointerMove(event(170)));
    assert.equal(title(), "Tuesday, December 22");
    await act(() => target().onPointerLeave());
    assert.equal(title(), initial);
    const finger = { nativeEvent: { pointerType: "touch", offsetX: 170, offsetY: 50 } };
    await act(() => target().onPointerDown(finger));
    assert.equal(title(), "Tuesday, December 22");
    await act(() =>
      target().onPointerMove({ nativeEvent: { ...finger.nativeEvent, offsetX: 240 } }),
    );
    assert.equal(title(), "Thursday, December 24");
    await act(() => target().onPointerUp(finger));
    assert.equal(title(), initial);
    await act(() => target().onAccessibilityAction({ nativeEvent: { actionName: "bar-5" } }));
    assert.deepEqual(opened, [3, 5]);
  } finally {
    await act(() => r.unmount());
  }
});

test("a 360 dp phone rolls digits unless motion is reduced", async () => {
  const spans = listeningSpans("week", new Date(2026, 11, 25).getTime(), null).map((s, i) => ({
    ...s,
    listenedMs: i * 60000,
    latestPlayId: i || null,
  }));
  const listening = { period: "week" as const, spans, plays: 6, listenedMs: 21 * 60000 };
  let r!: ReactTestRenderer;
  settings.reduced = false;
  try {
    await act(() => {
      r = create(createElement(StatsTotal, { listening }));
    });
    const animated = () => r.root.findAll((n) => String(n.type) === "rolling");
    assert.equal(animated().length, 4);
    settings.reduced = true;
    await act(() => {
      r.update(createElement(StatsTotal, { listening: { ...listening } }));
    });
    assert.equal(animated().length, 0);
  } finally {
    settings.reduced = true;
    await act(() => r.unmount());
  }
});
