import { useLocalisation, currentLocalisation } from "@/localisation/localisation";
import IconBrandSpotify from "@tabler/icons-react-native/IconBrandSpotify";
import IconBrandYoutube from "@tabler/icons-react-native/IconBrandYoutube";
import IconLink from "@tabler/icons-react-native/IconLink";
import {
  displayTag,
  songCardColours,
  songCardFileName,
  songLinkView,
  songShareDestinations,
  SONG_LINKS_LOADING,
  type Catalogue,
  type LyricStoryBackground,
  type SongLinkOption,
  type SongLinksState,
} from "@wave/core";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ComponentRef,
  type ReactNode,
} from "react";
import { PixelRatio, Share, StyleSheet, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";

import { CELL } from "@/catalog/grid";
import { markLinkOffered } from "@/library/offeredLink";
import { appLog } from "@/log/appLog";
import { endFlight, flights } from "@/motion/flight";
import { useFlightProgress } from "@/motion/FlightLayer";
import { measureRectNow } from "@/motion/measureRect";
import { WaveNative } from "@/native/waveNative";
import { SHARE_FLIGHT } from "@/nowPlaying/playerCarry";
import { stretch } from "@/nowPlaying/playerMorphGeometry";
import { addScreenBackHandler } from "@/overlay/back";
import { showToast } from "@/overlay/toast";

import { ShareDestinations, type ShareDestination } from "./ShareDestinations";
import { SharePreviewFrame } from "./SharePreviewFrame";
import type { ImageSource } from "./shareImage";
import { SONG_CARD_ASPECT, SongCard } from "./SongCard";
import { groundAt, groundStart, type GroundStart } from "./shareArrival";
import { leaveSongShare, type SongShareContent } from "./songShare";
import { StoryGround } from "./StoryGround";
import { useCardCover } from "./useCoverCapture";
import { useDrawingCorners, useImageShare } from "./useImageShare";

const LOG_TAG = "SongShare";

/** The exported card's width in pixels: a Story's width. */
const EXPORT_PX = 1080;

/** A Story's shape (9:16): the preview shows the card as a sticker on one. */
const STORY_ASPECT = 16 / 9;

/** How much of the Story's width the sticker takes in the preview. */
const STICKER_SHARE = 0.68;

/** The preview's rounded corners, the Story's and the sticker's (exported with Instagram's). */
const PREVIEW_RADIUS = CELL * 2;

/** The card's file name, stamped now. */
const cardFileName = (title: string): string => songCardFileName(title, new Date());

const linkLabels = (strings: Catalogue): Record<SongLinkOption, string> => ({
  copyLink: strings.share.copyLink,
  spotify: "Spotify",
  ytMusic: "YT Music",
});

const LINK_ICONS: Record<SongLinkOption, ShareDestination["icon"]> = {
  copyLink: IconLink,
  spotify: IconBrandSpotify,
  ytMusic: IconBrandYoutube,
};

/** Copies [url] (song.link's page) and says so. */
const copyLink = async (url: string): Promise<void> => {
  const { strings } = currentLocalisation();
  try {
    await WaveNative.writeClipboardText(strings.share.songLink, url);
    // Wave's own copy isn't offered back on the next return.
    markLinkOffered(url);
    void showToast(strings.share.linkCopied);
  } catch (error) {
    appLog("warn", LOG_TAG, `Couldn't copy the song's link: ${String(error)}`);
    void showToast(strings.share.copyFailed);
  }
};

/** Opens Android's share sheet with [url], the song's link on [title]'s platform. */
const shareLink = async (url: string, title: string): Promise<void> => {
  try {
    await Share.share({ message: url, title });
  } catch (error) {
    appLog("warn", LOG_TAG, `Couldn't share the song's link: ${String(error)}`);
    void showToast(currentLocalisation().strings.share.linkShareFailed);
  }
};

/** The link [option] as a destination while the song's links are [state] (Core's `songLinkView`). */
const linkDestination = (
  option: SongLinkOption,
  state: SongLinksState,
  strings: Catalogue,
): ShareDestination => {
  const { url, loading, note } = songLinkView(option, state, strings);
  const label = linkLabels(strings)[option];
  return {
    key: option,
    label,
    icon: LINK_ICONS[option],
    disabled: url === null,
    loading,
    note,
    onPress: () => {
      if (url === null) return;
      void (option === "copyLink" ? copyLink(url) : shareLink(url, label));
    },
  };
};

/**
 * The Story behind the sticker. When the player's cover flies to the card it grows from behind it,
 * and the sticker comes in on it as the cover lands (`shareArrival.ts`).
 */
function ArrivingStory({
  progress,
  story,
  width,
  height,
  children,
}: {
  progress: SharedValue<number>;
  story: LyricStoryBackground;
  width: number;
  height: number;
  children: ReactNode;
}) {
  const view = useRef<ComponentRef<typeof View>>(null);
  const start = useSharedValue<GroundStart | null>(null);
  useLayoutEffect(() => {
    const cover = flights.get().get(SHARE_FLIGHT)?.parts["cover"]?.fromRect;
    const place = measureRectNow(view.current);
    if (cover !== undefined && place !== undefined) start.set(groundStart(cover, place));
  }, [start]);
  const ground = useAnimatedStyle(() => {
    const { opacity, x, y, scaleX, scaleY } = groundAt(progress.get(), start.get());
    return {
      opacity,
      transform: [{ translateX: x }, { translateY: y }, { scaleX }, { scaleY }],
    };
  });
  const sticker = useAnimatedStyle(() => ({ opacity: stretch(progress.get(), 0.45, 0.8) }));
  return (
    <View ref={view} collapsable={false} style={{ width, height }}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { borderRadius: PREVIEW_RADIUS, overflow: "hidden" },
          ground,
        ]}
      >
        <StoryGround story={story} width={width} height={height} />
      </Animated.View>
      <Animated.View className="flex-1 items-center justify-center" style={sticker}>
        {children}
      </Animated.View>
    </View>
  );
}

