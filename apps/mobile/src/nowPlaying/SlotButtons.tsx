import { useLocalisation } from "@/localisation/localisation";
import IconListNumbers from "@tabler/icons-react-native/IconListNumbers";
import IconQrcode from "@tabler/icons-react-native/IconQrcode";
import { openParty } from "@/party/openParty";
import { useParty } from "@/party/party";
import IconPlus from "@tabler/icons-react-native/IconPlus";
import IconQuote from "@tabler/icons-react-native/IconQuote";
import IconRepeat from "@tabler/icons-react-native/IconRepeat";
import IconRepeatOnce from "@tabler/icons-react-native/IconRepeatOnce";
import IconShare3 from "@tabler/icons-react-native/IconShare3";
import type { NowPlayingAction, NowPlayingSlot } from "@wave/core";
import { ICON, MOTION_MS, RADIUS } from "@wave/core";
import { useCallback, useMemo, type ComponentType, type ReactNode } from "react";
import { View, type AccessibilityActionEvent } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle } from "react-native-reanimated";

import { useLongPressDelayMs } from "@/settings/longPressDelay";
import { heldTouchFree } from "@/motion/heldTouchFree";
import { Crossfade } from "@/motion/Crossfade";
import { MotionGlyph } from "@/motion/MotionGlyph";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { tileTransition } from "@/motion/rowTransition";
import { UI_TAP_FACE, useUiTap } from "./uiTap";
import { CELL } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { menuLongPress } from "@/motion/menuLongPress";
import type { Measurable } from "@/motion/measureRect";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { ACTION_ICONS } from "@/playback/actionIcons";
import { cycleRepeat, toggleShuffle } from "@/playback/actions";
import { useQueueRepeat, useQueueShuffle } from "@/playback/hooks";
import { nowPlayingSlotLabel, nowPlayingSlotTitle } from "@/settings/nowPlayingButtons";
import { useThemeColor } from "@/theme/useThemeColor";

import { openChangeSlotMenu, slotEdit, type SlotChange } from "./ChangeSlotMenu";
import { repeatLabel } from "./QueueView";
import { openShuffleMenu, useShuffleControl } from "./ShuffleMenu";
import { SLOT_ICONS } from "./slotIcons";
import { AddToPlaylistButton, DeleteButton, DislikeButton, DownloadButton } from "./SongButtons";
import { useSlotDragGesture, type useNowPlayingSlotDrag } from "./slotDrag";
import type { SongMenuSlotAction } from "./songMenuSlots";

type IconProps = { size?: number; color?: string; strokeWidth?: number };

/**
 * An icon that toggles something in Now Playing: teal while it's on, graphite
 * otherwise. In a slot, a long press starts edit mode ([change]).
 */
function ViewToggle({
  icon: Icon,
  label,
  on,
  onPress,
  change,
  animateGlyph = false,
  face,
}: {
  icon: ComponentType<IconProps>;
  label: string;
  on: boolean;
  onPress: (event: import("react-native").GestureResponderEvent) => void;
  change?: SlotChange | undefined;
  animateGlyph?: boolean;
  face?: typeof UI_TAP_FACE;
}) {
  return (
    <IconButton
      {...change}
      {...face}
      icon={Icon}
      label={label}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      onPress={onPress}
      tone={on ? "accent" : "secondary"}
      renderIcon={
        animateGlyph
          ? (color) => (
              <MotionGlyph
                icon={Icon}
                size={ICON.button.size}
                color={color}
                strokeWidth={ICON.button.stroke}
              />
            )
          : undefined
      }
    />
  );
}

/** What the slots' buttons act on: the song playing, the sheet's Lyrics view and its Queue screen. */
export interface SlotContext {
  readonly trackId: string | null;
  readonly ytSong: NativeYtSong | null;
  /** The playing song's title, for the Add to Playlist picker. */
  readonly title: string;
  readonly lyricsShown: boolean;
  readonly toggleLyrics: () => void;
  readonly queueShown: boolean;
  /** Opens the Queue screen, as the swipe and the edge mark do. */
  readonly openQueue: (event: import("react-native").GestureResponderEvent) => void;
  readonly tapQueue: (() => void) | undefined;
  /** Shares the song playing, as its menu's Share does. */
  readonly share: () => void;
  /** Starts edit mode, as a long press on any slot does. */
  readonly edit: () => void;
  /**
   * Runs the playing song's card's Magic Queue, Go to Artist or Go to Album,
   * as the card does (`usePlayingSongMenu`).
   */
  readonly runSongMenu: (action: SongMenuSlotAction) => void;
}

/**
 * Shuffle: teal while on, with the icon and name of the chosen kind of shuffle.
 * Unlike the other slots, its long press opens the shuffle card, which ends
 * with Edit Buttons (#1809); screen readers get Shuffle Kind and Edit Buttons.
 */
