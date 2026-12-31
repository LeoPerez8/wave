import { useThemeColor } from "@/theme/useThemeColor";
import { View, StyleSheet, useWindowDimensions } from "react-native";
import Animated, {
  useAnimatedStyle,
  useAnimatedScrollHandler,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  MOTION_MS,
  RADIUS,
  fullRadius,
  type OverlayRect,
  type StreamedArtistTarget,
} from "@wave/core";
import { BACKDROP } from "@/chrome/chrome";
import { Glass } from "@/glass/Glass";
import { pressedRect } from "@/motion/pressedRect";
import { OverlayFillProgress } from "@/overlay/OverlayFill";
import type { OverlayHandle } from "@/overlay/overlay";
import type { ArtistRow } from "@wave/client";
import { type ReactNode, useContext, useEffect, useRef, useState } from "react";

import { ArtistImage, type ArtistImageSource } from "@/catalog/ArtistImage";
import { artistRows, followArtistLink, followStreamedArtistLink } from "@/library/ArtistChoice";
import { beginTiming } from "@/lib/timing";
import { useLocalisation } from "@/localisation/localisation";
import { MotionMark, usePresence } from "@/motion/MotionPresence";
import { Press } from "@/motion/Press";
import { GoneByQueue } from "@/nowPlaying/playerMorph";
import { closeNowPlayingForLink } from "@/nowPlaying/sheet";
import { openOverlay } from "@/overlay/overlay";
import { Text } from "@/components/Text";

type Choice = { image: ArtistImageSource; open: () => void };
type Props = {
  ids?: readonly number[];
  targets?: readonly StreamedArtistTarget<ArtistRow>[];
  label: string;
  children?: ReactNode;
  fallback: ReactNode;
};

export function ArtistStack({ ids, targets, label, children, fallback }: Props) {
  const { strings } = useLocalisation();
  const [expanded, setExpanded] = useState(false);
  const [rows, setRows] = useState<readonly ArtistRow[]>([]);

  useEffect(() => {
    if (!ids) return;
    let active = true;
    void artistRows(ids).then(
      (result) => {
        if (active) setRows(result);
      },
      () => {
        /* The original link retries on tap. */
      },
    );
    return () => {
      active = false;
    };
  }, [ids]);
  const choices: Choice[] =
    targets?.map((target) => ({
      image:
        target.kind === "library"
          ? target.artist
          : { name: target.name, thumbPath: null, artworkPath: null },
      open: () => followStreamedArtistLink({ kind: "open", target }),
    })) ??
    rows.map((artist) => ({
      image: artist,
      open: () => followArtistLink({ kind: "open", artistId: artist.id }, artist),
    }));

  const handle = useRef<OverlayHandle | null>(null);
  useEffect(() => () => handle.current?.close(), []);
  const credited = choices.length >= 2;
  // Portraits read after the name was drawn open their own room beside it.
  const portraits = usePresence(label, credited);
  if (!credited || portraits === undefined) return fallback;
  // Limit the stack, keeping the rest of the credit available in the picker.
  const stack = choices.slice(0, STACK_LIMIT);
  const show = () => {
    if (handle.current) return;
    const anchor = pressedRect();
    setExpanded(true);
    handle.current = openOverlay({
      fills: true,
      fillMotionMs: MOTION_MS.artistStack,
      label: strings.library.goToArtist,
      onClosed: () => {
        handle.current = null;
        setExpanded(false);
      },
      render: (close) => <Picker anchor={anchor} choices={choices} close={close} />,
    });
  };
  return (
    <Press
      accessibilityState={{ expanded }}
      opensMenu
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={strings.library.goToArtist}
      onPress={show}
      haptic="selection"
      depth={0.015}
      hitSlop={{ top: 4, bottom: 4 }}
      className="flex-row items-center"
      style={{ alignSelf: "flex-start", maxWidth: "100%", gap: STACK_GAP }}
    >
      <MotionMark
        at={portraits}
        space={STACK_SIZE + (stack.length - 1) * STEP}
        gap={STACK_GAP}
        style={STACK_ROOM}
      >
        <GoneByQueue>
          <View
            importantForAccessibility="no-hide-descendants"
            style={{ height: OUTER, opacity: expanded ? 0 : 1 }}
          >
            {stack.map((choice, i) => (
              <View
                key={choice.image.name}
                className="absolute bg-background"
                style={{
                  borderRadius: fullRadius(OUTER),
                  left: i * STEP,
                  padding: RIM,
                  zIndex: stack.length - i,
                }}
              >
                <ArtistImage artist={choice.image} size={STACK_SIZE} />
              </View>
            ))}
          </View>
        </GoneByQueue>
      </MotionMark>
      <View style={{ flexShrink: 1, minWidth: 0 }}>{children}</View>
    </Press>
  );
}

const STACK_LIMIT = 3;
const STACK_SIZE = 24;
const RIM = 1;
const OUTER = STACK_SIZE + 2 * RIM;
const STEP = 16;
const STACK_GAP = 8;
/** The portraits stand over the line without making it taller. */
const STACK_ROOM = { height: OUTER, marginVertical: -OUTER / 2 } as const;
const INSET = 6;
const ROW_PAD = 8;
const ROW = 62;
const SIZE = 46;

