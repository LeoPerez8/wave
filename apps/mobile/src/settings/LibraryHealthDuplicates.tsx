import {
  ICON,
  RADIUS,
  formatNumber,
  copyFormat,
  duplicateGroupKey,
  formatStorageSize,
  type DuplicateChoice,
} from "@wave/core";
import IconCheck from "@tabler/icons-react-native/IconCheck";
import { Fragment, useEffect, useMemo } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";

import { Artwork } from "@/catalog/Artwork";
import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useThemeColor } from "@/theme/useThemeColor";
import { router } from "@/lib/timingRouter";
import { useScreenContent } from "@/lib/screenTiming";
import {
  duplicateChoices,
  ensureLibraryHealth,
  keepCopy,
  resolveDuplicates,
  useHealthCount,
  useHealthView,
  type HealthCopy,
} from "@/library/libraryHealth";
import { useLocalisation } from "@/localisation/localisation";
import { MotionPresence } from "@/motion/MotionPresence";
import { MotionRow, MotionRows } from "@/motion/MotionRows";
import { MotionSwap } from "@/motion/MotionSwap";
import { Press } from "@/motion/Press";

import { BottomAction, useListBottomRoom } from "./BottomAction";
import { HealthListBody } from "./HealthListBody";
import { SettingsEditorScreen } from "./SettingsPage";

type Group = ReturnType<typeof duplicateChoices>[number];

/**
 * A copy column keeps its choice and comparison values together; extra copies scroll sideways.
 */
const LABEL_COLUMN = CELL * 12;
const COLUMN_GAP = CELL / 2;

/**
 * Duplicates: each recording the Library holds twice, its copies with format, quality, size,
 * plays, star and playlists. Wave marks the one that Stays; tapping one that Goes keeps it
 * instead. Keep the Best in All resolves every group; a group opens alone from its title.
 */
export function LibraryHealthDuplicates({ group }: { group: number | null }) {
  const { strings, language } = useLocalisation();
  const h = strings.libraryHealth;
  const count = useHealthCount();
  const view = useHealthView();
  const resolving = view.resolvingDuplicates;
  const bottomRoom = useListBottomRoom();
  useEffect(() => ensureLibraryHealth(), []);
  // The copies' plays, stars and playlists were read with the count: nothing is read here.
  const groups = useMemo(
    (): readonly Group[] | null =>
      count.status === "ready" ? duplicateChoices(count, view.kept) : null,
    [count, view.kept],
  );
  useScreenContent(groups !== null);
  const shown =
    groups?.filter(
      (g) =>
        group === null ||
        g.choice.keep.id === group ||
        g.choice.drop.some((d) => d.copy.id === group),
    ) ?? [];
  const chosen = shown.some((g) => view.kept.has(groupKey(g.choice)));
  const resolve = async () => {
    await resolveDuplicates(shown.map((g) => g.choice));
    if (group !== null) router.back();
  };
  return (
    <SettingsEditorScreen title={h.problems.duplicates}>
      <HealthListBody read={groups !== null}>
        <ScrollView
          className="flex-1"
          contentContainerStyle={{
            paddingHorizontal: grid.margin,
            paddingBottom: bottomRoom,
          }}
        >
          <Text variant="body" tone="secondary">
            {h.listLine.duplicates(shown.length)}
          </Text>
          <Text
            variant="footnote"
            tone="secondary"
            style={{ paddingTop: CELL, paddingBottom: CELL * 2 }}
          >
            {h.mergeNote}
          </Text>
          <MotionRows>
            {shown.map((g) => (
              <MotionRow key={groupKey(g.choice)}>
                <DuplicateGroupRows
                  group={g}
                  alone={group !== null}
                  resolving={resolving}
                  language={language}
                />
              </MotionRow>
            ))}
            <MotionRow>
              <Hairline />
            </MotionRow>
          </MotionRows>
        </ScrollView>
      </HealthListBody>
      <BottomAction>
        {shown.length > 0 && (
          <TextButton
            variant="primary"
            className="items-center"
            label={h.keepCopies(shown.length, chosen)}
            disabled={resolving}
            onPress={() => void resolve()}
          />
        )}
      </BottomAction>
    </SettingsEditorScreen>
  );
}

/** A group's key (Core's `duplicateGroupKey`), which the choice of who stays is kept under. */
const groupKey = (choice: DuplicateChoice<HealthCopy>): number =>
  duplicateGroupKey([choice.keep.id, ...choice.drop.map((d) => d.copy.id)]);

/**
 * A group: its title and credit (opening it alone), then one fixed column per copy.
 */
