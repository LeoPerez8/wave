/**
 * An invite's preview (docs/spec.md, Collaborative playlists): the playlist's page as it is, its
 * members and who added each song, only to look at: nothing plays, opens a menu or swipes. A
 * glass bar in the mini player's place says who invited, with Decline and Accept. Accept joins,
 * folds the bar into your picture, which rises to the members line, syncs and puts the playlist's
 * page in the preview's place; Decline goes back. An invite that left meanwhile (cancelled, or
 * answered on another device) says so in the bar and closes.
 */
import {
  inviteSender,
  largeCoverRadius,
  listDuration,
  playlistAbilities,
  type QueueContext,
} from "@wave/core";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL, grid } from "@/catalog/grid";
import { MEMBER_CIRCLE_SHEET as YOU, MemberCircle } from "@/catalog/MemberCircle";
import { Mosaic } from "@/catalog/Mosaic";
import { BACKDROP, chrome } from "@/chrome/chrome";
import { previewBarUp } from "@/chrome/previewBarRoom";
import { CompactTitleMark } from "@/components/CompactTitle";
import { Text } from "@/components/Text";
import { Glass } from "@/glass/Glass";
import { CollaborativeMembers } from "@/library/collaborativePlaylists";
import { DetailFrame } from "@/library/DetailFrame";
import { PlaylistItems } from "@/library/PlaylistItems";
import { replaceWithPlaylist } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";
import { Crossfade } from "@/motion/Crossfade";

import { sendInviteAnswer, whenInviteJoined, type InviteAnswer } from "./answerInvite";
import { InviteAnswerButtons } from "./InviteAnswerButtons";
import { foldedBar, useInviteAccepted, type InviteAccepted } from "./inviteAccepted";
import type { InvitePreview } from "./invites";

/** Only looked at until it's accepted. */
const ABILITIES = playlistAbilities("invited");
/** Nothing plays from the preview: there is no playlist to name yet. */
const CONTEXT: QueueContext = { kind: "playlist", id: null };

/** How long a vanished invite's bar says so before the preview closes. */
const GONE_CLOSES_AFTER_MS = 2_000;

export function InvitePreviewScreen({
  invite,
}: {
  /** The received invite; undefined while the invites are still being read, null when gone. */
  invite: InvitePreview | null | undefined;
}) {
  const { strings } = useLocalisation();
  // The invite as last shown: it stays while Accept waits for the playlist, or while the bar
  // says it's gone.
  const [held, setHeld] = useState(invite ?? undefined);
  if (invite != null && invite !== held) setHeld(invite);
  const [answering, setAnswering] = useState<InviteAnswer | null>(null);
  const vanished = invite === null && held !== undefined && answering === null;
  const accepting = useInviteAccepted(held);
  // What runs once the answer is in looks no further once the preview has closed.
  const open = useRef(true);
  const stopWaiting = useRef<(() => void) | null>(null);
  // The bar floats where the mini player would: the last songs scroll clear of it.
  useEffect(() => {
    previewBarUp.set(true);
    return () => {
      previewBarUp.set(false);
      open.current = false;
      stopWaiting.current?.();
    };
  }, []);
  useEffect(() => {
    if (!vanished) return;
    const timer = setTimeout(() => router.back(), GONE_CLOSES_AFTER_MS);
    return () => clearTimeout(timer);
  }, [vanished]);
  const answer = (choice: InviteAnswer) => {
    if (held === undefined || answering !== null) return;
    const id = held.id;
    setAnswering(choice);
    void sendInviteAnswer(choice, id, { quietWhenGone: true }).then((done) => {
      if (!open.current) return;
      if (!done) return setAnswering(null);
      if (choice === "decline") return router.back();
      const settled = accepting.accept();
      stopWaiting.current = whenInviteJoined(
        id,
        (playlistId) =>
          void settled.then(() => {
            if (open.current) replaceWithPlaylist(playlistId);
          }),
        () => router.back(),
      );
    });
  };
  return (
    <View className="flex-1 bg-background">
      <DetailFrame
        // Loading until the invites are read; gone only when they don't hold it.
        detail={held ?? invite}
        noun="playlist"
        compactTitle={(shown) => shown.playlistName}
        cover={(shown) => shown.artworkPaths[0] ?? null}
        goneMessage={strings.collaboration.gone}
      >
        {(shown) => (
          <PlaylistItems
            abilities={ABILITIES}
            playlistId={null}
            context={CONTEXT}
            head={
              <PreviewHead
                invite={shown}
                members={accepting.members ?? shown.members}
                you={accepting.you}
              />
            }
            entries={shown.entries}
            customOrder
            members={shown.members}
            skeletons={null}
            emptyNote={false}
            restLine={null}
            quiet={null}
          />
        )}
      </DetailFrame>
      {held !== undefined && accepting.stage !== "settled" && (
        <InviteBar
          invite={held}
          gone={vanished}
          answering={answering}
          onAnswer={answer}
          accepting={accepting}
        />
      )}
    </View>
  );
}

