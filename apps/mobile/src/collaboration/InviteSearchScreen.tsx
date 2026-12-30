import Animated from "react-native-reanimated";
import { useListScroll } from "@/lib/useListScroll";
/**
 * Invite People (docs/spec.md, Collaborative playlists): the search field, focused, finds Wave
 * accounts by name through the sync service as the user types; each row ends with Invite, or
 * Invited or Member in graphite. Several can be invited in a row, and Back lands on Collaboration
 * with them under Invited. The empty field, no one found and offline each show one quiet line;
 * a refused invite says why in a toast. The asking and sending is `inviteSearch.ts`.
 */
import type { CollaborativePlaylist } from "@wave/client/db/collaborations";
import { inviteSearchView, type InviteSearchRow } from "@wave/core";
import * as Haptics from "expo-haptics";
import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { useChromeInset } from "@/chrome/chrome";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { MotionRow } from "@/motion/MotionRow";
import { MotionSlot } from "@/motion/MotionSlot";
import { MotionSwap } from "@/motion/MotionSwap";
import { showToast } from "@/overlay/toast";
import { SearchField } from "@/search/SearchField";
import { collaborations } from "@/sync/collaborations";

import { PersonLine } from "./PersonLine";
import { inviteSearch, sendInvite, type InviteSearchPorts } from "./inviteSearch";
import {
  inviteSearchFound,
  pendingInvites,
  useInviteSearchFound,
  usePendingInvites,
} from "./invites";

const ports: InviteSearchPorts = {
  service: collaborations,
  found: inviteSearchFound,
  pending: pendingInvites,
  toast: (message) => void showToast(message),
  language: () => currentLocalisation().language,
  later: (run, ms) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
};

export function InviteSearchScreen({ collaboration }: { collaboration: CollaborativePlaylist }) {
  const { strings, language } = useLocalisation();
  const t = strings.collaboration;
  const bottom = useChromeInset();
  const [text, setText] = useState("");
  const search = useMemo(() => inviteSearch(ports), []);
  useEffect(() => () => search.close(), [search]);
  const found = useInviteSearchFound();
  const invites = usePendingInvites(collaboration.syncId);
  const self = collaboration.members.find((member) => member.self)?.accountId;
  const { rows, line: quiet } = useMemo(
    () => inviteSearchView(text, found, { members: collaboration.members, invites }, language),
    [text, found, collaboration.members, invites, language],
  );
  const type = (value: string) => {
    setText(value);
    search.type(value);
  };
  const invite = (row: InviteSearchRow) => {
    if (self === undefined) return;
    void Haptics.selectionAsync();
    void sendInvite(
      ports,
      collaboration.syncId,
      { accountId: row.accountId, name: row.name, photoUrl: row.photoUrl },
      self,
    );
  };
  const { scrollRef } = useListScroll(0);
  return (
    <View className="flex-1 bg-background">
      <ScreenHeader title={t.inviteTitle} />
      <View style={{ paddingHorizontal: grid.margin }}>
        <SearchField
          value={text}
          onChange={type}
          onClear={() => type("")}
          placeholder={t.searchPlaceholder}
          accessibilityLabel={t.searchPlaceholder}
          autoFocus
        />
      </View>
      <Animated.ScrollView
        ref={scrollRef}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottom + CELL * 3 }}
      >
        <MotionSlot swapKey={rows.length === 0 ? `quiet:${quiet}` : "people"}>
          {rows.length === 0
            ? quiet !== null && (
                <Text variant="footnote" tone="secondary" style={{ paddingTop: CELL * 2 }}>
                  {quiet}
                </Text>
              )
            : rows.map((row) => (
                <MotionRow key={row.accountId}>
                  <PersonLine
                    initial={row.initial}
                    photoUrl={row.photoUrl}
                    name={row.name}
                    line={null}
                    end={
                      <MotionSwap swapKey={row.state} align="end" hug>
                        {row.state === "invite" ? (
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
                        )}
                      </MotionSwap>
                    }
                  />
                  <Hairline />
                </MotionRow>
              ))}
        </MotionSlot>
      </Animated.ScrollView>
    </View>
  );
}
