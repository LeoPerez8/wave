import type {
  AutoLyricsText,
  GainSource,
  PlayerCoverUpdate,
  PlaySource,
  RepeatMode,
  SavedQueueParts,
  SeekSource,
  SongChangeCause,
  PlayerListening,
} from "@wave/core";
import { NativeModule, requireNativeModule } from "expo";

/** One track handed to the native player (`modules/wave-native`, `WavePlayerModule`). */
export interface PlayerItem {
  /** The queue entry key (unique per entry, not the track id). */
  readonly id: string;
  /** The audio file, or a YT Music song's track id (`yt:<videoId>`), which the player streams. */
  readonly path: string;
  readonly title: string;
  readonly artist: string;
  readonly album: string | null;
  readonly albumId?: number;
  readonly discNumber?: number | null;
  readonly trackNumber?: number | null;
  /**
   * Full-size artwork file for the notification and lock screen; for a YT
   * Music song whose cover isn't cached, its address.
   */
  readonly artworkPath: string | null;
  /**
   * A Library song's Normalize Volume gain and its source (Core's
   * `knownGain`); null without a value, so it plays at the typical gain.
   */
  readonly gainDb?: number | null;
  readonly gainSource?: GainSource | null;
}

/** A gain for an entry the player already holds, learned after its item was pushed. */
export interface NativeSongGain {
  readonly key: string;
  readonly gainDb: number | null;
  readonly gainSource: GainSource | null;
}

export interface PlayerPosition {
  readonly positionMs: number;
  readonly durationMs: number | null;
  /** Wall-clock time (ms) the position was read at. */
  readonly at: number;
}

export interface NativePlayerState extends PlayerPosition {
  readonly status: "idle" | "buffering" | "ready" | "ended";
  readonly isPlaying: boolean;
  readonly playWhenReady: boolean;
  /** How long the player has played this song, JS running or not. Null or missing before it plays. */
  readonly listening?: PlayerListening | null;
  /** Whether a crossfade's outgoing song sounds under this one, or under a file that won't open. */
  readonly fadePlaying?: boolean;
  /** Native network pause; false again on resume, cancellation or the ten-minute timeout. */
  readonly waitingForConnection: boolean;
  /**
   * The last wait ran out on its own (its ten minutes, or the output went away), not ended by the
   * owner; false again once the song plays, another song comes or a new wait starts.
   */
  readonly waitRanOut: boolean;
  /** Current stream failure, including when JS connects after the error happened. */
  readonly errorCode: string | null;
  readonly index: number | null;
  readonly item: {
    readonly id: string;
    readonly title: string | null;
    readonly artist: string | null;
    readonly album: string | null;
    readonly artworkUri: string | null;
  } | null;
}

export interface ItemTransitionEvent {
  readonly itemId: string | null;
  /**
   * Played through, repeated, skipped or seeked to (notification, Bluetooth),
   * the item list changed, or Wave's own queue sync moved it. `error`: the player
   * passed over a Library file that wouldn't open.
   */
  readonly reason: "auto" | "repeat" | "seek" | "playlist" | "sync" | "crossfade" | "error";
  /** The number of the last command (`applySync`, `pause`) the player had when it moved; 0 before any. */
  readonly commandNumber: number;
  /** The number of the overlap a `crossfade` move started, as `onCrossfade` tells its end. */
  readonly fade?: number | null;
}

/**
 * The player jumped within the current item (a seek from Wave, the scrubber,
 * or "previous" after three seconds from the notification or a headset).
 */
export interface SeekEvent {
  readonly itemId: string | null;
  readonly fromMs: number;
  readonly toMs: number;
  /** Wall-clock time (ms) of the jump. */
  readonly at: number;
}

export interface PlayerErrorEvent {
  readonly itemId: string | null;
  readonly message: string;
  /** Why a YT Music song couldn't stream (Core's `PlayerErrorCode`); null for anything else. */
  readonly code: string | null;
}

/** One step of Core's `planPlayerSync`, flattened for the native module. */
export interface NativeSyncStep {
  readonly type: "clear" | "replace" | "seek" | "edit";
  readonly at?: number;
  readonly removeCount?: number;
  readonly keys?: readonly string[];
  readonly index?: number;
  readonly key?: string;
  /** Where a `replace` or `seek` starts its item (a play's start position); absent: at its start. */
  readonly positionMs?: number;
}

export interface NativeItemIds {
  readonly keys: readonly string[];
  readonly currentKey: string | null;
}

/**
 * A question from Android Auto, forwarded by the media library service. Answer
 * every one with `respondAuto` or `failAuto`: the service gives up after a few
 * seconds and shows Auto a "still loading" message.
 */
