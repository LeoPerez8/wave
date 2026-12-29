import { useThemeColor } from "@/theme/useThemeColor";
import { View, ScrollView, StyleSheet, useWindowDimensions } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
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
import { Press } from "@/motion/Press";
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
  if (choices.length < 2) return fallback;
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
      style={{ alignSelf: "flex-start", maxWidth: "100%" }}
    >
      <View
        importantForAccessibility="no-hide-descendants"
        style={{ width: 24 + (stack.length - 1) * 16, marginRight: 8, opacity: expanded ? 0 : 1 }}
      >
        {stack.map((choice, i) => (
          <View
            key={choice.image.name}
            className="absolute bg-background"
            style={{
              borderRadius: fullRadius(26),
              left: i * 16,
              top: -13,
              padding: 1,
              zIndex: stack.length - i,
            }}
          >
            <ArtistImage artist={choice.image} size={24} />
          </View>
        ))}
      </View>
      <View style={{ flexShrink: 1, minWidth: 0 }}>{children}</View>
    </Press>
  );
}

const STACK_LIMIT = 3;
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
  const total = choices.length * rowHeight + 12;
  const cardHeight = Math.min(total, height - safe.top - safe.bottom - 32);
  const top = Math.max(
    safe.top + 16,
    Math.min(
      (anchor?.top ?? height * 0.7) - 56 - cardHeight,
      height - safe.bottom - 16 - cardHeight,
    ),
  );
  const progress = useContext(OverlayFillProgress);
  const fade = useAnimatedStyle(() => ({ opacity: Math.min(1, (progress?.get() ?? 1) * 2) }));
  const glass = useAnimatedStyle(() => ({
    transform: [
      { translateY: 12 * (1 - (progress?.get() ?? 1)) },
      { scale: 0.84 + 0.16 * (progress?.get() ?? 1) },
    ],
  }));
  // A scroll viewport clips portraits outside its bounds. Fade those rows in place.
  const scroll = total > cardHeight;
  const rows = choices.map((choice, i) => (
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
      style={{ zIndex: choices.length - i, height: rowHeight, paddingHorizontal: 8, gap: 12 }}
    >
      <Portrait
        image={choice.image}
        dx={(anchor?.left ?? left) + 13 + i * 16 - (left + 14 + SIZE / 2)}
        dy={anchor ? (anchor.top + anchor.bottom) / 2 - (top + 6 + (i + 0.5) * rowHeight) : 0}
        moves={!scroll && anchor !== undefined && i < STACK_LIMIT}
      />
      <Animated.View className="flex-1 justify-center" style={[fade, { height: rowHeight }]}>
        {i > 0 && (
          <View
            className="absolute left-0 right-0 top-0 bg-separator"
            style={{ height: StyleSheet.hairlineWidth }}
          />
        )}
        <Text variant="body" weight={500} numberOfLines={2}>
          {choice.image.name}
        </Text>
      </Animated.View>
    </Press>
  ));
  return (
    <>
      <Animated.View style={[StyleSheet.absoluteFill, fade]}>
        <Press
          accessibilityRole="button"
          accessibilityLabel={strings.settings.close}
          onPress={close}
          className="flex-1"
          style={{ backgroundColor: scrim, opacity: 0.2 }}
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
          padding: 6,
        }}
      >
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, fade, glass, { transformOrigin: "24px 100%" }]}
        >
          <Glass backdropId={BACKDROP.root} cornerRadius={RADIUS.overlay} />
        </Animated.View>
        {scroll ? <ScrollView>{rows}</ScrollView> : rows}
      </View>
    </>
  );
}

function Portrait({
  image,
  dx,
  dy,
  moves,
}: {
  image: ArtistImageSource;
  dx: number;
  dy: number;
  moves: boolean;
}) {
  const progress = useContext(OverlayFillProgress);
  const style = useAnimatedStyle(() => {
    const p = progress?.get() ?? 1;
    const back = 1 - p;
    return moves
      ? {
          transform: [
            { translateX: dx * back },
            { translateY: dy * back },
            { scale: 1 - back * (1 - 24 / SIZE) },
          ],
        }
      : { opacity: p };
  });
  return (
    <Animated.View importantForAccessibility="no-hide-descendants" style={style}>
      <ArtistImage artist={image} size={SIZE} />
    </Animated.View>
  );
}
