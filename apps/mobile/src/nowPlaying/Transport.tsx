import { useLocalisation } from "@/localisation/localisation";
import { networkSignalLine, fullRadius } from "@wave/core";
import IconPlayerPauseFilled from "@tabler/icons-react-native/IconPlayerPauseFilled";
import IconPlayerPlayFilled from "@tabler/icons-react-native/IconPlayerPlayFilled";
import IconPlayerTrackNextFilled from "@tabler/icons-react-native/IconPlayerTrackNextFilled";
import IconPlayerTrackPrevFilled from "@tabler/icons-react-native/IconPlayerTrackPrevFilled";
import { useRef, useSyncExternalStore, type ElementRef, type ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";
import Animated from "react-native-reanimated";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { TextButton } from "@/components/TextButton";
import { skipToNext, skipToPrevious, togglePlayPause } from "@/playback/actions";
import { PlayPauseGlyph } from "@/playback/PlayPauseGlyph";
import { useNetworkSignal } from "@/playback/networkSignal";
import { playDownloadedSongs, usePlayDownloadedSongs } from "@/playback/playDownloadedSongs";
import { playbackState } from "@/playback/Player";
import { holdPlayingActionsWithoutSlots } from "@/playback/holdPlayingActions";
import { useCoverGestures } from "@/settings/coverGestures";
import { useDimming } from "@/motion/useDimming";
import { setNowPlayingExpansionRect } from "./sheet";
import { usePlayerExpansionStyle } from "./playerExpansion";

import { HoldSkipLabel, restartSong, useHoldSkip } from "./HoldSkip";

export { EDITING_OPACITY } from "@/motion/useDimming";

/** The play button's size. */
const PLAY = CELL * 9;
/** Previous's and Next's. */
const SKIP = CELL * 7;
/** How strong the teal disc behind the play button is once the internet is back after the wait. */
const ASK_FILL = 0.22;

/**
 * The band under the controls, over the gap above the footer slots, that
 * holds the network signal's line or Play Downloaded Songs. The transport
 * reaches over it (padded, with the same margin taken back) so nothing
 * moves and a button there still gets its touches: Android hands a view no
 * touch outside its parent's bounds.
 */
const SIGNAL_BAND = CELL * 3;
const BAND_REACH = { paddingBottom: SIGNAL_BAND, marginBottom: -SIGNAL_BAND } as const;

/** The network signal's line, at the top of the band. */
const SIGNAL_LINE = {
  position: "absolute",
  left: 0,
  right: 0,
  bottom: 0,
  height: SIGNAL_BAND,
  alignItems: "center",
} as const;

/** Play Downloaded Songs, the band's height, its touch target grown to 48dp by its slop. */
const DOWNLOADED_BUTTON = { minHeight: SIGNAL_BAND, height: SIGNAL_BAND } as const;
const DOWNLOADED_SLOP = { top: CELL * 3, bottom: 0 } as const;

/** A transport slot's place: the size of a slot's button, kept while the slot is empty. */
const SLOT = CELL * 6;

/** The space between the three buttons, less where the row would run off a narrow screen (#2750). */
const buttonGap = (width: number): number =>
  Math.min(CELL * 3, Math.max(0, (width - SLOT * 2 - SKIP * 2 - PLAY) / 2));
/** Holds the slots at the row's ends; without room to, the row overflows as much on each side. */
const SPACER = { flexGrow: 1 } as const;

/**
 * A transport slot: its button ([children]), or nothing. Empty, it draws
 * nothing and takes no touches, and still holds its place, so Previous,
 * Play and Next stay where they are.
 */
function TransportSlot({ children }: { children: ReactNode }) {
  return (
    <View
      className="items-center justify-center"
      style={{ width: SLOT, height: SLOT }}
      pointerEvents={children == null ? "none" : "box-none"}
    >
      {children}
    </View>
  );
}

/**
 * Previous, play/pause and next, with a slot on each side ([left], [right]:
 * the slot's button, or null while it's empty). Previous restarts the track
 * after its first three seconds (Core's queue engine decides), like Apple
 * Music. Held (story 38d), play/pause opens the playing song's menu, as the
 * header's ⋮ does (#1627), unless Cover gestures gave that hold to the cover
 * (#2347): then a hold is a tap. Previous / Next jump 5 seconds back / forward
 * while the finger stays down, with the total over the button. Screen
 * readers get Restart on play/pause and the jumps as actions. In edit mode
 * ([editing]) the three dim and take no touches, and screen readers skip them.
 */
export function Transport({
  left,
  right,
  editing,
}: {
  left: ReactNode;
  right: ReactNode;
  editing: boolean;
}) {
  const { strings } = useLocalisation();
  const { width } = useWindowDimensions();
  const playing = useSyncExternalStore(
    playbackState.subscribe,
    () => playbackState.get().playWhenReady,
  );
  const { signal, backOnline } = useNetworkSignal();
  const line = networkSignalLine(signal, backOnline, strings);
  // Offline or Slow, with something on the phone to play: Play Downloaded Songs.
  const downloaded = usePlayDownloadedSongs(signal);
  // The wait ended paused and the internet is back: the play button asks for a tap.
  const ask = signal === "back" && !playing;
  const back = useHoldSkip("back");
  const forward = useHoldSkip("forward");
  // With Cover gestures on, the cover opens the menu: play/pause has no long press, so a
  // hold plays or pauses on lift.
  const coverHolds = useCoverGestures();
  const dimStyle = useDimming(editing);
  const expansionStyle = usePlayerExpansionStyle("transport");
  const transportAnchor = useRef<ElementRef<typeof Animated.View>>(null);
  return (
    <View style={BAND_REACH}>
      <View className="flex-row items-center justify-center">
        <TransportSlot>{left}</TransportSlot>
        <View style={SPACER} />
        <Animated.View
          className="flex-row items-center justify-center"
          ref={transportAnchor}
          collapsable={false}
          style={[{ gap: buttonGap(width) }, dimStyle, expansionStyle]}
          onLayout={() =>
            transportAnchor.current?.measureInWindow((x, y, measuredWidth, height) =>
              setNowPlayingExpansionRect("transport", {
                x,
                y,
                width: measuredWidth,
                height,
              }),
            )
          }
          pointerEvents={editing ? "none" : "auto"}
          importantForAccessibility={editing ? "no-hide-descendants" : "auto"}
          accessibilityElementsHidden={editing}
        >
          <View>
            <HoldSkipLabel direction="back" state={back.label} />
            <IconButton
              tone="primary"
              haptic="impact"
              icon={IconPlayerTrackPrevFilled}
              label={strings.playbackText.previousTrack}
              onPress={skipToPrevious}
              {...back.press}
              accessibilityActions={[
                { name: "holdSkip", label: strings.playbackText.backFiveSeconds },
              ]}
              onAccessibilityAction={() => back.once()}
              iconSize={CELL * 4}
              size={SKIP}
            />
          </View>
          <IconButton
            tone={ask ? "accent" : "primary"}
            fillOpacity={ask ? ASK_FILL : undefined}
            style={{ borderRadius: fullRadius(PLAY) }}
            haptic="impact"
            icon={playing ? IconPlayerPauseFilled : IconPlayerPlayFilled}
            label={playing ? strings.playbackText.pause : strings.playbackText.play}
            onPress={togglePlayPause}
            onLongPress={coverHolds ? undefined : holdPlayingActionsWithoutSlots}
            accessibilityActions={[{ name: "restart", label: strings.playbackText.restartTheSong }]}
            onAccessibilityAction={restartSong}
            iconSize={CELL * 6}
            size={PLAY}
          >
            {(color) => <PlayPauseGlyph playing={playing} size={CELL * 6} color={color} />}
          </IconButton>
          <View>
            <HoldSkipLabel direction="forward" state={forward.label} />
            <IconButton
              tone="primary"
              haptic="impact"
              icon={IconPlayerTrackNextFilled}
              label={strings.playbackText.nextTrack}
              onPress={skipToNext}
              {...forward.press}
              accessibilityActions={[
                { name: "holdSkip", label: strings.playbackText.forwardFiveSeconds },
              ]}
              onAccessibilityAction={() => forward.once()}
              iconSize={CELL * 4}
              size={SKIP}
            />
          </View>
        </Animated.View>
        <View style={SPACER} />
        <TransportSlot>{right}</TransportSlot>
      </View>
      {downloaded && !editing ? (
        <View pointerEvents="box-none" style={SIGNAL_LINE}>
          <TextButton
            label={strings.playbackText.playDownloadedSongs}
            onPress={() => void playDownloadedSongs()}
            style={DOWNLOADED_BUTTON}
            hitSlop={DOWNLOADED_SLOP}
            labelVariant={{ variant: "subheadline", weight: 500 }}
          />
        </View>
      ) : (
        line !== null &&
        !editing && (
          <View pointerEvents="none" style={SIGNAL_LINE}>
            <CatalogLine>{line}</CatalogLine>
          </View>
        )
      )}
    </View>
  );
}
