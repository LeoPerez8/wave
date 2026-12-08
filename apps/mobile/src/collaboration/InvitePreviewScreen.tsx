/**
 * An invite's preview (docs/spec.md, Collaborative playlists): the playlist's page as it is, its
 * members and who added each song, only to look at: nothing plays, opens a menu or swipes. A
 * glass bar in the mini player's place says who invited, with Decline and Accept.
 */
import { inviteSender, largeCoverRadius, listDuration } from "@wave/core";
import { router } from "expo-router";
import { useEffect } from "react";
import { useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL, grid } from "@/catalog/grid";
import { Mosaic } from "@/catalog/Mosaic";
import { BACKDROP, chrome } from "@/chrome/chrome";
import { previewBarUp } from "@/chrome/previewBarRoom";
import { CompactTitleMark } from "@/components/CompactTitle";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { Glass } from "@/glass/Glass";
import { CollaborativeMembers } from "@/library/collaborativePlaylists";
import { DetailFrame } from "@/library/DetailFrame";
import { PlaylistItems } from "@/library/PlaylistItems";
import { useLocalisation } from "@/localisation/localisation";

import { answerInvite, type InvitePreview } from "./invites";

const NO_SONGS = <View />;

export function InvitePreviewScreen({ invite }: { invite: InvitePreview | undefined }) {
  const { strings } = useLocalisation();
  // The bar floats where the mini player would: the last songs scroll clear of it.
  useEffect(() => {
    previewBarUp.set(true);
    return () => previewBarUp.set(false);
  }, []);
  return (
    <View className="flex-1 bg-background">
      <DetailFrame
        detail={invite ?? null}
        noun="playlist"
        compactTitle={(shown) => shown.playlistName}
        cover={(shown) => shown.artworkPaths[0] ?? null}
        goneMessage={strings.collaboration.gone}
      >
        {(shown) => (
          <PlaylistItems
            playlistId={-1}
            canAddSongs={false}
            customOrder={false}
            items={shown.entries}
            members={shown.members}
            preview
            header={<PreviewHead invite={shown} />}
            empty={NO_SONGS}
          />
        )}
      </DetailFrame>
      {invite !== undefined && <InviteBar invite={invite} />}
    </View>
  );
}

function PreviewHead({ invite }: { invite: InvitePreview }) {
  const { strings } = useLocalisation();
  const { width } = useWindowDimensions();
  const cover = width - grid.margin * 2;
  const length = listDuration(invite.durationMs, strings.library);
  const furniture = [strings.library.songCount(invite.songCount), length]
    .filter((part) => part !== null)
    .join(" · ");
  return (
    <View style={{ gap: CELL * 2, paddingBottom: CELL * 2 }}>
      <Mosaic paths={invite.artworkPaths} size={cover} radius={largeCoverRadius(cover)} />
      <View style={{ gap: CELL / 2 }}>
        <CompactTitleMark>
          <Text variant="title1" accessibilityRole="header">
            {invite.playlistName}
          </Text>
        </CompactTitleMark>
        <CollaborativeMembers collaboration={invite} />
        <Text variant="catalog" tone="secondary" tabular>
          {furniture}
        </Text>
      </View>
    </View>
  );
}

/** Who invited, then Decline and Accept, on the mini player's glass. */
function InviteBar({ invite }: { invite: InvitePreview }) {
  const { strings, language } = useLocalisation();
  const t = strings.collaboration;
  const insets = useSafeAreaInsets();
  const from = inviteSender(invite, language);
  const answer = () => {
    answerInvite(invite.id);
    router.back();
  };
  return (
    <View
      pointerEvents="box-none"
      className="absolute"
      style={{
        left: grid.margin,
        right: grid.margin,
        bottom: insets.bottom + chrome.gap,
        height: chrome.previewBar,
      }}
    >
      <Glass backdropId={BACKDROP.root} cornerRadius={chrome.previewBar / 2} />
      <View
        className="flex-1 flex-row items-center"
        style={{ paddingLeft: CELL * 2.5, paddingRight: CELL / 2 }}
      >
        <Text variant="body" weight={500} numberOfLines={1} className="flex-1">
          {t.invitedYou(from)}
        </Text>
        <TextButton label={t.decline} onPress={answer} style={{ paddingHorizontal: CELL * 1.5 }} />
        <TextButton label={t.accept} onPress={answer} style={{ paddingHorizontal: CELL * 1.5 }} />
      </View>
    </View>
  );
}
