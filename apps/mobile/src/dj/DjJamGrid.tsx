/**
 * DJ Jam's people (docs/spec.md, DJ Jam; spec #2118): Your selection with the
 * people picked, and the grid of person tiles, each a circle with their
 * photo and name, ringed and checked when picked, dimmed once 6 are. What
 * shows and in which order is Core's (`jamView`).
 */
import { fullRadius, type JamPerson, type JamView } from "@wave/core";
import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";

import { CardTile, CardTitle } from "@/catalog/cards/CardParts";
import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { WaveAccount } from "@/native/waveAccount";
import { AccountPhoto } from "@/settings/AccountPhoto";

import { DjTilePicture, SELECTION_MARK, SelectionMark } from "./DjSelection";

/** A dimmed tile's opacity, at 6 people picked. */
const DIMMED = 0.4;

/** The signed-in account's photo, for the You tile; null without one, or until known. */
const useOwnPhoto = (): string | null => {
  const [photo, setPhoto] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void WaveAccount.session().then(
      (session) => {
        if (live && session.status === "signedIn") setPhoto(session.account.photoUrl);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  return photo;
};

/** How a person shows: their name (You for the owner) and photo. */
const usePersonLook = () => {
  const { strings } = useLocalisation();
  const own = useOwnPhoto();
  return (person: JamPerson): { readonly name: string; readonly photo: string | null } =>
    person.owner
      ? { name: strings.dj.you, photo: own }
      : { name: person.orbit.name, photo: person.orbit.photo };
};

/** Your selection: the people picked, in order, each removable; "Pick 2 to 6 people" under 2. */
export function JamSelectionRow({
  view,
  disabled,
  onToggle,
}: {
  view: JamView;
  disabled: boolean;
  onToggle: (id: string) => void;
}) {
  const { strings } = useLocalisation();
  const look = usePersonLook();
  return (
    <View style={{ marginHorizontal: -grid.margin }}>
      <View style={{ paddingHorizontal: grid.margin }}>
        <CatalogLine header>{strings.dj.selection(view.selection.length)}</CatalogLine>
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
        {view.selection.map((person) => {
          const { name, photo } = look(person);
          return (
            <SelectionMark
              key={person.id}
              name={name}
              picture={<AccountPhoto name={name} photoUrl={photo} size={SELECTION_MARK} />}
              disabled={disabled}
              onPress={() => onToggle(person.id)}
            />
          );
        })}
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="border-tertiary"
          style={{
            width: SELECTION_MARK,
            height: SELECTION_MARK,
            borderRadius: fullRadius(SELECTION_MARK),
            borderWidth: 1.5,
            borderStyle: "dashed",
          }}
        />
        {view.pickMore && (
          <Text variant="footnote" tone="secondary">
            {strings.dj.jamPickPeople}
          </Text>
        )}
      </ScrollView>
    </View>
  );
}

/** The grid of people, [size] a tile; the empty line when nobody but the owner shares. */
export function DjJamGrid({
  view,
  size,
  width,
  disabled,
  onToggle,
}: {
  view: JamView;
  size: number;
  width: number;
  disabled: boolean;
  onToggle: (id: string) => void;
}) {
  const { strings } = useLocalisation();
  const look = usePersonLook();
  if (view.nobody)
    return (
      <Text variant="subheadline" tone="secondary">
        {strings.dj.jamNobody}
      </Text>
    );
  return (
    <View style={{ gap: CELL * 3 }}>
      <View
        style={{ width, flexDirection: "row", flexWrap: "wrap", columnGap: CELL, rowGap: CELL * 2 }}
      >
        {view.tiles.map(({ person, selected, dimmed }) => {
          const { name, photo } = look(person);
          const off = dimmed || disabled;
          return (
            <View
              key={person.id}
              style={{ opacity: dimmed ? DIMMED : 1 }}
              pointerEvents={off ? "none" : "auto"}
            >
              <CardTile
                width={size}
                label={person.owner ? name : strings.dj.personTile(name)}
                checked={selected}
                onPress={() => onToggle(person.id)}
              >
                <DjTilePicture
                  size={size}
                  selected={selected}
                  picture={(inner) => <AccountPhoto name={name} photoUrl={photo} size={inner} />}
                />
                <View className="items-center" style={{ paddingTop: CELL }}>
                  <CardTitle centred>{name}</CardTitle>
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
