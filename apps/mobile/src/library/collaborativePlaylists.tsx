/**
 * A collaborative playlist on the phone (docs/spec.md, "Collaborative playlists", What it shows
 * and Refreshing): which playlists are collaborative and changed elsewhere, the members under a
 * page's name, the page's pull every 15 seconds while it is in sight, and the notice a private
 * copy's page gives once.
 */
import type { CollaborativePlaylist } from "@wave/client/db/collaborations";
import {
  collaborativePageMembers,
  collaborativePagePull,
  MEMBER_CIRCLES,
  ownMemberLanding,
  SYSTEM_SYNC_CLOCK,
} from "@wave/core";
import type * as Effect from "effect/Effect";
import { useEffect, useMemo, type ComponentRef, type RefObject } from "react";
import { View } from "react-native";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";

import { Text } from "@/components/Text";

import { CELL } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { MemberCircle } from "@/catalog/MemberCircle";
import { useCollaborations } from "@/collaboration/collaborativePlaylists";
import { TextButton } from "@/components/TextButton";
import { useReducedMotion } from "@/motion/motionDuration";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { MotionSwap } from "@/motion/MotionSwap";
import { Press } from "@/motion/Press";
import { tileTransition } from "@/motion/rowTransition";
import { useScreenSight } from "@/lib/screenSight";
import { useLocalisation } from "@/localisation/localisation";
import { syncCollaborativePage } from "@/sync/startSync";

import { LibraryStore, type LibraryStoreError } from "./LibraryStore";
import { playlistsChanged } from "./playlists";
import { appRuntime } from "./runtime";
import { libraryQuery, useLibraryQuery } from "./sharedQueries";

// oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
const readNotices = LibraryStore.use((store) => store.privateCopyNotices);

/** A pull that brings a change, or a membership change, is a playlists change. */
/** The private copies owing their notice, which `readyScreens.ts` keeps for playlist pages (#1352). */
export const noticesQuery = libraryQuery("privateCopyNotices", { playlists: true }, readNotices);

const NO_NOTICES: readonly number[] = [];
const EMPTY = new Map<number, CollaborativePlaylist>();

/**
 * Each playlist's members as last shown, by sync id: a read that brings the same members
 * keeps the same array, so a page's rows aren't told of a change that isn't one. Holds one
 * entry per collaborative playlist here.
 */
const shownMembers = new Map<string, { readonly key: string; readonly members: Members }>();
type Members = CollaborativePlaylist["members"];

const keptMembers = (held: readonly CollaborativePlaylist[]): CollaborativePlaylist[] => {
  const ids = new Set(held.map((each) => each.syncId));
  for (const syncId of shownMembers.keys()) if (!ids.has(syncId)) shownMembers.delete(syncId);
  return held.map((each) => {
    const key = JSON.stringify(each.members);
    const shown = shownMembers.get(each.syncId);
    if (shown?.key === key) return { ...each, members: shown.members };
    shownMembers.set(each.syncId, { key, members: each.members });
    return each;
  });
};

/**
 * The collaborative playlists here, by local id (the menu's `useCollaborations`), each one's
 * members kept as they were shown while they don't change.
 */
export const useShownCollaborations = (): ReadonlyMap<number, CollaborativePlaylist> => {
  const held = useCollaborations(true);
  return useMemo(() => {
    if (held.size === 0) return EMPTY;
    const byId = new Map<number, CollaborativePlaylist>();
    for (const each of keptMembers([...held.values()])) {
      if (each.playlistId !== null) byId.set(each.playlistId, each);
    }
    return byId;
  }, [held]);
};

/** Runs a write of this device's own marks on [playlistId], then has its queries read again. */
const run = (
  playlistId: number,
  effect: Effect.Effect<void, LibraryStoreError, LibraryStore>,
): void => {
  appRuntime.runPromise(effect).then(
    () => playlistsChanged([playlistId]),
    (error: unknown) => console.warn("[wave] Couldn't update a collaborative playlist", error),
  );
};

/**
 * The page of [playlistId] while it shows: its changed mark goes (and goes again when a pull
 * brings a change while the page is in sight), and while the playlist is collaborative it is
 * pulled at once and every 15 seconds in sight (Core's `collaborativePagePull`). Covered by
 * another screen or Now Playing, or with the app in the background, nothing is pulled.
 */
export const useCollaborativePage = (
  playlistId: number,
  collaboration: CollaborativePlaylist | undefined,
): void => {
  const sight = useScreenSight();
  const collaborative = collaboration !== undefined;
  const unseen = collaboration?.unseen === true;
  // Seen once it shows: a page built ahead of a tap (#1603) and never opened leaves the dot.
  useEffect(() => {
    if (!unseen) return;
    const mark = () =>
      run(
        playlistId,
        // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
        LibraryStore.use((store) => store.markCollaborationSeen(playlistId)),
      );
    if (sight.visible()) {
      mark();
      return;
    }
    let marked = false;
    return sight.subscribe((visible) => {
      if (!visible || marked) return;
      marked = true;
      mark();
    });
  }, [unseen, playlistId, sight]);
  useEffect(() => {
    if (!collaborative) return;
    const pull = collaborativePagePull({
      clock: SYSTEM_SYNC_CLOCK,
      pull: () => syncCollaborativePage(playlistId),
    });
    pull.visible(sight.visible());
    const stopSight = sight.subscribe(pull.visible);
    return () => {
      stopSight();
      pull.stop();
    };
  }, [collaborative, playlistId, sight]);
};

