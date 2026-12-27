import IconAdjustmentsHorizontal from "@tabler/icons-react-native/IconAdjustmentsHorizontal";
import IconArrowForwardUp from "@tabler/icons-react-native/IconArrowForwardUp";
import IconRestore from "@tabler/icons-react-native/IconRestore";
import IconArrowsShuffle from "@tabler/icons-react-native/IconArrowsShuffle";
import IconCalendarEvent from "@tabler/icons-react-native/IconCalendarEvent";
import IconCircleCheck from "@tabler/icons-react-native/IconCircleCheck";
import IconThumbDown from "@tabler/icons-react-native/IconThumbDown";
import IconThumbDownFilled from "@tabler/icons-react-native/IconThumbDownFilled";
import IconCirclesRelation from "@tabler/icons-react-native/IconCirclesRelation";
import IconCheck from "@tabler/icons-react-native/IconCheck";
import IconCopy from "@tabler/icons-react-native/IconCopy";
import IconCrop from "@tabler/icons-react-native/IconCrop";
import IconDeviceFloppy from "@tabler/icons-react-native/IconDeviceFloppy";
import IconDisc from "@tabler/icons-react-native/IconDisc";
import IconDoorExit from "@tabler/icons-react-native/IconDoorExit";
import IconDownload from "@tabler/icons-react-native/IconDownload";
import IconExternalLink from "@tabler/icons-react-native/IconExternalLink";
import IconInfoCircle from "@tabler/icons-react-native/IconInfoCircle";
import IconListCheck from "@tabler/icons-react-native/IconListCheck";
import IconMicrophone2 from "@tabler/icons-react-native/IconMicrophone2";
import IconMusicSearch from "@tabler/icons-react-native/IconMusicSearch";
import IconPencil from "@tabler/icons-react-native/IconPencil";
import IconPhotoEdit from "@tabler/icons-react-native/IconPhotoEdit";
import IconPhotoOff from "@tabler/icons-react-native/IconPhotoOff";
import IconPin from "@tabler/icons-react-native/IconPin";
import IconPinnedOff from "@tabler/icons-react-native/IconPinnedOff";
import IconPlayerPause from "@tabler/icons-react-native/IconPlayerPause";
import IconPlayerPlay from "@tabler/icons-react-native/IconPlayerPlay";
import IconPlaylist from "@tabler/icons-react-native/IconPlaylist";
import IconPlaylistAdd from "@tabler/icons-react-native/IconPlaylistAdd";
import IconPlaylistOff from "@tabler/icons-react-native/IconPlaylistOff";
import IconPlaylistX from "@tabler/icons-react-native/IconPlaylistX";
import IconRefresh from "@tabler/icons-react-native/IconRefresh";
import IconRepeat from "@tabler/icons-react-native/IconRepeat";
import IconQuote from "@tabler/icons-react-native/IconQuote";
import IconRowInsertBottom from "@tabler/icons-react-native/IconRowInsertBottom";
import IconSearch from "@tabler/icons-react-native/IconSearch";
import IconShare3 from "@tabler/icons-react-native/IconShare3";
import IconSparkles from "@tabler/icons-react-native/IconSparkles";
import IconStar from "@tabler/icons-react-native/IconStar";
import IconStarOff from "@tabler/icons-react-native/IconStarOff";
import IconTicket from "@tabler/icons-react-native/IconTicket";
import IconTrash from "@tabler/icons-react-native/IconTrash";
import IconTrashX from "@tabler/icons-react-native/IconTrashX";
import IconUser from "@tabler/icons-react-native/IconUser";
import IconUserCheck from "@tabler/icons-react-native/IconUserCheck";
import IconUserPlus from "@tabler/icons-react-native/IconUserPlus";
import IconUsers from "@tabler/icons-react-native/IconUsers";
import IconUsersGroup from "@tabler/icons-react-native/IconUsersGroup";
import IconWorldOff from "@tabler/icons-react-native/IconWorldOff";
import IconWorldUpload from "@tabler/icons-react-native/IconWorldUpload";
import IconX from "@tabler/icons-react-native/IconX";
import IconQrcode from "@tabler/icons-react-native/IconQrcode";
import type {
  DiscoverMixAction,
  ItemAction,
  PlayAction,
  UnavailableEntryAction,
  YtAlbumDownloadAction,
  YtPlaylistDownloadAction,
} from "@wave/core";
import type { ComponentType } from "react";

/** What a Tabler line icon takes. */
export type ActionIconProps = { size?: number; color?: string; strokeWidth?: number };

/** A Tabler line icon component. */
export type ActionIcon = ComponentType<ActionIconProps>;

/**
 * Every entry a long-press menu or the selection bar can offer: the Library's
 * item actions, a YT Music album's, a playlist's and a Discover mix's
 * entries, an unavailable entry's, the play cards and Shuffle row, a
 * saved theme colour's Copy Hex and Remove, a Look's menu (#1838), a Genius result's Open in
 * Genius, Recognize's Search in Wave, and a smart playlist's Show in Playlists and Remove from
 * Playlists, its songs taken out (Removed from This Playlist), their Restore and Empty List.
 */
