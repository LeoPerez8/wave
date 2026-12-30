import IconStack2 from "@tabler/icons-react-native/IconStack2";
import {
  artistSongLeading,
  MOTION_MS,
  type Catalogue,
  type FollowShow,
  type QueueContext,
  type YtArtistSectionNote,
} from "@wave/core";
import type { SongRow } from "@wave/client";
import type { FollowTarget } from "@wave/client/db/follows";
import { useCallback, useLayoutEffect, useMemo } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import type { ArtistImageSource } from "@/catalog/ArtistImage";
import { pageShown } from "@/catalog/artistHero";
import { grid } from "@/catalog/grid";
import { Crossfade } from "@/motion/Crossfade";
import { useFlightHeading, useFlightProgress } from "@/motion/FlightLayer";
import { motionDuration, timingConfig } from "@/motion/motionDuration";
import { usePageFlight } from "@/motion/pageFlight";
import { QuietFooter } from "@/catalog/QuietFooter";
import { TrackSkeletons } from "@/catalog/Skeletons";
import { CompactTitleFrame } from "@/components/CompactTitle";
import { EmptyState } from "@/components/EmptyState";
import { ScreenHeader } from "@/components/ScreenHeader";
import { ArtistHero, FollowPill } from "@/library/ArtistTabs";
import {
  ArtistTabsList,
  type AlbumCell,
  type ArtistPageSong,
  type ArtistTabsKnown,
} from "@/library/ArtistTabsList";
import { useLocalisation } from "@/localisation/localisation";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { playPage } from "@/playback/actions";
import type { ActionItems } from "@/playback/actionTargets";
import type { MixedItem } from "@/playback/mixedItems";
import { mixedSongEntry } from "@/songs/mixedSongs";
import type { SongListEntry } from "@/songs/songListSources";
import { ArtistStatsBlock } from "@/stats/ArtistStatsBlock";
import { ytArtistNote } from "@/ytmusic/YtArtistSection";

/** A song of an artist's page, the Library's or streamed, with its rank under Popular, if any. */
export type ArtistSong = ArtistPageSong & { readonly popularRank: number | undefined };

/** What the quiet line under Popular says: what YouTube Music couldn't add, or that it's off. */
export type ArtistPageNote = Exclude<YtArtistSectionNote, "loading"> | "off";

/** The quiet line under Popular, and Try Again when the page can ask again (null: not offered). */
export interface ArtistPageQuiet {
  readonly note: ArtistPageNote | null;
  readonly retry: (() => void) | null;
}

/** An artist's page with the artist known: the head, then the tabs over what was read. */
export interface ArtistPageShown<S extends ArtistSong> {
  readonly status: "shown";
  /** The artist's name: the title beside Back once the head scrolls away, and the Songs child's. */
  readonly name: string;
  /** Who Follow beside Back follows; null until the page knows. */
  readonly follow: FollowTarget | null;
  /** The hero's photo, and whether it is still being read (a skeleton while nothing is known). */
  readonly hero: ArtistImageSource;
  readonly heroLoading: boolean;
  /** The page-top gradient's cover (`PageTopGradient`): a local path, "loading", or the playing song's. */
  readonly cover: string | null | "loading" | undefined;
  /** Whether Play and Shuffle play the open tab (once there's something to play). */
  readonly playable: boolean;
  /** What the tabs show (Core's `artistTabItems`). */
  readonly known: ArtistTabsKnown<S>;
  readonly context: QueueContext;
  /** In Library's Your albums: the artist's albums the Library has. */
  readonly yourAlbums: readonly AlbumCell[];
  /** Whether the page is an integrated view: its Library albums open integrated. */
  readonly integrated: boolean;
  readonly shows: readonly FollowShow[];
  /** About's Stats block: the Library artist's id and songs once read; null with none. */
  readonly stats: { readonly artistId: number; readonly songs: readonly SongRow[] } | null;
  /** What the selection bar acts on. */
  readonly target: (items: readonly MixedItem[]) => ActionItems;
  /** Whether the songs tabs offer the sort chosen for artists beside Find. */
  readonly sortable: boolean;
  /** Whether the songs are ranked as listed (`artistSongLeading`): Popular's rows lead with the rank. */
  readonly ranked: boolean;
  /** Under Popular: the quiet line, or null while YouTube Music is asked or has nothing to say. */
  readonly quiet: ArtistPageQuiet | null;
}

/**
 * An artist as their page draws it, whatever it was read from (docs/spec.md › Artist page):
 * every reader (the Library's, YouTube Music's) fills this in, and the page never asks which.
 * Loading: nothing known of the artist yet; gone: they left the Library.
 */
