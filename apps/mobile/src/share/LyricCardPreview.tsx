import { useLocalisation } from "@/localisation/localisation";
import { Canvas, LinearGradient, Rect, vec } from "@shopify/react-native-skia";
import {
  LYRIC_CARD_FALLBACK,
  lyricCardFileName,
  lyricStoryFrame,
  lyricStoryBackground,
  nextLyricCardColour,
  type LyricStoryFrame,
  type LyricStoryBackground,
} from "@wave/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { PixelRatio, StyleSheet, useWindowDimensions, View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { Press } from "@/motion/Press";
import { addScreenBackHandler } from "@/overlay/back";

import { useCardCover } from "./useCoverCapture";
import { LyricCard } from "./LyricCardArtwork";
import { closeLyricCard, type LyricCardContent } from "./lyricCard";
import { ShareDestinations } from "./ShareDestinations";
import { SharePreviewFrame } from "./SharePreviewFrame";
import type { ImageSource } from "./shareImage";
import { useImageShare } from "./useImageShare";
import { LyricCardFlight } from "./LyricCardFlight";
import { lyricFlightCanHideCard, lyricMotionItems } from "@/nowPlaying/lyricsMotion";
import type { LyricCardMotionRects } from "./lyricCard";
import { useReducedMotion } from "@/motion/motionDuration";

const LOG_TAG = "LyricsShare";

/**
 * The exported card's width in pixels, a Story's; its height follows the
 * lines (Core's `lyricCardLayout`), from 1080 (square) to 1920 (9:16).
 */
const EXPORT_PX = 1080;

/** The preview Story's corners; the card's radius comes from the exported framing. */
const PREVIEW_RADIUS = CELL * 2;

/** The card's file name, stamped now. */
const cardFileName = (title: string): string => lyricCardFileName(title, new Date());

/**
 * The solid card as a smaller rounded sticker over its complementary Story.
 * The card view itself stays square for standalone exports; native Stories
 * export crops a separate PNG to the same [frame]'s card size and corners.
 */
function FittedCard({
  content,
  colour,
  background,
  frame,
  area,
  cardRef,
  onReady,
  onMotionTargets,
  hideMotionTargets,
  onPress,
}: {
  content: LyricCardContent;
  colour: string;
  background: LyricStoryBackground;
  frame: LyricStoryFrame;
  area: { width: number; height: number };
  cardRef: ImageSource;
  onReady: () => void;
  onMotionTargets: (targets: LyricCardMotionRects | undefined) => void;
  hideMotionTargets: boolean;
  onPress: () => void;
}) {
  const { strings } = useLocalisation();
  const storyScale = Math.min(area.width / frame.width, area.height / frame.height);
  const storyWidth = frame.width * storyScale;
  const storyHeight = frame.height * storyScale;
  const width = frame.cardWidth * storyScale;
  const height = frame.cardHeight * storyScale;
  const radius = frame.cornerRadius * storyScale;
  const exportWidth = EXPORT_PX / PixelRatio.get();
  const exportHeight = exportWidth * (frame.cardHeight / frame.cardWidth);
  const scale = width / exportWidth;
  return (
    <View
      style={{
        width: storyWidth,
        height: storyHeight,
        borderRadius: PREVIEW_RADIUS,
        overflow: "hidden",
      }}
    >
      <Canvas style={StyleSheet.absoluteFill}>
        <Rect x={0} y={0} width={storyWidth} height={storyHeight}>
          <LinearGradient
            start={vec(0, 0)}
            end={vec(0, storyHeight)}
            colors={[background.top, background.bottom]}
          />
        </Rect>
      </Canvas>
      <Press
        accessibilityRole="button"
        accessibilityLabel={strings.share.lyricsCard}
        accessibilityHint={strings.share.changesColour}
        onPress={onPress}
        haptic="selection"
        depth={0.02}
        style={{
          position: "absolute",
          left: frame.left * storyScale,
          top: frame.top * storyScale,
          width,
          height,
          borderRadius: radius,
          overflow: "hidden",
        }}
      >
        <View
          style={{
            position: "absolute",
            left: (width - exportWidth) / 2,
            top: (height - exportHeight) / 2,
            transform: [{ scale }],
          }}
        >
          <LyricCard
            ref={cardRef}
            content={content}
            colour={colour}
            width={exportWidth}
            onReady={onReady}
            onMotionTargets={onMotionTargets}
            hideMotionTargets={hideMotionTargets}
          />
        </View>
      </Press>
    </View>
  );
}

