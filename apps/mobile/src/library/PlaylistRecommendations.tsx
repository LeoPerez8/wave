import IconArrowDown from "@tabler/icons-react-native/IconArrowDown";
import IconPlus from "@tabler/icons-react-native/IconPlus";
import IconX from "@tabler/icons-react-native/IconX";
import {
  goToSuggestionsOffered,
  PLAYLIST_SHOWN_OFFERS,
  type PlaylistRecommendationSlot,
  MOTION_MS,
} from "@wave/core";
import { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, useWindowDimensions, View } from "react-native";

import { Text } from "@/components/Text";
import Animated, {
  FadeIn,
  LayoutAnimationConfig,
  ReduceMotion,
  useReducedMotion,
} from "react-native-reanimated";

import { CELL, grid, twoLineRowHeight } from "@/catalog/grid";
import { useLocalisation } from "@/localisation/localisation";
import { ControlledTrackRowSkeleton, SkeletonGroup } from "@/catalog/Skeletons";
import { TitledSection } from "@/catalog/TitledSection";
import { FloatingPill } from "@/components/FloatingPill";
import { IconButton } from "@/components/IconButton";
import { TextButton } from "@/components/TextButton";
import { makeExternalStore, type ExternalStore } from "@wave/client/externalStore";
import { useScreenSight } from "@/lib/screenSight";
import { playTrackIds, playYtSongs } from "@/playback/actions";
import { listedTrackItem, tracksTarget, type ActionItems } from "@/playback/actionTargets";
import { useListSelection, type ListSelection } from "@/selection/useListSelection";
import {
  mixedSongEntry,
  openMixedSongActions,
  runMixedSongSwipe,
  type ListedSong,
} from "@/songs/mixedSongs";
import { useSongRows } from "@/songs/useSongRows";

import type { PlaylistEntryRow } from "@wave/client";
import {
  createPlaylistSuggestionsVisit,
  type PlaylistSuggestionsVisit,
} from "./playlistSuggestionsVisit";

const offerKey = (song: PlaylistRecommendationSlot): string => song.key;

type LibraryRows = ReturnType<PlaylistSuggestionsVisit["libraryRows"]["get"]>;

/** An offer as a listed song: the Library's song once read, else YT Music's, streamed. */
const listedOffer = (
  song: PlaylistRecommendationSlot,
  libraryById: LibraryRows,
): ListedSong | null => {
  if (song.track.source === "stream") return { source: "stream", song: song.track };
  const local = libraryById.get(song.track.id);
  return local === undefined ? null : { source: "library", track: local };
};

/**
 * The selection of a playlist's Recommendations, kept by the playlist's screen: the list may
 * recycle the section away while it is out of sight, and the checked offers stay. It is its own
 * list's, so it never mixes with a selection of the playlist's songs. It reads the offers when
 * needed, so the screen renders only as its own selection changes.
 */
export const usePlaylistRecommendationsSelection = (
  visit: PlaylistSuggestionsVisit,
): ListSelection<PlaylistRecommendationSlot> => {
  const { session, libraryRows } = visit;
  const items = useCallback(() => {
    const libraryById = libraryRows.get();
    return session
      .get()
      .slots.filter(
        (song): song is PlaylistRecommendationSlot =>
          song !== null && listedOffer(song, libraryById) !== null,
      );
  }, [session, libraryRows]);
  const target = useCallback(
    (selected: readonly PlaylistRecommendationSlot[]): ActionItems => {
      const libraryById = libraryRows.get();
      return tracksTarget(
        selected.flatMap((song) => {
          const listed = listedOffer(song, libraryById);
          return listed === null ? [] : [listedTrackItem(listed)];
        }),
      );
    },
    [libraryRows],
  );
  return useListSelection({ items, keyOf: offerKey, target });
};

/** A replacement fades into its slot; with reduce motion on it just appears. */
const arrive = FadeIn.duration(MOTION_MS.tileCrossfade).reduceMotion(ReduceMotion.Never);

/**
 * The section's height with its heading and five offers: what a list that never mounted it
 * should expect, so a tap can scroll the section up rather than stop at its first line.
 */
export const suggestionsSectionHeight = (fontScale: number): number =>
  CELL * 12.5 + PLAYLIST_SHOWN_OFFERS * twoLineRowHeight(fontScale);

/** Add and Dismiss: the controls each offer row ends with. */
const CONTROLS = 2;

/** Heard by TalkBack without moving its focus. */
const announce = (message: string): void => AccessibilityInfo.announceForAccessibility(message);

/**
 * The suggestions of the calling screen's playlist visit. They load from the opening on,
 * while [wanted] (the list would show the section) and the screen is in sight, whether or not
 * the section ever mounts. [sectionSight] is when the section came into sight in its list
 * (`Date.now()`), null while it's out of sight. [items] are the playlist's entries as read:
 * while wanted, an offer they now hold leaves before the frame paints. Following them renders
 * nothing here.
 */
