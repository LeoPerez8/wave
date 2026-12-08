/**
 * Invite People (docs/spec.md, Collaborative playlists): the search field, focused, finds Wave
 * accounts by name; each row ends with Invite, or Invited or Member in graphite. Several can be
 * invited in a row, and Back lands on Collaboration with them under Invited.
 */
import type { CollaborativePlaylist } from "@wave/client/db/collaborations";
import { inviteSearchRows, type InviteSearchRow } from "@wave/core";
import * as Haptics from "expo-haptics";
import { Fragment, useDeferredValue, useMemo, useState } from "react";
import { ScrollView, View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { useChromeInset } from "@/chrome/chrome";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { SearchField } from "@/search/SearchField";

import { PersonLine } from "./CollaborationScreen";
import { inviteAccount, useInviteAccounts, usePendingInvites } from "./invites";

export function InviteSearchScreen({ collaboration }: { collaboration: CollaborativePlaylist }) {
  const { strings } = useLocalisation();
  const t = strings.collaboration;
  const bottom = useChromeInset();
  const [text, setText] = useState("");
  const query = useDeferredValue(text);
  const accounts = useInviteAccounts();
  const invites = usePendingInvites(collaboration.syncId);
  const self = collaboration.members.find((member) => member.self)?.accountId;
  const rows = useMemo(
    () => inviteSearchRows(query, accounts, { members: collaboration.members, invites }),
    [query, accounts, collaboration.members, invites],
  );
  const invite = (row: InviteSearchRow) => {
    if (self === undefined) return;
    void Haptics.selectionAsync();
    inviteAccount(
      collaboration.syncId,
      { accountId: row.accountId, name: row.name, photoUrl: row.photoUrl },
      self,
    );
  };
  const quiet = query.trim() === "" ? t.searchHint : rows.length === 0 ? t.noMatch : null;
  return (
    <View className="flex-1 bg-background">
      <ScreenHeader title={t.inviteTitle} />
      <View style={{ paddingHorizontal: grid.margin }}>
        <SearchField
          value={text}
          onChange={setText}
          onClear={() => setText("")}
          placeholder={t.searchPlaceholder}
          accessibilityLabel={t.searchPlaceholder}
          autoFocus
        />
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottom + CELL * 3 }}
      >
        {quiet !== null ? (
          <Text variant="footnote" tone="secondary" style={{ paddingTop: CELL * 2 }}>
            {quiet}
          </Text>
        ) : (
          rows.map((row) => (
            <Fragment key={row.accountId}>
              <PersonLine
                initial={row.initial}
                photoUrl={row.photoUrl}
                name={row.name}
                line={null}
                end={
                  row.state === "invite" ? (
                    <TextButton
                      label={t.invite}
                      accessibilityLabel={t.inviteLabel(row.name)}
                      onPress={() => invite(row)}
                      style={{ marginRight: -CELL * 1.5, paddingHorizontal: CELL * 1.5 }}
                    />
                  ) : (
                    <Text variant="body" tone="secondary">
                      {row.state === "invited" ? t.alreadyInvited : t.alreadyMember}
                    </Text>
                  )
                }
              />
              <Hairline />
            </Fragment>
          ))
        )}
      </ScrollView>
    </View>
  );
}
