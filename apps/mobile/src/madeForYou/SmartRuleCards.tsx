import IconCheck from "@tabler/icons-react-native/IconCheck";
import {
  ICON,
  smartPeriodChoices,
  smartRuleFieldGroups,
  smartRuleOps,
  smartRuleWith,
  type SmartField,
  type SmartPeriod,
  type SmartRule,
} from "@wave/core";
import { useState } from "react";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { FilterPill } from "@/components/FilterPill";
import { SettingsRow } from "@/components/SettingsRow";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { pressedRect } from "@/motion/pressedRect";
import { CardEntries } from "@/overlay/CardEntries";
import { openOverlay } from "@/overlay/overlay";

import { ListRuleCard } from "./SmartListRuleCard";
import {
  DurationRuleCard,
  PlaysRuleCard,
  QualityRuleCard,
  ReleasedRuleCard,
} from "./SmartSongRuleCards";

/** A card's group heading: Add Rule's "The song", the time card's period, the limit card's "Keep the". */
export function CardGroupHeading({ children }: { children: string }) {
  return (
    <View style={{ paddingTop: CELL * 1.5, paddingBottom: CELL / 2 }}>
      <Text variant="footnote" weight={500} tone="secondary" accessibilityRole="header">
        {children}
      </Text>
    </View>
  );
}

/**
 * One choice of a card's radio group: its label, and a check in the accent while it's the one
 * chosen (Favorite's is or isn't, a time rule's operator). A row spans the card at any font size,
 * so a long choice ("Nunca tocada") never wraps alone under the others.
 */
function RadioRow({
  label,
  checked,
  onPress,
  last,
}: {
  label: string;
  checked: boolean;
  onPress: () => void;
  last: boolean;
}) {
  return (
    <TextButton
      label={label}
      accessibilityLabel={label}
      accessibilityRole="radio"
      accessibilityState={{ checked }}
      onPress={onPress}
    >
      {(accent) => (
        <>
          <SettingsRow
            label={label}
            compact
            padding={CELL * 1.5}
            trailing={
              checked && (
                <IconCheck
                  size={ICON.button.size}
                  color={accent}
                  strokeWidth={ICON.button.stroke}
                />
              )
            }
          />
          {!last && <Hairline />}
        </>
      )}
    </TextButton>
  );
}

/** Add Rule's fields in their groups, and Favorite's operators: the same for every card. */
const FIELD_GROUPS = smartRuleFieldGroups();
const FAVORITE_OPS = smartRuleOps("favorite");

/**
 * Add Rule's card: every field in its two groups, the song's own (Genre, Artist, Album, Release
 * date, Duration, File quality) then the owner's listening (Favorite, Plays, Last played, Date
 * added), in Core's order (`smartRuleFieldGroups`). One this Wave can't add yet is greyed with
 * "Coming soon" and chooses nothing.
 */
function AddRuleCard({ onAdd, close }: { onAdd: (field: SmartField) => void; close: () => void }) {
  const { strings } = useLocalisation();
  const texts = strings.smartRules;
  return (
    <CardEntries>
      {FIELD_GROUPS.map(({ group, fields }) => (
        <View key={group}>
          <CardGroupHeading>{texts.groups[group]}</CardGroupHeading>
          {fields.map(({ name, built }) =>
            built ? (
              <TextButton
                key={name}
                label={texts.fields[name]}
                accessibilityLabel={texts.fields[name]}
                onPress={() => {
                  close();
                  onAdd(name as SmartField);
                }}
              >
                {() => (
                  <>
                    <SettingsRow label={texts.fields[name]} compact padding={CELL * 1.5} />
                    <Hairline />
                  </>
                )}
              </TextButton>
            ) : (
              <View
                key={name}
                accessible
                accessibilityLabel={`${texts.fields[name]}, ${texts.soon}`}
                accessibilityState={{ disabled: true }}
              >
                <SettingsRow
                  label={texts.fields[name]}
                  line={texts.soon}
                  dimmed
                  compact
                  padding={CELL}
                />
                <Hairline />
              </View>
            ),
          )}
        </View>
      ))}
    </CardEntries>
  );
}

/** Opens Add Rule's card by what was pressed; [onAdd] gets the field picked. */
export const openAddRuleCard = (onAdd: (field: SmartField) => void): void => {
  openOverlay({
    label: currentLocalisation().strings.smartRules.addRule,
    anchor: pressedRect(),
    render: (close) => <AddRuleCard onAdd={onAdd} close={close} />,
  });
};

type TimeRule = Extract<SmartRule, { field: "lastPlayed" | "added" }>;

