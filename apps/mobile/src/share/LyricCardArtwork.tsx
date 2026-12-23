import IconMusic from "@tabler/icons-react-native/IconMusic";
import { LYRIC_CARD_LAYOUT, lyricCardInk, lyricCardLayout, withOpacity } from "@wave/core";
import type { ComponentRef, Ref } from "react";
import { Image, View } from "react-native";

import { PlainText } from "@/components/Text";
import { WaveMark } from "@/components/WaveMark";

import type { LyricCardContent } from "./lyricCard";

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
export function LyricCard({ content, colour, width, cornerRadius = 0, onReady, ref }: Props) {
  const { margin, header, headerGap, footer, footerGap, lineHeight, lineGap } = LYRIC_CARD_LAYOUT;
  const shape = lyricCardLayout(content.lines);
  const ink = lyricCardInk(colour);
  const faded = withOpacity(ink, 0.72);
  const unit = width / 100;
  const cover = unit * 15;
  const textSize = shape.textSize * width;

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
            className="items-center justify-center"
            style={{
              width: cover,
              height: cover,
              borderRadius: unit * 1.5,
              backgroundColor: withOpacity(ink, 0.16),
            }}
          >
            <IconMusic size={cover / 2.5} color={faded} strokeWidth={1.5} />
          </View>
        ) : (
          <Image
            source={{ uri: content.artworkUri }}
            onLoad={onReady}
            style={{ width: cover, height: cover, borderRadius: unit * 1.5 }}
            resizeMode="cover"
            accessibilityIgnoresInvertColors
          />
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
          <PlainText
            verbatim
            // Lines never reorder while the card shows.
            key={at}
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
