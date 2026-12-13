/**
 * DJ Jam's grid (spec #2118), canvas mock: You first, then the public
 * profiles with a fresh orbit in Other orbits' order (the people chosen
 * there, then the others by name), each a circle with their photo and name.
 * A tap selects or unselects; Your selection shows the people picked.
 */
import { fullRadius } from "@wave/core";
import IconX from "@tabler/icons-react-native/IconX";
import { ScrollView, View } from "react-native";

import { CardTile, CardTitle } from "@/catalog/cards/CardParts";
import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { useOtherOrbits } from "@/home/otherOrbitsStore";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { AccountPhoto } from "@/settings/AccountPhoto";
import { useThemeColor } from "@/theme/useThemeColor";

import { DjTilePicture } from "./DjSelection";
import { djJam, JAM_MAX, JAM_YOU } from "./djJam";

const MARK = 52;
const BADGE = 20;

export interface JamPerson {
  readonly id: string;
  readonly name: string;
  readonly photo: string | null;
}

/** Jam's people in grid order: You, then Other orbits' list of those who can show. */
export const useJamPeople = (): readonly JamPerson[] => {
  const { strings } = useLocalisation();
  const { shown } = useOtherOrbits();
  return [
    { id: JAM_YOU, name: strings.dj.you, photo: null },
    ...shown.edit.flatMap((entry) =>
      entry.available && entry.served !== null
        ? [{ id: entry.accountId, name: entry.served.name, photo: entry.served.photo }]
        : [],
    ),
  ];
};

function SelectionMark({ person, onPress }: { person: JamPerson; onPress: () => void }) {
  const { strings } = useLocalisation();
  const foreground = useThemeColor("foreground");
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={strings.dj.removeFromSelection(person.name)}
      onPress={onPress}
      style={{ width: MARK, height: MARK }}
    >
      <AccountPhoto name={person.name} photoUrl={person.photo} size={MARK} />
      <View
        pointerEvents="none"
        className="absolute items-center justify-center rounded-full border-background bg-separator"
        style={{ top: -CELL / 2, right: -CELL / 2, width: BADGE, height: BADGE, borderWidth: 2 }}
      >
        <IconX size={CELL * 1.5} color={foreground} strokeWidth={2.5} />
      </View>
    </Press>
  );
}

/** Your selection, with the people picked in order. */
export function JamSelectionRow({ people }: { people: readonly JamPerson[] }) {
  const { strings } = useLocalisation();
  const { picked } = djJam.useValue();
  const byId = new Map(people.map((person) => [person.id, person]));
  const marks = picked.flatMap((id) => byId.get(id) ?? []);
  return (
    <View style={{ marginHorizontal: -grid.margin }}>
      <View style={{ paddingHorizontal: grid.margin }}>
        <CatalogLine header>{strings.dj.selection(marks.length)}</CatalogLine>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: grid.margin,
          paddingTop: CELL * 1.5,
          gap: CELL * 2,
          alignItems: "center",
        }}
      >
        {marks.map((person) => (
          <SelectionMark key={person.id} person={person} onPress={() => djJam.toggle(person.id)} />
        ))}
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="border-tertiary"
          style={{
            width: MARK,
            height: MARK,
            borderRadius: fullRadius(MARK),
            borderWidth: 1.5,
            borderStyle: "dashed",
          }}
        />
        {marks.length < 2 && (
          <Text variant="footnote" tone="secondary">
            {strings.dj.jamPickPeople}
          </Text>
        )}
      </ScrollView>
    </View>
  );
}

/** The grid of people, [size] a tile. */
export function DjJamGrid({
  people,
  size,
  width,
}: {
  people: readonly JamPerson[];
  size: number;
  width: number;
}) {
  const { strings } = useLocalisation();
  const { picked } = djJam.useValue();
  if (people.length < 2)
    return (
      <Text variant="subheadline" tone="secondary">
        {strings.dj.jamNobody}
      </Text>
    );
  const full = picked.length >= JAM_MAX;
  return (
    <View style={{ gap: CELL * 3 }}>
      <View
        style={{ width, flexDirection: "row", flexWrap: "wrap", columnGap: CELL, rowGap: CELL * 2 }}
      >
        {people.map((person) => {
          const selected = picked.includes(person.id);
          const selectable = selected || !full;
          return (
            <View
              key={person.id}
              style={{ opacity: selectable ? 1 : 0.4 }}
              pointerEvents={selectable ? "auto" : "none"}
            >
              <CardTile
                width={size}
                label={strings.dj.personTile(person.name)}
                checked={selected}
                onPress={() => djJam.toggle(person.id)}
              >
                <DjTilePicture
                  size={size}
                  selected={selected}
                  picture={(inner) => (
                    <AccountPhoto name={person.name} photoUrl={person.photo} size={inner} />
                  )}
                />
                <View className="items-center" style={{ paddingTop: CELL }}>
                  <CardTitle centred>{person.name}</CardTitle>
                </View>
              </CardTile>
            </View>
          );
        })}
      </View>
      <Text variant="footnote" tone="secondary">
        {strings.dj.jamDetail}
      </Text>
    </View>
  );
}
