import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { TextButton } from "@/components/TextButton";
import { TITLE_CONTROL_OUTDENT } from "@/components/titleMenu";
import { useLegendListRef } from "@/lib/legendListRef";
import { useListScroll } from "@/lib/useListScroll";

import { followSearchLine, listMounts, type FollowedArtist } from "@wave/core";
import { memo, type ReactElement, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { Text } from "@/components/Text";
import { SegmentedControl } from "@/components/SegmentedControl";

import { CELL, grid } from "@/catalog/grid";
import { usePreviewBarRoom } from "@/chrome/previewBarRoom";
import { heldAnimatedListScroll } from "@/motion/HeldScrollLock";
import { Hairline } from "@/catalog/Hairline";
import { SettingsSwitch } from "@/components/SettingsSwitch";
import { useFollowArtistSearch } from "@/library/followArtistSearch";
import { useFollows } from "@/library/follows";
import { openFollowedArtist } from "@/library/openFollowedArtist";
import { useRenderCost } from "@/lib/renderCost";
import { useScreenContent } from "@/lib/screenTiming";
import { useStagedCount } from "@/lib/stagedCount";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { showError } from "@/overlay/alert";
import { SearchField } from "@/search/SearchField";
import { FollowCountryRow } from "@/settings/FollowCountryRow";
import { FollowArtistRow } from "@/settings/FollowLevelIcons";
import { FollowSuggestions } from "@/settings/FollowSuggestions";
import { useFollowCountryName } from "@/settings/followCountry";
import { setFollowedArtistsEnabled, useFollowedArtistsEnabled } from "@/settings/followedArtists";
import { SECTION_GAP, SettingsEditorScreen } from "@/settings/SettingsPage";

const NO_FOLLOWS: readonly FollowedArtist[] = [];

/** Follow rows one frame mounts within its budget (about 6 ms each on the emulator). */
const ROWS_PER_FRAME = 3;

const openArtist = (artist: Parameters<typeof openFollowedArtist>[0]) => () =>
  void openFollowedArtist(artist).catch((error) =>
    showError(currentLocalisation().strings.library.couldntOpenArtist, error),
  );

/** A followed artist's row; it draws again only when its own follow changes. */
const FollowedArtistItem = memo(function FollowedArtistItem({
  follow,
  country,
}: {
  follow: FollowedArtist;
  country: string;
}) {
  const { strings } = useLocalisation();
  return (
    <FollowArtistRow
      artist={follow}
      image={{ name: follow.name, thumbPath: null, artworkPath: null }}
      follow={follow}
      onOpen={openArtist(follow)}
      line={
        follow.level === "shows"
          ? strings.shows.newReleasesAndShowsIn(country || strings.shows.phoneRegion)
          : strings.shows.newReleases
      }
    />
  );
});

const keyOf = (follow: FollowedArtist): string => follow.key;
/**
 * The follows under [header], given to the list a few rows a frame until the
 * screen is filled. Only this list renders again on those frames, and the
 * header element it passes on stays the same, so the header doesn't.
 */
function FollowList({
  list,
  follows,
  header,
  footer,
  country,
}: {
  list: ReturnType<typeof useLegendListRef>;
  follows: readonly FollowedArtist[];
  header: ReactElement;
  footer: ReactElement | null;
  country: string;
}) {
  const { height } = useWindowDimensions();
  // The Look preview bar floats at the bottom: the last row scrolls clear of it.
  const previewBarRoom = usePreviewBarRoom();
  const { legendProps } = useListScroll(0);
  const renderFollow = ({ item }: { item: FollowedArtist }) => (
    <FollowedArtistItem follow={item} country={country} />
  );
  const mounted = useStagedCount(
    listMounts({
      count: follows.length,
      perFrame: ROWS_PER_FRAME,
      screen: Math.ceil(height / grid.row),
    }),
  );
  return (
    <AnimatedLegendList
      ref={list}
      {...legendProps}
      className="flex-1"
      data={mounted < follows.length ? follows.slice(0, mounted) : follows}
      keyExtractor={keyOf}
      renderItem={renderFollow}
      ListFooterComponent={footer}
      estimatedItemSize={grid.row}
      recycleItems
      renderScrollComponent={heldAnimatedListScroll}
      contentContainerStyle={{
        paddingHorizontal: grid.margin,
        paddingBottom: SECTION_GAP + previewBarRoom,
      }}
      ListHeaderComponent={header}
    />
  );
}

/**
 * Settings › Followed artists: preferences in the header and artist search above
 * the Following and Suggestions tabs.
 * The follows are a virtualized list (#1442): a page holding hundreds of them
 * mounts only the rows on screen, a few a frame until the screen is filled.
 */
export default function FollowedArtistsSettingsScreen() {
  useRenderCost("FollowedArtistsScreen");
  const { strings } = useLocalisation();
  const searchStrings = strings.followArtistSearch;
  const { width, fontScale } = useWindowDimensions();
  const enabled = useFollowedArtistsEnabled();
  const list = useLegendListRef();
  const follows = useFollows();
  const [query, setQuery] = useState("");
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [section, setSection] = useState<"following" | "suggestions">("following");
  const country = useFollowCountryName();
  const { results, failed, pending } = useFollowArtistSearch(query, enabled);
  const searching = query.trim() !== "";
  const searchLine = followSearchLine(
    { query, pending, failed, results: results.length },
    searchStrings,
  );
  useScreenContent(true);
  const followed = searching ? new Map(follows.map((follow) => [follow.key, follow])) : null;
  const suggestions = enabled && section === "suggestions";
  const header = (
    <View style={{ gap: CELL }}>
      {preferencesOpen && (
        <View>
          <SettingsSwitch
            label={strings.settings.followedArtists}
            value={enabled}
            onValueChange={setFollowedArtistsEnabled}
          />
          <Hairline />
          <FollowCountryRow />
        </View>
      )}
      <View>
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder={searchStrings.placeholder}
          accessibilityLabel={searchStrings.placeholder}
        />
        {searching &&
          results.map((artist) => (
            <FollowArtistRow
              key={artist.key}
              artist={{ name: artist.name, deezerId: artist.deezerId }}
              image={
                artist.library ?? {
                  name: artist.name,
                  thumbPath: null,
                  artworkPath: null,
                  imageUrl: artist.imageUrl,
                }
              }
              follow={followed?.get(artist.key) ?? null}
              line={
                followed?.get(artist.key)?.level === "shows"
                  ? strings.shows.newReleasesAndShowsIn(country || strings.shows.phoneRegion)
                  : followed?.has(artist.key)
                    ? strings.shows.newReleases
                    : undefined
              }
              onOpen={openArtist(artist)}
            />
          ))}
        {searchLine !== null && (
          <Text variant="footnote" tone="secondary" className="py-3">
            {searchLine}
          </Text>
        )}
      </View>
      {enabled && !searching && (
        <SegmentedControl
          label={strings.settings.followedArtistsListHead}
          role="tab"
          underline
          fill
          selected={section}
          onSelect={setSection}
          segments={[
            { id: "following", label: strings.settings.followedArtistsListHead },
            { id: "suggestions", label: strings.settings.followSuggestionsHead },
          ]}
        />
      )}
      {!suggestions && !searching && follows.length === 0 && (
        <Text variant="subheadline" tone="secondary" className="py-3">
          {strings.settings.youArentFollowingAnyArtistsYet}
        </Text>
      )}
    </View>
  );
  return (
    <SettingsEditorScreen
      page="followedArtists"
      actions={
        <TextButton
          label={preferencesOpen ? strings.settings.close : strings.settings.preferences}
          accessibilityState={{ expanded: preferencesOpen }}
          style={{ marginLeft: CELL, marginRight: TITLE_CONTROL_OUTDENT }}
          labelVariant={{
            variant: width <= 360 * fontScale ? "footnote" : "subheadline",
            weight: 500,
          }}
          onPress={() => {
            if (!preferencesOpen) void list.current?.scrollToOffset({ offset: 0, animated: false });
            setPreferencesOpen((open) => !open);
          }}
        />
      }
    >
      <FollowList
        list={list}
        follows={searching || suggestions ? NO_FOLLOWS : follows}
        header={header}
        footer={
          suggestions ? (
            <FollowSuggestions enabled={enabled} hidden={searching} follows={follows} />
          ) : null
        }
        country={country}
      />
    </SettingsEditorScreen>
  );
}
