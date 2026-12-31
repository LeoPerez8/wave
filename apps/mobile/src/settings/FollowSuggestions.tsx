import { useReducedMotion } from "@/motion/motionDuration";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { rowTransition } from "@/motion/rowTransition";
import IconX from "@tabler/icons-react-native/IconX";
import {
  FOLLOW_SUGGESTIONS_PAGE,
  followSuggestions,
  type FollowedArtist,
  type FollowSuggestion,
} from "@wave/core";
import { useMemo, useState } from "react";
import { View } from "react-native";

import type { PlayedArtist } from "@wave/client/db/playedEntities";
import {
  dismissFollowSuggestion,
  undoFollowSuggestionDismissal,
  useDismissedFollowSuggestions,
} from "@/library/followSuggestionDismissals";
import { useFollowSuggestionPlayed } from "@/library/followSuggestions";
import { useFollowsRead } from "@/library/follows";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { useRenderCost } from "@/lib/renderCost";
import { showError } from "@/overlay/alert";
import { showToast } from "@/overlay/toast";
import { IconButton } from "@/components/IconButton";
import { TextButton } from "@/components/TextButton";
import { CELL } from "@/catalog/grid";
import { setArtistFollow } from "@/library/follows";
import { usePlayedArtist } from "@/stats/PlayedEntityViews";
import { Text } from "@/components/Text";

import { FollowArtistRow } from "./FollowLevelIcons";

/** Dismisses at once; the toast's Undo puts the artist back in their place. */
const dismissWithUndo = (key: string): void => {
  const { strings } = currentLocalisation();
  void dismissFollowSuggestion(key).then(
    () =>
      void showToast(strings.shows.suggestionDismissed, {
        label: strings.shows.undo,
        run: () =>
          void undoFollowSuggestionDismissal(key).catch((error) =>
            showError(strings.library.couldntRestoreSuggestion, error),
          ),
      }),
    (error) => showError(strings.library.couldntDismissSuggestion, error),
  );
};

function SuggestedArtistRow({ suggestion }: { suggestion: FollowSuggestion<PlayedArtist> }) {
  const { strings } = useLocalisation();
  const { image, open } = usePlayedArtist(suggestion.item);
  return (
    <FollowArtistRow
      artist={{ name: suggestion.name }}
      image={image}
      follow={null}
      line={suggestion.line}
      onOpen={open}
      actions={false}
      trailing={
        <View className="flex-row items-center">
          <TextButton
            label={strings.library.follow}
            accessibilityLabel={`${strings.library.follow} ${suggestion.name}`}
            onPress={() =>
              void setArtistFollow({ name: suggestion.name }, "releases").catch((error) =>
                showError(strings.library.couldntFollow, error),
              )
            }
          />
          <IconButton
            icon={IconX}
            iconSize={24}
            tone="secondary"
            label={strings.shows.dismissSuggestion(suggestion.name)}
            onPress={() => dismissWithUndo(suggestion.key)}
          />
        </View>
      }
    />
  );
}

/**
 * Settings › Followed Artists' Suggested section: the artists the owner plays
 * and doesn't follow (Core's `followSuggestions`), 5 at first and 5 more per
 * Show More. Following or dismissing (× with Undo) one takes it out and the
 * next one fills its place; dismissed artists are never suggested again.
 * [follows] are the screen's followed artists. Plays are read while [enabled];
 * nothing shows while it's false, while [hidden] (a search on the page, which
 * keeps the read and the count). An empty tab explains that there are no suggestions yet.
 */
export function FollowSuggestions({
  enabled,
  hidden,
  follows,
}: {
  enabled: boolean;
  hidden: boolean;
  follows: readonly FollowedArtist[];
}) {
  useRenderCost("FollowSuggestions");
  const { strings } = useLocalisation();
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(FOLLOW_SUGGESTIONS_PAGE);
  const played = useFollowSuggestionPlayed(enabled);
  const followsRead = useFollowsRead();
  const dismissed = useDismissedFollowSuggestions();
  // Ranked again only when what it ranks changes, not on each render of the page (#1442).
  const ranked = useMemo(
    () =>
      played === undefined || dismissed === undefined
        ? null
        : followSuggestions({
            ...played,
            excluded: follows.map((follow) => follow.key),
            dismissed,
            shown,
            strings,
          }),
    [played, follows, dismissed, shown, strings],
  );
  if (!enabled || hidden || ranked === null || !followsRead) return null;
  const { suggestions, more } = ranked;
  // The tab opens after the page, so what it shows always comes in, at once or when it's read.
  const page = reduced ? {} : { entering: enterContent, exiting: leaveContent };
  if (suggestions.length === 0)
    return (
      <Animated.View key="none" {...page}>
        <Text variant="subheadline" tone="secondary" className="py-3">
          {strings.settings.noFollowSuggestions}
        </Text>
      </Animated.View>
    );
  const motion = reduced
    ? {}
    : { entering: enterContent, exiting: leaveContent, layout: rowTransition };
  return (
    <Animated.View key="some" {...page} style={{ paddingBottom: CELL * 1.5 }}>
      <LayoutAnimationConfig skipEntering>
        {suggestions.map((suggestion) => (
          <Animated.View key={suggestion.key} {...motion}>
            <SuggestedArtistRow suggestion={suggestion} />
          </Animated.View>
        ))}
        {more && (
          <Animated.View {...motion}>
            <TextButton
              label={strings.shows.showMore}
              className="self-start py-2"
              onPress={() => setShown((count) => count + FOLLOW_SUGGESTIONS_PAGE)}
            />
          </Animated.View>
        )}
      </LayoutAnimationConfig>
    </Animated.View>
  );
}
