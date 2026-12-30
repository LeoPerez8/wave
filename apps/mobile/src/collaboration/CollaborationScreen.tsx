import IconDots from "@tabler/icons-react-native/IconDots";
import Animated from "react-native-reanimated";
import { useListScroll } from "@/lib/useListScroll";
/**
 * A collaborative playlist's Collaboration screen (docs/spec.md, Collaborative playlists): its
 * members, each with the minutes of the songs they added that are still in it; Invite People; the
 * invites waiting for an answer, with Cancel; and End Collaboration or Leave Playlist at its end.
 * The owner removes a member from the member's long press. It reads the members and invites
 * again each time it comes into view (`collaborationRefresh.ts`).
 */
import type { CollaborativePlaylist } from "@wave/client/db/collaborations";
import {
  collaborationMemberRows,
  memberContributions,
  pendingInviteRows,
  type CollaborationMemberRow,
  type PendingInviteRow,
} from "@wave/core";
import type { PlaylistEntryRow, PlaylistRow } from "@wave/client";
import { playlistEntryDurationMs } from "@wave/client/db/playlists";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { useChromeInset } from "@/chrome/chrome";
import { IconButton } from "@/components/IconButton";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { MotionRow } from "@/motion/MotionRow";
import { MotionSlot } from "@/motion/MotionSlot";
import { Press } from "@/motion/Press";

import {
  cancelInviteFlow,
  endCollaborationFlow,
  leavePlaylistFlow,
  refreshCollaborationScreen,
  removeMemberFlow,
} from "./collaborativePlaylists";
import { usePendingInvites } from "./invites";
import { openMemberCard } from "./memberCard";
import { PersonLine } from "./PersonLine";
import { leaveCollaboration, openInviteSearch } from "./routes";
import { DisclosureSection } from "@/components/DisclosureSection";
import { Mosaic } from "@/catalog/Mosaic";
import { RADIUS } from "@wave/core";

const NO_ENTRIES: readonly PlaylistEntryRow[] = [];