/**
 * The song share sheet (docs/spec.md, "Sharing a song"): the card as a
 * sticker on a Story in the cover's colours, and the destinations row under
 * it. Close (or Back) closes it. [leaving] while the cover flies back to the player.
 */
export function SongSharePreview({
  content,
  leaving,
}: {
  content: SongShareContent;
  leaving: boolean;
}) {
  const { strings, language } = useLocalisation();
  const colours = useMemo(() => songCardColours(content.palette), [content.palette]);
  const cover = useCardCover(content, EXPORT_PX * 0.86);
  const card: ImageSource = useRef(null);
  // The sticker keeps the preview's corners; WhatsApp and More get the card square.
  const square = useDrawingCorners();

  useEffect(
    () =>
      addScreenBackHandler(() => {
        leaveSongShare();
        return true;
      }),
    [],
  );

  const progress = useFlightProgress(SHARE_FLIGHT, 1, true);
  useEffect(() => () => endFlight(SHARE_FLIGHT), []);

  const links = content.links;
  const share = useImageShare({
    source: card,
    fileName: () => cardFileName(content.title),
    what: "the song",
    sheetTitle: strings.share.shareSong,
    logTag: LOG_TAG,
    storyBackground: colours.story,
    prepare: async (destination) => {
      if (!(await cover.prepare())) return false;
      if (flights.get().get(SHARE_FLIGHT)?.stage === "flying") {
        // The card is drawn whole: what still flies to it lands now.
        endFlight(SHARE_FLIGHT);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }
      if (destination !== "instagramStories") await square.startDrawing();
      return true;
    },
    afterDraw: square.endDrawing,
  });
  const destinations = songShareDestinations(share.apps, { links: links !== null }).map((key) =>
    key === "copyLink" || key === "spotify" || key === "ytMusic"
      ? linkDestination(key, links ?? SONG_LINKS_LOADING, strings)
      : share.image[key],
  );

  const exportWidth = EXPORT_PX / PixelRatio.get();

  return (
    <SharePreviewFrame
      onClose={leaveSongShare}
      arrival={progress}
      closing={leaving}
      renderPreview={(area) => {
        // The Story fitted into the area; the card laid out at the export's size, scaled down onto it.
        const storyWidth = Math.min(area.width, area.height / STORY_ASPECT);
        const storyHeight = storyWidth * STORY_ASPECT;
        const stickerWidth = storyWidth * STICKER_SHARE;
        const scale = exportWidth === 0 ? 1 : stickerWidth / exportWidth;
        return (
          <View
            accessible
            accessibilityLabel={`${content.title}, ${displayTag(content.artist, "artist", language)}`}
          >
            <ArrivingStory
              progress={progress}
              story={colours.story}
              width={storyWidth}
              height={storyHeight}
            >
              <View style={{ width: stickerWidth, height: stickerWidth * SONG_CARD_ASPECT }}>
                <View
                  style={{
                    position: "absolute",
                    left: (stickerWidth - exportWidth) / 2,
                    top: ((stickerWidth - exportWidth) * SONG_CARD_ASPECT) / 2,
                    transform: [{ scale }],
                  }}
                >
                  <SongCard
                    ref={card}
                    key={cover.retry}
                    content={{ ...content, artworkUri: cover.uri }}
                    colours={colours}
                    width={exportWidth}
                    scale={scale}
                    cornerRadius={square.drawing ? 0 : PREVIEW_RADIUS / scale}
                    onReady={cover.onReady}
                  />
                </View>
              </View>
            </ArrivingStory>
          </View>
        );
      }}
    >
      <View style={{ marginTop: CELL * 2 }}>
        <ShareDestinations
          destinations={destinations}
          known={share.known}
          disabled={share.disabled}
          arrival={progress}
        />
      </View>
    </SharePreviewFrame>
  );
}
