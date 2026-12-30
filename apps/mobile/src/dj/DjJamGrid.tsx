/**
 * DJ Jam's people (docs/spec.md, DJ Jam; spec #2118): Your selection with the
 * people picked, and the grid of person tiles, each a circle with their
 * photo and name, ringed and checked when picked, dimmed once 6 are. What
 * shows and in which order is Core's (`jamView`).
 */
import { fullRadius, MOTION_MS, type JamView } from "@wave/core";
import { useEffect } from "react";
import { ScrollView, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { CardTile, CardTitle } from "@/catalog/cards/CardParts";
import { CELL, grid } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { AccountPhoto } from "@/settings/AccountPhoto";

import { DjTilePicture, SELECTION_MARK, SelectionHeading, SelectionMark } from "./DjSelection";
import { usePersonLook } from "./jamPersonLook";

/** A dimmed tile's opacity, at 6 people picked. */
const DIMMED = 0.4;

/** Your selection: the people picked, in order, each removable; "Pick 2 to 6 people" under 2. */
export function JamSelectionRow({
  view,
  disabled,
  onToggle,
  onClear,
}: {
  view: JamView;
  disabled: boolean;
  onToggle: (id: string) => void;
  onClear: () => void;
}) {
  const { strings } = useLocalisation();
  const look = usePersonLook();
  return (
    <View style={{ marginHorizontal: -grid.margin }}>
      <SelectionHeading count={view.selection.length} disabled={disabled} onClear={onClear} />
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
        {view.tiles.map(({ person, selected, dimmed }) => (
          <JamPersonTile
            key={person.id}
            person={person}
            selected={selected}
            dimmed={dimmed}
            disabled={disabled}
            size={size}
            look={look}
            onToggle={onToggle}
          />
        ))}
      </View>
      <Text variant="footnote" tone="secondary">
        {strings.dj.jamDetail}
      </Text>
    </View>
  );
}

function JamPersonTile({
  person,
  selected,
  dimmed,
  disabled,
  size,
  look,
  onToggle,
}: {
  person: JamView["tiles"][number]["person"];
  selected: boolean;
  dimmed: boolean;
  disabled: boolean;
  size: number;
  look: ReturnType<typeof usePersonLook>;
  onToggle: (id: string) => void;
}) {
  const { strings } = useLocalisation();
  const { name, photo } = look(person);
  const reduced = useReducedMotion();
  const opacity = useSharedValue(dimmed ? DIMMED : 1);
  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  useEffect(() => {
    opacity.set(
      reduced
        ? dimmed
          ? DIMMED
          : 1
        : withTiming(dimmed ? DIMMED : 1, timingConfig(motionDuration(MOTION_MS.tap))),
    );
  }, [dimmed, opacity, reduced]);
  const off = dimmed || disabled;
  return (
    <Animated.View style={style} pointerEvents={off ? "none" : "auto"}>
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
    </Animated.View>
  );
}
