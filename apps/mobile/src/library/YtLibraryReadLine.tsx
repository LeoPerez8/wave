import { Crossfade } from "@/motion/Crossfade";
import { ytLibraryReadView } from "@wave/core";
import { View } from "react-native";

import { Text } from "@/components/Text";

import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { useYtMusicEnabled } from "@/settings/ytMusic";

import { readYtLibraryPlaylistAgain, useReadingAgain, useYtLibraryBatch } from "./ytLibraryImport";

/**
 * The playlist page's line for a playlist From YT Music couldn't read (Core's
 * `ytLibraryReadView`): "Couldn't read it online", with Try
 * Again while YT Music is on, which reads "Reading…", not tappable, until
 * the read ends.
 */
export function YtLibraryReadLine({ playlistId }: { playlistId: number }) {
  const { language, strings } = useLocalisation();
  const view = ytLibraryReadView(useYtLibraryBatch(), playlistId, language);
  const ytMusic = useYtMusicEnabled();
  const trying = useReadingAgain(playlistId);
  if (view === null) return null;
  const label = trying ? strings.imports.reading : strings.imports.tryAgain;
  return (
    <View>
      <Text variant="footnote" tone="accent" accessibilityLiveRegion="polite">
        {view.line}
      </Text>
      {ytMusic && (
        <View className="flex-row items-center">
          <TextButton
            label={label}
            accessibilityLabel={label}
            disabled={trying}
            onPress={() => void readYtLibraryPlaylistAgain(playlistId)}
          >
            {(color) => (
              <Crossfade swapKey={label}>
                <Text variant="body" weight={500} tone="none" style={{ color }}>
                  {label}
                </Text>
              </Crossfade>
            )}
          </TextButton>
        </View>
      )}
    </View>
  );
}