/**
 * A time rule's card (Last played, Date added): its operators as radio rows (more than, in the
 * last, never played; three pills don't fit a 360dp card), then the periods as pills (1 week,
 * 1 month, 3 and 6 months, 1 and 2 years; the rule's own in its place when it's another, as Just
 * arrived's 30 days), hidden for an operator that takes none, and OK, which keeps the choice.
 */
function TimeRuleCard({
  rule,
  onDone,
  close,
}: {
  rule: TimeRule;
  onDone: (rule: SmartRule) => void;
  close: () => void;
}) {
  const { strings } = useLocalisation();
  const texts = strings.smartRules;
  const [chosen, choose] = useState<TimeRule>(rule);
  const ops = smartRuleOps(rule.field) as readonly TimeRule["op"][];
  // Typed by op, so the unused-strings check sees which entries this reads.
  const labels: Readonly<Partial<Record<TimeRule["op"], string>>> = texts.ops[rule.field];
  const period = chosen.value;
  const periods = smartPeriodChoices(rule.value ?? period);
  const same = (a: SmartPeriod, b: SmartPeriod | null) =>
    b !== null && a.count === b.count && a.unit === b.unit;
  return (
    <>
      <CardEntries>
        <View accessibilityRole="radiogroup" accessibilityLabel={texts.fields[rule.field]}>
          {ops.map((op, index) => (
            <RadioRow
              key={op}
              label={labels[op]!}
              checked={chosen.op === op}
              // The last row's hairline parts the operators from the periods, when they show.
              last={index === ops.length - 1 && period === null}
              onPress={() => choose(smartRuleWith(chosen, op) as TimeRule)}
            />
          ))}
        </View>
        {period !== null && (
          <View
            className="flex-row flex-wrap"
            accessibilityRole="radiogroup"
            accessibilityLabel={labels[chosen.op]}
            style={{ gap: CELL, paddingTop: CELL * 2, paddingBottom: CELL * 2 }}
          >
            {periods.map((choice) => (
              <FilterPill
                key={`${choice.count}${choice.unit}`}
                label={texts.period(choice.count, choice.unit)}
                selected={same(choice, period)}
                onPress={() => choose(smartRuleWith(chosen, chosen.op, choice) as TimeRule)}
              />
            ))}
          </View>
        )}
      </CardEntries>
      <View className="flex-row justify-end">
        <TextButton
          label={texts.ok}
          variant="pill"
          selected
          onPress={() => {
            close();
            onDone(chosen);
          }}
          style={{ minWidth: CELL * 12 }}
          className="items-center"
        />
      </View>
    </>
  );
}

type FavoriteRule = Extract<SmartRule, { field: "favorite" }>;

/** Favorite's card: is a favorite, isn't one; a tap keeps it. */
function FavoriteRuleCard({
  rule,
  onDone,
  close,
}: {
  rule: FavoriteRule;
  onDone: (rule: SmartRule) => void;
  close: () => void;
}) {
  const { strings } = useLocalisation();
  const choose = strings.smartRules.favorite.choose;
  return (
    <CardEntries>
      {FAVORITE_OPS.map((op, index, ops) => (
        <RadioRow
          key={op}
          label={choose[op]}
          checked={rule.op === op}
          last={index === ops.length - 1}
          onPress={() => {
            close();
            onDone(smartRuleWith(rule, op));
          }}
        />
      ))}
    </CardEntries>
  );
}

/**
 * Opens [rule]'s value card by what was pressed (its row, or Add Rule's where it was just
 * added): the time card, Favorite's, the list card of Genre, Artist and Album, or Release
 * date's, Duration's, File quality's or Plays' (`SmartSongRuleCards`); [onDone] gets the rule as
 * chosen.
 */
export const openRuleValueCard = (rule: SmartRule, onDone: (rule: SmartRule) => void): void => {
  const label = currentLocalisation().strings.smartRules.fields[rule.field];
  openOverlay({
    label,
    anchor: pressedRect(),
    render: (close) => {
      switch (rule.field) {
        case "genre":
        case "artist":
        case "album":
          return <ListRuleCard rule={rule} onDone={onDone} close={close} />;
        case "favorite":
          return <FavoriteRuleCard rule={rule} onDone={onDone} close={close} />;
        case "lastPlayed":
        case "added":
          return <TimeRuleCard rule={rule} onDone={onDone} close={close} />;
        case "released":
          return <ReleasedRuleCard rule={rule} onDone={onDone} close={close} />;
        case "duration":
          return <DurationRuleCard rule={rule} onDone={onDone} close={close} />;
        case "quality":
          return <QualityRuleCard rule={rule} onDone={onDone} close={close} />;
        case "plays":
          return <PlaysRuleCard rule={rule} onDone={onDone} close={close} />;
      }
    },
  });
};