/**
 * The members under a collaborative playlist's name: their photos (else initials) overlapping,
 * then their first names ("Leo, Ana and Caio").
 */
export function CollaborativeMembers({
  collaboration,
  onPress,
  you,
}: {
  collaboration: Pick<CollaborativePlaylist, "members">;
  /** Opens the Collaboration screen; without it the line is only read (an invite's preview). */
  onPress?: (() => void) | undefined;
  /**
   * Where an accepted invite's picture lands: your circle, or, [landing] among more members than
   * fit, one over the last circle that then fades away. Hidden while the copy is on its way.
   */
  you?: {
    readonly ref: RefObject<ComponentRef<typeof View> | null>;
    readonly away: boolean;
    readonly landing: boolean;
  };
}) {
  const { strings } = useLocalisation();
  const { ids, initials, photoUrls, firstNames } = useMemo(
    () => collaborativePageMembers(collaboration.members),
    [collaboration.members],
  );
  const reduced = useReducedMotion();
  const place = you === undefined ? null : ownMemberLanding(collaboration.members);
  const own = ids.indexOf("self");
  const folding = you?.landing === true && place?.folded === true ? you : undefined;
  if (firstNames.length === 0) return null;
  const names = strings.collaborativePage.memberNames(firstNames);
  const line = (
    <View className="flex-row items-center" style={{ gap: CELL }}>
      <View className="flex-row">
        <LayoutAnimationConfig skipEntering>
          {initials.slice(0, MEMBER_CIRCLES).map((initial, index) => {
            const yours = index === own ? you : undefined;
            return (
              <Animated.View
                key={ids[index]}
                layout={reduced ? undefined : tileTransition}
                // Your copy flies in: fading its place in too would show it twice.
                entering={reduced || yours !== undefined ? undefined : enterContent}
                exiting={reduced ? undefined : leaveContent}
              >
                <View ref={yours?.ref} collapsable={false} style={{ opacity: yours?.away ? 0 : 1 }}>
                  <MemberCircle initial={initial} photoUrl={photoUrls[index]} stacked={index > 0} />
                </View>
              </Animated.View>
            );
          })}
          {folding !== undefined && (
            <Animated.View
              key="landing"
              exiting={reduced ? undefined : leaveContent}
              style={{ position: "absolute", right: 0 }}
            >
              <View
                ref={folding?.ref}
                collapsable={false}
                style={{ opacity: folding?.away ? 0 : 1 }}
              >
                <MemberCircle initial={initials[own] ?? ""} photoUrl={photoUrls[own]} />
              </View>
            </Animated.View>
          )}
        </LayoutAnimationConfig>
      </View>
      <View className="flex-1">
        <MotionSwap swapKey={names} wraps>
          <Text variant="footnote" tone="secondary" numberOfLines={1}>
            {names}
          </Text>
        </MotionSwap>
      </View>
    </View>
  );
  if (onPress === undefined)
    return (
      <View accessible accessibilityLabel={strings.collaborativePage.membersLabel(names)}>
        {line}
      </View>
    );
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={strings.collaboration.membersButton(collaboration.members.length)}
      accessibilityHint={strings.collaborativePage.membersLabel(names)}
      haptic="selection"
      depth={0.015}
      // The line is a circle tall; the target reaches 48dp.
      hitSlop={{ top: CELL * 1.5, bottom: CELL * 1.5 }}
      onPress={onPress}
    >
      {line}
    </Press>
  );
}

/** Whether the page of [playlistId] still owes its private copy's notice. */
export const usePrivateCopyNotice = (playlistId: number): boolean => {
  return useLibraryQuery(noticesQuery, NO_NOTICES).includes(playlistId);
};

/**
 * Said once on the page of a playlist that became the member's own copy: it is no longer
 * collaborative and what changes here reaches no one. OK dismisses it for good, on this device.
 * A flat section between hairlines, not a box (#1691).
 */
export function PrivateCopyNotice({ playlistId }: { playlistId: number }) {
  const { strings } = useLocalisation();
  const page = strings.collaborativePage;
  return (
    <View style={{ gap: CELL / 2 }}>
      <Hairline />
      <Text variant="body" weight={600} style={{ paddingTop: CELL }}>
        {page.privateCopyTitle}
      </Text>
      <Text variant="footnote" tone="secondary">
        {page.privateCopyBody}
      </Text>
      <View className="flex-row justify-end">
        <TextButton
          label={page.ok}
          onPress={() =>
            run(
              playlistId,
              // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
              LibraryStore.use((store) => store.dismissPrivateCopyNotice(playlistId)),
            )
          }
        />
      </View>
      <Hairline />
    </View>
  );
}
