import IconCircleMinus from "@tabler/icons-react-native/IconCircleMinus";
import IconDownload from "@tabler/icons-react-native/IconDownload";
import IconListNumbers from "@tabler/icons-react-native/IconListNumbers";
import IconPlaylistAdd from "@tabler/icons-react-native/IconPlaylistAdd";
import IconQuote from "@tabler/icons-react-native/IconQuote";
import IconRepeat from "@tabler/icons-react-native/IconRepeat";
import IconShare3 from "@tabler/icons-react-native/IconShare3";
import IconZzz from "@tabler/icons-react-native/IconZzz";
import IconQrcode from "@tabler/icons-react-native/IconQrcode";
import type { NowPlayingAction } from "@wave/core";

import { ACTION_ICONS, type ActionIcon } from "@/playback/actionIcons";

/**
 * Each action's glyph on its slot in edit mode, and on its choice in the card that changes a
 * slot. Shuffle's is the chosen kind's (`useShuffleControl`); the song menu's entries have the
 * menu's icons.
 */
export const SLOT_ICONS: Readonly<Record<Exclude<NowPlayingAction, "shuffle">, ActionIcon>> = {
  lyrics: IconQuote,
  queue: IconListNumbers,
  partyRequests: IconQrcode,
  sleepTimer: IconZzz,
  addToPlaylist: IconPlaylistAdd,
  download: IconDownload,
  repeat: IconRepeat,
  share: IconShare3,
  dislike: IconCircleMinus,
  magicQueue: ACTION_ICONS.magicQueue,
  goToArtist: ACTION_ICONS.goToArtist,
  goToAlbum: ACTION_ICONS.goToAlbum,
  delete: ACTION_ICONS.delete,
};
