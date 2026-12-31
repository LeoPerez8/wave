import { drawnTextSize, largeCoverRadius, linesOf } from "@wave/core";
import { useSyncExternalStore } from "react";
import { useWindowDimensions, View } from "react-native";

import { Artwork } from "@/catalog/Artwork";
import { openCoverViewer } from "@/catalog/CoverViewer";
import { CELL, grid } from "@/catalog/grid";
import {
  HeadActionButton,
  LINE_ACTION_ROOM,
  LineWithActions,
  PlayShuffle,
  type HeadAction,
} from "@/catalog/PlayShuffle";
import { HiddenSkeletonBox, HiddenSkeletonLine, PlayShuffleSkeleton } from "@/catalog/Skeletons";
import { CompactTitleMark } from "@/components/CompactTitle";
import { Text } from "@/components/Text";
import { ALBUM_TITLE, SUBHEADLINE_SIZE } from "@/components/textVariants";
import { TITLE_CONTROL } from "@/components/titleMenu";
import { useLocalisation } from "@/localisation/localisation";
import { flights } from "@/motion/flight";
import { FlightEnd } from "@/motion/FlightLayer";
import { measureRectNow, type Measurable } from "@/motion/measureRect";
import { useThemeColor } from "@/theme/useThemeColor";
import { Press } from "@/motion/Press";
import { drawnTextSizes } from "@/native/drawnTextSizes";
import { DownloadProgressLine } from "@/ytmusic/DownloadGroupControls";
import { Crossfade } from "@/motion/Crossfade";
import { ArtworkOpeningView } from "@/motion/ArtworkOpeningView";

/** The album's cover on its page, beside its credits to leave room for the tracks below. */
const COMPACT_COVER = 103;
const CENTRED_COVER = 145;
const COVER_GAP = 15;
/** Keep enough room for the credit and info even when the title itself is very short. */
const MIN_CREDIT_EM = 8;

const LARGE_TITLE = 26;

/** Where an end is while all of it shows: a page scrolled down has its head above the window. */
const inSight = (view: Measurable | null) => {
  const rect = measureRectNow(view);
  return rect !== undefined && rect.top >= 0 ? rect : undefined;
};

/** [flight] for the end that shows [text], "" when the [part] that flies says something else. */
const useFlightOf = (flight: string, part: "album" | "artist", text: string | undefined): string =>
  useSyncExternalStore(flights.subscribe, () => {
    const draw = flights.get().get(flight)?.parts[part]?.draw;
    return draw !== undefined && "text" in draw && draw.text === text ? flight : "";
  });

/** The album's artist line: a link to the artist when it leads somewhere. */
export interface BackCoverArtist {
  readonly name: string;
  /** "Go to <artist>", heard on the link. */
  readonly accessibilityLabel: string;
  /** Opens the artist; null while there's nowhere to go, and the line is plain text. */
  readonly onPress: (() => void) | null;
}

/**
 * Every album's head, a Library album's and a YT Music album's alike (#2575): the cover beside or above
 * its title, artist and furniture; tapping the cover opens it large. The download icon ends the
 * title's line, as Now Playing's star does (#3301), or the furniture line when the title needs
 * the whole width. The download's progress and Play / Shuffle follow below. Until the album is known
 * ([title] undefined) a still cover and title line stand in; while its page loads
 * ([loading]) the furniture and Play / Shuffle are skeletons.
 */