function ShuffleSlot({ edit }: { edit: () => void }) {
  const { strings } = useLocalisation();
  const { icon, label, accessibilityHint } = useShuffleControl();
  const on = useQueueShuffle();
  const kinds = useMemo(() => menuLongPress(() => openShuffleMenu(edit)), [edit]);
  return (
    <IconButton
      icon={icon}
      label={label}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityHint={accessibilityHint}
      onPress={() => void toggleShuffle()}
      tone={on ? "accent" : "secondary"}
      onLongPress={kinds}
      renderIcon={(color) => (
        <MotionGlyph
          icon={icon}
          size={ICON.button.size}
          color={color}
          strokeWidth={ICON.button.stroke}
        />
      )}
      accessibilityActions={[
        { name: "shuffleKind", label: strings.playbackText.shuffleKind },
        { name: "editButtons", label: strings.playbackText.editButtons },
      ]}
      onAccessibilityAction={({ nativeEvent: { actionName } }: AccessibilityActionEvent) => {
        if (actionName === "shuffleKind") openShuffleMenu(edit);
        if (actionName === "editButtons") edit();
      }}
    />
  );
}

/** Repeat: off → all → one, teal while on, with the repeat-one glyph on one. */
function RepeatSlot({ change }: { change: SlotChange }) {
  const { strings } = useLocalisation();
  const repeat = useQueueRepeat();
  return (
    <ViewToggle
      change={change}
      icon={repeat === "one" ? IconRepeatOnce : IconRepeat}
      label={repeatLabel(repeat, strings)}
      on={repeat !== "off"}
      onPress={() => void cycleRepeat()}
      animateGlyph
    />
  );
}

/**
 * Magic Queue, Go to Artist or Go to Album: the playing song's card's entry
 * of the same name, with its icon and label. [off] shows it disabled, where
 * the card doesn't offer it (Core's `nowPlayingSlotShow`).
 */
function SongMenuSlot({
  action,
  off,
  context,
  change,
}: {
  action: SongMenuSlotAction;
  off: boolean;
  context: SlotContext;
  change: SlotChange;
}) {
  const { strings } = useLocalisation();
  return (
    <IconButton
      {...change}
      icon={ACTION_ICONS[action]}
      label={strings.itemActions.labels[action]}
      tone="secondary"
      disabledTone="tertiary"
      disabled={off}
      onPress={() => context.runSongMenu(action)}
    />
  );
}

/**
 * The button slot [slot] of Now Playing holds (0 to 4 for the footer's, then
 * the transport's left and right), for [action]. A tap runs it; a long press
 * starts edit mode. [off] shows it disabled (Dislike while an unsearched
 * entry's search runs, Go to Album on a song without an album).
 */
export function SlotButton({
  action,
  off = false,
  context,
}: {
  action: NowPlayingAction;
  off?: boolean;
  context: SlotContext;
}) {
  const { strings } = useLocalisation();
  const change = slotEdit(context.edit);
  switch (action) {
    case "lyrics":
      return (
        <ViewToggle
          icon={IconQuote}
          label={strings.playbackText.lyrics}
          on={context.lyricsShown}
          onPress={context.toggleLyrics}
          change={change}
        />
      );
    case "queue":
      return <QueueSlot context={context} change={change} label={strings.playbackText.queue} />;
    case "partyRequests":
      return <PartySlot change={change} label={strings.party.title} />;
    case "addToPlaylist":
      return (
        <AddToPlaylistButton
          trackId={context.trackId}
          ytSong={context.ytSong}
          title={context.title}
          change={change}
        />
      );
    case "download":
      return <DownloadButton trackId={context.trackId} ytSong={context.ytSong} change={change} />;
    case "shuffle":
      return <ShuffleSlot edit={context.edit} />;
    case "repeat":
      return <RepeatSlot change={change} />;
    case "share":
      return (
        <IconButton
          {...change}
          icon={IconShare3}
          label={strings.playbackText.shareSong}
          tone="secondary"
          onPress={context.share}
        />
      );
    case "dislike":
      return (
        <DislikeButton
          trackId={context.trackId}
          ytSong={context.ytSong}
          off={off}
          change={change}
        />
      );
    case "delete":
      return (
        <DeleteButton trackId={context.trackId} ytSong={context.ytSong} off={off} change={change} />
      );
    case "magicQueue":
    case "goToArtist":
    case "goToAlbum":
      return <SongMenuSlot action={action} off={off} context={context} change={change} />;
  }
}

/**
 * A slot as its [face] changes (its button, or its outline in edit mode) and as the slots beside
 * it come and go. [moving] is false out of sight and with animations removed.
 */
export function SlotPlace({
  face,
  moving,
  children,
}: {
  face: string;
  moving: boolean;
  children: ReactNode;
}) {
  return (
    <Animated.View
      layout={moving ? tileTransition : undefined}
      entering={moving ? enterContent : undefined}
      exiting={moving ? leaveContent : undefined}
    >
      <Crossfade active={moving} swapKey={face} duration={MOTION_MS.tabSwitch}>
        {children}
      </Crossfade>
    </Animated.View>
  );
}

