import IconSearch from "@tabler/icons-react-native/IconSearch";
import IconX from "@tabler/icons-react-native/IconX";
import { View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { TextField } from "@/components/TextField";
import { textStyle } from "@/components/textVariants";
import { useLocalisation } from "@/localisation/localisation";
import { MotionSlot } from "@/motion/MotionSlot";

import { usePlaylistPickerSearch } from "./usePlaylistPickerSearch";

export { usePlaylistPickerSearch };

type Search = ReturnType<typeof usePlaylistPickerSearch>;

/** The field's text: the body role in ink. */
const FIELD = textStyle("body").className;

/** Search replaces the heading in the same line. */
export function PlaylistPickerHeading({ search }: { search: Search }) {
  const { strings } = useLocalisation();
  return (
    <View className="flex-row items-center">
      <View className="flex-1 min-w-0">
        <MotionSlot swapKey={search.searching ? "search" : "title"}>
          {search.searching ? (
            <TextField
              autoFocus
              disableFullscreenUI
              value={search.query ?? ""}
              onChangeText={search.setQuery}
              placeholder={strings.library.find.playlists}
              accessibilityLabel={strings.library.find.playlists}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              submitBehavior="submit"
              className={`flex-1 ${FIELD}`}
              style={{ padding: 0, minWidth: 0 }}
            />
          ) : (
            <CatalogLine header className="flex-1">
              {strings.playlists.addToPlaylist}
            </CatalogLine>
          )}
        </MotionSlot>
      </View>
      {(search.searching || search.overflows) && (
        <IconButton
          icon={search.searching ? IconX : IconSearch}
          label={
            search.searching
              ? search.query === ""
                ? strings.settings.close
                : strings.playbackText.clearSearch
              : strings.library.find.playlists
          }
          onPress={search.searching ? search.clear : search.open}
          tone="secondary"
          size={CELL * 6}
          style={{ marginVertical: -CELL * 2, marginRight: -CELL * 1.5 }}
        />
      )}
    </View>
  );
}