export function CollaborationScreen({
  playlist,
  items,
  collaboration,
  overPlaylist,
}: {
  playlist: PlaylistRow;
  /** The playlist's songs; undefined until read (every member shows 0 min meanwhile). */
  items: readonly PlaylistEntryRow[] | undefined;
  collaboration: CollaborativePlaylist;
  /** The playlist's page is underneath: Leave Playlist closes it too. */
  overPlaylist: boolean;
}) {
  const { strings, language } = useLocalisation();
  const t = strings.collaboration;
  const bottom = useChromeInset();
  const { members, owned, syncId } = collaboration;
  const invites = usePendingInvites(syncId);
  const entries = items ?? NO_ENTRIES;
  const rows = useMemo(
    () =>
      collaborationMemberRows(
        members,
        memberContributions(
          entries.map((entry) => ({
            addedBy: entry.addedBy,
            durationMs: playlistEntryDurationMs(entry),
          })),
        ),
        { owned },
        language,
      ),
    [members, entries, owned, language],
  );
  const pending = useMemo(
    () => pendingInviteRows(invites, members, language),
    [invites, members, language],
  );
  const [pendingOpen, setPendingOpen] = useState(true);
  const target = { id: playlist.id, name: playlist.name, syncId };
  // Read again each time it opens or comes back into view: invites sent from the Invite screen,
  // or answered and cancelled elsewhere, and the members as the service lists them.
  useFocusEffect(
    useCallback(() => {
      refreshCollaborationScreen({ id: playlist.id, name: playlist.name, syncId });
    }, [playlist.id, playlist.name, syncId]),
  );
  const { scrollRef } = useListScroll(0);
  return (
    <View className="flex-1 bg-background">
      <ScreenHeader title={t.title} />
      <Animated.ScrollView
        ref={scrollRef}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottom + CELL * 3 }}
      >
        <View
          className="flex-row items-center"
          style={{ minHeight: grid.row, gap: CELL * 2, marginBottom: CELL * 2 }}
        >
          <Mosaic paths={playlist.artworkPaths} size={grid.rowCover} radius={RADIUS.row} />
          <View className="flex-1">
            <Text variant="subheadline" weight={500}>
              {playlist.name}
            </Text>
            <Text variant="footnote" tone="secondary" tabular>
              {strings.library.songCount(playlist.trackCount)}
            </Text>
          </View>
          <TextButton
            label={t.invite}
            accessibilityLabel={t.invitePeople}
            onPress={() => openInviteSearch(playlist.id)}
            style={{ marginRight: -CELL * 1.5, paddingHorizontal: CELL * 1.5 }}
          />
        </View>
        <CatalogLine header>{t.members(rows.length)}</CatalogLine>
        <View style={{ height: CELL }} />
        <MotionSlot>
          {rows.map((row) => (
            <MotionRow key={row.accountId}>
              <MemberRow
                row={row}
                onRemove={
                  row.removable
                    ? () =>
                        openMemberCard(row.name, () => void removeMemberFlow(target, row.member))
                    : undefined
                }
              />
              <Hairline />
            </MotionRow>
          ))}
        </MotionSlot>
        <MotionSlot>
          {pending.length > 0 && (
            <View style={{ marginTop: CELL * 4 }}>
              <DisclosureSection
                title={t.invited(pending.length)}
                expanded={pendingOpen}
                onToggle={() => setPendingOpen((open) => !open)}
              >
                {pending.map((row) => (
                  <MotionRow key={row.accountId}>
                    <InvitedRow
                      row={row}
                      onCancel={() => cancelInviteFlow(target, row.accountId)}
                    />
                    <Hairline />
                  </MotionRow>
                ))}
              </DisclosureSection>
            </View>
          )}
        </MotionSlot>
        <View style={{ marginTop: CELL * 6 }}>
          <Hairline />
          <Press
            accessibilityRole="button"
            haptic="selection"
            onPress={() =>
              owned
                ? void endCollaborationFlow(target, () => router.back())
                : void leavePlaylistFlow(target, () => leaveCollaboration(overPlaylist))
            }
          >
            <View className="justify-center" style={{ minHeight: grid.row }}>
              <Text variant="body" weight={500} tone="destructive">
                {owned ? t.end : t.leave}
              </Text>
            </View>
          </Press>
          <Hairline />
        </View>
      </Animated.ScrollView>
    </View>
  );
}

/** One member: their photo (else initial), name and role, with their minutes at the end. */
function MemberRow({
  row,
  onRemove,
}: {
  row: CollaborationMemberRow;
  /** The owner's long press on another member: the card with Remove. */
  onRemove: (() => void) | undefined;
}) {
  const { strings } = useLocalisation();
  return (
    <Press
      accessible={!row.removable}
      accessibilityLabel={row.detail === null ? row.label : `${row.label}, ${row.detail}`}
      onLongPress={onRemove}
      disabled={onRemove === undefined}
      depth={0.015}
    >
      <PersonLine
        initial={row.initial}
        photoUrl={row.photoUrl}
        name={row.name}
        line={row.detail}
        end={
          <View className="flex-row items-center" style={{ gap: CELL }}>
            <Text variant="footnote" tone="secondary" tabular>
              {row.minutes}
            </Text>
            {onRemove !== undefined && (
              <IconButton
                icon={IconDots}
                label={strings.collaborativeMenu.memberActions}
                accessibilityRole="button"
                opensMenu
                onPress={onRemove}
                size={48}
                style={{ marginRight: -CELL * 1.5 }}
              />
            )}
          </View>
        }
      />
    </Press>
  );
}

/** One invite waiting for an answer: who, who sent it, and Cancel for them and the owner. */
function InvitedRow({ row, onCancel }: { row: PendingInviteRow; onCancel: () => void }) {
  const { strings } = useLocalisation();
  const t = strings.collaboration;
  return (
    <PersonLine
      initial={row.initial}
      photoUrl={row.photoUrl}
      name={row.name}
      line={t.awaitingResponse(row.line)}
      end={
        row.cancellable ? (
          <TextButton
            label={t.cancel}
            accessibilityLabel={t.cancelLabel(row.name)}
            onPress={onCancel}
            style={{ marginRight: -CELL * 1.5, paddingHorizontal: CELL * 1.5 }}
          />
        ) : null
      }
    />
  );
}
