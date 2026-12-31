import { MotionRow, MotionRows } from "@/motion/MotionRow";
import { MotionSlot } from "@/motion/MotionSlot";
import { MotionSwap } from "@/motion/MotionSwap";
import { useRowMotion } from "@/songs/useRowMotion";
import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { TextButton } from "@/components/TextButton";
import { TITLE_CONTROL_OUTDENT } from "@/components/titleMenu";
import { useLegendListRef } from "@/lib/legendListRef";
import { useListScroll } from "@/lib/useListScroll";

import { followSearchLine, listMounts, type FollowedArtist } from "@wave/core";
import { memo, type ReactElement, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { Text } from "@/components/Text";
import { UnderlinedTabs } from "@/components/UnderlinedTabs";

import { CELL, grid } from "@/catalog/grid";
import { usePreviewBarRoom } from "@/chrome/previewBarRoom";
import { heldAnimatedListScroll } from "@/motion/HeldScrollLock";
import { Hairline } from "@/catalog/Hairline";
import { SettingsSwitch } from "@/components/SettingsSwitch";
import type { ArtistRow } from "@wave/client";
import { useFollowArtistSearch, useFollowPortrait } from "@/library/followArtistSearch";
import { useFollows } from "@/library/follows";
import { openFollowedArtist } from "@/library/openFollowedArtist";
import { useRenderCost } from "@/lib/renderCost";
import { useScreenContent, useScreenSettled } from "@/lib/screenTiming";
import { useArtistPhotosEnabled } from "@/settings/artistPhotos";
import { useStagedCount } from "@/lib/stagedCount";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { showError } from "@/overlay/alert";
import { SearchField } from "@/search/SearchField";
import { FollowCountryRow } from "@/settings/FollowCountryRow";
import { ShowStatesRow } from "@/settings/ShowStatesRow";
import { FollowArtistRow } from "@/settings/FollowLevelIcons";
import { FollowSuggestions } from "@/settings/FollowSuggestions";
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
  local,
  portraits,
  settled,
}: {
  follow: FollowedArtist;
  local: ArtistRow | undefined;
  portraits: boolean;
  settled: boolean;
}) {
  const image = useFollowPortrait(follow, local, portraits, settled);
  return (
    <FollowArtistRow artist={follow} image={image} follow={follow} onOpen={openArtist(follow)} />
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
  showing,
  follows,
  enabled,
  libraryByKey,
  header,
  footer,
}: {
  list: ReturnType<typeof useLegendListRef>;
  /** What the page shows now: the rows fade in as it changes. */
  showing: string;
  follows: readonly FollowedArtist[];
  enabled: boolean;
  libraryByKey: ReadonlyMap<string, ArtistRow>;
  header: ReactElement;
  footer: ReactElement | null;
}) {
  const { height } = useWindowDimensions();
  const portraits = useArtistPhotosEnabled() && enabled;
  const settled = useScreenSettled();
  // The Look preview bar floats at the bottom: the last row scrolls clear of it.
  const previewBarRoom = usePreviewBarRoom();
  const { legendProps } = useListScroll(0);
  const { rows, wrap, slide, fades } = useRowMotion(follows, keyOf, { sort: showing });
  const renderFollow = ({ item }: { item: FollowedArtist }) =>
    wrap(
      <FollowedArtistItem
        follow={item}
        local={libraryByKey.get(item.key)}
        portraits={portraits}
        settled={settled}
      />,
      item.key,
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
      data={mounted < rows.length ? rows.slice(0, mounted) : rows}
      extraData={fades}
      keyExtractor={keyOf}
      renderItem={renderFollow}
      ListFooterComponent={footer}
      estimatedItemSize={grid.row}
      recycleItems
      itemLayoutAnimation={slide}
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
  const { results, failed, pending, libraryByKey } = useFollowArtistSearch(query, enabled);
  const searching = query.trim() !== "";
  const searchLine = followSearchLine(
    { query, pending, failed, results: results.length },
    searchStrings,
  );
  useScreenContent(true);
  const followed = searching ? new Map(follows.map((follow) => [follow.key, follow])) : null;
  const suggestions = enabled && section === "suggestions";
  const preferencesLabel = preferencesOpen ? strings.settings.close : strings.settings.preferences;
  const header = (
    <MotionRows>
      <View style={{ gap: CELL }}>
        <View>
          <MotionSlot>
            {preferencesOpen && (
              <View style={{ paddingBottom: CELL }}>
                <SettingsSwitch
                  label={strings.settings.followedArtists}
                  value={enabled}
                  onValueChange={setFollowedArtistsEnabled}
                />
                <Hairline />
                <FollowCountryRow />
                <ShowStatesRow />
              </View>
            )}
          </MotionSlot>
          <SearchField
            value={query}
            onChange={setQuery}
            placeholder={searchStrings.placeholder}
            accessibilityLabel={searchStrings.placeholder}
          />
          {searching &&
            results.map((artist) => (
              <MotionRow key={artist.key}>
                <FollowArtistRow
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
                  onOpen={openArtist(artist)}
                />
              </MotionRow>
            ))}
          {searchLine !== null && (
            <MotionRow>
              <MotionSwap swapKey={searchLine} wraps>
                <Text variant="footnote" tone="secondary" className="py-3">
                  {searchLine}
                </Text>
              </MotionSwap>
            </MotionRow>
          )}
        </View>
        {enabled && !searching && (
          <MotionRow>
            <UnderlinedTabs
              label={strings.settings.followedArtistsListHead}
              selected={section}
              onSelect={setSection}
              segments={[
                { id: "following", label: strings.settings.followedArtistsListHead },
                { id: "suggestions", label: strings.settings.followSuggestionsHead },
              ]}
            />
          </MotionRow>
        )}
        {!suggestions && !searching && follows.length === 0 && (
          <MotionRow>
            <Text variant="subheadline" tone="secondary" className="py-3">
              {strings.settings.youArentFollowingAnyArtistsYet}
            </Text>
          </MotionRow>
        )}
      </View>
    </MotionRows>
  );
  return (
    <SettingsEditorScreen
      page="followedArtists"
      actions={
        <TextButton
          label={preferencesLabel}
          accessibilityLabel={preferencesLabel}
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
        showing={searching ? "search" : section}
        enabled={enabled}
        libraryByKey={libraryByKey}
        follows={searching || suggestions ? NO_FOLLOWS : follows}
        header={header}
        footer={
          suggestions ? (
            <FollowSuggestions enabled={enabled} hidden={searching} follows={follows} />
          ) : null
        }
      />
    </SettingsEditorScreen>
  );
}
