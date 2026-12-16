import { requireNativeView } from "expo";
import { Platform, type ViewProps } from "react-native";
import type { SharedValue } from "react-native-reanimated";
import Animated, {
  createAnimatedComponent,
  useAnimatedProps,
  useAnimatedStyle,
} from "react-native-reanimated";
import type { ComponentProps } from "react";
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

/**
 * Older binaries retain the same page tree, using RN visibility and JS Back.
 *
 * [drawsHidden]: hidden, the surface stays drawn (it must sit out of sight, as the closed player
 * does below the screen) and only stops taking touches, Back and focus. The player's first open
 * then finds it drawn instead of recording and uploading all of it on the tap (#2237). Binaries
 * without it hide it as any other surface.
 */
export function NativeVisibilitySurface({
  value,
  drawsHidden = false,
  boundary,
  relation,
  style,
  target,
  page,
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
}) {
  // Without these, `visible` is new on every render and Reanimated restarts both mappers,
  // pushing their props on the UI thread in that render's frame (#2239).
  const deps = [value, boundary, relation, target, page];
  const visible = () => {
    "worklet";
    const edge = typeof boundary === "number" ? boundary : boundary.get();
    return relation === "below" ? value.get() < edge : value.get() > edge;
  };
  const animatedProps = useAnimatedProps(() => {
    const shown = visible();
    const active = shown && (!target || target.get() === page);
    return {
      ...(native ? { presented: shown } : {}),
      ...(canFocus ? { surfaceActive: active } : {}),
      importantForAccessibility: active ? ("auto" as const) : ("no-hide-descendants" as const),
    };
  }, deps);
  const drawn = drawsHidden && canDrawHidden;
  const interaction = useAnimatedStyle(() => {
    const shown = visible();
    return {
      opacity: shown || drawn ? 1 : 0,
      pointerEvents:
        shown && (!target || target.get() === page) ? ("auto" as const) : ("none" as const),
    };
  }, [...deps, drawn]);
  if (!Surface)
    return <Animated.View {...props} style={[style, interaction]} animatedProps={animatedProps} />;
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
