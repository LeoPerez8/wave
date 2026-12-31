/**
 * Library › Playlists' invites (docs/spec.md, Collaborative playlists): "Invites · 1" above the
 * playlists, a row per invite with its mosaic, its name and who sent it, and Decline and Accept
 * in the order a dialog's buttons go. A tap on the row opens the preview. Each sync cycle
 * replaces the invites; an answered one leaves at once.
 */
import { RADIUS, receivedInviteLine } from "@wave/core";
import { useState } from "react";
import { View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Mosaic } from "@/catalog/Mosaic";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { MotionRow } from "@/motion/MotionRow";
import { MotionSlot } from "@/motion/MotionSlot";
import { Press } from "@/motion/Press";

import { sendInviteAnswer, type InviteAnswer } from "./answerInvite";
import { InviteAnswerButtons } from "./InviteAnswerButtons";
import { useReceivedInvites, type InvitePreview } from "./invites";
import { openInvitePreview } from "./routes";

/** The playlist row's 48dp mosaic. */
const THUMB = grid.rowCover;

export function LibraryInvites() {
  const { strings } = useLocalisation();
  const invites = useReceivedInvites();
  return (
    <MotionSlot>
      {invites.length > 0 && (
        <View style={{ paddingBottom: CELL }}>
          <CatalogLine header>{strings.collaboration.invites(invites.length)}</CatalogLine>
          {invites.map((invite) => (
            <MotionRow key={invite.id}>
              <InviteRow invite={invite} />
              <Hairline />
            </MotionRow>
          ))}
        </View>
      )}
    </MotionSlot>
  );
}

function InviteRow({ invite }: { invite: InvitePreview }) {
  const { language, strings } = useLocalisation();
  const line = receivedInviteLine(invite, language);
  // One answer at a time: the buttons wait while it is on its way.
  const [sending, setSending] = useState(false);
  const answer = (choice: InviteAnswer) => {
    setSending(true);
    void sendInviteAnswer(choice, invite.id).finally(() => setSending(false));
  };
  return (
    <View style={{ paddingTop: CELL }}>
      <Press
        verbatim
        accessibilityRole="button"
        accessibilityLabel={`${strings.collaboration.viewInvite}, ${invite.playlistName}, ${line}`}
        haptic="selection"
        depth={0.015}
        onPress={() => openInvitePreview(invite.id)}
        className="flex-row items-center"
        style={{ gap: CELL * 1.5, minHeight: THUMB }}
      >
        <Mosaic paths={invite.artworkPaths} size={THUMB} radius={RADIUS.badge} />
        <View className="flex-1">
          <Text verbatim variant="subheadline" weight={500} numberOfLines={1}>
            {invite.playlistName}
          </Text>
          <Text variant="footnote" tone="secondary" numberOfLines={2}>
            {line}
          </Text>
        </View>
        <Text variant="subheadline" weight={500} tone="accent">
          {strings.collaboration.viewInvite}
        </Text>
      </Press>
      {/* Under the text, so the name and the line keep the row's width: Decline, then Accept. */}
      <View className="flex-row flex-wrap justify-end" style={{ marginRight: -CELL * 1.5 }}>
        <InviteAnswerButtons busy={sending} onAnswer={answer} />
      </View>
    </View>
  );
}
