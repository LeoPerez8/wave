import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import IconClockEdit from "@tabler/icons-react-native/IconClockEdit";
import IconClockHour4 from "@tabler/icons-react-native/IconClockHour4";
import IconListNumbers from "@tabler/icons-react-native/IconListNumbers";
import IconMinus from "@tabler/icons-react-native/IconMinus";
import IconMusic from "@tabler/icons-react-native/IconMusic";
import IconPlus from "@tabler/icons-react-native/IconPlus";
import IconZzz from "@tabler/icons-react-native/IconZzz";
import IconZzzOff from "@tabler/icons-react-native/IconZzzOff";
import {
  CUSTOM_SLEEP_MINUTES,
  SLEEP_TIMER_PRESETS,
  entryDivider,
  formatSleepMinutes,
  formatSleepRemaining,
  sleepTimerEntryLabel,
  sleepTimerLabelChangesIn,
  sleepTimerRemaining,
  sleepTimerLabelSeconds,
  stepSleepMinutes,
  type SleepTimer,
  type SleepTimerChoice,
  ICON,
} from "@wave/core";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import {
  createAnimatedComponent,
  useAnimatedProps,
  useAnimatedReaction,
  useDerivedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { withUniwind } from "uniwind";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { IconButton } from "@/components/IconButton";
import { Text } from "@/components/Text";
import { textStyle } from "@/components/textVariants";
import { TextButton } from "@/components/TextButton";
import { Press } from "@/motion/Press";
import { pressedRect } from "@/motion/pressedRect";
import { CardEntries } from "@/overlay/CardEntries";
import { MenuRow } from "@/overlay/MenuRow";
import { useOverlayFlow } from "@/overlay/flow";
import { openOverlay } from "@/overlay/overlay";
import type { ActionIcon } from "@/playback/actionIcons";
import { cancelSleepTimer, setSleepTimer } from "@/playback/actions";
import { useRenderCount } from "@/perf/perf";
import { positionState, sleepTimerState } from "@/playback/Player";
import { useThemeColor } from "@/theme/useThemeColor";

import type { SlotChange } from "./ChangeSlotMenu";
import { isPlayheadLive, playhead } from "./playhead";

const AnimatedTextInput = withUniwind(createAnimatedComponent(TextInput));

/** The countdown is a text input, so it takes Subheadline's classes and style straight. */
const COUNTDOWN = textStyle("subheadline", { tabular: true });

const useSleepTimer = (): SleepTimer | null =>
  useSyncExternalStore(sleepTimerState.subscribe, sleepTimerState.get);

/** Only changed whole seconds cross to React. End of track never schedules a callback. */
const useRemaining = (timer: SleepTimer): number | null => {
  const [seconds, setSeconds] = useState(() => sleepTimerLabelSeconds(timer, Date.now()));
  const publish = useCallback(
    (next: number) => {
      if (isPlayheadLive() && sleepTimerState.get() === timer) setSeconds(next);
    },
    [timer],
  );
  useAnimatedReaction(
    () =>
      timer.type === "deadline" && playhead.live.get()
        ? sleepTimerLabelSeconds(timer, playhead.now.get())
        : null,
    (next, previous) => {
      if (next !== null && next !== previous) scheduleOnRN(publish, next);
    },
  );
  return seconds === null ? null : seconds * 1000;
};

/** The time left beside the glyph, in teal. */
function ButtonLabel({ timer }: { timer: SleepTimer }) {
  const { strings } = useLocalisation();
  useRenderCount("SleepTimerLabel");
  const remaining = useRemaining(timer);
  return (
    <Text
      numberOfLines={1}
      variant="footnote"
      tone="accent"
      style={{ fontVariant: ["tabular-nums"] }}
    >
      {timer.type === "endOfQueue"
        ? strings.playbackText.endOfQueue
        : timer.type === "endOfTrack"
          ? strings.playbackText.endOfTrack
          : formatSleepRemaining(remaining ?? 0)}
    </Text>
  );
}

/** What the running timer will do, and when. */
function Status({ timer }: { timer: SleepTimer }) {
  const { strings } = useLocalisation();
  const remaining = useRemaining(timer);
  if (timer.type === "endOfQueue")
    return <Text variant="subheadline">{strings.playbackText.pausesWhenThisQueueEnds}</Text>;
  if (timer.type === "endOfTrack") return <EndOfTrackStatus />;
  const text = strings.playbackText.pausesInValue(formatSleepRemaining(remaining ?? 0));
  return (
    <Text variant="subheadline" style={{ fontVariant: ["tabular-nums"] }}>
      {text}
    </Text>
  );
}

/** Keep the menu's track countdown on the UI thread too; the button still says End of track. */
function EndOfTrackStatus() {
  const { strings } = useLocalisation();
  const endLabel = strings.playbackText.pausesWhenThisTrackEnds;
  // The worklet can't call the catalogue's function: it fills the time in around a marker.
  const [beforeTime = "", afterTime = ""] = strings.playbackText
    .pausesWhenThisTrackEndsInValue("\u0000")
    .split("\u0000");
  const status = useDerivedValue(() => {
    const remaining = sleepTimerRemaining(
      { type: "endOfTrack" },
      {
        now: playhead.now.get(),
        positionMs: playhead.positionMs.get(),
        durationMs: playhead.durationMs.get(),
      },
    );
    return remaining === null ? endLabel : beforeTime + formatSleepRemaining(remaining) + afterTime;
  });
  const animatedProps = useAnimatedProps(() => {
    const text = status.get();
    return { text, defaultValue: text, accessibilityLabel: text } as TextInputProps;
  });
  const state = positionState.get();
  const remaining = sleepTimerRemaining(
    { type: "endOfTrack" },
    {
      now: state.at,
      positionMs: state.positionMs,
      durationMs: state.durationMs,
    },
  );
  const initial =
    remaining === null
      ? endLabel
      : strings.playbackText.pausesWhenThisTrackEndsInValue(formatSleepRemaining(remaining));
  return (
    <View>
      <Text accessible={false} variant="subheadline" style={{ opacity: 0 }}>
        {initial}
      </Text>
      <AnimatedTextInput
        editable={false}
        accessibilityRole="text"
        pointerEvents="none"
        multiline
        underlineColorAndroid="transparent"
        defaultValue={initial}
        animatedProps={animatedProps}
        className={COUNTDOWN.className}
        style={[
          COUNTDOWN.style,
          StyleSheet.absoluteFill,
          { padding: 0, margin: 0, textAlignVertical: "top" },
        ]}
      />
    </View>
  );
}

/**
 * The timer menu: 15/30/45/60 minutes, a custom duration, end of track, and
 * Turn Off while one runs. A glass card on the overlay, laid out like the
 * long-press menu.
 */
function SleepTimerMenu({ close }: { close: () => void }) {
  const { strings } = useLocalisation();
  const timer = useSleepTimer();
  const [custom, setCustom] = useState(false);
  const [minutes, setMinutes] = useState<number>(CUSTOM_SLEEP_MINUTES.initial);
  const flow = useOverlayFlow();

  const pick = (choice: SleepTimerChoice) => {
    setSleepTimer(choice);
    close();
  };

  const turnOff = () => {
    void cancelSleepTimer();
    close();
  };

  // Each entry's icon says what it waits for: a clock, the song, the queue (the queue's own
  // glyph); the Zzz stays on the button that opens the card, and Turn Off strikes it out.
  const entries: readonly { label: string; icon: ActionIcon; onPress: () => void }[] = [
    ...SLEEP_TIMER_PRESETS.map((preset) => ({
      label: strings.playbackText.valueMinutes(preset),
      icon: IconClockHour4,
      onPress: () => pick({ type: "minutes", minutes: preset }),
    })),
    { label: strings.playbackText.custom, icon: IconClockEdit, onPress: () => setCustom(true) },
    {
      label: strings.playbackText.endOfTrack,
      icon: IconMusic,
      onPress: () => pick({ type: "endOfTrack" }),
    },
    {
      label: strings.playbackText.endOfQueue,
      icon: IconListNumbers,
      onPress: () => pick({ type: "endOfQueue" }),
    },
    ...(timer === null
      ? []
      : [{ label: strings.playbackText.turnOffTimer, icon: IconZzzOff, onPress: turnOff }]),
  ];

  return (
    <>
      <View style={{ paddingBottom: CELL * 2, gap: CELL }}>
        <CatalogLine header tone={timer === null ? "secondary" : "accent"}>
          {strings.playbackText.sleepTimer}
        </CatalogLine>
        {timer === null ? (
          <Text variant="subheadline" tone="secondary">
            {strings.playbackText.pausePlaybackAfterAWhileOrWhenThisTrackEnds}
          </Text>
        ) : (
          <Status key={timer.type === "deadline" ? timer.endsAt : timer.type} timer={timer} />
        )}
      </View>
      <Hairline />
      {custom ? (
        <>
          <View style={{ paddingVertical: CELL }}>
            <CatalogLine header className="mb-2">
              {strings.playbackText.pauseAfter}
            </CatalogLine>
            <View className="flex-row items-center justify-center" style={{ minHeight: grid.row }}>
              <IconButton
                icon={IconMinus}
                label={strings.playbackText.shorter}
                disabled={minutes <= CUSTOM_SLEEP_MINUTES.min}
                onPress={() => setMinutes((current) => stepSleepMinutes(current, -1))}
              />
              <Text
                accessibilityLiveRegion="polite"
                variant="body"
                weight={500}
                className="text-center"
                numberOfLines={1}
                style={{ minWidth: CELL * 12, fontVariant: ["tabular-nums"] }}
              >
                {formatSleepMinutes(minutes, strings)}
              </Text>
              <IconButton
                icon={IconPlus}
                label={strings.playbackText.longer}
                disabled={minutes >= CUSTOM_SLEEP_MINUTES.max}
                onPress={() => setMinutes((current) => stepSleepMinutes(current, 1))}
              />
            </View>
          </View>
          <Hairline />
          <View className="flex-row items-center justify-between">
            <TextButton label={strings.playbackText.back} onPress={() => setCustom(false)} />
            <TextButton
              label={strings.playbackText.startTimer}
              onPress={() => pick({ type: "minutes", minutes })}
            />
          </View>
        </>
      ) : (
        <CardEntries>
          {entries.map((entry, index) => (
            <MenuRow
              key={entry.label}
              icon={entry.icon}
              label={entry.label}
              onPress={entry.onPress}
              divider={entryDivider(index, entries.length, flow)}
            />
          ))}
        </CardEntries>
      )}
    </>
  );
}

/**
 * Opens the timer menu over everything, Now Playing included: next to the
 * Sleep timer slot's button, or centred from the playing song's card.
 */
export const openSleepTimer = (): void => {
  openOverlay({
    label: currentLocalisation().strings.playbackText.sleepTimer,
    anchor: pressedRect(),
    render: (close) => <SleepTimerMenu close={close} />,
  });
};

/**
 * Now Playing's sleep timer control: the Zzz glyph (teal while a timer runs,
 * with the time left beside it) that opens the timer menu.
 */
export function SleepTimerButton({ change }: { change?: SlotChange | undefined }) {
  const { strings } = useLocalisation();
  const timer = useSleepTimer();
  const [accent, secondary] = useThemeColor(["accent", "secondary"]);
  return (
    <Press
      {...change}
      accessibilityRole="button"
      accessibilityLabel={strings.playbackText.sleepTimer}
      accessibilityValue={{
        text:
          timer === null
            ? strings.playbackText.off
            : timer.type === "endOfQueue"
              ? strings.playbackText.endOfQueue
              : timer.type === "endOfTrack"
                ? strings.playbackText.endOfTrack
                : strings.playbackText.on,
      }}
      onPress={openSleepTimer}
      opensMenu
      haptic="selection"
      depth={0.1}
      className="flex-row items-center"
      style={{ height: CELL * 6, paddingRight: timer === null ? 0 : CELL }}
    >
      <View className="items-center justify-center" style={{ width: CELL * 6, height: CELL * 6 }}>
        <IconZzz
          size={ICON.button.size}
          color={timer === null ? secondary : accent}
          strokeWidth={ICON.button.stroke}
        />
      </View>
      {timer !== null && (
        <ButtonLabel key={timer.type === "deadline" ? timer.endsAt : timer.type} timer={timer} />
      )}
    </Press>
  );
}

/**
 * The playing song's card's Sleep Timer entry (Core's `sleepTimerEntryLabel`):
 * the time left while a timer runs, which changes at each whole second while
 * the card shows (Core's `sleepTimerLabelChangesIn`), or End of track. Only
 * the entry's own row reads it (`MenuChoices`), so the clock re-renders that
 * row and not the card.
 */
export const useSleepTimerEntryLabel = (): string => {
  const { strings } = useLocalisation();
  const timer = useSleepTimer();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (timer === null) return;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    // Read the clock at once (a timer set while the card shows), then at each whole second.
    const update = () => {
      const at = Date.now();
      setNow(at);
      const delay = sleepTimerLabelChangesIn(timer, at);
      if (delay !== null) timeout = setTimeout(update, delay);
    };
    timeout = setTimeout(update, 0);
    return () => clearTimeout(timeout);
  }, [timer]);
  return sleepTimerEntryLabel(timer, now, strings);
};
