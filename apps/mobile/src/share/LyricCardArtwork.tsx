import IconMusic from "@tabler/icons-react-native/IconMusic";
import { LYRIC_CARD_LAYOUT, lyricCardInk, lyricCardLayout, withOpacity } from "@wave/core";
import { useLayoutEffect, useRef, type ComponentRef, type Ref } from "react";
import { Image, View } from "react-native";

import { PlainText } from "@/components/Text";
import { WaveMark } from "@/components/WaveMark";
import { measureRectNow } from "@/motion/measureRect";

import type { LyricCardContent, LyricCardMotionRects } from "./lyricCard";

type Props = {
  readonly content: LyricCardContent;
  /** The background, one of `content.colours`; the text picks its ink for contrast with it. */
  readonly colour: string;
  /**
   * The card's width in dp; its height follows the lines (Core's
   * `lyricCardLayout`) and everything inside scales with it.
   */
  readonly width: number;
  /** Rounds the card's corners (a sticker); square, full-bleed, by default. */
  readonly cornerRadius?: number;
  /** Called once the cover has loaded, so a snapshot has it. */
  readonly onReady?: () => void;
  /** Measured preview positions for the shared transition; does not affect the captured card. */
  readonly onMotionTargets?: ((targets: LyricCardMotionRects | undefined) => void) | undefined;
  /** Hide elements represented by the measured flight clones in the preview. */
  readonly hideMotionTargets?: boolean | undefined;
  /** For drawing the card into an image (`writeViewPng`). */
  readonly ref?: Ref<ComponentRef<typeof View>>;
};

/**
 * The lyrics card (docs/spec.md, "Sharing lyrics"): as tall as its lines
 * need, between square and 9:16, solid in the chosen colour, the cover with the title and artist at the top, the lines large and
 * bold below, and a discreet Wave mark. Text ignores the font scale, so the
 * card is the same image on every phone. Its cover is React Native's `Image`,
 * whose bitmaps the snapshot's software canvas can draw.
 */
export function LyricCard({
  content,
  colour,
  width,
  cornerRadius = 0,
  onReady,
  onMotionTargets,
  hideMotionTargets = false,
  ref,
}: Props) {
  const { margin, header, headerGap, footer, footerGap, lineHeight, lineGap } = LYRIC_CARD_LAYOUT;
  const shape = lyricCardLayout(content.lines);
  const ink = lyricCardInk(colour);
  const faded = withOpacity(ink, 0.72);
  const unit = width / 100;
  const cover = unit * 15;
  const textSize = shape.textSize * width;
  const artworkMotionRef = useRef<ComponentRef<typeof View> | null>(null);
  const lineMotionRefs = useRef<Array<ComponentRef<typeof View> | null>>([]);

  useLayoutEffect(() => {
    if (onMotionTargets === undefined) return;
    const artwork = measureRectNow(artworkMotionRef.current);
    const lines = content.lines.map((_, at) => measureRectNow(lineMotionRefs.current[at]));
    if (artwork === undefined || lines.some((line) => line === undefined)) {
      onMotionTargets(undefined);
      return;
    }
    onMotionTargets({ artwork, lines: lines as LyricCardMotionRects["lines"] });
  }, [content.lines, onMotionTargets, width]);

  return (
    <View
      ref={ref}
      collapsable={false}
      style={{
        width,
        height: width * shape.aspect,
        padding: width * margin,
        backgroundColor: colour,
        borderRadius: cornerRadius,
        overflow: "hidden",
      }}
    >
      <View className="flex-row items-center" style={{ height: width * header, gap: unit * 3.5 }}>
        {content.artworkUri === undefined ? (
          <View
            ref={artworkMotionRef}
            collapsable={false}
            className="items-center justify-center"
            style={{
              width: cover,
              height: cover,
              borderRadius: unit * 1.5,
              backgroundColor: withOpacity(ink, 0.16),
              opacity: hideMotionTargets ? 0 : 1,
            }}
          >
            <IconMusic size={cover / 2.5} color={faded} strokeWidth={1.5} />
          </View>
        ) : (
          <View
            ref={artworkMotionRef}
            collapsable={false}
            style={{
              width: cover,
              height: cover,
              borderRadius: unit * 1.5,
              opacity: hideMotionTargets ? 0 : 1,
            }}
          >
            <Image
              source={{ uri: content.artworkUri }}
              onLoad={onReady}
              style={{ width: cover, height: cover, borderRadius: unit * 1.5 }}
              resizeMode="cover"
              accessibilityIgnoresInvertColors
            />
          </View>
        )}
        <View className="flex-1">
          <PlainText
            verbatim
            allowFontScaling={false}
            numberOfLines={2}
            className="font-sans font-bold"
            style={{ color: ink, fontSize: unit * 4.6, lineHeight: unit * 5.8 }}
          >
            {content.title}
          </PlainText>
          <PlainText
            allowFontScaling={false}
            numberOfLines={1}
            className="font-sans font-medium"
            style={{ color: faded, fontSize: unit * 4, lineHeight: unit * 5.4 }}
          >
            {content.artist}
          </PlainText>
        </View>
      </View>

      <View style={{ marginTop: width * headerGap, gap: textSize * lineGap }}>
        {content.lines.map((line, at) => (
          <View
            ref={(view: ComponentRef<typeof View> | null) => {
              lineMotionRefs.current[at] = view;
            }}
            collapsable={false}
            style={{ opacity: hideMotionTargets ? 0 : 1 }}
            // Lines never reorder while the card shows.
            key={at}
          >
            <PlainText
              verbatim
              allowFontScaling={false}
              className="font-sans font-bold"
              style={{
                color: ink,
                fontSize: textSize,
                lineHeight: textSize * lineHeight,
                letterSpacing: -textSize * 0.01,
              }}
            >
              {line}
            </PlainText>
          </View>
        ))}
      </View>

      <View className="flex-1" style={{ minHeight: width * footerGap }} />
      <View className="flex-row items-center" style={{ height: width * footer, gap: unit * 1.5 }}>
        <WaveMark size={unit * 6} colour={faded} />
        <PlainText
          allowFontScaling={false}
          className="font-sans font-semibold"
          style={{ color: faded, fontSize: unit * 3.6 }}
        >
          Wave
        </PlainText>
      </View>
    </View>
  );
}
