import Animated from "react-native-reanimated";
import { useListScroll } from "@/lib/useListScroll";
import { SettingsNote, SettingsSectionHeading } from "@/settings/SettingsPage";
import { currentLocalisation } from "@/localisation/localisation";
import { useLocalisation } from "@/localisation/localisation";
import { useScreenContent } from "@/lib/screenTiming";
import { ICON } from "@wave/core";
import IconFolderMinus from "@tabler/icons-react-native/IconFolderMinus";
import IconPlus from "@tabler/icons-react-native/IconPlus";
import IconMinus from "@tabler/icons-react-native/IconMinus";
import IconFolder from "@tabler/icons-react-native/IconFolder";
import { StyleSheet, View } from "react-native";
import { Text } from "@/components/Text";
import { useThemeColor } from "@/theme/useThemeColor";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useState } from "react";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { usePreviewBarRoom } from "@/chrome/previewBarRoom";
import { IconButton } from "@/components/IconButton";
import { TextButton } from "@/components/TextButton";
import { ScanProgressBanner } from "@/components/ScanProgressBanner";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useLoadedExcludedFolders, useLoadedScanRoots, useScanStatus } from "@/library/hooks";
import { promptForExcludedFolder } from "@/library/promptForExcludedFolder";
import { promptForMusicFolder } from "@/library/promptForMusicFolder";
import type { ScanRootSummary } from "@wave/client";
import { includeMusicFolder, removeMusicFolder } from "@/library/runtime";
import { confirmAction, showError } from "@/overlay/alert";
import { MotionRow, MotionRows } from "@/motion/MotionRow";
import { PageBody } from "@/motion/rowPage";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { DisclosureSection } from "@/components/DisclosureSection";
import { groupMusicFolders, type MusicFolderLabel } from "@/library/musicFolderGroups";

const failed = (title: string) => (error: unknown) => showError(title, error);

const confirmRemove = async (path: string, name: string): Promise<void> => {
  const remove = await confirmAction({
    title: currentLocalisation().strings.settings.removeFolder(name),
    message: currentLocalisation().strings.settings.itsSongsLeaveYourLibraryTheFiles,
    action: { label: currentLocalisation().strings.settings.remove, destructive: true },
  });
  if (remove)
    await removeMusicFolder(path).catch(
      failed(currentLocalisation().strings.settings.couldntRemoveTheFolder),
    );
};

type FolderRowProps = {
  label: MusicFolderLabel;
  /** A line under the location, such as the song count. */
  detail?: string;
  value: string;
  removeLabel: string;
  removable: boolean;
  onRemove: () => void;
  excluded?: boolean;
};

function FolderRow({
  label,
  detail,
  value,
  removeLabel,
  removable,
  onRemove,
  excluded = false,
}: FolderRowProps) {
  const secondary = useThemeColor("secondary");
  const Folder = excluded ? IconFolderMinus : IconFolder;
  // Name and location wrap: two folders can share a name, and only the full location tells
  // them apart. The count goes under them rather than squeezing them from the side.
  return (
    <View>
      <View
        className="flex-row items-center"
        style={{
          minHeight: grid.row,
          gap: CELL * 1.5,
          paddingVertical: CELL,
        }}
      >
        <Folder size={ICON.small.size} color={secondary} strokeWidth={ICON.small.stroke} />
        <View className="flex-1">
          <Text variant="body" weight={400}>
            {label.name}
          </Text>
          {label.location !== null && (
            <Text variant="footnote" tone="secondary">
              {label.location}
            </Text>
          )}
          {detail !== undefined && (
            <Text variant="footnote" tone="secondary" tabular>
              {detail}
            </Text>
          )}
        </View>
        <Text variant="footnote" tone="secondary" tabular>
          {value}
        </Text>
        <IconButton
          icon={excluded ? IconPlus : IconMinus}
          label={`${removeLabel} ${label.actionName}`}
          disabled={!removable}
          opensMenu
          onPress={onRemove}
        />
      </View>
      <Hairline />
    </View>
  );
}

/**
 * The folders Wave shows songs from (add one with the system picker, remove
 * one) and the folders inside them it ignores. Excluding or including a folder
 * rescans the library.
 */
export default function MusicFoldersScreen() {
  const { strings } = useLocalisation();
  const insets = useSafeAreaInsets();
  // The Look preview bar floats at the bottom: the last row scrolls clear of it.
  const previewBarRoom = usePreviewBarRoom();
  const roots = useLoadedScanRoots();
  const excluded = useLoadedExcludedFolders();
  // Both lists, or neither: a list not read yet isn't an empty one, and edits wait for both.
  const loaded = roots !== null && excluded !== null;
  useScreenContent(loaded);
  const scanning = useScanStatus() === "scanning";
  const { scrollRef } = useListScroll(0);
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={strings.settings.musicFolders} />
      <PageBody>
        <Animated.ScrollView
          ref={scrollRef}
          scrollEventThrottle={16}
          contentContainerStyle={{
            paddingHorizontal: grid.margin,
            paddingBottom: insets.bottom + 48 + previewBarRoom,
          }}
        >
          <ScanProgressBanner />
          {loaded ? (
            <FolderLists roots={roots} excluded={excluded} scanning={scanning} />
          ) : (
            // The moment it takes to read them: blank, as the Library's lists are, but heard.
            <View
              accessible
              accessibilityLabel={strings.settings.loadingMusicFolders}
              accessibilityState={{ busy: true }}
              style={{ minHeight: grid.row }}
            />
          )}
        </Animated.ScrollView>
      </PageBody>
    </View>
  );
}

