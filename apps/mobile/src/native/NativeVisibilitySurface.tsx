import { requireNativeView } from "expo";
import { Platform, type ViewProps } from "react-native";
import type { SharedValue } from "react-native-reanimated";
import Animated, {
  createAnimatedComponent,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { useState, type ComponentProps } from "react";
import type { NowPlayingPage } from "@wave/core";

type Props = ViewProps & {
  presented?: boolean;
  surfaceActive?: boolean;
  handlesBack?: boolean;
  onSurfaceBack?: (event: object) => void;
  drawsHidden?: boolean;
};

const config =
  Platform.OS === "android" ? globalThis.expo?.getViewConfig?.("WaveNative", "TabSurface") : null;
const native = !!config?.validAttributes.presented;
const canFocus = !!config?.validAttributes.surfaceActive;
const canDrawHidden = !!config?.validAttributes.drawsHidden;
const canHandleBack =
  !!config?.validAttributes.handlesBack &&
  Object.values(config.directEventTypes ?? {}).some(
    (event) => event.registrationName === "onSurfaceBack",
  );
const Surface = native
  ? createAnimatedComponent(requireNativeView<Props>("WaveNative", "TabSurface"))
  : null;

/** Where the surface stands: out of sight, in sight but not the page touches go to, or active. */
const HIDDEN = 0;
const SHOWN = 1;
const ACTIVE = 2;

/**
 * Older binaries retain the same page tree, using RN visibility and JS Back.
 *
 * [drawsHidden]: hidden, the surface stays drawn (it must sit out of sight, as the closed player
 * does below the screen) and only stops taking touches, Back and focus. The player's first open
 * then finds it drawn instead of recording and uploading all of it on the tap (#2237). Binaries
 * without it hide it as any other surface.
 *
 * Threshold-only (#2247): one reaction reads [value] each frame and writes where the surface
 * stands only when that changes, as [value] crosses [boundary] or [target] turns. The props and
 * the style read that alone, so they run and reach the view only on a crossing, on the UI thread
 * in that frame, never on a spring's other frames and never waiting on a React render.
 */
export function NativeVisibilitySurface({
  value,
  drawsHidden = false,
  boundary,
  relation,
  style,
  target,
  page,
  touchEdge,
  handlesBack,
  onSurfaceBack,
  ...props
}: Omit<Props, "style"> & {
  readonly style?: ComponentProps<typeof Animated.View>["style"];
  readonly value: SharedValue<number>;
  readonly boundary: number | SharedValue<number>;
  readonly relation: "below" | "above";
  readonly target?: SharedValue<NowPlayingPage>;
  readonly page?: NowPlayingPage;
  /** Shown but not as far as this, by the same [relation], it leaves touches to what is under it. */
  readonly touchEdge?: SharedValue<number>;
}) {
  // The shared values sit in this worklet's own closure: Reanimated subscribes a mapper only to
  // the shared values its closure holds, not to those of a worklet it calls.
  const standing = () => {
    "worklet";
    const edge = typeof boundary === "number" ? boundary : boundary.get();
    const shown = relation === "below" ? value.get() < edge : value.get() > edge;
    if (!shown) return HIDDEN;
    if (touchEdge) {
      const reach = touchEdge.get();
      if (relation === "below" ? value.get() >= reach : value.get() <= reach) return SHOWN;
    }
    return !target || target.get() === page ? ACTIVE : SHOWN;
  };
  // Where it stands at mount, read once, as the first commit draws it.
  const [mounted] = useState(standing);
  const stands = useSharedValue(mounted);
  // No dependency list: Reanimated restarts a mapper when its closure changes, and these hold
  // only shared values and constants, so a re-render restarts nothing (#2239).
  useAnimatedReaction(standing, (next) => {
    "worklet";
    if (next !== stands.get()) stands.set(next);
  });
  const animatedProps = useAnimatedProps(() => {
    const now = stands.get();
    return {
      ...(native ? { presented: now !== HIDDEN } : {}),
      // The native surface sets its own accessibility as it presents (TabSurface.syncFocus).
      ...(canFocus
        ? { surfaceActive: now === ACTIVE }
        : {
            importantForAccessibility:
              now === ACTIVE ? ("auto" as const) : ("no-hide-descendants" as const),
          }),
    };
  });
  const drawn = drawsHidden && canDrawHidden;
  const interaction = useAnimatedStyle(() => {
    const now = stands.get();
    return {
      opacity: now !== HIDDEN || drawn ? 1 : 0,
      pointerEvents: now === ACTIVE ? ("auto" as const) : ("none" as const),
    };
  });
  if (!Surface) {
    // Without the native surface it sends only importantForAccessibility.
    const viewProps = animatedProps as ComponentProps<typeof Animated.View>["animatedProps"];
    return <Animated.View {...props} style={[style, interaction]} animatedProps={viewProps} />;
  }
  const back = canHandleBack && onSurfaceBack ? { handlesBack, onSurfaceBack } : {};
  return (
    <Surface
      {...props}
      {...back}
      {...(drawn ? { drawsHidden: true } : {})}
      style={[style, interaction] as ComponentProps<typeof Surface>["style"]}
      animatedProps={animatedProps}
    />
  );
}
