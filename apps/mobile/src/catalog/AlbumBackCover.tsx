import { largeCoverRadius } from "@wave/core";
import { View } from "react-native";

import { Artwork } from "@/catalog/Artwork";
import { openCoverViewer } from "@/catalog/CoverViewer";
import { CELL } from "@/catalog/grid";
import {
  HeadActionButton,
  LineWithActions,
  PlayShuffle,
  type HeadAction,
} from "@/catalog/PlayShuffle";
import { HiddenSkeletonBox, HiddenSkeletonLine, PlayShuffleSkeleton } from "@/catalog/Skeletons";
import { CompactTitleMark } from "@/components/CompactTitle";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { DownloadProgressLine } from "@/ytmusic/DownloadGroupControls";

/** The album's cover on its page, centred: a back cover, leaving room for the tracks below. */
const BACK_COVER = CELL * 29;

/** The album's artist line: a link to the artist when it leads somewhere. */
export interface BackCoverArtist {
  readonly name: string;
  /** "Go to <artist>", heard on the link. */
  readonly accessibilityLabel: string;
  /** Opens the artist; null while there's nowhere to go, and the line is plain text. */
  readonly onPress: (() => void) | null;
}

/**
 * Every album's head, a Library album's and a YT Music album's alike (#2575): the cover
 * centred (a tap opens it large), then the title, artist, furniture (with the download icon at its end), the
 * download's progress and Play / Shuffle, all centred under it. Until the album is known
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
}) {
  const radius = largeCoverRadius(BACK_COVER);
  return (
    <View style={{ gap: CELL * 2, paddingBottom: CELL }}>
      <View className="items-center">
        {title === undefined ? (
          <HiddenSkeletonBox width={BACK_COVER} height={BACK_COVER} radius={radius} />
        ) : (
          <PageCover title={title} uri={artworkUri} radius={radius} />
        )}
      </View>
      <View className="items-center" style={{ gap: CELL / 2 }}>
        {title === undefined ? (
          <HiddenSkeletonLine lineHeight={34} width="70%" />
        ) : (
          <CompactTitleMark>
            <Text variant="title1" accessibilityRole="header" className="text-center">
              {title}
            </Text>
          </CompactTitleMark>
        )}
        {artist !== null && artist.name !== "" && <ArtistLine artist={artist} />}
        {loading && <HiddenSkeletonLine lineHeight={18} width="40%" />}
        {furniture !== null && (
          <View className="self-stretch">
            <LineWithActions centred actions={download && <HeadActionButton action={download} />}>
              <Text variant="catalog" tone="secondary" tabular className="text-center">
                {furniture}
              </Text>
            </LineWithActions>
          </View>
        )}
        <DownloadProgressLine download={progress} />
      </View>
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
}: {
  title: string;
  uri: string | undefined;
  radius: number;
}) {
  const { library } = useLocalisation().strings;
  const cover = <Artwork uri={uri} size={BACK_COVER} radius={radius} />;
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
          pageSide: BACK_COVER,
          // A number only on the old architecture.
          from: typeof currentTarget === "number" ? null : currentTarget,
        })
      }
    >
      {cover}
    </Press>
  );
}

function ArtistLine({ artist }: { artist: BackCoverArtist }) {
  const { onPress } = artist;
  if (onPress === null)
    return (
      <Text variant="body" weight={500} tone="secondary" className="text-center">
        {artist.name}
      </Text>
    );
  return (
    <Press
      accessibilityRole="link"
      accessibilityLabel={artist.accessibilityLabel}
      onPress={onPress}
      haptic="selection"
      className="justify-center"
      hitSlop={{ top: CELL * 2, bottom: CELL * 2 }}
    >
      <Text variant="body" weight={500} tone="accent" className="text-center">
        {artist.name}
      </Text>
    </Press>
  );
}