export interface AutoRequestEvent {
  readonly id: number;
  readonly type: AutoRequest["type"];
  /** JSON: the request's other fields (see `AutoRequest`). */
  readonly payload: string;
}

/**
 * An Auto request with its payload. Browse requests are answered with Core's
 * `AutoItem` (or `AutoItem[]`) as JSON; `play` with an `AutoPlayback`.
 */
export type AutoRequest =
  /** One page of a node's children: an `AutoItem[]`. */
  | {
      readonly type: "children";
      readonly parentId: string;
      readonly page: number;
      readonly pageSize: number;
    }
  /** One node by media ID: an `AutoItem`. */
  | { readonly type: "item"; readonly mediaId: string }
  /** Auto played a node: start its queue and answer the items the session sets on the player. */
  | { readonly type: "play"; readonly mediaId: string }
  /**
   * Auto added nodes to the queue: add their tracks through the queue engine
   * (which puts them on the player), then answer `null`.
   */
  | { readonly type: "add"; readonly mediaIds: readonly string[] }
  /**
   * A tap on the shuffle or Favorite button (the media notification's, which Auto shares):
   * toggle shuffle, or the playing song's star, as the app's buttons do, then answer `null`
   * (the new state goes out with `setModes`). `moreFromArtist` adds the current artist's
   * next most played songs after the current track.
   */
  | {
      readonly type: "command";
      readonly command: "toggleShuffle" | "toggleFavorite" | "moreFromArtist";
    };

/** The answer to a `play` request: the new player list and the item to start at. */
export interface AutoPlayback {
  readonly items: readonly PlayerItem[];
  readonly startIndex: number;
}

/** The Lyrics toggle on Auto's player screen, and whether Auto is connected. */
export interface AutoLyricsEvent {
  readonly on: boolean;
  readonly carConnected: boolean;
}

/**
 * A song ending on its own gave way to the next with crossfade on. It comes before the player's
 * report of the song it moved to.
 */
export interface SongsJoinedEvent {
  /** The entry coming in. */
  readonly itemId: string | null;
  /** When they joined, on Android's uptime clock, as its frames are timed. */
  readonly startedAt: number;
  /** How long they overlap; 0 for a join with none. */
  readonly overlapMs: number;
  /** When the first beat falls after the join, and how far apart they are; null with none known. */
  readonly beatInMs: number | null;
  readonly periodMs: number | null;
}

/**
 * The song fading out in a crossfade went silent, or was cut off by a skip. It can come before the
 * overlap's `onItemTransition`, or once the same entry plays again.
 */
export interface CrossfadeEndedEvent {
  /** The entry that faded out. */
  readonly itemId: string | null;
  /** The overlap's number, which no other has while the service runs. */
  readonly fade: number;
  /** Wall-clock ms. */
  readonly at: number;
}

interface BeatRequest {
  readonly path: string;
  readonly method: number;
  readonly tail: boolean;
  readonly generation: number;
}

type WavePlayerEvents = {
  onBeatWindow: (request: BeatRequest) => void;
  onCrossfade: (event: CrossfadeEndedEvent) => void;
  onSongsJoined: (event: SongsJoinedEvent) => void;
  onPlaybackState: (state: NativePlayerState) => void;
  onPosition: (position: PlayerPosition) => void;
  onItemTransition: (event: ItemTransitionEvent) => void;
  onSeek: (event: SeekEvent) => void;
  onPlayerError: (event: PlayerErrorEvent) => void;
  onAutoRequest: (event: AutoRequestEvent) => void;
  onAutoLyrics: (event: AutoLyricsEvent) => void;
};