export function AlbumBackCover({
  title,
  artworkUri,
  artist,
  furniture,
  loading = false,
  download,
  progress,
  onPlay,
  transitionKey,
  flight = "",
}: {
  title: string | undefined;
  artworkUri: string | undefined;
  artist: BackCoverArtist | null;
  furniture: string | null;
  loading?: boolean;
  /** The album's download icon, when it has one. */
  download: HeadAction | null;
  /** Its progress ("Downloading · 3 of 10") and the group its controls act on. */
  progress: { readonly progress: string | null; readonly group: string | null };
  /** Plays the album, shuffled or not; null when it has nothing to play. */
  onPlay: ((shuffle: boolean) => void) | null;
  transitionKey?: string | undefined;
  /** The player's flight that lands here (`albumLanding.tsx`). */
  flight?: string;
}) {
  const titleFlight = useFlightOf(flight, "album", title);
  const { width, fontScale } = useWindowDimensions();
  const room = Math.max(0, width - 2 * grid.margin);
  const column = room - COMPACT_COVER - COVER_GAP;
  const size = drawnTextSize(drawnTextSizes(fontScale), ALBUM_TITLE.fontSize);
  // Decide from the compact column before layout. The wider centred title never feeds back
  // into the decision, and a download appearing cannot move the cover.
  const centred =
    column < MIN_CREDIT_EM * size ||
    (title !== undefined && (title.includes("\n") || linesOf(title, column, size) > 2));
  // Whether the title still fits beside the download icon. Its room is kept with no icon in it, so
  // the title doesn't wrap again as the icon appears or goes.
  const iconByTitle =
    !centred && (title === undefined || linesOf(title, column - LINE_ACTION_ROOM, size) <= 2);
  const side = centred ? Math.min(CENTRED_COVER, room) : COMPACT_COVER;
  const alignment = centred ? "text-center" : "";
  const radius = largeCoverRadius(side);
  const action = download && <HeadActionButton action={download} />;
  return (
    <View style={{ gap: CELL * 2, paddingBottom: CELL }}>
      <View
        className={centred ? "items-center" : "flex-row items-center"}
        style={{ gap: centred ? 18 : COVER_GAP }}
      >
        <Crossfade swapKey={title === undefined ? "loading" : "cover"}>
          {title === undefined ? (
            <HiddenSkeletonBox width={side} height={side} radius={radius} />
          ) : (
            <PageCover
              flight={flight}
              title={title}
              uri={artworkUri}
              radius={radius}
              side={side}
              transitionKey={transitionKey}
            />
          )}
        </Crossfade>
        <View className={centred ? "self-stretch" : "flex-1"} style={{ minWidth: 0 }}>
          <Crossfade swapKey={title === undefined ? "loading" : "title"}>
            {title === undefined ? (
              <HiddenSkeletonLine lineHeight={centred ? 32 : ALBUM_TITLE.lineHeight} width="100%" />
            ) : (
              <LineWithActions
                actions={
                  iconByTitle && (
                    <View style={{ width: TITLE_CONTROL }}>
                      <HeadActionButton action={download} />
                    </View>
                  )
                }
              >
                <CompactTitleMark>
                  <FlightEnd
                    flight={titleFlight}
                    part="album"
                    size={centred ? LARGE_TITLE : ALBUM_TITLE.fontSize}
                    place={inSight}
                    style={hugs(centred)}
                  >
                    <Text
                      variant={centred ? "largeTitle" : "albumTitle"}
                      className={alignment}
                      accessibilityRole="header"
                    >
                      {title}
                    </Text>
                  </FlightEnd>
                </CompactTitleMark>
              </LineWithActions>
            )}
          </Crossfade>
          {artist !== null && artist.name !== "" && (
            // It ends before a download icon by the title, whose target reaches down to it.
            <View style={{ marginRight: iconByTitle ? LINE_ACTION_ROOM : 0 }}>
              <ArtistLine flight={flight} artist={artist} centred={centred} />
            </View>
          )}
          {(loading || furniture !== null) && (
            <Crossfade
              swapKey={loading ? "loading" : "info"}
              style={{ marginTop: centred ? 3 : 6 }}
            >
              {loading && (
                <View className={centred ? "self-center" : ""} style={{ width: "65%" }}>
                  <HiddenSkeletonLine lineHeight={18} width="100%" />
                </View>
              )}
              {furniture !== null && (
                <LineWithActions centred={centred} actions={!iconByTitle && action}>
                  <Text variant="footnote" className={alignment} tone="secondary" tabular>
                    {furniture}
                  </Text>
                </LineWithActions>
              )}
            </Crossfade>
          )}
        </View>
      </View>
      <DownloadProgressLine download={progress} />
      {(loading || onPlay !== null) && (
        <Crossfade swapKey={loading ? "loading" : "actions"}>
          {loading ? (
            <PlayShuffleSkeleton centred />
          ) : (
            onPlay !== null && (
              <PlayShuffle centred onPlay={() => onPlay(false)} onShuffle={() => onPlay(true)} />
            )
          )}
        </Crossfade>
      )}
    </View>
  );
}

/** The cover, a button that opens it at the screen's width (`CoverViewer`) when there is one. */
function PageCover({
  title,
  uri,
  radius,
  side,
  transitionKey,
  flight,
}: {
  flight: string;
  title: string;
  uri: string | undefined;
  radius: number;
  side: number;
  transitionKey?: string | undefined;
}) {
  const { library } = useLocalisation().strings;
  const artwork = (
    <FlightEnd flight={flight} part="cover" radius={radius} place={inSight}>
      <Artwork uri={uri} size={side} radius={radius} />
    </FlightEnd>
  );
  const cover = transitionKey ? (
    <ArtworkOpeningView openingKey={transitionKey} uri={uri}>
      {artwork}
    </ArtworkOpeningView>
  ) : (
    artwork
  );
  if (uri === undefined) return cover;
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={library.viewCover(title)}
      depth={0.02}
      onPress={({ currentTarget }) =>
        openCoverViewer({
          title,
          uri,
          pageSide: side,
          // A number only on the old architecture.
          from: typeof currentTarget === "number" ? null : currentTarget,
        })
      }
    >
      {cover}
    </Press>
  );
}

/** An end as wide as its words, which is what a copy of them lines up with. */
const hugs = (centred: boolean) =>
  ({ alignSelf: centred ? "center" : "flex-start", maxWidth: "100%" }) as const;

function ArtistLine({
  artist,
  centred,
  flight,
}: {
  artist: BackCoverArtist;
  centred: boolean;
  flight: string;
}) {
  const { onPress } = artist;
  const tone = onPress === null ? "secondary" : "accent";
  const name = (
    <FlightEnd
      flight={useFlightOf(flight, "artist", artist.name)}
      part="artist"
      size={SUBHEADLINE_SIZE}
      colour={useThemeColor(tone)}
      place={inSight}
      style={hugs(centred)}
    >
      <Text variant="subheadline" className={centred ? "text-center" : ""} tone={tone}>
        {artist.name}
      </Text>
    </FlightEnd>
  );
  if (onPress === null) return name;
  return (
    <Press
      accessibilityRole="link"
      accessibilityLabel={artist.accessibilityLabel}
      onPress={onPress}
      haptic="selection"
      hitSlop={{ top: CELL * 2, bottom: CELL * 2 }}
    >
      {name}
    </Press>
  );
}