/** A slot's place: the size of its button. */
const SLOT = CELL * 6;

/**
 * Slot [slot] in edit mode: outlined, with the glyph of the action it holds
 * ([action]) or a plus while it's empty. A tap opens the card that changes
 * it, anchored here; the action itself doesn't run. The release that drops
 * a drag of it opens nothing.
 */
export function EditSlot({
  slot,
  action,
  drag,
}: {
  slot: number;
  action: NowPlayingSlot;
  drag: ReturnType<typeof useNowPlayingSlotDrag>;
}) {
  const shuffle = useShuffleControl();
  const [foreground, tertiary, accent] = useThemeColor(["foreground", "tertiary", "accent"]);
  // Measured as a drag begins, with the other slots and the sheet.
  const { register } = drag;
  const place = useCallback((view: Measurable | null) => register(slot, view), [register, slot]);
  const gesture = useSlotDragGesture(drag, slot, action);
  const strings = useLocalisation().strings;
  const Icon =
    action === null ? IconPlus : action === "shuffle" ? shuffle.icon : SLOT_ICONS[action];
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View ref={place} style={{ opacity: drag.dragging === slot ? 0 : 1 }}>
        <IconButton
          label={`${nowPlayingSlotTitle(slot)}, ${nowPlayingSlotLabel(action)}`}
          onPressIn={drag.touched}
          onPress={() => {
            if (drag.tapped(slot)) openChangeSlotMenu(slot);
          }}
          opensMenu
          haptic="selection"
          size={SLOT}
          accessibilityActions={
            action === null
              ? []
              : Array.from({ length: 7 }, (_, destination) => destination)
                  .filter((destination) => destination !== slot)
                  .map((destination) => ({
                    name: `moveToSlot${destination}`,
                    label: strings.settings.moveButtonToSlot(nowPlayingSlotTitle(destination)),
                  }))
          }
          onAccessibilityAction={(event: AccessibilityActionEvent) => {
            const destination = Number(event.nativeEvent.actionName.replace("moveToSlot", ""));
            if (Number.isInteger(destination) && destination >= 0 && destination < 7)
              drag.dropped(slot, destination, false);
          }}
          style={{
            borderWidth: 1.5,
            borderStyle: "dashed",
            borderColor: drag.dropTarget === slot ? accent : tertiary,
            borderRadius: RADIUS.choice,
          }}
        >
          <MotionGlyph
            icon={Icon}
            size={action === null ? ICON.small.size : ICON.button.size}
            color={action === null ? tertiary : foreground}
            swapKey={action === null ? "empty" : "held"}
            strokeWidth={ICON.button.stroke}
          />
        </IconButton>
      </Animated.View>
    </GestureDetector>
  );
}

/** The held button, rendered above the sheet while its source slot stays outlined. */
export function SlotDragPreview({
  drag,
  action,
}: {
  drag: ReturnType<typeof useNowPlayingSlotDrag>;
  action: NowPlayingSlot;
}) {
  const shuffle = useShuffleControl();
  const [foreground, ground] = useThemeColor(["foreground", "background"]);
  const Icon =
    action === null ? IconPlus : action === "shuffle" ? shuffle.icon : SLOT_ICONS[action];
  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: drag.state.x.get() - SLOT / 2 },
      { translateY: drag.state.y.get() - SLOT / 2 },
    ],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        { position: "absolute", left: 0, top: 0, width: SLOT, height: SLOT, zIndex: 20 },
        style,
      ]}
    >
      <View
        className="items-center justify-center"
        style={{
          width: SLOT,
          height: SLOT,
          borderRadius: RADIUS.choice,
          backgroundColor: ground,
          borderColor: foreground,
          borderWidth: 1.5,
          opacity: 0.9,
        }}
      >
        <Icon
          size={action === null ? ICON.small.size : ICON.button.size}
          color={foreground}
          strokeWidth={ICON.button.stroke}
        />
      </View>
    </Animated.View>
  );
}

/** Party Requests' slot: the QR glyph, in the accent while a party runs (#48). */
function PartySlot({ change, label }: { change: SlotChange; label: string }) {
  const party = useParty();
  return (
    <ViewToggle
      icon={IconQrcode}
      label={label}
      on={party !== null}
      onPress={openParty}
      change={change}
    />
  );
}

function QueueSlot({
  context,
  change,
  label,
}: {
  context: SlotContext;
  change: SlotChange;
  label: string;
}) {
  const tap = useUiTap({
    enabled: context.tapQueue ? heldTouchFree : false,
    longPressMs: useLongPressDelayMs(),
    slop: CELL * 1.5,
    onTap: context.tapQueue ?? ignoreTap,
  });
  return (
    <GestureDetector gesture={tap}>
      <ViewToggle
        face={UI_TAP_FACE}
        icon={IconListNumbers}
        label={label}
        on={context.queueShown}
        onPress={context.openQueue}
        change={change}
      />
    </GestureDetector>
  );
}
function ignoreTap() {
  "worklet";
}
