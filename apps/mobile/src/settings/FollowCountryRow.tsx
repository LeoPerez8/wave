import { ScrollView } from "react-native";
import { showsConfigured } from "@/library/showsAvailability";
import { SettingsPageRow } from "@/settings/SettingsPage";
import { ChoiceRow } from "@/settings/ChoiceRow";
import { openOverlay } from "@/overlay/overlay";
import { useLocalisation } from "@/localisation/localisation";
import { followCountry, showCountries, useFollowCountry } from "./followCountry";
/** Settings › Followed Artists › Country: where shows are looked for. Absent on a build with no sync service. */
export function FollowCountryRow() {
  const choice = followCountry.useValue();
  const { language, strings } = useLocalisation();
  const countries = showCountries(language);
  const current = useFollowCountry();
  const name = countries.find((c) => c.code === current)?.name ?? strings.shows.phoneRegion;
  if (!showsConfigured) return null;
  return (
    <SettingsPageRow
      title={strings.shows.country}
      summary={name}
      wrapSummary
      animateSummary
      onPress={() =>
        openOverlay({
          label: strings.shows.country,
          render: (close) => (
            <ScrollView style={{ maxHeight: 480 }}>
              <ChoiceRow
                label={strings.shows.phoneRegion}
                chosen={choice === null}
                onPress={() => {
                  followCountry.set(null);
                  close();
                }}
              />
              {countries.map((c) => (
                <ChoiceRow
                  key={c.code}
                  label={c.name}
                  chosen={c.code === choice}
                  onPress={() => {
                    followCountry.set(c.code);
                    close();
                  }}
                />
              ))}
            </ScrollView>
          ),
        })
      }
    />
  );
}
