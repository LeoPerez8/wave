import {
  ICON,
  smartLimitCountChoices,
  smartLimitKeepChoices,
  smartLimitWith,
  type SmartLimit,
} from "@wave/core";
import { useState } from "react";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { FilterPill } from "@/components/FilterPill";
import { SettingsRow } from "@/components/SettingsRow";
import { TextButton } from "@/components/TextButton";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { MotionSlot } from "@/motion/MotionSlot";
import { pressedRect } from "@/motion/pressedRect";
import { CardEntries } from "@/overlay/CardEntries";
import { openOverlay } from "@/overlay/overlay";

import { CardCheck } from "./CardCheck";
import { CardGroupHeading } from "./SmartRuleCards";

/** Which songs a limit can keep, in the card's order: the same for every card. */
const KEEPS = smartLimitKeepChoices();

/**
 * The limit card (spec #2816, frame 7): No limit, 25, 50, 100 and 250 as pills (a count set
 * elsewhere in its place), then, with a limit, "Keep the" over Most played, Least played, Most
 * recently added, Played longest ago and Random, the one chosen checked, and OK, which keeps the
 * choice. Which songs stay is also the list's order; with no limit the list is newest added first.
 */
function LimitCard({
  limit,
  onDone,
  close,
}: {
  limit: SmartLimit | null;
  onDone: (limit: SmartLimit | null) => void;
  close: () => void;
}) {
  const { strings } = useLocalisation();
  const texts = strings.smartRules;
  const [chosen, choose] = useState(limit);
  return (
    <>
      <CardEntries>
        <View
          className="flex-row flex-wrap"
          accessibilityRole="radiogroup"
          accessibilityLabel={texts.limit}
          style={{ gap: CELL, paddingTop: CELL, paddingBottom: CELL * 2 }}
        >
          {smartLimitCountChoices(limit).map((count) => (
            <FilterPill
              key={count ?? "none"}
              label={count === null ? texts.noLimit : texts.limitCount(count)}
              selected={(chosen?.count ?? null) === count}
              onPress={() => choose(smartLimitWith(chosen, { count }))}
            />
          ))}
        </View>
        <MotionSlot swapKey={chosen === null ? undefined : "keep"}>
          {chosen !== null && (
            <View accessibilityRole="radiogroup" accessibilityLabel={texts.keepLead}>
              <CardGroupHeading>{texts.keepLead}</CardGroupHeading>
              {KEEPS.map((keep, index) => (
                <TextButton
                  key={keep}
                  label={texts.keep[keep]}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: chosen.keep === keep }}
                  onPress={() => choose(smartLimitWith(chosen, { keep }))}
                >
                  {(accent) => (
                    <>
                      <SettingsRow
                        label={texts.keep[keep]}
                        compact
                        padding={CELL * 1.5}
                        trailing={
                          <View style={{ width: ICON.button.size }}>
                            <CardCheck shown={chosen.keep === keep} color={accent} />
                          </View>
                        }
                      />
                      {index < KEEPS.length - 1 && <Hairline />}
                    </>
                  )}
                </TextButton>
              ))}
            </View>
          )}
        </MotionSlot>
      </CardEntries>
      <View className="flex-row justify-end" style={{ paddingTop: CELL }}>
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

/** Opens the limit card by what was pressed (the editor's Limit row); [onDone] gets the choice. */
export const openLimitCard = (
  limit: SmartLimit | null,
  onDone: (limit: SmartLimit | null) => void,
): void => {
  openOverlay({
    label: currentLocalisation().strings.smartRules.limit,
    anchor: pressedRect(),
    render: (close) => <LimitCard limit={limit} onDone={onDone} close={close} />,
  });
};
