import { copyFormat, duplicateGroupKey, formatStorageSize, type DuplicateChoice } from "@wave/core";
import IconCheck from "@tabler/icons-react-native/IconCheck";
import { useEffect, useMemo } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";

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
import { Press } from "@/motion/Press";

import { BottomAction, useListBottomRoom } from "./BottomAction";
import { SettingsEditorScreen } from "./SettingsPage";

type Group = ReturnType<typeof duplicateChoices>[number];

/**
 * A copy column keeps its choice and comparison values together; extra copies scroll sideways.
 */
const COPY_COLUMN = 176;
const LABEL_COLUMN = 80;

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
  const chosen = group !== null || shown.some((g) => view.kept.has(groupKey(g.choice)));
  const resolve = async () => {
    await resolveDuplicates(shown.map((g) => g.choice));
    if (group !== null) router.back();
  };
  return (
    <SettingsEditorScreen title={h.problems.duplicates}>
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
        {shown.map((g) => (
          <DuplicateGroupRows
            key={groupKey(g.choice)}
            group={g}
            alone={group !== null}
            resolving={resolving}
            language={language}
          />
        ))}
        <Hairline />
      </ScrollView>
      {shown.length > 0 && (
        <BottomAction>
          <TextButton
            variant="pill"
            className="items-center"
            label={chosen ? h.keepChosen : h.keepBestInAll}
            disabled={resolving}
            onPress={() => void resolve()}
          />
        </BottomAction>
      )}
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
  const copyWidth =
    copies.length <= 2
      ? Math.max(
          112,
          Math.floor((width - grid.margin * 2 - LABEL_COLUMN - CELL * 3) / copies.length),
        )
      : COPY_COLUMN;
  const head = (
    <View style={{ paddingVertical: CELL * 1.5 }}>
      <Text variant="subheadline" weight={500} numberOfLines={1}>
        {group.title}
      </Text>
      <Text variant="footnote" tone="secondary" numberOfLines={1}>
        {[group.artist, group.album].filter(Boolean).join(" · ")}
      </Text>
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
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={copies.length > 2}
        contentContainerStyle={{ minWidth: Math.max(0, width - grid.margin * 2) }}
      >
        <View
          style={{
            minWidth: LABEL_COLUMN + copyWidth * copies.length + CELL * (copies.length + 1),
          }}
        >
          <View className="flex-row" style={{ gap: CELL, paddingBottom: CELL }}>
            <View style={{ width: LABEL_COLUMN }} />
            {copies.map((copy) => {
              const stays = copy.id === group.choice.keep.id;
              return (
                <View key={copy.id} style={{ width: copyWidth }}>
                  <TextButton
                    label={h.selectCopyToKeep(group.title, copyFormat(copy))}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: stays }}
                    accessibilityHint={stays ? h.copyAlreadySelected : h.copyWillBeKept}
                    selected={stays}
                    tone={stays ? "accent" : "secondary"}
                    disabled={resolving}
                    onPress={() => {
                      if (!stays) keepCopy(key, copy.id);
                    }}
                  >
                    <View
                      className="flex-row items-center justify-center"
                      style={{ gap: CELL / 2 }}
                    >
                      {stays && <IconCheck size={16} color={accent} />}
                      <Text variant="footnote" weight={500} tone={stays ? "accent" : "secondary"}>
                        {stays ? h.stays : h.goes}
                      </Text>
                    </View>
                  </TextButton>
                </View>
              );
            })}
          </View>
          {(
            [
              [h.formatLabel, (copy: HealthCopy) => copyFormat(copy)],
              [
                h.qualityLabel,
                (copy: HealthCopy) =>
                  copy.bitrateKbps === null ? h.unknown : `${copy.bitrateKbps} kbps`,
              ],
              [h.sizeLabel, (copy: HealthCopy) => formatStorageSize(copy.sizeBytes, language)],
              [h.playsLabel, (copy: HealthCopy) => h.plays(copy.plays)],
              [h.favoriteLabel, (copy: HealthCopy) => (copy.favorite ? h.favorite : h.notFavorite)],
              [
                h.playlistsLabel,
                (copy: HealthCopy) =>
                  copy.playlistNames.length
                    ? copy.playlistNames.map((name) => h.inPlaylist(name)).join(", ")
                    : h.noPlaylists,
              ],
            ] as const
          ).map(([label, value]) => (
            <View key={label} className="flex-row" style={{ gap: CELL, paddingVertical: CELL }}>
              <View style={{ width: LABEL_COLUMN, justifyContent: "center" }}>
                <Text variant="footnote" tone="secondary">
                  {label}
                </Text>
              </View>
              {copies.map((copy) => (
                <View key={`${label}-${copy.id}`} style={{ width: copyWidth }}>
                  <Text variant="footnote" tone="secondary">
                    {value(copy)}
                  </Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}
