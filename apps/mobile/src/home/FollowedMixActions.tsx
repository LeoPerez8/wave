import {
  FOLLOWED_MIX_ID,
  playlistMosaic,
  type FollowRelease,
  type PlayAction,
  type QueueContext,
} from "@wave/core";

import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { pressedRect } from "@/motion/pressedRect";
import { showMessage } from "@/overlay/alert";
import { CardHeading, CardHeadingLines } from "@/overlay/CardHeading";
import { MenuChoices, type MenuChoice } from "@/overlay/MenuChoices";
import { MenuMosaic } from "@/overlay/MenuMosaic";
import { menuSheet } from "@/overlay/menuSheet";
import { openOverlay } from "@/overlay/overlay";
import { playDiscoverSongs, queueDiscoverSongs } from "@/playback/actions";
import { followedMixReads, readFollowedMix } from "./followedMix";
import { playInTurn } from "./playNewReleases";

const mixContext = (): QueueContext => ({ kind: "discoverMix", id: FOLLOWED_MIX_ID });

const run = async (action: PlayAction | "playNext" | "addToQueue", cards: Cards) => {
  const { home, newReleases } = currentLocalisation().strings;
  const failed = () => showMessage(home.followedArtistsMix, newReleases.noAnswer);
  // Play starts with the first release; a shuffle needs them all.
  if (action === "play") {
    const played = await followedMixReads(cards)
      .then((reads) => playInTurn(reads, mixContext()))
      .catch(() => false);
    if (!played) await failed();
    return;
  }
  const songs = await readFollowedMix(cards).catch(() => []);
  if (songs.length === 0) await failed();
  else if (action === "playNext" || action === "addToQueue")
    await queueDiscoverSongs(songs, action);
  else await playDiscoverSongs(songs, undefined, mixContext(), { shuffle: action === "shuffle" });
};

type Cards = readonly FollowRelease[];

/** Followed artists mix's menu: a long press on its Home card. */
export const openFollowedMixActions = (cards: Cards): void =>
  void openOverlay({
    label: currentLocalisation().strings.home.followedArtistsMix,
    anchor: pressedRect(),
    sheet: true,
    render: (close) => <FollowedMixMenu cards={cards} close={close} />,
  });

function FollowedMixMenu({ cards, close }: { cards: Cards; close: () => void }) {
  const { strings } = useLocalisation();
  const title = strings.home.followedArtistsMix;
  const then = (action: Parameters<typeof run>[0]) => () => {
    close();
    void run(action, cards);
  };
  const entries = (["playNext", "addToQueue"] as const).map((action): MenuChoice => ({
    action,
    label: strings.discover.actions[action],
    onPress: then(action),
  }));
  const sheet = menuSheet("discoverMix", entries, {
    play: {
      run: (shuffle) => then(shuffle ? "shuffle" : "play")(),
      shuffleLabel: strings.itemActions.playLabels.shuffle,
    },
  });
  return (
    <>
      <CardHeading>
        <MenuMosaic title={title} paths={playlistMosaic(cards.map((card) => card.artworkUrl))} />
        <CardHeadingLines title={title} subtitle={strings.madeForYou.kind} />
      </CardHeading>
      <MenuChoices {...sheet} />
    </>
  );
}
