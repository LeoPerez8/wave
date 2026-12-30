import { useLocalisation } from "@/localisation/localisation";
import IconCircleDashed from "@tabler/icons-react-native/IconCircleDashed";
import IconThumbDown from "@tabler/icons-react-native/IconThumbDown";
import IconThumbDownFilled from "@tabler/icons-react-native/IconThumbDownFilled";
import IconDownload from "@tabler/icons-react-native/IconDownload";
import IconPlaylistAdd from "@tabler/icons-react-native/IconPlaylistAdd";
import IconRefreshAlert from "@tabler/icons-react-native/IconRefreshAlert";
import { isDisliked, MOTION_MS, nowPlayingDownload, ICON } from "@wave/core";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { CELL } from "@/catalog/grid";
import { ACTION_ICONS } from "@/playback/actionIcons";
import { useDislikedSongs } from "@/library/dislikes";
import { openAddToPlaylist } from "@/library/PlaylistSheets";
import { songHasFile } from "@wave/client";
import { IconButton } from "@/components/IconButton";
import { Crossfade } from "@/motion/Crossfade";
import { Press } from "@/motion/Press";
import { layoutDuration, timingConfig } from "@/motion/motionDuration";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { useThemeColor } from "@/theme/useThemeColor";
import { useMissingSongDownloadStatus, useYtDownloadStatus } from "@/ytmusic/YtDownloads";

import type { SlotChange } from "./ChangeSlotMenu";
import { useNowPlayingShown } from "./sheet";
import {
  nowPlayingSongActions,
  songActionFailed,
  usePlayingSongAnswer,
  usePlayingSongTarget,
} from "./playingSong";

const BOX = { width: CELL * 6, height: CELL * 6 } as const;

/**
 * Add to Playlist: the playlist picker for the song playing. A streamed song
 * goes in as the Library's song when the Library has it, else as a YT Music
 * entry, as its menu adds it.
 */
export function AddToPlaylistButton({
  trackId,
  ytSong,
  title,
  change,
}: {
  trackId: string | null;
  ytSong: NativeYtSong | null;
  title: string;
  /** In a slot, a long press starts edit mode, while it waits for the song included. */
  change?: SlotChange | undefined;
}) {
  const { strings } = useLocalisation();
  const target = usePlayingSongTarget(trackId, ytSong);
  const disabled = target === null;
  const songs = () =>
    target === null ? Promise.resolve([]) : nowPlayingSongActions.playlist(target);
  return (
    <IconButton
      {...change}
      icon={IconPlaylistAdd}
      label={strings.playbackText.addToPlaylist}
      tone="secondary"
      disabledTone="secondary"
      disabled={disabled}
      onPress={() => openAddToPlaylist({ title, songs })}
      opensMenu
    />
  );
}

