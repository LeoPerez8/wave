import IconCheck from "@tabler/icons-react-native/IconCheck";
import IconChevronDown from "@tabler/icons-react-native/IconChevronDown";
import { ICON } from "@wave/core";
import { useState, type ReactNode } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";

import { ArtistImage } from "@/catalog/ArtistImage";
import { CELL, grid } from "@/catalog/grid";
import { TitleHead } from "@/catalog/TitleHead";
import { CompactTitleMark } from "@/components/CompactTitle";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { useThemeColor } from "@/theme/useThemeColor";
import type { ArtistRow } from "@wave/client";

import type { ArtistAward } from "./artistAwards";

/** The artist page's tabs, in the bar's order. */
export type ArtistTab = "popular" | "discography" | "inLibrary" | "about";

/** The tab bar's height: a 48dp touch target per tab, its underline inside it. */
export const ARTIST_TAB_BAR = CELL * 6;

/** The hero photo's height as a share of the screen's width: the tabs stay on the first screen. */
const HERO_SHARE = 0.84;

/** The underline under the tab on: 3dp, the accent's only mark on the bar. */
const UNDERLINE = 3;

/**
 * The page's head photo, edge to edge under Back, with the artist's name over its foot on a
 * scrim, in the light large-title voice (DESIGN.md › The Light Title Rule). The name is the
 * compact title's mark, so it moves beside Back once the photo has scrolled away.
 */
export function ArtistHero({ artist }: { artist: ArtistRow }) {
  const { width } = useWindowDimensions();
  const scrim = useThemeColor("scrim");
  const height = Math.round(width * HERO_SHARE);
  return (
    <View style={{ marginHorizontal: -grid.margin, height, overflow: "hidden" }}>
      <View style={{ position: "absolute", top: -(width - height) / 2, left: 0 }}>
        <ArtistImage artist={artist} size={width} large square />
      </View>
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: height * 0.55,
          backgroundImage: [
            {
              type: "linear-gradient",
              direction: "to bottom",
              colorStops: [
                { color: `${scrim}00`, positions: ["0%"] },
                { color: `${scrim}B3`, positions: ["100%"] },
              ],
            },
          ],
        }}
      />
      <View
        style={{
          position: "absolute",
          left: grid.margin,
          right: grid.margin,
          bottom: CELL * 2,
        }}
      >
        <CompactTitleMark>
          <Text
            variant="index"
            weight={300}
            tone="onRecap"
            accessibilityRole="header"
            numberOfLines={2}
          >
            {artist.name}
          </Text>
        </CompactTitleMark>
      </View>
    </View>
  );
}

/**
 * The tabs under the head: text tabs, the one on in ink with the accent's underline, the others
 * in the secondary tone; a hairline closes the bar. They scroll sideways when they don't fit.
 * Drawn twice: in the page's head, and pinned under Back once the head has scrolled past.
 */