function PreviewHead({
  invite,
  members,
  you,
}: {
  invite: InvitePreview;
  members: InvitePreview["members"];
  you: InviteAccepted["you"];
}) {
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
          <Text verbatim variant="title1" accessibilityRole="header">
            {invite.playlistName}
          </Text>
        </CompactTitleMark>
        <CollaborativeMembers collaboration={{ members }} you={you} />
        <Text variant="catalog" tone="secondary" tabular>
          {furniture}
        </Text>
      </View>
    </View>
  );
}

/**
 * Who invited, then Decline and Accept, on the mini player's glass; [gone], that the invite is no
 * longer valid. The buttons wait while an answer is on its way, and once Accept is confirmed the
 * bar folds into your picture.
 */
function InviteBar({
  invite,
  gone,
  answering,
  onAnswer,
  accepting,
}: {
  invite: InvitePreview;
  gone: boolean;
  answering: InviteAnswer | null;
  onAnswer: (choice: InviteAnswer) => void;
  accepting: InviteAccepted;
}) {
  const { strings, language } = useLocalisation();
  const t = strings.collaboration;
  const insets = useSafeAreaInsets();
  const from = inviteSender(invite, language);
  const { width } = useWindowDimensions();
  const { fold, stage, own, circle, circleAway } = accepting;
  const wide = width - grid.margin * 2;
  const box = useAnimatedStyle(() => foldedBar(fold.get(), wide, chrome.previewBar, YOU));
  const words = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, fold.get() * 2) }));
  const picture = useAnimatedStyle(() => ({ opacity: Math.max(0, fold.get() * 2 - 1) }));
  return (
    <View
      pointerEvents={stage === "asking" ? "box-none" : "none"}
      className="absolute"
      style={{
        left: grid.margin,
        right: grid.margin,
        bottom: insets.bottom + chrome.gap,
        height: chrome.previewBar,
      }}
    >
      <Animated.View style={[{ position: "absolute", overflow: "hidden" }, box]}>
        <Animated.View style={[StyleSheet.absoluteFill, words]}>
          <Glass backdropId={BACKDROP.root} cornerRadius={chrome.previewBar / 2} />
        </Animated.View>
        <Animated.View
          style={[
            {
              position: "absolute",
              right: 0,
              top: 0,
              width: wide,
              height: chrome.previewBar,
            },
            words,
          ]}
        >
          <Crossfade swapKey={gone ? "gone" : "invite"} style={{ flex: 1 }}>
            <View
              className="flex-1 flex-row items-center"
              style={{ paddingLeft: CELL * 2.5, paddingRight: CELL / 2 }}
            >
              <Text
                variant="body"
                weight={500}
                numberOfLines={1}
                className="flex-1"
                accessibilityLiveRegion={gone ? "polite" : "none"}
              >
                {gone ? t.gone : t.invitedYou(from)}
              </Text>
              {!gone && <InviteAnswerButtons busy={answering !== null} onAnswer={onAnswer} />}
            </View>
          </Crossfade>
        </Animated.View>
        {own !== null && stage !== "asking" && (
          <Animated.View style={[StyleSheet.absoluteFill, picture]}>
            <View
              ref={circle}
              collapsable={false}
              style={{
                position: "absolute",
                right: 0,
                top: 0,
                bottom: 0,
                width: YOU,
                justifyContent: "center",
                opacity: circleAway ? 0 : 1,
              }}
            >
              <MemberCircle {...own} size="sheet" />
            </View>
          </Animated.View>
        )}
      </Animated.View>
    </View>
  );
}
