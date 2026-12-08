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
import { router, useFocusEffect } from "expo-router";
import { Fragment, useCallback, useMemo, type ReactNode } from "react";
import { ScrollView, View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CardChoiceRow } from "@/catalog/CardChoiceRow";
import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { MemberCircle } from "@/catalog/MemberCircle";
import { useChromeInset } from "@/chrome/chrome";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { openOverlay } from "@/overlay/overlay";

import {
  cancelInviteFlow,
  endCollaborationFlow,
  leavePlaylistFlow,
  refreshCollaborationScreen,
  removeMemberFlow,
} from "./collaborativePlaylists";
import { usePendingInvites } from "./invites";

/** A playlist entry's length, as its kind of song keeps it; null when unknown. */
const entryLength = (entry: PlaylistEntryRow): number | null =>
  entry.source === "library"
    ? entry.track.durationMs
    : ((entry.song as { readonly durationMs?: number | null }).durationMs ?? null);

const NO_ENTRIES: readonly PlaylistEntryRow[] = [];

export function CollaborationScreen({
  playlist,
  items,
  collaboration,
}: {
  playlist: PlaylistRow;
  /** The playlist's songs; undefined until read (every member shows 0 min meanwhile). */
  items: readonly PlaylistEntryRow[] | undefined;
  collaboration: CollaborativePlaylist;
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
          entries.map((entry) => ({ addedBy: entry.addedBy, durationMs: entryLength(entry) })),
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
  const target = { id: playlist.id, name: playlist.name, syncId };
  const params = { id: String(playlist.id) };
  // Read again each time it opens or comes back into view: invites sent from the Invite screen,
  // or answered and cancelled elsewhere, and the members as the service lists them.
  useFocusEffect(
    useCallback(() => {
      refreshCollaborationScreen({ id: playlist.id, name: playlist.name, syncId });
    }, [playlist.id, playlist.name, syncId]),
  );
  return (
    <View className="flex-1 bg-background">
      <ScreenHeader title={t.title} />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottom + CELL * 3 }}
      >
        <CatalogLine header>{t.members(rows.length)}</CatalogLine>
        <View style={{ marginTop: CELL }}>
          {rows.map((row, index) => {
            const member = members[index];
            return (
              <Fragment key={row.accountId}>
                <MemberRow
                  row={row}
                  onRemove={
                    row.removable && member !== undefined
                      ? () => openMemberCard(row.name, () => void removeMemberFlow(target, member))
                      : undefined
                  }
                />
                <Hairline />
              </Fragment>
            );
          })}
        </View>
        <Press
          accessibilityRole="button"
          haptic="selection"
          onPress={() => router.push({ pathname: "/library/playlist/[id]/invite", params })}
        >
          <View className="justify-center" style={{ minHeight: grid.row }}>
            <Text variant="body" weight={500} tone="accent">
              {t.invitePeople}
            </Text>
          </View>
        </Press>
        {pending.length > 0 && (
          <View style={{ marginTop: CELL * 4 }}>
            <CatalogLine header>{t.invited(pending.length)}</CatalogLine>
            <View style={{ marginTop: CELL }}>
              {pending.map((row) => (
                <Fragment key={row.accountId}>
                  <InvitedRow row={row} onCancel={() => cancelInviteFlow(target, row.accountId)} />
                  <Hairline />
                </Fragment>
              ))}
            </View>
          </View>
        )}
        <View style={{ marginTop: CELL * 6 }}>
          <Hairline />
          <Press
            accessibilityRole="button"
            haptic="selection"
            onPress={() =>
              owned
                ? void endCollaborationFlow(target, () => router.back())
                : void leavePlaylistFlow(target, () => {
                    router.back();
                    router.back();
                  })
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
      </ScrollView>
    </View>
  );
}

/** One member: their photo (else initial), name, Owner or You, and their minutes at the end. */
function MemberRow({
  row,
  onRemove,
}: {
  row: CollaborationMemberRow;
  /** The owner's long press on another member: the card with Remove. */
  onRemove: (() => void) | undefined;
}) {
  const { strings } = useLocalisation();
  const remove = strings.collaborativeMenu.remove;
  return (
    <Press
      accessible
      accessibilityLabel={row.detail === null ? row.label : `${row.label}, ${row.detail}`}
      accessibilityActions={
        onRemove === undefined ? undefined : [{ name: "remove", label: remove }]
      }
      onAccessibilityAction={onRemove === undefined ? undefined : () => onRemove()}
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
          <Text variant="footnote" tone="secondary" tabular>
            {row.minutes}
          </Text>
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
      line={row.line}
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

/**
 * A person as the Collaboration screen and the invite search list them: a 36dp circle, the name
 * in Body 500 over a Body graphite line (one size per list), and what ends the row.
 */
export function PersonLine({
  initial,
  photoUrl,
  name,
  line,
  end,
}: {
  initial: string;
  photoUrl: string | null;
  name: string;
  line: string | null;
  end: ReactNode;
}) {
  return (
    <View
      className="flex-row items-center"
      style={{ minHeight: grid.row, gap: CELL * 2, paddingVertical: CELL / 2 }}
    >
      <MemberCircle initial={initial} photoUrl={photoUrl} size="sheet" />
      <View className="flex-1">
        <Text variant="body" weight={500} numberOfLines={1}>
          {name}
        </Text>
        {line !== null && (
          <Text variant="body" tone="secondary" numberOfLines={1}>
            {line}
          </Text>
        )}
      </View>
      {end}
    </View>
  );
}

/** The owner's long press on another member ([name]): their name, then Remove in red. */
export const openMemberCard = (name: string, remove: () => void): void => {
  openOverlay({
    label: name,
    render: (close) => (
      <>
        <CatalogLine>{name}</CatalogLine>
        <CardChoiceRow
          destructive
          divider={false}
          label={currentLocalisation().strings.collaborativeMenu.remove}
          onPress={() => {
            close();
            remove();
          }}
        />
      </>
    ),
  });
};