export function ArtistTabBar({
  tabs,
  current,
  onChange,
}: {
  tabs: readonly { readonly tab: ArtistTab; readonly label: string }[];
  current: ArtistTab;
  onChange: (tab: ArtistTab) => void;
}) {
  const { strings } = useLocalisation();
  return (
    <View className="border-b border-separator bg-background">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="tablist"
        accessibilityLabel={strings.library.artistTabs}
        contentContainerStyle={{ paddingHorizontal: grid.margin - CELL }}
      >
        {tabs.map(({ tab, label }) => {
          const on = tab === current;
          return (
            <Pressable
              key={tab}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected: on }}
              onPress={() => onChange(tab)}
              style={{
                height: ARTIST_TAB_BAR,
                paddingHorizontal: CELL,
                justifyContent: "center",
              }}
            >
              <Text variant="subheadline" weight={500} tone={on ? "foreground" : "secondary"}>
                {label}
              </Text>
              {on && (
                <View
                  className="bg-accent"
                  style={{
                    position: "absolute",
                    left: CELL,
                    right: CELL,
                    bottom: 0,
                    height: UNDERLINE,
                    borderTopLeftRadius: UNDERLINE,
                    borderTopRightRadius: UNDERLINE,
                  }}
                />
              )}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** Search's filter pill as a single choice: filled in the accent with a check while on. */
const PILL_HEIGHT = CELL * 4;
const SLOP = (48 - PILL_HEIGHT) / 2;

/** Discography's kinds as pills over its grid, one on at a time. */
export function ReleaseKindPills<K extends string>({
  kinds,
  current,
  onChange,
}: {
  kinds: readonly { readonly kind: K; readonly label: string }[];
  current: K;
  onChange: (kind: K) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginHorizontal: -grid.margin, flexGrow: 0 }}
      contentContainerStyle={{
        gap: CELL,
        paddingHorizontal: grid.margin,
        paddingTop: CELL * 2,
        paddingBottom: CELL * 2,
      }}
    >
      {kinds.map(({ kind, label }) => {
        const selected = kind === current;
        return (
          <TextButton
            key={kind}
            variant="pill"
            tone="primary"
            label={label}
            accessibilityLabel={label}
            selected={selected}
            onPress={() => onChange(kind)}
            hitSlop={{ top: SLOP, bottom: SLOP }}
            style={{ minHeight: PILL_HEIGHT, paddingHorizontal: CELL * 1.5 }}
          >
            {(color) => (
              <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
                {selected && (
                  <IconCheck size={ICON.small.size} color={color} strokeWidth={ICON.small.stroke} />
                )}
                <Text variant="footnote" weight={500} tone="none" style={{ color }}>
                  {label}
                </Text>
              </View>
            )}
          </TextButton>
        );
      })}
    </ScrollView>
  );
}

/** The width of a Discography cover: two to a row, a gutter between, on the page's margins. */
export const gridTile = (width: number): number =>
  Math.floor((width - grid.margin * 2 - grid.gutter) / 2);

/** One row of Discography's grid: two covers (the last row may hold one). */
export function ReleaseGridRow({ children }: { children: ReactNode }) {
  return (
    <View className="flex-row" style={{ gap: grid.gutter, paddingBottom: CELL * 3 }}>
      {children}
    </View>
  );
}

/** A tab's songs heading: "Popular · 42" on the left, the sort on the right. */
export function SongsHeadRow({ label, sort }: { label: string; sort: ReactNode }) {
  return (
    <View
      className="flex-row items-end justify-between"
      style={{ paddingTop: CELL * 3, paddingBottom: CELL * 1.5 }}
    >
      <Text variant="title3" weight={500} accessibilityRole="header" numberOfLines={1}>
        {label}
      </Text>
      {sort}
    </View>
  );
}

/** How many award groups show before Show more. */
const AWARDS_SHOWN = 4;

/**
 * About's Awards: the artist's wins, grouped by award, the groups with the most wins first.
 * Each group is a row, its name over "3 wins · 2023, 2020"; a tap opens its wins (category,
 * year, the work when there is one). Past four groups, Show more opens the rest. The source
 * closes the section.
 */
export function ArtistAwards({ awards }: { awards: readonly ArtistAward[] }) {
  const { strings } = useLocalisation();
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const secondary = useThemeColor("secondary");
  if (awards.length === 0) return null;
  const groups = [...awards].sort((a, b) => b.wins.length - a.wins.length);
  const shown = all ? groups : groups.slice(0, AWARDS_SHOWN);
  const total = groups.reduce((sum, group) => sum + group.wins.length, 0);
  return (
    <View>
      <TitleHead label={strings.library.countedHeading(strings.library.awards, total)} />
      {shown.map((group) => {
        const expanded = open === group.award;
        const years = [...new Set(group.wins.map((win) => win.year))].sort((a, b) => b - a);
        return (
          <View key={group.award}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              onPress={() => setOpen(expanded ? null : group.award)}
              className="flex-row items-center"
              style={{ minHeight: CELL * 7, gap: CELL * 2 }}
            >
              <View className="flex-1">
                <Text variant="body" weight={500} numberOfLines={1}>
                  {group.award}
                </Text>
                <Text variant="body" tone="secondary" numberOfLines={1}>
                  {`${strings.library.awardWins(group.wins.length)} · ${years.join(", ")}`}
                </Text>
              </View>
              <View style={{ transform: [{ rotate: expanded ? "180deg" : "0deg" }] }}>
                <IconChevronDown
                  size={ICON.small.size}
                  color={secondary}
                  strokeWidth={ICON.small.stroke}
                />
              </View>
            </Pressable>
            {expanded && (
              <View style={{ gap: CELL, paddingBottom: CELL * 2, paddingTop: CELL / 2 }}>
                {group.wins.map((win) => (
                  <View
                    key={`${win.category}-${win.year}`}
                    className="flex-row"
                    style={{ gap: CELL * 2 }}
                  >
                    <Text variant="subheadline" tone="secondary" style={{ width: CELL * 5 }}>
                      {String(win.year)}
                    </Text>
                    <Text variant="subheadline" className="flex-1">
                      {win.work === null ? win.category : `${win.category} · ${win.work}`}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        );
      })}
      {groups.length > AWARDS_SHOWN && (
        <TextButton
          label={all ? strings.library.showLess : strings.library.showMore}
          onPress={() => setAll((was) => !was)}
          style={{ alignSelf: "flex-start" }}
        />
      )}
      <Text variant="footnote" tone="secondary" style={{ marginTop: CELL }}>
        {strings.library.awardsSource}
      </Text>
    </View>
  );
}
