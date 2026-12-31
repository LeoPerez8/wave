import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { listeningSpans } from "@wave/core";
import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

const opened: number[] = [];
const settings = { reduced: true, os: "web", changes: 0, fontScale: 1 };
Object.assign(globalThis, {
  __curveSettings: settings,
  IS_REACT_ACT_ENVIRONMENT: true,
  __curveOpened: opened,
});
const url = import.meta.resolve("./StatsTotal.tsx");
const curve = import.meta.resolve("./ListeningCurve.tsx");
const [{ StatsTotal }] = await loadWithStubs<[typeof import("./StatsTotal.tsx")]>([url], {
  ...stubImports(
    [url, curve, import.meta.resolve("./CurveFill.tsx")],
    /^(?:react|@wave\/core|\.\/ListeningCurve|\.\/chartActions|\.\/CurveFill|\.\/curveGeometry)$/,
    {
      "@/motion/FlightLayer": { FlightEnd: '"flightEnd"' },
      "./weekFlight": { CURVE_PART: '"curve"' },
      "react-native": {
        Platform: "{get OS(){return globalThis.__curveSettings.os}}",
        View: '"view"',
        useWindowDimensions: "()=>({width:360,fontScale:globalThis.__curveSettings.fontScale})",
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
    },
  ),
  "react-native-gesture-handler": stubModule(
    'export const GestureDetector="detector",useHoverGesture=h=>h,useSimultaneousGestures=(touch,hover)=>({...touch,hover}),usePanGesture=p=>p,useTapGesture=t=>t,useExclusiveGestures=(pan,tap)=>({pan,tap});',
  ),
  "react-native-worklets": stubModule(
    "export const scheduleOnRN=(fn,...args)=>{globalThis.__curveSettings.changes++;fn(...args)}",
  ),
  "react-native-reanimated": stubModule(
    'export const useSharedValue=value=>({get:()=>value,set:v=>{value=v}});export default { View: "rolling" }; export const FadeInDown={ duration:ms=>ms },FadeOutUp=FadeInDown;',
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
    assert.ok(!Array.isArray(press().children));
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

test("native scrub sends only changed points, fails vertically and clears on cancellation", async () => {
  const spans = listeningSpans("week", new Date(2026, 11, 25).getTime(), null).map((s, i) => ({
    ...s,
    listenedMs: i * 60000,
    latestPlayId: i || null,
  }));
  const listening = { period: "week" as const, spans, plays: 6, listenedMs: 21 * 60000 };
  let r!: ReactTestRenderer;
  settings.os = "android";
  settings.fontScale = 1.8;
  try {
    await act(() => {
      r = create(createElement(StatsTotal, { listening }));
    });
    const { pan, tap, hover } = r.root.find((n) => String(n.type) === "detector").props.gesture;
    const section = () => r.root.find((n) => String(n.type) === "section").props;
    const rest = section().title;
    assert.ok(section().titleLines >= 2);
    assert.deepEqual(pan.failOffsetY, [-8, 8]);
    assert.equal(tap.maxDuration, 350);
    await act(() => {
      pan.onBegin({ x: 150 });
      pan.onUpdate({ x: 151 });
      pan.onUpdate({ x: 152 });
    });
    assert.equal(settings.changes, 1);
    assert.notEqual(section().title, rest);
    await act(() => pan.onUpdate({ x: 248 }));
    assert.equal(settings.changes, 2);
    await act(() => pan.onFinalize());
    assert.equal(settings.changes, 3);
    assert.equal(section().title, rest);
    await act(() => tap.onActivate({ x: 150 }));
    assert.equal(opened.at(-1), 3);
    await act(() => {
      hover.onBegin({ x: 150 });
      hover.onUpdate({ x: 151 });
    });
    assert.equal(settings.changes, 4);
    assert.notEqual(section().title, rest);
    await act(() => hover.onUpdate({ x: 250 }));
    assert.equal(settings.changes, 5);
    await act(() => hover.onFinalize());
    assert.equal(section().title, rest);
  } finally {
    settings.os = "web";
    settings.fontScale = 1;
    await act(() => r.unmount());
  }
});