export type MenuAction =
  | ItemAction
  | PlayAction
  | YtAlbumDownloadAction
  | YtPlaylistDownloadAction
  | DiscoverMixAction
  | UnavailableEntryAction
  | "copyHex"
  | "removeColour"
  | "applyLook"
  | "updateLook"
  | "renameLook"
  | "publishLook"
  | "unpublishLook"
  | "saveLookCopy"
  | "follow"
  | "pauseDownloads"
  | "resumeDownloads"
  | "openTickets"
  | "restoreGraveyard"
  | "forgetGraveyard"
  | "emptyGraveyard"
  | "removeRecognized"
  | "clearRecognized"
  | "graveyard"
  | "openInGenius"
  | "searchInWave"
  | "addedBy"
  | "playlistStatus"
  | "playlistTimeline"
  | "lyrics"
  | "editRules"
  | "restoreOriginal"
  | "repeat"
  | "showInPlaylists"
  | "endParty"
  | "removeFromPlaylists"
  | "takenOutSongs"
  | "restoreTakenOut"
  | "emptyTakenOut"
  | "leaveAsIs";

/**
 * Each action's one icon, the same in every menu that offers it and on the
 * selection bar: a download is the download arrow whether it's a song's, an
 * album's, a playlist's or a mix's, a cancel the X, a retry the circling arrows.
 */
export const ACTION_ICONS: { readonly [A in MenuAction]: ActionIcon } = {
  addedBy: IconUser,
  // Library health's Leave as Is: the problem set aside, the file untouched.
  leaveAsIs: IconCircleCheck,
  applyLook: IconCheck,
  updateLook: IconRefresh,
  renameLook: IconPencil,
  publishLook: IconWorldUpload,
  unpublishLook: IconWorldOff,
  saveLookCopy: IconCopy,
  playlistStatus: IconInfoCircle,
  playlistTimeline: IconCalendarEvent,
  restoreGraveyard: IconArrowForwardUp,
  forgetGraveyard: IconTrashX,
  emptyGraveyard: IconTrash,
  // Recognized songs' Remove (one match) and Clear history (all of them).
  removeRecognized: IconTrashX,
  clearRecognized: IconTrash,
  graveyard: IconTrash,
  follow: IconUserPlus,
  following: IconUserCheck,
  openTickets: IconTicket,
  pauseDownloads: IconPlayerPause,
  resumeDownloads: IconPlayerPlay,
  play: IconPlayerPlay,
  shuffle: IconArrowsShuffle,
  lyrics: IconQuote,
  repeat: IconRepeat,
  playNext: IconArrowForwardUp,
  addToQueue: IconRowInsertBottom,
  magicQueue: IconSparkles,
  addToPlaylist: IconPlaylistAdd,
  pinPlaylist: IconPin,
  unpinPlaylist: IconPinnedOff,
  releaseDate: IconCalendarEvent,
  editSong: IconInfoCircle,
  favorite: IconStar,
  unfavorite: IconStarOff,
  // The thumb down: outlined to dislike, filled on a disliked song.
  dislike: IconThumbDown,
  removeDislike: IconThumbDownFilled,
  removeFromPlaylist: IconPlaylistX,
  // A smart playlist's song out of that playlist only, the songs taken out, and every one back.
  takeOut: IconPlaylistX,
  takenOutSongs: IconPlaylistX,
  restoreTakenOut: IconArrowForwardUp,
  emptyTakenOut: IconRestore,
  removeFromQueue: IconPlaylistX,
  removeFromHistory: IconTrash,
  goToAlbum: IconDisc,
  goToArtist: IconMicrophone2,
  renamePlaylist: IconPencil,
  changeImage: IconPhotoEdit,
  adjustImage: IconCrop,
  removeImage: IconPhotoOff,
  share: IconShare3,
  deletePlaylist: IconTrash,
  deletePlaylists: IconTrash,
  makeCollaborative: IconUsersGroup,
  collaboration: IconUsers,
  leavePlaylist: IconDoorExit,
  fixSong: IconMusicSearch,
  fixSongs: IconMusicSearch,
  select: IconListCheck,
  delete: IconTrash,
  removeFromLibrary: IconTrashX,
  download: IconDownload,
  cancelDownload: IconX,
  retryDownload: IconRefresh,
  downloadMissingSongs: IconDownload,
  retryFailed: IconRefresh,
  partyRequests: IconQrcode,
  endParty: IconX,
  related: IconCirclesRelation,
  downloadAlbum: IconDownload,
  cancelAlbumDownload: IconX,
  downloadPlaylist: IconDownload,
  // Downloaded, as the check says; the tap gives the space back.
  removeDownloads: IconCircleCheck,
  cancelPlaylistDownload: IconX,
  saveAsPlaylist: IconDeviceFloppy,
  search: IconSearch,
  searchInWave: IconSearch,
  copyHex: IconCopy,
  // A smart playlist's rules (#2817): its editor, and back to Wave's own.
  editRules: IconAdjustmentsHorizontal,
  restoreOriginal: IconRestore,
  removeColour: IconTrash,
  openInGenius: IconExternalLink,
  showInPlaylists: IconPlaylist,
  removeFromPlaylists: IconPlaylistOff,
};