/**
 * The card's preview over Now Playing, after Next: tap the card to cycle its
 * colours, then save it or share it from the destinations row. Close (or
 * Back) goes back to picking lines.
 */
export function LyricCardPreview({ content }: { content: LyricCardContent }) {
  const { strings } = useLocalisation();
  const reduced = useReducedMotion();
  const [colour, setColour] = useState(content.colours[0] ?? LYRIC_CARD_FALLBACK);
  const [targetRects, setTargetRects] = useState<LyricCardMotionRects | undefined>();
  const [flightActive, setFlightActive] = useState(content.motion !== undefined && !reduced);
  const [frameReady, setFrameReady] = useState(false);
  const [returning, setReturning] = useState(false);
  const [exporting, setExporting] = useState(false);
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const cover = useCardCover(content, EXPORT_PX * 0.15);
  const card: ImageSource = useRef(null);
  const background = lyricStoryBackground(colour);
  const frame = lyricStoryFrame(content.lines);
  const items =
    content.motion === undefined || targetRects === undefined
      ? null
      : lyricMotionItems(content.motion, targetRects, {
          left: 0,
          top: 0,
          right: windowWidth,
          bottom: windowHeight,
        });
  const onMotionTargets = useCallback((targets: LyricCardMotionRects | undefined) => {
    setTargetRects(targets);
    if (targets === undefined) setFlightActive(false);
  }, []);

  const close = useCallback(() => {
    if (items === null || reduced || !frameReady) {
      closeLyricCard();
      return;
    }
    setFlightActive(true);
    setReturning(true);
  }, [items, reduced, frameReady]);

  const onFlightComplete = useCallback(() => {
    if (returning) closeLyricCard();
    else setFlightActive(false);
  }, [returning]);

  useEffect(
    () =>
      addScreenBackHandler(() => {
        close();
        return true;
      }),
    [close],
  );

  const share = useImageShare({
    source: card,
    prepare: async () => {
      const ready = await cover.prepare();
      if (ready === false) return false;
      if (flightActive) {
        setExporting(true);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }
      return ready;
    },
    afterDraw: () => setExporting(false),
    fileName: () => cardFileName(content.title),
    what: "the lyrics card",
    sheetTitle: strings.share.shareLyrics,
    logTag: LOG_TAG,
    storyBackground: background,
    storyFrame: frame,
  });

  return (
    <SharePreviewFrame
      onClose={close}
      closing={returning}
      onFrameReady={setFrameReady}
      renderOverlay={(root) =>
        flightActive && items !== null && root !== undefined ? (
          <LyricCardFlight
            items={items}
            content={content}
            colour={colour}
            frame={root}
            reverse={returning}
            onComplete={onFlightComplete}
          />
        ) : null
      }
      renderPreview={(area) => (
        <FittedCard
          key={cover.retry}
          content={{ ...content, artworkUri: cover.uri }}
          colour={colour}
          background={background}
          frame={frame}
          area={area}
          cardRef={card}
          onReady={cover.onReady}
          onMotionTargets={onMotionTargets}
          hideMotionTargets={lyricFlightCanHideCard({
            active: flightActive,
            itemsReady: items !== null,
            frameReady,
            reducedMotion: reduced,
            exporting,
          })}
          onPress={() => setColour((current) => nextLyricCardColour(content.colours, current))}
        />
      )}
    >
      <Text
        variant="footnote"
        tone="secondary"
        className="text-center"
        style={{ marginBottom: CELL * 3 }}
      >
        {content.colours.length > 1 ? strings.share.tapToChangeColour : " "}
      </Text>
      {/* Hidden, not left out, until some answer is known: the row's height stays and the card doesn't jump. */}
      <View style={{ opacity: share.known ? 1 : 0 }}>
        <ShareDestinations destinations={share.destinations} disabled={share.disabled} />
      </View>
    </SharePreviewFrame>
  );
}