export const usePlaylistSuggestionsVisit = (
  playlistId: number,
  wanted: boolean,
  sectionSight: ExternalStore<number | null>,
  items: readonly PlaylistEntryRow[] | undefined,
): PlaylistSuggestionsVisit => {
  const screen = useScreenSight();
  const [visit] = useState(() => createPlaylistSuggestionsVisit(playlistId));
  const [wantedStore] = useState(() => makeExternalStore(wanted));
  useLayoutEffect(() => wantedStore.set(wanted), [wantedStore, wanted]);
  useLayoutEffect(() => {
    if (wanted && items !== undefined) visit.playlistRead(items);
  }, [visit, wanted, items]);
  useEffect(
    () => visit.follow(screen, wantedStore, sectionSight),
    [visit, screen, wantedStore, sectionSight],
  );
  return visit;
};

/**
 * The pill that takes a long playlist to its suggestions, while the list's scrolling [wanted] it
 * and the section has something to go to (offers, a load or a failure line). Following both
 * renders only this.
 */
export function GoToSuggestions({
  visit,
  wanted,
  bottom,
  onPress,
}: {
  visit: PlaylistSuggestionsVisit;
  wanted: ExternalStore<boolean>;
  bottom: number;
  onPress: () => void;
}) {
  const { session } = visit;
  const label = useLocalisation().strings.playlists.goToSuggestions;
  const offered = useSyncExternalStore(session.subscribe, () =>
    goToSuggestionsOffered(session.get()),
  );
  const isWanted = useSyncExternalStore(wanted.subscribe, wanted.get);
  if (!offered || !isWanted) return null;
  return <FloatingPill icon={IconArrowDown} label={label} bottom={bottom} onPress={onPress} />;
}

/**
 * The section showing a [visit]'s offers: it holds nothing of its own, so the list can
 * recycle it away and back. Shown only with YT Music on: its suggestions come from radios.
 * The menu offers Select ([selection], `usePlaylistRecommendationsSelection`): while selecting,
 * taps check offers, which show no Add or Dismiss, and the title offers no Refresh.
 */
