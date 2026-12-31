import { BRAZIL_STATES } from "@wave/core";
import { useState } from "react";
import { ScrollView } from "react-native";
import { showsConfigured } from "@/library/showsAvailability";
import { useLocalisation } from "@/localisation/localisation";
import { MotionSlot } from "@/motion/MotionSlot";
import { openOverlay } from "@/overlay/overlay";
import { ChoiceRow } from "@/settings/ChoiceRow";
import { SettingsPageRow } from "@/settings/SettingsPage";
import { useFollowCountry } from "./followCountry";
import { showStates } from "./showStates";

/**
 * The card's rows: All states, then each state, the ones chosen when it opened first. Ticking
 * keeps it open and moves no row.
 */
function ShowStatesList() {
  const { strings } = useLocalisation();
  const chosen = showStates.useValue();
  const [states] = useState(() => [
    ...BRAZIL_STATES.filter((s) => chosen.includes(s.code)),
    ...BRAZIL_STATES.filter((s) => !chosen.includes(s.code)),
  ]);
  return (
    <ScrollView style={{ maxHeight: 480 }}>
      <ChoiceRow
        role="checkbox"
        label={strings.shows.allStates}
        chosen={chosen.length === 0}
        onPress={() => showStates.set([])}
      />
      {states.map(({ code, name }) => {
        const checked = chosen.includes(code);
        return (
          <ChoiceRow
            key={code}
            role="checkbox"
            label={name}
            chosen={checked}
            onPress={() =>
              showStates.set(
                BRAZIL_STATES.map((s) => s.code).filter((c) =>
                  c === code ? !checked : chosen.includes(c),
                ),
              )
            }
          />
        );
      })}
    </ScrollView>
  );
}

/** Followed Artists › Preferences › States: which states shows come from. Only in Brazil. */
export function ShowStatesRow() {
  const { strings } = useLocalisation();
  const country = useFollowCountry();
  const chosen = showStates.useValue();
  if (!showsConfigured) return null;
  const names = BRAZIL_STATES.filter((s) => chosen.includes(s.code)).map((s) => s.name);
  return (
    <MotionSlot>
      {country === "BR" && (
        <SettingsPageRow
          title={strings.shows.states}
          summary={names.length === 0 ? strings.shows.allStates : names.join(", ")}
          wrapSummary
          animateSummary
          onPress={() =>
            openOverlay({ label: strings.shows.states, render: () => <ShowStatesList /> })
          }
        />
      )}
    </MotionSlot>
  );
}
