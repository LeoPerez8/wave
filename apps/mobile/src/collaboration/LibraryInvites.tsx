/**
 * Library › Playlists' invites (docs/spec.md, Collaborative playlists): "Invites · 1" above the
 * playlists, a row per invite with its mosaic, its name and who sent it, and Decline and Accept
 * in the order a dialog's buttons go. A tap on the row opens the preview. Each sync cycle
 * replaces the invites; an answered one leaves at once.
 */
import { RADIUS, receivedInviteLine } from "@wave/core";
import { Fragment, useState } from "react";
import { View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Mosaic } from "@/catalog/Mosaic";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";

import { sendInviteAnswer, type InviteAnswer } from "./answerInvite";
import { useReceivedInvites, type InvitePreview } from "./invites";
import { openInvitePreview } from "./routes";

/** The playlist row's 40dp mosaic. */
const THUMB = CELL * 5;

export function LibraryInvites() {
  const { strings } = useLocalisation();
  const invites = useReceivedInvites();
  if (invites.length === 0) return null;
  return (
    <View style={{ paddingBottom: CELL * 3 }}>
      <CatalogLine header>{strings.collaboration.invites(invites.length)}</CatalogLine>
      <View style={{ marginTop: CELL }}>
        {invites.map((invite) => (
          <Fragment key={invite.id}>
            <InviteRow invite={invite} />
            <Hairline />
          </Fragment>
        ))}
      </View>
    </View>
  );
}

function InviteRow({ invite }: { invite: InvitePreview }) {
  const { strings, language } = useLocalisation();
  const t = strings.collaboration;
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
        accessibilityRole="button"
        accessibilityLabel={`${invite.playlistName}, ${line}`}
        haptic="selection"
        depth={0.015}
        onPress={() => openInvitePreview(invite.id)}
        className="flex-row items-center"
        style={{ gap: CELL * 2, minHeight: THUMB }}
      >
        <Mosaic paths={invite.artworkPaths} size={THUMB} radius={RADIUS.badge} />
        <View className="flex-1">
          <Text variant="body" weight={500} numberOfLines={1}>
            {invite.playlistName}
          </Text>
          <Text variant="body" tone="secondary" numberOfLines={1}>
            {line}
          </Text>
        </View>
      </Press>
      {/* Under the text, so the name and the line keep the row's width: Decline, then Accept. */}
      <View className="flex-row justify-end" style={{ marginRight: -CELL * 1.5 }}>
        <TextButton
          label={t.decline}
          onPress={() => answer("decline")}
          disabled={sending}
          style={{ paddingHorizontal: CELL * 1.5 }}
        />
        <TextButton
          label={t.accept}
          onPress={() => answer("accept")}
          disabled={sending}
          style={{ paddingHorizontal: CELL * 1.5 }}
        />
      </View>
    </View>
  );
}
