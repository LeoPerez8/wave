import { RADIUS } from "@wave/core";
import { artworkUri as coverUri } from "@wave/client/artworkUri";
import { useEffect, useLayoutEffect, useRef, type ComponentRef } from "react";
import { Dimensions, PixelRatio, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";

import { Artwork } from "../Artwork";
import { NO_COVER, usePassedBy } from "../passedBy";
import { TileCheck, useCheck } from "../CheckCell";
import { grid } from "../grid";
import { useLocalisation } from "@/localisation/localisation";
import type { RestIntent } from "@/motion/restIntent";
import { measureRectNow } from "@/motion/measureRect";
import {
  artworkFrameIsVisible,
  artworkTransform,
  rememberArtworkOpening,
  type DrawnPicture,
} from "@/motion/measuredArtwork";
import { animateArtworkReturn } from "@/motion/artworkFlight";
import { useReducedMotion } from "@/motion/motionDuration";

import { CAPTION_TOP, CardDetail, CardRow, CardTile, CardTitle } from "./CardParts";

/** The album's cover in a row: 48dp, 4dp corners. */
const THUMB = grid.rowCover;

type Props = {
  shortcut?: boolean | undefined;
  title: string;
  /** The album's artist, the line under the title. */
  artist: string;
  /** What takes the artist's place while the album downloads: "Downloading · N of M". */
  line?: string | null | undefined;
  /** File URI of the cached artwork; absent when there is none. */
  artworkUri?: string | undefined;
  onPress: () => void;
  onLongPress?: (() => void) | undefined;
  /** What the finger resting on it starts: the album's screen builds (#1603). */
  onIntent?: RestIntent | undefined;
  /** In selection mode, whether it is checked: a check on the cover (tile), a leading check cell (row). */
  checked?: boolean | undefined;
  transitionKey?: string | undefined;
};

/** The picture `Artwork` draws of a cover on the device at [size]; an online one may be another. */
const drawnAt = (cover: string, size: number): DrawnPicture | undefined => {
  const image = coverUri(cover, PixelRatio.getPixelSizeForLayoutSize(size));
  return image === undefined || /^https?:/i.test(image) ? undefined : { image, size };
};

/** An album on a shelf or in a grid: a square cover at [size], 6dp corners, the title and artist under it. */
export function AlbumCard({
  shortcut,
  title,
  artist,
  line,
  artworkUri,
  size,
  captionTop = CAPTION_TOP,
  onPress,
  onLongPress,
  onIntent,
  checked,
  transitionKey,
}: Props & {
  size: number;
  /** Space between the cover and the caption: `CAPTION_TOP` unless given (the Library's compact shelf). */
  captionTop?: number | undefined;
}) {
  const { strings } = useLocalisation();
  const passed = usePassedBy(`${title} ${artist}`);
  const check = useCheck(checked, `${title} ${artist}`);
  const artworkRef = useRef<ComponentRef<typeof View>>(null);
  const mounted = useRef(true);
  const identity = useRef({ key: transitionKey, uri: artworkUri });
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  useEffect(() => {
    reducedRef.current = reduced;
  }, [reduced]);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const sx = useSharedValue(1);
  const sy = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.value },
      { translateY: y.value },
      { scaleX: sx.value },
      { scaleY: sy.value },
    ],
  }));
  useLayoutEffect(() => {
    mounted.current = true;
    identity.current = { key: transitionKey, uri: artworkUri };
    return () => {
      mounted.current = false;
    };
  }, [transitionKey, artworkUri]);
  const open = () => {
    const frame = measureRectNow(artworkRef.current);
    if (frame && artworkUri && transitionKey)
      rememberArtworkOpening({
        key: transitionKey,
        uri: artworkUri,
        frame,
        capturedAt: Date.now(),
        drawn: drawnAt(artworkUri, size),
        node: artworkRef.current ?? undefined,
        returnTo: (settledFrame) => {
          if (reducedRef.current) return false;
          const current = measureRectNow(artworkRef.current);
          const { width, height } = Dimensions.get("window");
          if (!artworkFrameIsVisible(current, width, height)) return false;
          const target = artworkTransform(settledFrame, current!);
          animateArtworkReturn(target, x, y, sx, sy);
          return true;
        },
        isCurrent: () =>
          mounted.current &&
          identity.current.key === transitionKey &&
          identity.current.uri === artworkUri,
      });
    onPress();
  };
  return (
    <CardTile
      shortcut={shortcut ? { title, detail: line ?? artist } : undefined}
      width={size}
      label={[strings.library.albumLabel(title, artist), line].filter(Boolean).join(", ")}
      onPress={open}
      onLongPress={onLongPress}
      onIntent={onIntent}
      checked={checked}
    >
      <Animated.View ref={artworkRef} style={animatedStyle}>
        <Artwork
          identity={{ title, artist, isAlbum: true }}
          uri={artworkUri}
          size={size}
          radius={RADIUS.tile}
          {...(passed ? NO_COVER : undefined)}
        />
        {check && <TileCheck check={check} />}
      </Animated.View>
      {!shortcut && (
        <View style={{ paddingTop: captionTop }}>
          <CardTitle>{title}</CardTitle>
          <CardDetail>{line ?? artist}</CardDetail>
        </View>
      )}
    </CardTile>
  );
}

/**
 * An album in a list: its cover at 48dp with 4dp corners, then the artist credit,
 * or [line] alone while the album downloads.
 */
export function AlbumCardRow({
  title,
  artist,
  line,
  artworkUri,
  onPress,
  onLongPress,
  onIntent,
  checked,
}: Props) {
  const { strings } = useLocalisation();
  const passed = usePassedBy(`${title} ${artist}`);
  return (
    <CardRow
      lead={
        <Artwork
          identity={{ title, artist, isAlbum: true }}
          uri={artworkUri}
          size={THUMB}
          radius={RADIUS.row}
          {...(passed ? NO_COVER : undefined)}
        />
      }
      title={title}
      detail={line ?? artist}
      spokenDetail={line ?? strings.library.albumRow(artist)}
      onPress={onPress}
      onLongPress={onLongPress}
      onIntent={onIntent}
      checked={checked}
    />
  );
}
