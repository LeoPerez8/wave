import {
  MOTION_MS,
  SMART_PLAY_WINDOWS,
  smartBitrateChoices,
  smartMinuteChoices,
  smartPlayCountChoices,
  smartReleasedRule,
  smartRuleOps,
  smartRuleWith,
  type SmartRule,
  type SmartSongRule,
} from "@wave/core";
import { useEffect, useState, type ReactNode } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { easeOutExpo } from "@/motion/easeOutExpo";
import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { FilterPill } from "@/components/FilterPill";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { TextField } from "@/components/TextField";
import { textStyle } from "@/components/textVariants";
import { useLocalisation } from "@/localisation/localisation";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { MotionSlot } from "@/motion/MotionSlot";
import { MotionSwap } from "@/motion/MotionSwap";
import { CardEntries } from "@/overlay/CardEntries";

/** Each card's operators, the same for every card. */
const RELEASED_OPS = smartRuleOps("released");
const DURATION_OPS = smartRuleOps("duration");
const QUALITY_OPS = smartRuleOps("quality");
const PLAYS_OPS = smartRuleOps("plays");

/** The value cards of Release date, Duration, File quality and Plays (#2820). */
type Props<F extends SmartSongRule["field"]> = {
  rule: Extract<SmartSongRule, { field: F }>;
  onDone: (rule: SmartRule) => void;
  close: () => void;
};

/** A row of pills, one chosen: a card's operators or values, read as a radio group. */
function Pills<T extends string | number>({
  label,
  choices,
  chosen,
  name,
  onChoose,
}: {
  label: string;
  choices: readonly T[];
  chosen: (choice: T) => boolean;
  name: (choice: T) => string;
  onChoose: (choice: T) => void;
}) {
  return (
    <View
      className="flex-row flex-wrap"
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={{ gap: CELL, paddingTop: CELL, paddingBottom: CELL * 2 }}
    >
      {choices.map((choice) => (
        <FilterPill
          key={choice}
          label={name(choice)}
          selected={chosen(choice)}
          onPress={() => onChoose(choice)}
        />
      ))}
    </View>
  );
}

/** A group's heading inside a card ("Times", "Counted over"). */
function Heading({ children }: { children: string }) {
  return (
    <Text variant="footnote" weight={500} tone="secondary" accessibilityRole="header">
      {children}
    </Text>
  );
}

/** The card's OK, which keeps the choice; off while [rule] is null (no year typed yet). */
function Ok({
  rule,
  onDone,
  close,
}: {
  rule: SmartRule | null;
  onDone: (rule: SmartRule) => void;
  close: () => void;
}) {
  const { strings } = useLocalisation();
  return (
    <View className="flex-row justify-end">
      <TextButton
        label={strings.smartRules.ok}
        variant="pill"
        selected
        disabled={rule === null}
        onPress={() => {
          if (rule === null) return;
          close();
          onDone(rule);
        }}
        style={{ minWidth: CELL * 12 }}
        className="items-center"
      />
    </View>
  );
}

/** The second year: it takes its half of the line from the first and gives it back. */
function SecondYear({ shown, children }: { shown: boolean; children: ReactNode }) {
  const reduced = useReducedMotion();
  const open = useSharedValue(shown ? 1 : 0);
  useEffect(() => {
    const to = shown ? 1 : 0;
    open.set(
      reduced
        ? to
        : withTiming(to, {
            ...timingConfig(motionDuration(MOTION_MS.skipIn)),
            easing: easeOutExpo,
          }),
    );
  }, [open, reduced, shown]);
  const style = useAnimatedStyle(() => ({
    flexGrow: open.get(),
    marginLeft: CELL * 2 * open.get(),
    opacity: open.get(),
  }));
  return (
    <Animated.View
      pointerEvents={shown ? "auto" : "none"}
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? "auto" : "no-hide-descendants"}
      style={[{ flexBasis: 0, flexShrink: 1, flexDirection: "row", overflow: "hidden" }, style]}
    >
      {children}
    </Animated.View>
  );
}

/** A year field's text: the title3 role in ink, as the Release date screen's. */
const FIELD = textStyle("title3").className;

/**
 * Release date's card: Before, After, Between, then the year typed (two for Between, From and
 * To, in either order), and OK, off until they are years.
 */
