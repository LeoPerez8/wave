import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

const dismissed: unknown[] = [];
const opened: unknown[] = [];
const prepared: unknown[] = [];
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  __dismissed: dismissed,
  __opened: opened,
  __prepared: prepared,
});
const [{ HomeRecap }] = await loadWithStubs<[typeof import("./HomeRecap.tsx")]>(
  [import.meta.resolve("./HomeRecap.tsx")],
  {
    ...nativeStubs(),
    "react-native-gesture-handler": stubModule(`
      export const GestureDetector = "gesture", usePanGesture = options => options;`),
    "react-native-worklets": stubModule("export const scheduleOnRN = (fn,...args) => fn(...args);"),
    "@/catalog/grid": stubModule("export const CELL = 8, grid = { margin: 24 };"),
    "@/motion/MotionSlot": stubModule('export const MotionSlot = "slot";'),
    "@/motion/bounce": stubModule("export const useBounceSpring = () => ({});"),
    "@/stats/RecapEntry": import.meta.resolve("../stats/RecapEntry.tsx"),
    "@/lib/backgroundWorkTurns": stubModule(
      "export const scheduleWhenFree = (run) => { run(); return () => {}; };",
    ),
    "@/lib/useTransitionOver": stubModule("export const useTransitionOver = () => true;"),
    "@/components/StagedSections": stubModule(
      "export const StagedSections = ({ children }) => children;",
    ),
    "./preparedRecap": stubModule(
      "export const prepareRecap = (period) => globalThis.__prepared.push(period);",
    ),
    "./recapFlight": stubModule(
      "export const useRecapFlight = () => ({ away: false, fly: () => globalThis.__opened.push('flight') });",
    ),
    "@/library/routes": stubModule(
      "export const openRecap = period => globalThis.__opened.push(period);",
    ),
    "@/motion/Press": stubModule('export const Press = "press";'),
    "@/components/Text": stubModule('export const PlainText = "text";'),
    "@/components/textVariants": stubModule("export const titleLine = () => ({});"),
    "./recapFields": stubModule(
      "export const useRecapTint = () => ({ ink: '#fff' }), useRecapFieldSource = () => undefined;",
    ),
    "react-native": stubModule(`export const ScrollView = "scroll", Image = "image", View = "view";
      export const useWindowDimensions = () => ({ width: 390, fontScale: 1 });`),
    "@/stats/dismissedRecaps": stubModule(
      "export const dismissRecap = period => globalThis.__dismissed.push(period);",
    ),
    "./homeOpening": stubModule("export const SECTION_GAP = 40;"),
  },
);
const period = { kind: "year", year: 2026 } as const;
for (const direction of [-1, 1]) {
  test(`drag ${direction}: short and canceled drags return, a swipe dismisses and collapses`, () => {
    dismissed.length = 0;
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(createElement(HomeRecap, { period }));
    });
    const detector = renderer.root.find((node) => !!node.props.gesture);
    const pan = detector.props.gesture;
    const cardOffset = () => {
      const views = detector.findAll((node) => typeof node.type === "string");
      for (const view of views) {
        const style = Object.assign({}, ...[view.props.style].flat(Infinity));
        const move = style.transform?.find(
          (item: { translateX?: number }) => item.translateX !== undefined,
        );
        if (move) return move.translateX;
      }
      return 0;
    };
    const drag = (distance: number, canceled = false) => {
      const event = { translationX: distance * direction, velocityX: 0, canceled };
      act(() => {
        pan.onUpdate(event);
        assert.equal(cardOffset(), distance * direction);
        pan.onDeactivate(event);
      });
    };
    drag(30);
    assert.equal(cardOffset(), 0);
    drag(200, true);
    assert.equal(cardOffset(), 0);
    assert.deepEqual(dismissed, []);
    drag(180);
    assert.equal(cardOffset(), 390 * direction);
    assert.deepEqual(dismissed, [period]);
    assert.equal(renderer.root.findAll((node) => !!node.props.onAccessibilityAction).length, 1);
    act(() =>
      (globalThis as unknown as { __waveTimingDone: (done: boolean) => void }).__waveTimingDone(
        true,
      ),
    );
    assert.equal(renderer.root.findAll((node) => !!node.props.onAccessibilityAction).length, 0);
    act(() => renderer.unmount());
  });
}

test("tap and screen reader activation send the card off and open the stories, only Dismiss removes it", () => {
  dismissed.length = 0;
  prepared.length = 0;
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(createElement(HomeRecap, { period }));
  });
  const button = renderer.root.findByProps({ accessibilityRole: "button" }).props;
  const action = (actionName: string) =>
    button.onAccessibilityAction({ nativeEvent: { actionName } });
  act(() => {
    button.onPress();
    action("activate");
  });
  assert.deepEqual(opened, ["flight", period, "flight", period], "the card leaves as it opens");
  assert.deepEqual(prepared, [period], "its Recap is read before the tap");
  assert.deepEqual(dismissed, []);
  assert.ok(button.accessibilityActions.some((a: { name: string }) => a.name === "dismiss"));
  act(() => {
    action("dismiss");
  });
  assert.deepEqual(dismissed, [period]);
  assert.equal(opened.length, 4);
  act(() => renderer.unmount());
});

// The slot of an empty Home measured 0: kept, it opened from there and pushed Home down (#3358).
test("a Recap arriving gets a slot of its own, which has no height to open from", () => {
  let renderer!: ReactTestRenderer;
  const slot = () => renderer.root.find((node) => (node.type as unknown) === "slot");
  act(() => {
    renderer = create(createElement(HomeRecap, { period: null }));
  });
  const empty = slot();
  act(() => renderer.update(createElement(HomeRecap, { period })));
  assert.notEqual(slot(), empty);
  act(() => renderer.unmount());
});