export function PlaylistRecommendations({
  playlistId,
  items,
  visit,
  selection,
}: {
  playlistId: number;
  items: readonly PlaylistEntryRow[];
  visit: PlaylistSuggestionsVisit;
  selection: ListSelection<PlaylistRecommendationSlot>;
}) {
  const { selecting } = selection;
  const text = useLocalisation().strings.playlists;
  const { fontScale } = useWindowDimensions();
  const { session, libraryRows, busyLabels: labels } = visit;
  const libraryById = useSyncExternalStore(libraryRows.subscribe, libraryRows.get);
  const state = useSyncExternalStore(session.subscribe, session.get);
  const reduceMotion = useReducedMotion();
  const busyLabels = useSyncExternalStore(labels.subscribe, labels.get);
  const labelSlot = (slot: number, label: string | undefined) =>
    labels.update((previous) => {
      const next = new Map(previous);
      if (label === undefined) next.delete(slot);
      else next.set(slot, label);
      return next;
    });
  const play = ({ track }: PlaylistRecommendationSlot) => {
    const context = { kind: "playlist", id: String(playlistId) } as const;
    if (track.source === "library") void playTrackIds([Number(track.id)], new Set(), 0, context);
    else void playYtSongs([track], 0, context);
  };
  const songs = state.slots.filter((song) => song !== null);
  const listedOf = (song: PlaylistRecommendationSlot): ListedSong | null =>
    listedOffer(song, libraryById);
  const offers = useSongRows({
    data: songs,
    keyExtractor: offerKey,
    song: (song) => {
      const listed = listedOf(song);
      return listed === null ? null : mixedSongEntry(listed);
    },
    context: { kind: "playlist", id: String(playlistId) },
    onPlay: play,
    onMenu: (song, options) => {
      const listed = listedOf(song);
      if (listed !== null) openMixedSongActions(listed, options);
    },
    onSongSwipe: (song, shown) => {
      const listed = listedOf(song);
      if (listed !== null) runMixedSongSwipe(listed, shown);
    },
    selection,
  });
  // While one slot is replaced the others keep their look (no section-wide dimming) and take
  // their own taps; the session saves them in turn and ignores a repeated tap on a busy offer.
  const act = async (song: PlaylistRecommendationSlot, kind: "add" | "dismiss") => {
    const { title } = song.track;
    const index = state.slots.indexOf(song);
    const busy = session.get().pending.includes(song.key);
    const acting = kind === "add" ? session.accept(song.key) : session.dismiss(song.key);
    // The session publishes the slot's placeholder synchronously when it takes the tap.
    if (busy || !session.get().pending.includes(song.key)) return;
    const label = kind === "add" ? text.adding(title) : text.dismissing(title);
    labelSlot(index, label);
    announce(label);
    const saved = await acting;
    labelSlot(index, undefined);
    const after = session.get();
    if (!saved) {
      if (after.error === "save")
        announce(kind === "add" ? text.couldntAddSong(title) : text.couldntDismissSong(title));
      return;
    }
    const done = kind === "add" ? text.addedSong(title) : text.dismissedSong(title);
    const next = after.slots[index];
    announce(
      `${done} ${
        after.unfilled.includes(index)
          ? text.couldntLoadAnother
          : next == null
            ? text.noMoreMatching
            : text.next(next.track.title)
      }`,
    );
  };
  const retryRefill = () => {
    const retrying = state.unfilled;
    void session.renew({ refillOnly: true }).then(() => {
      const after = session.get();
      announce(
        retrying.some((slot) => after.unfilled.includes(slot))
          ? text.couldntLoadAnother
          : text.recommendationsUpdated,
      );
    });
  };
  const refresh = () => {
    void session.refresh().then((outcome) => {
      if (outcome === null) return;
      announce(
        outcome === "updated"
          ? text.recommendationsUpdated
          : outcome === "none"
            ? text.noMoreMatching
            : text.couldntLoadAnother,
      );
    });
  };
  const offerRow = (song: PlaylistRecommendationSlot) => {
    // While selecting a tap checks the offer, so it shows no Add or Dismiss.
    if (selecting) return <View style={{ minHeight: grid.row }}>{offers.render(song, 0)}</View>;
    return (
      <View className="flex-row items-center" style={{ minHeight: grid.row }}>
        <View className="flex-1">{offers.render(song, 0)}</View>
        <IconButton
          icon={IconPlus}
          label={text.addRecommendation(song.track.title)}
          disabled={state.loading}
          onPress={() => {
            void act(song, "add");
          }}
        />
        <IconButton
          icon={IconX}
          label={text.dismissRecommendation(song.track.title)}
          disabled={state.loading}
          onPress={() => {
            void act(song, "dismiss");
          }}
        />
      </View>
    );
  };
  // Each slot keeps its place: an offer, its same-size placeholder while it is replaced, or
  // (its replacement failed) a retry of the same height. An exhausted slot leaves the list.
  const slotContent = (song: PlaylistRecommendationSlot | null, index: number) => {
    if (state.pendingSlots.includes(index))
      return {
        key: `pending-${index}`,
        placeholder: true,
        node: (
          <View
            accessible
            accessibilityLabel={busyLabels.get(index) ?? text.loadingAnother}
            accessibilityState={{ busy: true }}
          >
            <ControlledTrackRowSkeleton controls={CONTROLS} />
          </View>
        ),
      };
    if (song === null && state.unfilled.includes(index))
      return {
        key: `unfilled-${index}`,
        placeholder: true,
        node: (
          <View
            className="flex-row items-center justify-between"
            style={{ height: twoLineRowHeight(fontScale), gap: CELL * 2 }}
          >
            <Text
              variant="subheadline"
              tone="secondary"
              className="flex-1"
              accessibilityLiveRegion="polite"
            >
              {text.savedButNoAnother}
            </Text>
            <TextButton label={text.tryAgain} onPress={retryRefill} />
          </View>
        ),
      };
    if (song === null) return null;
    return { key: song.key, placeholder: false, node: offerRow(song) };
  };
  const shownSlots = state.slots.flatMap((song, index) => {
    const content = slotContent(song, index);
    return content === null ? [] : [content];
  });
  return (
    <TitledSection
      label
      title={text.recommendedSongs}
      status={state.loading ? text.loading : undefined}
      action={
        state.error === "load"
          ? {
              label: text.tryAgain,
              onPress: () => {
                // Asking afresh draws other seed songs, once "Loading…" has painted.
                void session.renew({ turn: "paint" });
              },
            }
          : state.loading || items.length === 0 || selecting
            ? undefined
            : { label: text.refreshRecommendations, onPress: refresh }
      }
    >
      {state.loading && songs.length === 0 ? (
        <SkeletonGroup label={text.loadingRecommended}>
          {Array.from({ length: PLAYLIST_SHOWN_OFFERS }, (_, i) => (
            <ControlledTrackRowSkeleton key={i} controls={CONTROLS} />
          ))}
        </SkeletonGroup>
      ) : (
        <LayoutAnimationConfig skipEntering>
          {shownSlots.map(({ key, placeholder, node }) => (
            // A tap swaps to the placeholder at once; what replaces it fades in, in place.
            <Animated.View key={key} entering={placeholder || reduceMotion ? undefined : arrive}>
              {node}
            </Animated.View>
          ))}
        </LayoutAnimationConfig>
      )}
      {(state.error === "save" || state.error === "load") && (
        <Text variant="subheadline" tone="secondary" accessibilityLiveRegion="polite">
          {state.error === "save" ? text.couldntSaveChoice : text.couldntLoadRecommendations}
        </Text>
      )}
      {!state.loading && state.error === null && shownSlots.length === 0 && (
        <Text variant="subheadline" tone="secondary">
          {items.length === 0 ? text.addSongsForRecommendations : text.noMoreMatching}
        </Text>
      )}
    </TitledSection>
  );
}