export function ReleasedRuleCard({ rule, onDone, close }: Props<"released">) {
  const { strings } = useLocalisation();
  const texts = strings.smartRules;
  const song = texts.song;
  const [op, setOp] = useState(rule.op);
  const [from, setFrom] = useState(String(rule.op === "between" ? rule.value.from : rule.value));
  const [to, setTo] = useState(rule.op === "between" ? String(rule.value.to) : "");
  const chosen = smartReleasedRule(op, from, to);
  const field = (
    label: string,
    value: string,
    set: (text: string) => void,
    first: boolean,
    on = true,
  ) => (
    <View style={{ flex: 1 }}>
      <MotionSwap swapKey={label}>
        <Text variant="footnote" tone="secondary">
          {label}
        </Text>
      </MotionSwap>
      <TextField
        value={value}
        onChangeText={set}
        autoFocus={first}
        editable={on}
        selectTextOnFocus
        keyboardType="number-pad"
        maxLength={4}
        returnKeyType="done"
        onSubmitEditing={() => {
          if (chosen === null) return;
          close();
          onDone(chosen);
        }}
        accessibilityLabel={label}
        className={FIELD}
        style={{ height: grid.row, padding: 0 }}
      />
      <Hairline />
    </View>
  );
  return (
    <>
      <CardEntries>
        <Pills
          label={texts.fields.released}
          choices={RELEASED_OPS}
          chosen={(choice) => choice === op}
          name={(choice) => song.ops.released[choice]}
          onChoose={setOp}
        />
        <View className="flex-row">
          {field(op === "between" ? song.fromYear : song.year, from, setFrom, true)}
          <SecondYear shown={op === "between"}>
            {field(song.toYear, to, setTo, false, op === "between")}
          </SecondYear>
        </View>
        {/* The line is kept, so OK doesn't move while a year is typed. */}
        <Text
          variant="footnote"
          tone="secondary"
          style={{ minHeight: CELL * 3, paddingTop: CELL / 2, paddingBottom: CELL }}
        >
          {chosen === null ? song.yearHint : ""}
        </Text>
      </CardEntries>
      <Ok rule={chosen} onDone={onDone} close={close} />
    </>
  );
}

/** Duration's card: More than, Less than, then the minutes (the rule's own among them), and OK. */
export function DurationRuleCard({ rule, onDone, close }: Props<"duration">) {
  const { strings } = useLocalisation();
  const song = strings.smartRules.song;
  const [chosen, choose] = useState(rule);
  return (
    <>
      <CardEntries>
        <Pills
          label={strings.smartRules.fields.duration}
          choices={DURATION_OPS}
          chosen={(op) => op === chosen.op}
          name={(op) => song.ops.duration[op]}
          onChoose={(op) => choose(smartRuleWith(chosen, op) as typeof rule)}
        />
        <Pills
          label={song.ops.duration[chosen.op]}
          choices={smartMinuteChoices(rule.value)}
          chosen={(minutes) => minutes === chosen.value}
          name={song.minutes}
          onChoose={(minutes) => choose(smartRuleWith(chosen, chosen.op, minutes) as typeof rule)}
        />
      </CardEntries>
      <Ok rule={chosen} onDone={onDone} close={close} />
    </>
  );
}

/**
 * File quality's card: Lossless, Below, From, then the bitrates (128 to 320 kbps, the rule's own
 * among them), hidden for Lossless, and OK.
 */
export function QualityRuleCard({ rule, onDone, close }: Props<"quality">) {
  const { strings } = useLocalisation();
  const song = strings.smartRules.song;
  const [chosen, choose] = useState(rule);
  return (
    <>
      <CardEntries>
        <Pills
          label={strings.smartRules.fields.quality}
          choices={QUALITY_OPS}
          chosen={(op) => op === chosen.op}
          name={(op) => song.ops.quality[op]}
          onChoose={(op) => choose(smartRuleWith(chosen, op) as typeof rule)}
        />
        <MotionSlot swapKey={chosen.op === "lossless" ? undefined : "rates"}>
          {chosen.op !== "lossless" && (
            <Pills
              label={song.ops.quality[chosen.op]}
              choices={smartBitrateChoices(rule.op === "lossless" ? null : rule.value)}
              chosen={(kbps) => kbps === chosen.value}
              name={song.kbps}
              onChoose={(kbps) => choose(smartRuleWith(chosen, chosen.op, kbps) as typeof rule)}
            />
          )}
        </MotionSlot>
      </CardEntries>
      <Ok rule={chosen} onDone={onDone} close={close} />
    </>
  );
}

/**
 * Plays' card: More than, Fewer than, then Times (0 to 100, the rule's own among them) and
 * Counted over (All time, Last 30 days, Last 90 days, This year), and OK.
 */
export function PlaysRuleCard({ rule, onDone, close }: Props<"plays">) {
  const { strings } = useLocalisation();
  const song = strings.smartRules.song;
  const [chosen, choose] = useState(rule);
  const counts = smartPlayCountChoices(chosen.op, rule.value.count);
  const value = (over: Partial<typeof rule.value>) =>
    choose(smartRuleWith(chosen, chosen.op, { ...chosen.value, ...over }) as typeof rule);
  return (
    <>
      <CardEntries>
        <Pills
          label={strings.smartRules.fields.plays}
          choices={PLAYS_OPS}
          chosen={(op) => op === chosen.op}
          name={(op) => song.ops.plays[op]}
          onChoose={(op) => {
            // "Fewer than 0" matches nothing: it starts from 1.
            const count = op === "lessThan" && chosen.value.count === 0 ? 1 : chosen.value.count;
            choose(smartRuleWith(chosen, op, { ...chosen.value, count }) as typeof rule);
          }}
        />
        <Heading>{song.timesHeading}</Heading>
        <Pills
          label={song.timesHeading}
          choices={counts}
          chosen={(count) => count === chosen.value.count}
          name={String}
          onChoose={(count) => value({ count })}
        />
        <Heading>{song.windowHeading}</Heading>
        <Pills
          label={song.windowHeading}
          choices={SMART_PLAY_WINDOWS}
          chosen={(window) => window === chosen.value.window}
          name={(window) => song.windows[window]}
          onChoose={(window) => value({ window })}
        />
      </CardEntries>
      <Ok rule={chosen} onDone={onDone} close={close} />
    </>
  );
}
