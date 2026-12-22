import { copyFormat, duplicateGroupKey, formatStorageSize, type DuplicateChoice } from "@wave/core";
import { useEffect, useMemo } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { usePreviewBarRoom } from "@/chrome/previewBarRoom";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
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

import { SECTION_GAP, SettingsEditorScreen } from "./SettingsPage";

type Group = ReturnType<typeof duplicateChoices>[number];

/**
 * The Stays / Goes column: wide enough for either word. It grows with the font scale, so the
 * copies' lines stay aligned at large text, and past it with a longer word, never clipping.
 */
const MARK_WIDTH = CELL * 8;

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
  const insets = useSafeAreaInsets();
  // The Look preview bar floats at the bottom: the button and the last row stay clear of it.
  const previewBarRoom = usePreviewBarRoom();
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
          paddingBottom: SECTION_GAP + previewBarRoom,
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
        <View
          className="bg-background"
          style={{
            paddingHorizontal: grid.margin,
            paddingTop: CELL,
            paddingBottom: insets.bottom + previewBarRoom + CELL * 2,
          }}
        >
          <TextButton
            variant="pill"
            className="items-center"
            label={chosen ? h.keepChosen : h.keepBestInAll}
            disabled={resolving}
            onPress={() => void resolve()}
          />
        </View>
      )}
    </SettingsEditorScreen>
  );
}

/** A group's key (Core's `duplicateGroupKey`), which the choice of who stays is kept under. */
const groupKey = (choice: DuplicateChoice<HealthCopy>): number =>
  duplicateGroupKey([choice.keep.id, ...choice.drop.map((d) => d.copy.id)]);

/**
 * A group: its title and credit (opening it alone), then each copy in a fixed order, so a tap
 * on Goes moves the mark, not the rows.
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
  const { fontScale } = useWindowDimensions();
  const h = strings.libraryHealth;
  const key = groupKey(group.choice);
  const copies = [group.choice.keep, ...group.choice.drop.map((d) => d.copy)].sort(
    (a, b) => a.id - b.id,
  );
  const head = (
    <View style={{ paddingVertical: CELL * 1.5 }}>
      <Text variant="body" weight={500} numberOfLines={1}>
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
      {copies.map((copy) => {
        const stays = copy.id === group.choice.keep.id;
        const facts = [
          h.plays(copy.plays),
          copy.favorite ? h.favorite : null,
          ...copy.playlistNames.map((name) => h.inPlaylist(name)),
        ].filter(Boolean);
        return (
          <Press
            key={copy.id}
            accessibilityRole="button"
            accessibilityState={{ selected: stays, disabled: stays || resolving }}
            accessibilityHint={stays ? undefined : h.keepThisInstead}
            disabled={stays || resolving}
            haptic="selection"
            onPress={() => keepCopy(key, copy.id)}
          >
            <View className="flex-row" style={{ gap: CELL * 2, paddingVertical: CELL }}>
              <Text
                variant="body"
                weight={500}
                tone={stays ? "accent" : "secondary"}
                style={{ minWidth: MARK_WIDTH * Math.max(1, fontScale) }}
              >
                {stays ? h.stays : h.goes}
              </Text>
              <View className="flex-1">
                <Text variant="body" tabular>
                  {h.copyLine(
                    copyFormat(copy),
                    copy.bitrateKbps,
                    formatStorageSize(copy.sizeBytes, language),
                  )}
                </Text>
                <Text variant="footnote" tone="secondary">
                  {facts.join(" · ")}
                </Text>
              </View>
            </View>
          </Press>
        );
      })}
    </View>
  );
}