declare class WavePlayerModule extends NativeModule<WavePlayerEvents> {
  measureBeatWindow(
    source: import("@wave/client/db/beatEdges").BeatSource & BeatRequest,
  ): Promise<string | null>;
  /**
   * The overlap for songs ending on their own, in ms (Core's
   * `crossfadeDuration`; 0 is off). Kept natively, so the service fades while
   * JS is suspended too.
   */
  setSmartCrossfade(enabled: boolean, beats: number): Promise<void>;
  setCrossfadeDuration(durationMs: number): Promise<void>;
  /**
   * How much streamed audio to keep loaded ahead, in ms (Core's
   * `streamBufferMs`). Kept natively, so it holds without JS too; library
   * files keep the player's default.
   */
  setStreamBuffer(aheadMs: number): Promise<void>;
  /**
   * Normalize Volume: whether songs play at their leveled gain (Core's
   * `songGain`). Kept natively, so it holds without JS too; it applies at
   * once, to the song playing too.
   */
  setNormalizeVolume(on: boolean): Promise<void>;
  /**
   * The Library's typical gain (Core's `typicalGain`), which songs with no
   * value play at from their next start. Kept natively for a cold start.
   */
  setTypicalGain(gainDb: number): Promise<void>;
  /** Silences decoded output without changing playback or crossfade state. */
  setMuted(muted: boolean): Promise<void>;
  /**
   * Gains learned after their entries' items were pushed: each applies when
   * its song next starts, never mid-song, without pushing the queue again.
   */
  setSongGains(updates: readonly NativeSongGain[]): Promise<void>;
  /**
   * The player entry whose next song is an unsearched one still being searched (Core's
   * `searchingAfter`), or null: a crossfade from it waits for the search at full volume.
   */
  setSearchingAfter(key: string | null): Promise<void>;
  /**
   * Edits the item list per the plan; `items` holds only the keys new to the player.
   * `cause` names a song change the plan makes in the app log's crossfade lines.
   * `commandNumber` goes on every item transition from here on. Resolves with
   * the key the player is on after the plan.
   */
  applySync(
    steps: readonly NativeSyncStep[],
    items: readonly PlayerItem[],
    cause: SongChangeCause,
    commandNumber: number,
  ): Promise<string | null>;
  setRepeatMode(mode: RepeatMode): Promise<void>;
  /**
   * The queue's shuffle and whether the playing song is a favorite, for the shuffle and
   * Favorite buttons on the media notification (and Auto's player screen, which shares them),
   * and its repeat, which the playback service saves for a resume.
   */
  setModes(shuffle: boolean, repeat: RepeatMode, starred: boolean): Promise<void>;
  /**
   * The chosen primary (`#rrggbb`) in each scheme, kept on disk for the media
   * notification wherever the system colours it from the app.
   */
  setNotificationAccent(light: string, dark: string): Promise<void>;
  getItemIds(): Promise<NativeItemIds>;
  /**
   * Gives loaded items new artwork (Core's `playerCoverUpdates`: a YT Music
   * cover cached after its item was set), without touching playback. Keys
   * the player doesn't hold are skipped.
   */
  setItemArtwork(updates: readonly PlayerCoverUpdate[]): Promise<void>;
  /**
   * Keeps the queue's changed parts (Core's `queueWrite`; null parts are
   * unchanged) in the native process, for when JS restarts, and on disk with
   * where it was started from, for a cold start (playback resumption).
   */
  saveQueue(
    queue: string | null,
    metadata: string | null,
    index: number | null,
    source: PlaySource,
  ): Promise<void>;
  /** The parts saved last (Core's `savedQueueState` reads them); null before a queue was saved. */
  savedQueue(): Promise<SavedQueueParts | null>;
  /** Where the saved queue was started from; null before any was saved. */
  savedQueueSource(): PlaySource | null;
  /**
   * Whether the player resumed the saved queue on its own after Wave's process
   * died (its plays are new, not ones on record going on). Reading it clears it.
   */
  takeResumed(): boolean;
  play(): Promise<void>;
  /**
   * `searchCommand`: the command's number (as `applySync`'s) when it pauses while the song to play
   * is searched, as the app log's crossfade lines say; null for any other pause. Resolves with the
   * key it paused on.
   */
  pause(searchCommand: number | null): Promise<string | null>;
  /** `source` is where the seek came from, for the app log's crossfade lines. */
  seekTo(positionMs: number, source: SeekSource): Promise<void>;
  /**
   * The playing song's file took the place of entry `failedKey`, whose stream failed: it plays if
   * that failure is what paused the player.
   */
  resumeReplaced(failedKey: string): Promise<void>;
  getState(): Promise<NativePlayerState>;
  /** Request 500 ms position reports while a JS consumer needs them. Events always report. */
  setPositionReporting(requested: boolean): Promise<void>;
  /**
   * Starts sending `onAutoRequest`, including the requests that queued up while
   * the runtime was starting. Call it once a listener is in place.
   */
  attachAuto(): void;
  /** Answers request `id` with JSON (see `AutoRequest`); async, as the answer can be a long list. */
  respondAuto(id: number, json: string): Promise<void>;
  /** Answers request `id` with an error Auto shows as `message`. */
  failAuto(id: number, message: string): void;
  /** The Lyrics toggle and Auto's connection; `onAutoLyrics` reports changes. */
  getAutoLyrics(): Promise<AutoLyricsEvent>;
  /**
   * Shows `text` as the title and artist of item `itemId` (its queue entry
   * key) on Auto's player screen; null shows its own. The service ignores it
   * while the toggle is off or Auto isn't connected.
   */
  setAutoLyricsText(itemId: string | null, text: AutoLyricsText | null): Promise<void>;
}

export const WavePlayer = requireNativeModule<WavePlayerModule>("WavePlayer");
