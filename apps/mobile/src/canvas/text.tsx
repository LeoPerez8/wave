import {
  createContext,
  forwardRef,
  useContext,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type ComponentRef,
} from "react";
import { StyleSheet, type TextProps, type TextStyle } from "react-native";
import { useResolveClassNames } from "uniwind";
import { drawnTextSizes } from "@/native/drawnTextSizes";
import { getCanvasParams } from "./params";
import { textLayout } from "./textLayout";
import { drawnText } from "./textScale";

const Text = require("react-native-web/dist/exports/Text")
  .default as typeof import("react-native").Text;
const TextInput = require("react-native-web/dist/exports/TextInput")
  .default as typeof import("react-native").TextInput;

// Nested Text inherits the unscaled typography, so its text is scaled only once.
const Typography = createContext<{
  fontSize: number;
  lineHeight?: number | undefined;
  allowFontScaling?: boolean | undefined;
  maxFontSizeMultiplier?: number | undefined;
}>({ fontSize: 14 });

type ScalingProps = Pick<
  TextProps,
  "style" | "className" | "allowFontScaling" | "maxFontSizeMultiplier"
>;

// Uniwind's web resolver returns CSS lengths ("12px"), unlike its native resolver.
const length = (value: unknown): number | undefined => {
  const parsed = typeof value === "number" ? value : Number.parseFloat(String(value));
  return Number.isFinite(parsed) ? parsed : undefined;
};
const classStyle = (className: string | undefined): TextStyle =>
  (className === undefined ? {} : { $$css: true, tailwind: className }) as TextStyle;

const useScaledStyle = (props: ScalingProps) => {
  const parent = useContext(Typography);
  const inline = StyleSheet.flatten(props.style) as TextStyle & { tailwind?: string };
  const classes = useResolveClassNames(props.className ?? inline?.tailwind ?? "");
  const fontSize = inline?.fontSize ?? length(classes.fontSize) ?? parent.fontSize;
  const lineHeight = inline?.lineHeight ?? length(classes.lineHeight) ?? parent.lineHeight;
  const allowFontScaling = props.allowFontScaling ?? parent.allowFontScaling ?? true;
  const cap = props.maxFontSizeMultiplier ?? parent.maxFontSizeMultiplier;
  const unscaled = { fontSize, lineHeight, allowFontScaling, maxFontSizeMultiplier: cap };
  const drawn = drawnText(
    { fontSize, lineHeight },
    drawnTextSizes(getCanvasParams().fontScale),
    unscaled,
  );
  const scaled = {
    fontSize: drawn.fontSize,
    ...(drawn.lineHeight === undefined ? {} : { lineHeight: drawn.lineHeight }),
  };
  return { unscaled, scaled };
};

/** One line keeps the space it opens with, as on Android; RNW's `nowrap` drops it (" (Live)"). */
const ONE_LINE = { whiteSpace: "pre" } as unknown as TextStyle;

/** RNW ignores Android's font scale. Resolve class typography and scale text, never its box. */
export const CanvasText = forwardRef<ComponentRef<typeof Text>, TextProps>((props, ref) => {
  const { unscaled, scaled } = useScaledStyle(props);
  const { onTextLayout, children, adjustsFontSizeToFit, minimumFontScale, numberOfLines } = props;
  const element = useRef<ComponentRef<typeof Text>>(null);
  useImperativeHandle(ref, () => element.current!, []);
  // RNW ignores adjustsFontSizeToFit. Fit one-line labels to the space left by
  // their neighbours, respecting the same lower bound as the phone.
  useLayoutEffect(() => {
    if (!adjustsFontSizeToFit || numberOfLines !== 1 || minimumFontScale === undefined) return;
    const node = element.current as unknown as HTMLElement | null;
    if (!node) return;
    let fitted: string | undefined;
    const fit = () => {
      // An animated header can change its own size as the page scrolls.
      if (node.style.fontSize === fitted) node.style.fontSize = `${scaled.fontSize}px`;
      const width = node.clientWidth;
      if (width && node.scrollWidth > width) {
        const scale = Math.max(minimumFontScale, (width - 1) / node.scrollWidth);
        const size = Number.parseFloat(getComputedStyle(node).fontSize);
        node.style.fontSize = `${size * scale}px`;
        fitted = node.style.fontSize;
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    document.fonts.addEventListener("loadingdone", fit);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", fit);
      if (node.style.fontSize === fitted) node.style.fontSize = `${scaled.fontSize}px`;
    };
  }, [adjustsFontSizeToFit, numberOfLines, minimumFontScale, children, scaled.fontSize]);
  useLayoutEffect(() => {
    if (onTextLayout === undefined || element.current === null) return;
    const node = element.current as unknown as HTMLElement;
    const report = () => onTextLayout(textLayout(node));
    report();
    const observer = new ResizeObserver(report);
    observer.observe(node);
    return () => observer.disconnect();
  }, [onTextLayout, children, scaled.fontSize, scaled.lineHeight]);
  return (
    <Typography.Provider value={unscaled}>
      <Text
        {...props}
        ref={element}
        style={[
          classStyle(props.className),
          props.style,
          scaled,
          props.numberOfLines === 1 && ONE_LINE,
        ]}
      />
    </Typography.Provider>
  );
});
CanvasText.displayName = "CanvasText";

export const CanvasTextInput = forwardRef<
  ComponentRef<typeof TextInput>,
  import("react-native").TextInputProps
>((props, ref) => {
  const { scaled } = useScaledStyle(props);
  return (
    <TextInput {...props} ref={ref} style={[classStyle(props.className), props.style, scaled]} />
  );
});
CanvasTextInput.displayName = "CanvasTextInput";
// react-native-web still names it as React Native once did.
const webState = TextInput.State as unknown as { currentlyFocusedField: () => HTMLElement | null };
Object.assign(CanvasTextInput, {
  State: { ...webState, currentlyFocusedInput: () => webState.currentlyFocusedField() },
});
