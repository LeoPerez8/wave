import { useLocalisation } from "@/localisation/localisation";
import { Fragment } from "react";
import { View } from "react-native";

import { Hairline } from "@/catalog/Hairline";
import { TitledSection } from "@/catalog/TitledSection";
import { Text } from "@/components/Text";
import { useStatsFacts } from "@/library/hooks";
import { HomeSectionSpace } from "./HomeSectionSpace";
import { StatsFactRow } from "./StatsFactRow";
import { statsSeeAllAction } from "./statsSeeAllAction";

/** Listening and library facts; only See all opens Library's Stats. */
export function HomeStats() {
  const { strings } = useLocalisation();
  const facts = useStatsFacts();
  if (facts === undefined) return <HomeSectionSpace id="stats" />;
  return (
    <TitledSection title={strings.home.sections.stats} action={statsSeeAllAction(strings)}>
      <View>
        {facts.map(({ label, value }, index) => (
          <Fragment key={label}>
            {index > 0 && <Hairline />}
            <StatsFactRow>
              <Text variant="body" className="max-w-full shrink">
                {label}
              </Text>
              <Text variant="body" tone="secondary" tabular className="max-w-full shrink">
                {value}
              </Text>
            </StatsFactRow>
          </Fragment>
        ))}
      </View>
    </TitledSection>
  );
}
