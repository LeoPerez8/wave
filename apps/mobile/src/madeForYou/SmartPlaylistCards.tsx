import {
  RADIUS,
  canTakeOut,
  entryDivider,
  formatNumber,
  isSmartRulesId,
  ownSmartRules,
  madeForYouName,
  smartPlaylistSwitches,
  smartPlaylistsInPlaylists,
  takenOutSongs,
  type MadeForYouId,
  type MixedSong,
  type OverlayRect,
} from "@wave/core";
import type { SongRow } from "@wave/client";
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
import { MenuChoices, type MenuChoice } from "@/overlay/MenuChoices";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { openOverlay } from "@/overlay/overlay";
import { queueDiscoverSongs } from "@/playback/actions";
import { useYtMusicEnabled } from "@/settings/ytMusic";

import { CardSwitchRow } from "./CardSwitchRow";
import { cardMosaic, useMadeForYou, type SmartPlaylist } from "./madeForYou";
import { openSmartRules, openTakenOutSongs } from "./routes";
import { showSmartPlaylist, smartPlaylistsShown } from "./smartPlaylistsShown";
import { restoreSmartRules, useSmartRules } from "./smartRules";
import { useTakenOutLists } from "./takenOut";

/**
 * A smart playlist's menu (its page's ⋯, a long press on its Home card or its
 * row in Playlists): Play Next, Add to Queue, Edit Rules, Removed from This
 * Playlist with its count while songs are taken out of it (#2821), Restore
 * Original while the owner's rules differ (#2817), and the plain action Show
 * in Playlists or Remove from Playlists, in step with its switch in the Smart
 * playlists card. Nothing renames, deletes or shares one in phase 1. [opened]
 * is the list its page shows; from Home or Playlists it's today's, and Play
 * Next and Add to Queue wait while that is first read. With no songs they
 * stay faded: there's nothing to queue.
 */
function SmartPlaylistMenu({
  id,
  opened,
  close,
}: {
  id: MadeForYouId;
  opened: SmartPlaylist | undefined;
  close: () => void;
}) {
  const { language, strings } = useLocalisation();
  const today = useMadeForYou();
  const playlist = opened ?? today?.find((list) => list.id === id);
  const shown = smartPlaylistsShown.useValue().includes(id);
  const lists = useTakenOutLists();
  const takenOut = canTakeOut(id) ? takenOutSongs(lists[id] ?? []).length : 0;
  const smartRules = useSmartRules();
  const rules = rulesChoices(id, smartRules, close);
  const queue = (where: "playNext" | "addToQueue"): MenuChoice => ({
    action: where,
    label: strings.itemActions.labels[where],
    waiting: playlist === undefined || playlist.songs.length === 0,
    onPress: () => {
      if (playlist === undefined || playlist.songs.length === 0) return;
      close();
      void queueDiscoverSongs(playlist.songs as readonly MixedSong<NativeYtSong, SongRow>[], where);
    },
  });
  return (
    <>
      <CardHeading>
        <Mosaic
          paths={playlist === undefined ? [] : cardMosaic(playlist)}
          size={CELL * 5}
          radius={RADIUS.badge}
        />
        <CardHeadingLines
          title={madeForYouName(id, strings)}
          subtitle={
            playlist === undefined
              ? strings.madeForYou.kind
              : `${strings.madeForYou.kind} · ${songCount(playlist.songs.length, strings)}`
          }
        />
      </CardHeading>
      <MenuChoices
        cards={[]}
        entries={[
          queue("playNext"),
          queue("addToQueue"),
          ...rules.edit,
          ...(takenOut === 0 || !canTakeOut(id)
            ? []
            : [
                {
                  action: "takenOutSongs",
                  label: strings.madeForYou.takenOut.title,
                  detail: formatNumber(language, takenOut),
                  onPress: () => {
                    close();
                    openTakenOutSongs(id);
                  },
                } satisfies MenuChoice,
              ]),
          ...rules.restore,
          {
            action: shown ? "removeFromPlaylists" : "showInPlaylists",
            label: shown
              ? strings.madeForYou.removeFromPlaylists
              : strings.madeForYou.showInPlaylists,
            onPress: () => {
              close();
              showSmartPlaylist(id, !shown);
            },
          },
        ]}
      />
    </>
  );
}