function FolderLists({
  roots,
  excluded,
  scanning,
}: {
  roots: readonly ScanRootSummary[];
  excluded: readonly string[];
  scanning: boolean;
}) {
  const { strings } = useLocalisation();
  const groups = groupMusicFolders(roots, excluded, strings);
  const secondary = useThemeColor("secondary");
  // Roots and exclusions can arrive separately. Remember only explicit collapses.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (path: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  return (
    <MotionRows>
      {groups.map((group, index) => (
        <MotionRow key={group.storage} style={{ marginTop: index === 0 ? 0 : CELL * 2 }}>
          <SettingsSectionHeading>{group.storage}</SettingsSectionHeading>
          {group.roots.map((root) => {
            const label = group.labelFor(root.path);
            const summary = roots.find((candidate) => candidate.path === root.path);
            const open = !collapsed.has(root.path);
            const detail =
              [
                label.location,
                summary?.lastScannedAt == null
                  ? null
                  : strings.library.songCount(summary.trackCount ?? 0),
                open || root.exclusions.length === 0
                  ? null
                  : strings.settings.excludedFolderCount(root.exclusions.length),
              ]
                .filter((part): part is string => part !== null)
                .join(" · ") || undefined;
            const removeRoot = () => void confirmRemove(root.path, label.actionName);
            // A plain row and one that opens are two rows: the first exclusion trades them.
            return root.exclusions.length === 0 ? (
              <MotionRow key={`plain:${root.path}`}>
                <FolderRow
                  label={label}
                  detail={
                    summary?.lastScannedAt == null
                      ? undefined
                      : strings.library.songCount(summary.trackCount ?? 0)
                  }
                  value={strings.settings.included}
                  removeLabel={strings.settings.remove}
                  removable={roots.length > 1 && !scanning}
                  onRemove={removeRoot}
                />
              </MotionRow>
            ) : (
              <MotionRow key={`opens:${root.path}`}>
                <DisclosureSection
                  title={label.name}
                  leading={
                    <IconFolder
                      size={ICON.small.size}
                      color={secondary}
                      strokeWidth={ICON.small.stroke}
                    />
                  }
                  detail={detail}
                  value={strings.settings.included}
                  expanded={open}
                  onToggle={() => toggle(root.path)}
                  action={
                    <IconButton
                      icon={IconMinus}
                      label={`${strings.settings.remove} ${label.actionName}`}
                      disabled={roots.length <= 1 || scanning}
                      opensMenu
                      onPress={removeRoot}
                    />
                  }
                >
                  <View
                    className="border-separator"
                    style={{
                      marginLeft: CELL * 1.5,
                      paddingLeft: CELL * 1.5,
                      borderLeftWidth: StyleSheet.hairlineWidth,
                    }}
                  >
                    <MotionRows>
                      {root.exclusions.map((path) => (
                        <MotionRow key={path}>
                          <FolderRow
                            label={group.labelFor(path)}
                            value={strings.settings.excluded}
                            removeLabel={strings.settings.stopExcluding}
                            removable={!scanning}
                            excluded
                            onRemove={() => {
                              includeMusicFolder(path).catch(
                                failed(strings.settings.couldntIncludeTheFolder),
                              );
                            }}
                          />
                        </MotionRow>
                      ))}
                    </MotionRows>
                  </View>
                </DisclosureSection>
              </MotionRow>
            );
          })}
          {group.unassigned.map((path) => {
            return (
              <MotionRow key={path}>
                <FolderRow
                  label={group.labelFor(path)}
                  value={strings.settings.excluded}
                  excluded
                  removeLabel={strings.settings.stopExcluding}
                  removable={!scanning}
                  onRemove={() => {
                    includeMusicFolder(path).catch(
                      failed(strings.settings.couldntIncludeTheFolder),
                    );
                  }}
                />
              </MotionRow>
            );
          })}
        </MotionRow>
      ))}
      <MotionRow>
        <View
          className="flex-row flex-wrap items-center"
          style={{ columnGap: CELL * 3, minHeight: grid.row }}
        >
          <TextButton
            label={strings.settings.addFolder}
            disabled={scanning}
            onPress={() => void promptForMusicFolder()}
          />
          <TextButton
            label={strings.settings.excludeFolder}
            disabled={scanning}
            onPress={() => void promptForExcludedFolder()}
          />
        </View>
        <SettingsNote>{strings.settings.everyFolderInsideTheseIsIncludedWave}</SettingsNote>
        <SettingsNote>{strings.settings.songsInExcludedFoldersAndTheFolders}</SettingsNote>
      </MotionRow>
    </MotionRows>
  );
}