/** How far a download has come, as a ring filling clockwise from the top. */
function ProgressRing({
  fraction,
  complete = false,
  animateCompletion = false,
}: {
  fraction: number;
  complete?: boolean;
  animateCompletion?: boolean;
}) {
  const [accent, secondary] = useThemeColor(["accent", "secondary"]);
  const reduced = useReducedMotion();
  const completion = useSharedValue(
    complete && animateCompletion && !reduced ? 0 : Number(complete),
  );
  const completionStarted = useRef(false);
  useEffect(() => {
    if (!complete) {
      completionStarted.current = false;
      completion.set(0);
    } else if (reduced) {
      completionStarted.current = true;
      completion.set(1);
    } else if (completionStarted.current) return;
    else if (animateCompletion) {
      completionStarted.current = true;
      completion.set(withTiming(1, timingConfig(layoutDuration(200))));
    } else completion.set(1);
  }, [animateCompletion, complete, completion, reduced]);
  const ringStyle = useAnimatedStyle(() => ({ opacity: 1 - completion.get() }));
  const checkStyle = useAnimatedStyle(() => ({
    opacity: completion.get(),
    transform: [{ scale: 0.8 + completion.get() * 0.2 }],
  }));
  const size = ICON.button.size - 2;
  const stroke = 2;
  const radius = (size - stroke) / 2;
  const length = 2 * Math.PI * radius;
  return (
    <View style={{ width: size, height: size }}>
      <Animated.View style={[{ position: "absolute" }, ringStyle]}>
        <Svg width={size} height={size} style={{ transform: [{ rotate: "-90deg" }] }}>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={secondary}
            strokeOpacity={0.3}
            strokeWidth={stroke}
            fill="none"
          />
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={accent}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${length} ${length}`}
            strokeDashoffset={length * (1 - fraction)}
            fill="none"
          />
        </Svg>
      </Animated.View>
      <Animated.View style={checkStyle}>
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Path
            d="m5 12 4 4L19 6"
            fill="none"
            stroke={accent}
            strokeWidth={ICON.button.stroke}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      </Animated.View>
    </View>
  );
}

/**
 * Download, for a song this phone has no file for: it starts the song's
 * download as its menu's Download does (into its Library entry when the
 * Library lists it as missing), then shows it waiting and a progress ring
 * while it downloads. A failed one shows so, and a tap retries. Once the song
 * is in the Library (and for a Library song playing) it stays, tinted with
 * the primary colour, named "Downloaded", and a tap deletes the song as its
 * menu's Delete does, after the same confirmation (Core's
 * `nowPlayingDownload` and `nowPlayingDownloadTap`).
 */
export function DownloadButton({
  trackId,
  ytSong,
  change,
}: {
  trackId: string | null;
  ytSong: NativeYtSong | null;
  /** In a slot, a long press starts edit mode, waiting and downloading included. */
  change?: SlotChange | undefined;
}) {
  const { strings } = useLocalisation();
  const secondary = useThemeColor("secondary");
  const target = usePlayingSongTarget(trackId, ytSong);
  const answer = usePlayingSongAnswer(target);
  const track = answer?.track ?? null;
  const missingId = track !== null && !songHasFile(track) ? track.id : null;
  const ytStatus = useYtDownloadStatus(ytSong?.videoId ?? "");
  const missingStatus = useMissingSongDownloadStatus(missingId);
  const state = nowPlayingDownload(missingId === null ? ytStatus : missingStatus, {
    hasFile: track !== null && missingId === null,
  });
  const [requestedDownload, setRequestedDownload] = useState<string | null>(null);
  const activeTrack = useRef(target?.trackId ?? null);
  useEffect(() => {
    if (activeTrack.current === (target?.trackId ?? null)) return;
    activeTrack.current = target?.trackId ?? null;
    setRequestedDownload(null);
  }, [target?.trackId]);
  const justCompleted = state.kind === "downloaded" && requestedDownload === target?.trackId;
  const shown = useNowPlayingShown();
  // Its states are different buttons, so what fades is the whole of them. The ring that closes
  // on a finished download is its own change.
  const inPlace = (face: string, button: ReactNode) => (
    <Crossfade active={shown} swapKey={face} duration={MOTION_MS.tabSwitch}>
      {button}
    </Crossfade>
  );
  if (target === null) return null;
  const download = (): void => {
    setRequestedDownload(state.kind === "downloaded" ? null : target.trackId);
    void nowPlayingSongActions.download(target).catch(songActionFailed);
  };
  if (state.kind === "downloaded")
    return inPlace(
      justCompleted ? "busy" : "downloaded",
      <IconButton {...change} label={strings.playbackText.downloadedTapToDelete} onPress={download}>
        <ProgressRing fraction={1} complete animateCompletion={justCompleted} />
      </IconButton>,
    );

  if (state.kind === "waiting" || state.kind === "progress") {
    const percent = state.kind === "progress" ? Math.round(state.fraction * 100) : null;
    const face =
      state.kind === "progress" ? (
        <ProgressRing fraction={state.fraction} />
      ) : (
        <IconCircleDashed
          size={ICON.button.size}
          color={secondary}
          strokeWidth={ICON.button.stroke}
        />
      );
    const progress = {
      accessibilityRole: "progressbar",
      accessibilityLabel:
        percent === null
          ? strings.playbackText.waitingToDownload
          : strings.playbackText.downloading,
      accessibilityValue: percent === null ? undefined : { min: 0, max: 100, now: percent },
      className: "items-center justify-center",
      style: BOX,
    } as const;
    // Nothing to tap while it waits or downloads, but in a slot it still long-presses.
    return inPlace(
      "busy",
      change === undefined ? (
        <View accessible {...progress}>
          <Crossfade swapKey={state.kind}>{face}</Crossfade>
        </View>
      ) : (
        <Press {...change} {...progress}>
          <Crossfade swapKey={state.kind}>{face}</Crossfade>
        </Press>
      ),
    );
  }

  const failed = state.kind === "failed";
  const Icon = failed ? IconRefreshAlert : IconDownload;
  return inPlace(
    "idle",
    <IconButton
      {...change}
      icon={Icon}
      label={failed ? strings.playbackText.downloadFailed : strings.playbackText.download}
      accessibilityHint={failed ? strings.playbackText.triesTheDownloadAgain : undefined}
      tone="secondary"
      onPress={download}
    />,
  );
}

/**
 * Dislike, for the song playing (docs/spec.md, story 55b): a thumb down,
 * outlined, and filled once the song is disliked, in the secondary
 * colour either way. A tap dislikes the song as its menu's Dislike does, which
 * skips to the next one; on a disliked song it removes the dislike and the
 * song plays on. The icon changes with the tap, before the change is saved.
 * Screen readers hear a switch, on while the song is disliked.
 */
export function DislikeButton({
  trackId,
  ytSong,
  off,
  change,
}: {
  trackId: string | null;
  ytSong: NativeYtSong | null;
  /** Off for an unsearched entry, which has no song to dislike yet. */
  off: boolean;
  /** In a slot, a long press changes it. */
  change?: SlotChange | undefined;
}) {
  const { strings } = useLocalisation();
  const target = usePlayingSongTarget(trackId, ytSong);
  const answer = usePlayingSongAnswer(target);
  const dislikes = useDislikedSongs();
  // A tap not saved yet: what the icon shows for that song meanwhile.
  const [tapped, setTapped] = useState<{ trackId: string; on: boolean } | null>(null);
  // Kept under the queue track id, or as the Library's song a streamed one is by now.
  const saved =
    trackId !== null &&
    (dislikes.has(trackId) ||
      isDisliked(dislikes, { id: answer?.track?.id, videoId: ytSong?.videoId }));
  const waiting = tapped !== null && tapped.trackId === trackId;
  const disliked = waiting ? tapped.on : saved;
  const press = (): void => {
    // One change at a time, so a second tap never runs against the state the first is saving.
    if (target === null || waiting) return;
    const tap = { trackId: target.trackId, on: !disliked };
    setTapped(tap);
    void nowPlayingSongActions
      .dislike(target, tap.on)
      .catch(songActionFailed)
      .finally(() => setTapped((current) => (current === tap ? null : current)));
  };
  return (
    <IconButton
      {...change}
      icon={disliked ? IconThumbDownFilled : IconThumbDown}
      label={strings.itemActions.labels.dislike}
      accessibilityRole="switch"
      accessibilityState={{ checked: disliked }}
      tone="secondary"
      // Waiting for the song's details it keeps its ink, as Add to Playlist does.
      disabledTone={off ? "tertiary" : "secondary"}
      disabled={off || target === null}
      haptic="impact"
      onPress={press}
    />
  );
}

/** Delete the playing Library song through the same confirmation as its menu entry. */
export function DeleteButton({
  trackId,
  ytSong,
  off,
  change,
}: {
  trackId: string | null;
  ytSong: NativeYtSong | null;
  /** Off when the playing song's menu has no Delete entry. */
  off: boolean;
  change?: SlotChange | undefined;
}) {
  const { strings } = useLocalisation();
  const target = usePlayingSongTarget(trackId, ytSong);
  return (
    <IconButton
      {...change}
      icon={ACTION_ICONS.delete}
      label={strings.itemActions.labels.delete}
      tone="secondary"
      disabledTone="tertiary"
      disabled={off || target === null}
      onPress={() => {
        if (target !== null) void nowPlayingSongActions.delete(target).catch(songActionFailed);
      }}
    />
  );
}