export type ArtistPageModel<S extends ArtistSong = ArtistSong> =
  { readonly status: "loading" | "gone" } | ArtistPageShown<S>;

/** The quiet line's text (the catalogue's). */
const noteText = (note: ArtistPageNote, strings: Catalogue): string =>
  note === "off" ? strings.library.ytArtistOff : ytArtistNote(note, strings);

/** The page under Back: the hero over the tabs (`ArtistTabsList`). */
function ArtistTabs<S extends ArtistSong>({
  model,
  songsOnly,
}: {
  model: ArtistPageShown<S>;
  songsOnly: boolean;
}) {
  const { strings } = useLocalisation();
  const { ranked, context, playable, hero, heroLoading, stats: statsOf, quiet } = model;
  const entry = useCallback(
    (song: S): SongListEntry =>
      mixedSongEntry(song, {
        leading: artistSongLeading(song.popularRank, ranked),
        kindLine: true,
      }),
    [ranked],
  );
  const stats = useMemo(
    () =>
      statsOf === null ? null : (
        <ArtistStatsBlock artistId={statsOf.artistId} songs={statsOf.songs} />
      ),
    [statsOf],
  );
  const flight = usePageFlight();
  const progress = useFlightProgress(flight, 1, true);
  const arriving = useAnimatedStyle(() => ({ opacity: pageShown(progress.get()) }));
  const head = (play: readonly S[]) => (
    <ArtistHero
      artist={hero}
      flight={songsOnly ? "" : flight}
      loading={heroLoading}
      onPlay={
        playable && play.length > 0
          ? (shuffle) => void playPage(play, undefined, context, { shuffle })
          : null
      }
    />
  );
  return (
    <Animated.View style={[{ flex: 1 }, arriving]}>
      <ArtistTabsList
        known={model.known}
        head={songsOnly ? null : head}
        context={context}
        entry={entry}
        yourAlbums={model.yourAlbums}
        integrated={model.integrated}
        shows={model.shows}
        stats={stats}
        target={model.target}
        sortable={model.sortable}
        rankedPopular={ranked}
        popularFooter={
          quiet === null ? null : (
            <QuietFooter
              line={quiet.note === null ? null : noteText(quiet.note, strings)}
              retry={quiet.retry}
            />
          )
        }
      />
    </Animated.View>
  );
}

/** Back and Follow, which the flying photo passes over: they fade in as it lands. */
function useHeaderArrival() {
  const flying = useFlightHeading(usePageFlight()) === "to";
  const shown = useSharedValue(flying ? 0 : 1);
  useLayoutEffect(() => {
    shown.set(flying ? 0 : withTiming(1, timingConfig(motionDuration(MOTION_MS.searchCrossfade))));
  }, [flying, shown]);
  return useAnimatedStyle(() => ({ opacity: shown.get() }));
}

/**
 * The Artist page, one for every artist (docs/spec.md › Artist page): their photo edge to edge
 * with their name over its foot, Follow beside Back, Play and Shuffle, then the tabs
 * (`ArtistTabsList`), under Popular a quiet line with Try Again when YouTube Music couldn't
 * answer. [songsOnly] draws the Songs child: the name beside Back over every song.
 */
export function ArtistPage<S extends ArtistSong>({
  model,
  songsOnly = false,
}: {
  model: ArtistPageModel<S>;
  songsOnly?: boolean;
}) {
  const { strings } = useLocalisation();
  const shown = model.status === "shown" ? model : null;
  const headerArrival = useHeaderArrival();
  return (
    <CompactTitleFrame title={shown === null || shown.name === "" ? undefined : shown.name}>
      <View className="flex-1 bg-background">
        <PageTopGradient
          cover={shown !== null ? shown.cover : model.status === "loading" ? "loading" : undefined}
        />
        <ScreenHeader
          overlay={shown !== null && !songsOnly}
          rowStyle={headerArrival}
          title={shown !== null && songsOnly ? shown.name : undefined}
          actions={
            shown === null || songsOnly || shown.follow === null ? null : (
              <FollowPill artist={shown.follow} />
            )
          }
        />
        <Crossfade swapKey={model.status} style={{ flex: 1 }}>
          {shown !== null ? (
            <ArtistTabs model={shown} songsOnly={songsOnly} />
          ) : model.status === "gone" ? (
            <View style={{ paddingHorizontal: grid.margin }}>
              <EmptyState
                icon={IconStack2}
                title={strings.library.gone.artist}
                message={strings.library.filesGone}
              />
            </View>
          ) : (
            <View style={{ paddingHorizontal: grid.margin }}>
              <TrackSkeletons label={strings.library.loadingDetail.artist} />
            </View>
          )}
        </Crossfade>
      </View>
    </CompactTitleFrame>
  );
}
