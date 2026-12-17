import IconPlaylist from "@tabler/icons-react-native/IconPlaylist";
import {
  RADIUS,
  entryDivider,
  madeForYouName,
  switchSmartPlaylist,
  type OverlayRect,
} from "@wave/core";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Mosaic } from "@/catalog/Mosaic";
import { Text } from "@/components/Text";
import { songCount } from "@/library/TrackList";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { pressedRect } from "@/motion/pressedRect";
import { CardEntries } from "@/overlay/CardEntries";
import { CardHeading, CardHeadingLines } from "@/overlay/CardHeading";
import { useOverlayFlow } from "@/overlay/flow";
import { MenuChoices } from "@/overlay/MenuChoices";
import { openOverlay } from "@/overlay/overlay";
import { queueDiscoverSongs } from "@/playback/actions";
import { useYtMusicEnabled } from "@/settings/ytMusic";

import { CardSwitchRow } from "./CardSwitchRow";
import { smartMosaic, smartPlaylistsShown, useMadeForYou, type SmartPlaylist } from "./madeForYou";

const setShown = (id: string, on: boolean): void =>
  smartPlaylistsShown.set(switchSmartPlaylist(smartPlaylistsShown.get(), id, on));

/**
 * A smart playlist's menu (its ⋯ and a long press on its card): Play Next, Add to Queue and Show
 * in Playlists, a switch. Nothing renames, deletes or shares one in phase 1.
 */
function SmartPlaylistMenu({ playlist, close }: { playlist: SmartPlaylist; close: () => void }) {
  const { strings } = useLocalisation();
  const shown = smartPlaylistsShown.useValue().includes(playlist.id);
  const queue = (where: "playNext" | "addToQueue") => () => {
    close();
    void queueDiscoverSongs(playlist.songs, where);
  };
  return (
    <>
      <CardHeading>
        <Mosaic paths={smartMosaic(playlist.songs)} size={CELL * 5} radius={RADIUS.badge} />
        <CardHeadingLines
          title={madeForYouName(playlist.id, strings)}
          subtitle={`${strings.madeForYou.kind} · ${songCount(playlist.songs.length, strings)}`}
        />
      </CardHeading>
      <MenuChoices
        cards={[]}
        entries={[
          {
            action: "playNext",
            label: strings.itemActions.labels.playNext,
            onPress: queue("playNext"),
          },
          {
            action: "addToQueue",
            label: strings.itemActions.labels.addToQueue,
            onPress: queue("addToQueue"),
          },
        ]}
      />
      <CardSwitchRow
        icon={IconPlaylist}
        label={strings.madeForYou.showInPlaylists}
        value={shown}
        onValueChange={(on) => setShown(playlist.id, on)}
        divider={false}
      />
    </>
  );
}

/** Opens [playlist]'s menu as a sheet, what was pressed staying highlighted. */
export const openSmartPlaylistActions = (playlist: SmartPlaylist): void => {
  openOverlay({
    label: madeForYouName(playlist.id, currentLocalisation().strings),
    anchor: pressedRect(),
    sheet: true,
    render: (close) => <SmartPlaylistMenu playlist={playlist} close={close} />,
  });
};

/**
 * Playlists' card of smart playlists (Playlists › ⋯ › Smart playlists): a line on what it does,
 * then a switch per playlist that exists now, in Home's order. Global top with YT Music off stays
 * listed, faded, saying it needs YouTube Music.
 */
function SmartPlaylistsCard() {
  const { strings } = useLocalisation();
  const flow = useOverlayFlow();
  const ytMusic = useYtMusicEnabled();
  const shown = smartPlaylistsShown.useValue();
  const playlists = useMadeForYou() ?? [];
  const ids = playlists.map((playlist) => playlist.id as string);
  // Off with YT Music, Global top isn't among them: its row stays, after New releases for you.
  if (!ytMusic) ids.splice(ids.indexOf("releases-for-you") + 1, 0, "global-top");
  return (
    <CardEntries>
      <View style={{ paddingBottom: CELL }}>
        <Text variant="footnote" tone="secondary">
          {strings.madeForYou.card.lead}
        </Text>
      </View>
      {ids.map((id, index) => {
        const needsYt = id === "global-top" && !ytMusic;
        return (
          <CardSwitchRow
            key={id}
            label={madeForYouName(id, strings)}
            line={needsYt ? strings.madeForYou.card.needsYtMusic : undefined}
            disabled={needsYt}
            value={!needsYt && shown.includes(id)}
            onValueChange={(on) => setShown(id, on)}
            divider={entryDivider(index, ids.length, flow)}
          />
        );
      })}
    </CardEntries>
  );
}

/** Opens the smart playlists' card at [anchor], where Playlists' title card was. */
export const openSmartPlaylistsCard = (anchor: OverlayRect | undefined): void => {
  openOverlay({
    label: currentLocalisation().strings.madeForYou.card.title,
    anchor,
    render: () => <SmartPlaylistsCard />,
  });
};