function DuplicateGroupRows({
  group,
  alone,
  resolving,
  language,
}: {
  group: Group;
  alone: boolean;
  /** A Keep the Best under way: who stays can't change meanwhile. */
  resolving: boolean;
  language: ReturnType<typeof useLocalisation>["language"];
}) {
  const { strings } = useLocalisation();
  const { width } = useWindowDimensions();
  const h = strings.libraryHealth;
  const accent = useThemeColor("accent");
  const key = groupKey(group.choice);
  const copies = [group.choice.keep, ...group.choice.drop.map((d) => d.copy)].sort(
    (a, b) => a.id - b.id,
  );
  // Fit a pair on compact phones and leave room to hint at the next column.
  const extra = copies.length > 2;
  const available = width - grid.margin * 2;
  const copyWidth = (available - LABEL_COLUMN - COLUMN_GAP * 2 - (extra ? CELL * 2 : 0)) / 2;
  const tableWidth = LABEL_COLUMN + copies.length * (copyWidth + COLUMN_GAP);
  const quality = (copy: HealthCopy) =>
    copy.bitrateKbps === null ? h.unknown : `${copy.bitrateKbps} kbps`;
  const size = (copy: HealthCopy) => formatStorageSize(copy.sizeBytes, language);
  const facts: readonly [string, (copy: HealthCopy) => string][] = [
    [h.formatLabel, copyFormat],
    [h.qualityLabel, quality],
    [h.sizeLabel, size],
    [h.playsLabel, (copy) => formatNumber(language, copy.plays)],
    [h.favoriteLabel, (copy) => (copy.favorite ? h.favorite : h.notFavorite)],
    [h.playlistsLabel, (copy) => copy.playlistNames.join(", ") || h.noPlaylists],
  ];
  const head = (
    <View
      className="flex-row items-center"
      style={{ paddingVertical: CELL * 1.5, gap: CELL * 1.5 }}
    >
      <Artwork uri={group.thumbPath ?? undefined} size={grid.rowCover} radius={RADIUS.row} />
      <View className="flex-1">
        <Text variant="subheadline" weight={500} numberOfLines={1}>
          {group.title}
        </Text>
        <Text variant="footnote" tone="secondary" numberOfLines={1}>
          {[group.artist, group.album].filter(Boolean).join(" · ")}
        </Text>
      </View>
    </View>
  );
  return (
    <View style={{ paddingBottom: CELL }}>
      <Hairline />
      {alone ? (
        head
      ) : (
        <Press
          accessibilityRole="button"
          accessibilityLabel={`${group.title}, ${group.artist}`}
          haptic="selection"
          onPress={() => router.push(`/settings/library-health/duplicates?group=${key}`)}
        >
          {head}
        </Press>
      )}
      {extra && (
        <Text variant="footnote" tone="secondary">
          {h.compareCopies}
        </Text>
      )}
      <ScrollView
        horizontal
        scrollEnabled={extra}
        showsHorizontalScrollIndicator={extra}
        contentContainerStyle={{ width: tableWidth }}
      >
        <View style={{ width: tableWidth }}>
          <View className="flex-row items-center" style={{ gap: COLUMN_GAP }}>
            <Text variant="footnote" tone="secondary" style={{ width: LABEL_COLUMN }}>
              {h.copyLabel}
            </Text>
            {copies.map((copy, index) => {
              const stays = copy.id === group.choice.keep.id;
              const label = [
                h.selectCopyToKeep(group.title, copyFormat(copy)),
                `${h.copyLabel} ${index + 1}`,
                quality(copy),
                size(copy),
                h.plays(copy.plays),
                `${h.favoriteLabel}: ${copy.favorite ? h.favorite : h.notFavorite}`,
                ...copy.playlistNames.map((name) => h.inPlaylist(name)),
              ].join(", ");
              return (
                <TextButton
                  key={copy.id}
                  style={{ width: copyWidth }}
                  label={label}
                  accessibilityLabel={label}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: stays }}
                  accessibilityHint={stays ? h.copyAlreadySelected : h.copyWillBeKept}
                  disabled={resolving}
                  onPress={() => {
                    if (!stays) keepCopy(key, copy.id);
                  }}
                >
                  <View className="flex-row items-center justify-center" style={{ gap: CELL / 2 }}>
                    <MotionPresence shown={stays} space={ICON.small.size} gap={CELL / 2}>
                      <IconCheck
                        size={ICON.small.size}
                        strokeWidth={ICON.small.stroke}
                        color={accent}
                      />
                    </MotionPresence>
                    <MotionSwap
                      swapKey={stays ? "stays" : "goes"}
                      align="center"
                      style={{ flexShrink: 1 }}
                    >
                      <Text
                        variant="footnote"
                        className="shrink text-center"
                        weight={500}
                        tone={stays ? "accent" : "secondary"}
                      >
                        {stays ? h.stays : h.goes}
                      </Text>
                    </MotionSwap>
                  </View>
                </TextButton>
              );
            })}
          </View>
          {facts.map(([label, value]) => (
            <Fragment key={label}>
              <Hairline />
              <View
                className="flex-row items-center"
                style={{ gap: COLUMN_GAP, paddingVertical: CELL }}
              >
                <Text variant="footnote" tone="secondary" style={{ width: LABEL_COLUMN }}>
                  {label}
                </Text>
                {copies.map((copy) => (
                  <Text
                    key={copy.id}
                    variant="footnote"
                    className="text-center"
                    style={{ width: copyWidth }}
                  >
                    {value(copy)}
                  </Text>
                ))}
              </View>
            </Fragment>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}