/**
 * Edit Rules on Forgotten favorites, Just arrived and Never played (not while a newer Wave's
 * rules hold), and Restore Original while the owner's rules aren't Wave's own; the menu puts
 * Removed from This Playlist between them. Restore Original clears the rules only: the songs
 * taken out stay out.
 */
const rulesChoices = (
  id: MadeForYouId,
  smartRules: ReturnType<typeof useSmartRules>,
  close: () => void,
): { readonly edit: MenuChoice[]; readonly restore: MenuChoice[] } => {
  if (!isSmartRulesId(id)) return { edit: [], restore: [] };
  const { strings } = currentLocalisation();
  const own = ownSmartRules(id, smartRules[id]);
  return {
    edit:
      own?.kind === "newer"
        ? []
        : [
            {
              action: "editRules",
              label: strings.smartRules.editRules,
              onPress: () => {
                close();
                openSmartRules(id);
              },
            },
          ],
    restore:
      own === null
        ? []
        : [
            {
              action: "restoreOriginal",
              label: strings.smartRules.restoreOriginal,
              onPress: () => {
                close();
                restoreSmartRules(id);
              },
            },
          ],
  };
};

/**
 * Opens a smart playlist's menu as a sheet, what was pressed staying
 * highlighted: for its id (Home, Playlists, Recently played: today's list), or
 * for the list as its page shows it, which Play Next and Add to Queue queue.
 */
export const openSmartPlaylistActions = (of: MadeForYouId | SmartPlaylist): void => {
  const id = typeof of === "string" ? of : of.id;
  const opened = typeof of === "string" ? undefined : of;
  openOverlay({
    label: madeForYouName(id, currentLocalisation().strings),
    anchor: pressedRect(),
    sheet: true,
    render: (close) => <SmartPlaylistMenu id={id} opened={opened} close={close} />,
  });
};

/**
 * How many smart playlists show in Playlists now ("2 in Playlists"), on the
 * right of the last row of Playlists' title card.
 */
export function SmartPlaylistsShownCount() {
  const { strings } = useLocalisation();
  const shown = smartPlaylistsShown.useValue();
  const ytMusic = useYtMusicEnabled();
  const count = smartPlaylistsInPlaylists(useMadeForYou() ?? [], shown, ytMusic).length;
  return (
    <Text variant="footnote" tone="secondary" numberOfLines={1}>
      {strings.madeForYou.card.row(count)}
    </Text>
  );
}

/**
 * Playlists' Smart playlists card (Playlists' title card › Smart playlists):
 * a line on what it does, then a switch per smart playlist that exists today,
 * in Home's order (Core's `smartPlaylistSwitches`). One that needs YouTube
 * Music stays listed while it's off, greyed, saying so.
 */
function SmartPlaylistsCard() {
  const { strings } = useLocalisation();
  const flow = useOverlayFlow();
  const ytMusic = useYtMusicEnabled();
  const shown = smartPlaylistsShown.useValue();
  const switches = smartPlaylistSwitches(useMadeForYou() ?? [], shown, ytMusic);
  return (
    <CardEntries>
      <View style={{ paddingBottom: CELL }}>
        <Text variant="footnote" tone="secondary">
          {strings.madeForYou.card.lead}
        </Text>
      </View>
      {switches.map((row, index) => (
        <CardSwitchRow
          key={row.id}
          label={madeForYouName(row.id, strings)}
          line={row.needsYouTubeMusic ? strings.madeForYou.card.needsYtMusic : undefined}
          disabled={row.needsYouTubeMusic}
          value={row.on}
          onValueChange={(on) => showSmartPlaylist(row.id, on)}
          divider={entryDivider(index, switches.length, flow)}
        />
      ))}
    </CardEntries>
  );
}

/** Opens the Smart playlists card at [anchor], where Playlists' title card was. */
export const openSmartPlaylistsCard = (anchor: OverlayRect | undefined): void => {
  openOverlay({
    label: currentLocalisation().strings.madeForYou.card.title,
    anchor,
    render: () => <SmartPlaylistsCard />,
  });
};