function Picker({
  anchor,
  choices,
  close,
}: {
  anchor: OverlayRect | undefined;
  choices: readonly Choice[];
  close: () => void;
}) {
  const { strings } = useLocalisation();
  const { width, height, fontScale } = useWindowDimensions();
  const scrim = useThemeColor("scrim");
  const safe = useSafeAreaInsets();
  const cardWidth = Math.min(308, width - safe.left - safe.right - 24);
  const left = Math.max(
    safe.left + 12,
    Math.min(anchor?.left ?? 24, width - safe.right - cardWidth - 12),
  );
  const rowHeight = Math.max(ROW, Math.ceil(46 * fontScale) + 12);
  const total = choices.length * rowHeight + 2 * INSET;
  const ceiling = safe.top + 16;
  const creditTop = anchor?.top ?? height * 0.7;
  // Keep the prototype gap unless it would cost the last full row on a short screen.
  const gap = Math.min(56, Math.max(0, creditTop - ceiling - rowHeight - 2 * INSET));
  const bottom = Math.min(creditTop - gap, height - safe.bottom - 16);
  const cardHeight = Math.min(total, Math.max(0, bottom - ceiling));
  const top = bottom - cardHeight;
  const progress = useContext(OverlayFillProgress);
  const fade = useAnimatedStyle(() => ({ opacity: Math.min(1, (progress?.get() ?? 1) * 2) }));
  const glass = useAnimatedStyle(() => ({
    transform: [
      { translateY: 12 * (1 - (progress?.get() ?? 1)) },
      { scale: 0.84 + 0.16 * (progress?.get() ?? 1) },
    ],
  }));
  const offset = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    offset.set(event.contentOffset.y);
  });
  // At rest the rows own their portraits so the viewport clips them normally.
  const settled = useAnimatedStyle(() => ({ opacity: (progress?.get() ?? 1) === 1 ? 1 : 0 }));
  const scroll = total > cardHeight;
  const rows = choices.map((choice, i) => {
    const travels = anchor && i < STACK_LIMIT;
    const Portrait = travels ? Animated.View : View;
    return (
      <Press
        key={choice.image.name}
        accessibilityRole="link"
        accessibilityLabel={choice.image.name}
        onPress={() => {
          close();
          beginTiming("artistLink", choice.image.name);
          closeNowPlayingForLink(choice.open);
        }}
        className="flex-row items-center"
        style={{
          zIndex: choices.length - i,
          height: rowHeight,
          paddingHorizontal: ROW_PAD,
          gap: 12,
        }}
      >
        <Portrait
          importantForAccessibility="no-hide-descendants"
          style={travels ? settled : undefined}
        >
          <ArtistImage artist={choice.image} size={SIZE} />
        </Portrait>
        <View className="flex-1 justify-center" style={{ height: rowHeight }}>
          {i > 0 && (
            <View
              className="absolute left-0 right-0 top-0 bg-separator"
              style={{ height: StyleSheet.hairlineWidth }}
            />
          )}
          <Text variant="body" weight={500} numberOfLines={2}>
            {choice.image.name}
          </Text>
        </View>
      </Press>
    );
  });
  return (
    <>
      <Animated.View style={[StyleSheet.absoluteFill, fade]}>
        <Press
          accessibilityRole="button"
          accessibilityLabel={strings.settings.close}
          onPress={close}
          // A full-window veil only fades: sinking would show the window's edges round it.
          motion="none"
          className="flex-1"
          opacity={0.2}
          style={{ backgroundColor: scrim }}
        >
          {null}
        </Press>
      </Animated.View>
      <View
        style={{
          position: "absolute",
          left,
          top,
          width: cardWidth,
          height: cardHeight,
          padding: INSET,
        }}
      >
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, fade, glass, { transformOrigin: "24px 100%" }]}
        >
          <Glass backdropId={BACKDROP.root} cornerRadius={RADIUS.overlay} />
        </Animated.View>
        {scroll ? (
          <Animated.ScrollView style={fade} onScroll={onScroll} scrollEventThrottle={16}>
            {rows}
          </Animated.ScrollView>
        ) : (
          <Animated.View style={fade}>{rows}</Animated.View>
        )}
      </View>
      {anchor &&
        choices
          .slice(0, STACK_LIMIT)
          .map((choice, i) => (
            <MovingPortrait
              key={choice.image.name}
              image={choice.image}
              index={i}
              anchor={anchor}
              rowX={left + INSET + ROW_PAD + SIZE / 2}
              rowY={top + INSET + (i + 0.5) * rowHeight}
              viewportTop={top + INSET}
              viewportBottom={bottom - INSET}
              offset={offset}
            />
          ))}
    </>
  );
}

function MovingPortrait({
  image,
  index,
  anchor,
  rowX,
  rowY,
  viewportTop,
  viewportBottom,
  offset,
}: {
  image: ArtistImageSource;
  index: number;
  anchor: OverlayRect;
  rowX: number;
  rowY: number;
  viewportTop: number;
  viewportBottom: number;
  offset: SharedValue<number>;
}) {
  const progress = useContext(OverlayFillProgress);
  const startX = anchor.left + OUTER / 2 + index * STEP;
  const startY = (anchor.top + anchor.bottom) / 2;
  const style = useAnimatedStyle(() => {
    const p = progress?.get() ?? 1;
    const y = rowY - offset.get();
    // A scrolled-away portrait rejoins from the nearest edge, fading in as it leaves it.
    const endY = Math.max(viewportTop, Math.min(viewportBottom, y));
    return {
      position: "absolute",
      left: 0,
      top: 0,
      zIndex: STACK_LIMIT - index,
      opacity: p === 1 ? 0 : y === endY ? 1 : 1 - p,
      transform: [
        { translateX: startX + (rowX - startX) * p - SIZE / 2 },
        { translateY: startY + (endY - startY) * p - SIZE / 2 },
        { scale: (STACK_SIZE + (SIZE - STACK_SIZE) * p) / SIZE },
      ],
    };
  });
  return (
    <Animated.View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      style={style}
    >
      <ArtistImage artist={image} size={SIZE} />
    </Animated.View>
  );
}
