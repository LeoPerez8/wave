import { drawnTextSize, largeCoverRadius, linesOf } from "@wave/core";
import { useWindowDimensions, View } from "react-native";

import { Artwork } from "@/catalog/Artwork";
import { openCoverViewer } from "@/catalog/CoverViewer";
import { CELL, grid } from "@/catalog/grid";
import {
  HeadActionButton,
  LineWithActions,
  PlayShuffle,
  type HeadAction,
} from "@/catalog/PlayShuffle";
import { HiddenSkeletonBox, HiddenSkeletonLine, PlayShuffleSkeleton } from "@/catalog/Skeletons";
import { CompactTitleMark } from "@/components/CompactTitle";
import { Text } from "@/components/Text";
import { ALBUM_TITLE } from "@/components/textVariants";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { drawnTextSizes } from "@/native/drawnTextSizes";
import { DownloadProgressLine } from "@/ytmusic/DownloadGroupControls";
import { ArtworkOpeningView } from "@/motion/ArtworkOpeningView";

/** The album's cover on its page, beside its credits to leave room for the tracks below. */
const COMPACT_COVER = 103;
const CENTRED_COVER = 145;
const COVER_GAP = 15;
/** Keep enough room for the credit and info even when the title itself is very short. */
const MIN_CREDIT_EM = 8;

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
 * its title, artist and furniture (with the download icon at its end); tapping the cover opens it
 * large. The download's progress and Play / Shuffle follow below. Until the album is known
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
}) {
  const { width, fontScale } = useWindowDimensions();
  const room = Math.max(0, width - 2 * grid.margin);
  const column = room - COMPACT_COVER - COVER_GAP;
  const size = drawnTextSize(drawnTextSizes(fontScale), ALBUM_TITLE.fontSize);
  // Decide from the compact column before layout. The wider centred title never feeds back
  // into the decision, and a download appearing under the artist cannot move the cover.
  const centred =
    column < MIN_CREDIT_EM * size ||
    (title !== undefined && (title.includes("\n") || linesOf(title, column, size) > 2));
  const side = centred ? Math.min(CENTRED_COVER, room) : COMPACT_COVER;
  const alignment = centred ? "text-center" : "";
  const radius = largeCoverRadius(side);
  return (
    <View style={{ gap: CELL * 2, paddingBottom: CELL }}>
      <View
        className={centred ? "items-center" : "flex-row items-center"}
        style={{ gap: centred ? 18 : COVER_GAP }}
      >
        {title === undefined ? (
          <HiddenSkeletonBox width={side} height={side} radius={radius} />
        ) : (
          <PageCover
            title={title}
            uri={artworkUri}
            radius={radius}
            side={side}
            transitionKey={transitionKey}
          />
        )}
        <View className={centred ? "self-stretch" : "flex-1"} style={{ minWidth: 0 }}>
          {title === undefined ? (
            <HiddenSkeletonLine lineHeight={centred ? 32 : ALBUM_TITLE.lineHeight} width="100%" />
          ) : (
            <CompactTitleMark>
              <Text
                variant={centred ? "largeTitle" : "albumTitle"}
                className={alignment}
                accessibilityRole="header"
              >
                {title}
              </Text>
            </CompactTitleMark>
          )}
          {artist !== null && artist.name !== "" && (
            <ArtistLine artist={artist} centred={centred} />
          )}
          {(loading || furniture !== null) && (
            <View style={{ marginTop: centred ? 3 : 6 }}>
              {loading && (
                <View className={centred ? "self-center" : ""} style={{ width: "65%" }}>
                  <HiddenSkeletonLine lineHeight={18} width="100%" />
                </View>
              )}
              {furniture !== null && (
                <LineWithActions
                  centred={centred}
                  actions={download && <HeadActionButton action={download} />}
                >
                  <Text variant="footnote" className={alignment} tone="secondary" tabular>
                    {furniture}
                  </Text>
                </LineWithActions>
              )}
            </View>
          )}
        </View>
      </View>
      <DownloadProgressLine download={progress} />
      {loading ? (
        <PlayShuffleSkeleton centred />
      ) : (
        onPlay !== null && (
          <PlayShuffle centred onPlay={() => onPlay(false)} onShuffle={() => onPlay(true)} />
        )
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
}: {
  title: string;
  uri: string | undefined;
  radius: number;
  side: number;
  transitionKey?: string | undefined;
}) {
  const { library } = useLocalisation().strings;
  const artwork = <Artwork uri={uri} size={side} radius={radius} />;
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

function ArtistLine({ artist, centred }: { artist: BackCoverArtist; centred: boolean }) {
  const { onPress } = artist;
  const name = (
    <Text
      variant="subheadline"
      className={centred ? "text-center" : ""}
      tone={onPress === null ? "secondary" : "accent"}
    >
      {artist.name}
    </Text>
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
