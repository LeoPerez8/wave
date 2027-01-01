/**
 * Desktop tests only: Legend List's build for the phone, with Wave's patch, on React Native views
 * that lay out at `laidOut`. Node resolves the package to its web build.
 */
import { loadWithStubs, stubModule } from "./renderHarness.ts";

/** Each height the content's view was given. */
export const heights: number[] = [];
/** What Android laid a list and its rows out at; hidden, it measures them all as 0x0. */
export const laidOut = { list: 800, row: 800, rowWidth: 400, hidden: false };
/** What Android does as a list tells its scroll view to move; the test sets it. */
export const native: { scrollTo: (to: { y: number }) => void } = { scrollTo: () => {} };
Object.assign(globalThis, {
  __nativeScroll: native,
  IS_REACT_ACT_ENVIRONMENT: true,
  nativeFabricUIManager: {},
  __heights: heights,
  __laidOut: laidOut,
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: clearTimeout,
});

const listPackage = import.meta.resolve("@legendapp/list/react-native");
const phoneBuild = new URL("react-native.mjs", listPackage);
const react = JSON.stringify(import.meta.resolve("react"));

export const [{ LegendList }, { AnimatedLegendList }] = await loadWithStubs<
  [typeof import("@legendapp/list/react-native"), typeof import("@legendapp/list/reanimated")]
>([phoneBuild.href, new URL("reanimated.mjs", listPackage).href], {
  "@legendapp/list/react-native": stubModule(`export * from ${JSON.stringify(phoneBuild.href)};`),
  // A row's cell is drawn as a "cell", with the transition it was given.
  "react-native-reanimated": stubModule(`
    import { createElement, useRef, useState } from ${react};
    import { ScrollView, View } from "react-native";
    const Cell = ({ layout, ...props }) => createElement("cell", { layout, style: props.style }, createElement(View, props));
    export const useAnimatedRef = () => useRef(null);
    export const useAnimatedStyle = read => read();
    export const useSharedValue = value => useState(() => ({ value }))[0];
    export const useScrollViewOffset = () => {};
    export default { View: Cell, ScrollView, createAnimatedComponent: component => component };
  `),
  "react-native": stubModule(`
  import { createElement, useImperativeHandle, useLayoutEffect, useReducer } from ${react};
  class Value {
    followers = new Set();
    constructor(value) { this.value = value; }
    setValue(value) {
      this.value = value;
      globalThis.__heights.push(value);
      for (const follow of this.followers) follow();
    }
    interpolate() { return this; }
  }
  const View = ({ ref, ...props }) => {
    useImperativeHandle(ref, () => ({
    getBoundingClientRect: () => ({ x: 0, y: 0, width: 400, height: globalThis.__laidOut.row }),
    measure: done => {
      const { hidden, row, rowWidth } = globalThis.__laidOut;
      hidden ? done(0, 0, 0, 0) : done(0, 0, rowWidth, row);
    },
    }), []);
    return createElement("view", props);
  };
  const ScrollView = ({ ref, ...props }) => {
    useImperativeHandle(ref, () => ({
    getBoundingClientRect: () => ({ x: 0, y: 0, width: 400, height: globalThis.__laidOut.list }),
    measure: done => done(0, 0, 400, globalThis.__laidOut.list),
    scrollTo: to => globalThis.__nativeScroll.scrollTo(to),
    }), []);
    return createElement("scroll", props);
  };
  // On Fabric a value set in JS reaches its view as React draws that view again.
  const AnimatedView = props => {
    const [, follow] = useReducer(count => count + 1, 0);
    const style = Object.assign({}, ...[props.style].flat(9).filter(Boolean));
    const height = style.height instanceof Value ? style.height : undefined;
    useLayoutEffect(() => {
      height?.followers.add(follow);
      return () => void height?.followers.delete(follow);
    }, [height]);
    return createElement(View, height === undefined ? props : { ...props, style: { ...style, height: height.value } });
  };
  export { View, ScrollView };
  export const Text = "text", RefreshControl = "refresh";
  export const Animated = {
    Value, View: AnimatedView, ScrollView, event: () => () => {}, createAnimatedComponent: component => component,
  };
  export const Dimensions = { get: () => ({ width: 400, height: 800 }) };
  export const I18nManager = { isRTL: false };
  export const PixelRatio = { get: () => 3, roundToNearestPixel: size => size };
  export const Platform = { OS: "android", select: choices => choices.android ?? choices.default };
  export const StyleSheet = {
    create: styles => styles, flatten: style => Object.assign({}, ...[style].flat(9).filter(Boolean)),
  };
  export const unstable_batchedUpdates = run => run();
`),
});
