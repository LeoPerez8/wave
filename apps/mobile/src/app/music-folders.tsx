import Animated from "react-native-reanimated";
import { useListScroll } from "@/lib/useListScroll";
import { SettingsActionRow, SettingsSectionHeading } from "@/settings/SettingsPage";
import { currentLocalisation } from "@/localisation/localisation";
import { useLocalisation } from "@/localisation/localisation";
import { useScreenContent } from "@/lib/screenTiming";
import { describeFolder } from "@wave/core";
import IconMinus from "@tabler/icons-react-native/IconMinus";
import { View } from "react-native";
import { Text } from "@/components/Text";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { usePreviewBarRoom } from "@/chrome/previewBarRoom";
import { IconButton } from "@/components/IconButton";
import { ScanProgressBanner } from "@/components/ScanProgressBanner";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useLoadedExcludedFolders, useLoadedScanRoots, useScanStatus } from "@/library/hooks";
import { promptForExcludedFolder } from "@/library/promptForExcludedFolder";
import { promptForMusicFolder } from "@/library/promptForMusicFolder";
import type { ScanRootSummary } from "@wave/client";
import { includeMusicFolder, removeMusicFolder } from "@/library/runtime";
import { confirmAction, showError } from "@/overlay/alert";
import { PageTopGradient } from "@/pageGradient/PageGradient";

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
  path: string;
  /** A line under the location, such as the song count. */
  detail?: string;
  removeLabel: string;
  removable: boolean;
  onRemove: () => void;
};

function FolderRow({ path, detail, removeLabel, removable, onRemove }: FolderRowProps) {
  const { strings } = useLocalisation();
  const label = describeFolder(path, strings);
  const parent = label.relativePath.includes("/")
    ? label.relativePath.slice(0, label.relativePath.lastIndexOf("/"))
    : null;
  const where = [label.storage, parent].filter((part) => part !== null).join(" · ");
  // Name and location wrap: two folders can share a name, and only the full location tells
  // them apart. The count goes under them rather than squeezing them from the side.
  return (
    <View>
      <View
        className="flex-row items-center"
        style={{ minHeight: grid.row, gap: CELL * 1.5, paddingVertical: CELL }}
      >
        <View className="flex-1">
          <Text variant="body" weight={400}>
            {label.name}
          </Text>
          <Text variant="footnote" tone="secondary">
            {where || path}
          </Text>
          {detail !== undefined && (
            <Text variant="footnote" tone="secondary" tabular>
              {detail}
            </Text>
          )}
        </View>
        <IconButton
          icon={IconMinus}
          label={`${removeLabel} ${label.name}`}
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
  return (
    <>
      <SettingsSectionHeading>{strings.settings.waveShowsSongsFrom}</SettingsSectionHeading>
      {roots.map((root) => (
        <FolderRow
          key={root.path}
          path={root.path}
          detail={
            root.lastScannedAt === null ? undefined : strings.library.songCount(root.trackCount)
          }
          removeLabel={strings.settings.remove}
          removable={roots.length > 1 && !scanning}
          onRemove={() => void confirmRemove(root.path, describeFolder(root.path, strings).name)}
        />
      ))}
      <SettingsActionRow
        label={strings.settings.addFolder}
        disabled={scanning}
        leadingHairline={false}
        onPress={() => void promptForMusicFolder()}
        note={strings.settings.everyFolderInsideTheseIsIncludedWave}
      />

      <SettingsSectionHeading className="mt-10">
        {strings.settings.waveIgnores}
      </SettingsSectionHeading>
      {excluded.map((path) => (
        <FolderRow
          key={path}
          path={path}
          removeLabel={strings.settings.stopExcluding}
          removable={!scanning}
          onRemove={() => {
            includeMusicFolder(path).catch(failed(strings.settings.couldntIncludeTheFolder));
          }}
        />
      ))}
      <SettingsActionRow
        label={strings.settings.excludeFolder}
        disabled={scanning}
        leadingHairline={false}
        onPress={() => void promptForExcludedFolder()}
        note={strings.settings.songsInExcludedFoldersAndTheFolders}
      />
    </>
  );
}
