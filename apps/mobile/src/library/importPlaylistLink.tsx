import { RADIUS } from "@wave/core";
import {
  entryDivider,
  linkImportView,
  planLinkImport,
  playlistImportSources,
  playlistLinkReason,
  readSpotifyPlaylist,
  recognisePlaylistLink,
  sharedTextImport,
  spotifyShortLinkTarget,
  ytMusicOffNotice,
  type LinkedSource,
  type LinkImportPlan,
  type LinkImportRead,
  type Catalogue,
  type LinkReadFailure,
  type PlaylistImportSource,
  type PlaylistLink,
  type SpotifyReadFailure,
} from "@wave/core";
import * as Result from "effect/Result";
import { useEffect, useState } from "react";
import { TextInput, View } from "react-native";

import { Text } from "@/components/Text";
import { textStyle } from "@/components/textVariants";

import { Artwork } from "@/catalog/Artwork";
import { CatalogLine } from "@/catalog/CatalogLine";
import { CardChoiceRow } from "@/catalog/CardChoiceRow";
import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { TextButton } from "@/components/TextButton";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { WaveNative } from "@/native/waveNative";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { leaveNowPlayingFor } from "@/nowPlaying/leaveNowPlaying";
import { pressedRect } from "@/motion/pressedRect";
import { showError, showMessage } from "@/overlay/alert";
import { CardEntries } from "@/overlay/CardEntries";
import { useOverlayFlow } from "@/overlay/flow";
import { dismissAllOverlays, followUp, openOverlay, presentOverlay } from "@/overlay/overlay";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { openSmartLink } from "./openSmartLink";
import { useThemeColor } from "@/theme/useThemeColor";
import { askYtMusic } from "@/ytmusic/askYtMusic";

import { importPlaylists, saveImportedPlaylist, type ImportedPlaylist } from "./importPlaylists";
import { openSongLink } from "./openSongLink";
import { spotifyTransport } from "@wave/client/serviceTransport";
import { listLibrary, startLinkImport } from "./playlistImports";
import { openSpotifyLibraryImport, openYtExport, openYtLibraryImport } from "./YtLibraryPickerHost";
import { openPlaylist } from "./routes";

/** The field's text: the body role in ink. */
const FIELD = textStyle("body").className;

// ---------------------------------------------------------------------------
// Import service

/** A linked playlist read, or why it wasn't. */
export type LinkRead = LinkImportRead<NativeYtSong>;

/**
 * The playlist a Spotify short link names, followed over the network (Core's
 * `spotifyShortLinkTarget`); a failure to show when it names none.
 */
const followShortLink = async (
  url: string,
  signal: AbortSignal,
): Promise<PlaylistLink | LinkReadFailure> => {
  try {
    const response = await fetch(url, { signal });
    const check = spotifyShortLinkTarget(response.url, await response.text());
    return check.ok ? check.link : check.problem === "song" ? "song" : "notPlaylist";
  } catch {
    return "unreachable";
  }
};

const SPOTIFY_FAILURES: Record<SpotifyReadFailure, LinkReadFailure> = {
  missing: "missing",
  unreachable: "unreachable",
  failed: "spotifyFailed",
};

/**
 * Reads the playlist [link] names and plans its import against the Library
 * (Core's `planLinkImport`): a YouTube Music playlist is read whole, sending
 * YouTube Music the playlist id; a Spotify playlist is read from Spotify
 * (`readSpotifyPlaylist`), sending it the playlist id, a short link followed
 * first. Its songs are searched on YouTube Music only once imported. Once
 * [signal] is aborted nothing more is requested. Never rejects: a failed
 * read is `{ status: "failed" }`.
 */
export const readLinkImport = async (
  link: PlaylistLink,
  signal: AbortSignal,
): Promise<LinkRead> => {
  try {
    if (link.service === "spotifyShort") {
      const followed = await followShortLink(link.url, signal);
      if (typeof followed === "string") return { status: "failed", reason: followed };
      return await readLinkImport(followed, signal);
    }
    if (link.service === "spotify") {
      const read = await readSpotifyPlaylist(link.playlistId, spotifyTransport(signal), signal);
      if (!read.ok) return { status: "failed", reason: SPOTIFY_FAILURES[read.reason] };
      // Typed whole, not narrowed to Spotify's side, so the plan's songs are YT Music's as the app reads them.
      const source = {
        service: "spotify" as const,
        playlist: read.playlist,
      } as LinkedSource<NativeYtSong>;
      return {
        status: "read",
        playlist: read.playlist,
        plan: planLinkImport(source, await listLibrary()),
      };
    }
    const answer = await askYtMusic((ytMusic) => ytMusic.playlist(link.playlistId));
    if (Result.isFailure(answer)) return { status: "failed", reason: answer.failure.reason };
    return {
      status: "read",
      playlist: answer.success,
      plan: planLinkImport({ service: "ytMusic", playlist: answer.success }, await listLibrary()),
    };
  } catch {
    return { status: "failed", reason: "failed" };
  }
};

/**
 * Makes the planned playlist (Replace or Keep Both when its name is taken,
 * as the M3U import asks), gives it every song at once (`startLinkImport`),
 * and opens it.
 */
export const saveLinkImport = async (
  plan: LinkImportPlan<NativeYtSong>,
): Promise<ImportedPlaylist> => {
  const saved = await saveImportedPlaylist(plan.name, []);
  void startLinkImport(plan, saved);
  leaveNowPlayingFor(() => openPlaylist(saved.playlistId));
  return saved;
};

// ---------------------------------------------------------------------------
// Entry points

/**
 * Opens the import card for a playlist link: [text] as pasted or shared (a
 * link, a link among words, or a bare playlist id; Core's
 * `recognisePlaylistLink`). The card reads the playlist at once and offers
 * Import and Cancel. Text that names no playlist opens the link card with it
 * filled in and the reason under it. With YT Music off it says so and asks
 * YouTube nothing.
 */
export const openLinkImport = (text: string): void => {
  if (!ytMusicEnabled()) {
    const notice = ytMusicOffNotice(currentLocalisation().language);
    void showMessage(notice.title, notice.message);
    return;
  }
  const check = recognisePlaylistLink(text);
  if (check.ok) openImportCard(check.link);
  else void askForLink(text);
};

/**
 * Opens what [text] shared to Wave from another app names (Core's
 * `sharedTextImport`): the song a song link names, playing (`openSongLink`;
 * a Spotify short link to a playlist opens its import card once followed),
 * the import card for its playlist, as From a Link opens it, what a smart
 * link's page points to (`openSmartLink`), or a short
 * message saying what Wave opens (or that YT Music is off).
 * Nothing is read for a message. The cards open before the share (a link
 * card left open while the link was fetched from Spotify) are dismissed.
 */
export const openSharedText = (text: string): void => {
  dismissAllOverlays();
  const shared = sharedTextImport(
    text,
    { ytMusic: ytMusicEnabled() },
    currentLocalisation().language,
  );
  if (shared.kind === "import") openImportCard(shared.link);
  else if (shared.kind === "song") void openSongLink(shared.link, { openPlaylist: openImportCard });
  else if (shared.kind === "smart") void openSmartLink(shared.url, openSharedText);
  else void showMessage(shared.title, shared.message);
};

/**
 * Library › Playlists › Import: From a Link, From Files, From YT Music or
 * From Spotify, then Export to YT Music (Core's `playlistImportSources`).
 * With YT Music off it opens the file picker at once.
 */
export const openPlaylistImport = (): void => {
  const sources = playlistImportSources({ ytMusic: ytMusicEnabled() });
  if (sources.length === 1) {
    void importPlaylists();
    return;
  }
  openSourceMenu(sources, (source) => {
    if (source === "files") void importPlaylists();
    else if (source === "ytMusic") void openYtLibraryImport();
    else if (source === "spotify") void openSpotifyLibraryImport();
    else if (source === "exportYtMusic") void openYtExport();
    else void followUp(fromClipboard).then(askForLink);
  });
};

/**
 * Opens the Import card next to the button whose press calls it, one entry per
 * source in [sources]. Choosing one closes the card, then hands it to
 * [choose].
 */
const openSourceMenu = (
  sources: readonly PlaylistImportSource[],
  choose: (source: PlaylistImportSource) => void,
): void => {
  openOverlay({
    label: currentLocalisation().strings.imports.import,
    anchor: pressedRect(),
    render: (close) => (
      <SourceMenu
        sources={sources}
        choose={(source) => {
          close();
          choose(source);
        }}
      />
    ),
  });
};

const sourceLabel = (source: PlaylistImportSource, { imports }: Catalogue): string => {
  switch (source) {
    case "link":
      return imports.fromLink;
    case "files":
      return imports.fromFiles;
    case "ytMusic":
      return imports.fromYtMusic;
    case "spotify":
      return imports.fromSpotify;
    case "exportYtMusic":
      return imports.exportToYtMusic;
  }
};

/** The Import card: one entry per source, each handed to [choose]. */
function SourceMenu({
  sources,
  choose,
}: {
  sources: readonly PlaylistImportSource[];
  choose: (source: PlaylistImportSource) => void;
}) {
  const flow = useOverlayFlow();
  const { strings } = useLocalisation();
  return (
    <>
      <CatalogLine header className="mb-2">
        {strings.imports.import}
      </CatalogLine>
      <CardEntries>
        {sources.map((source, index) => (
          <CardChoiceRow
            key={source}
            label={sourceLabel(source, strings)}
            divider={entryDivider(index, sources.length, flow)}
            onPress={() => choose(source)}
          />
        ))}
      </CardEntries>
    </>
  );
}

/** The clipboard's text when it names a playlist, to offer in the link card; "" otherwise. */
const fromClipboard = async (): Promise<string> => {
  try {
    const text = (await WaveNative.readClipboardText()) ?? "";
    return recognisePlaylistLink(text).ok ? text.trim() : "";
  } catch {
    return "";
  }
};

// ---------------------------------------------------------------------------
// Link card: paste a link

/** Asks for a link, [initial] filled in; on Continue, opens the import card for it. */
const askForLink = async (initial: string): Promise<void> => {
  const link = await presentOverlay<PlaylistLink | null>({
    label: currentLocalisation().strings.imports.importFromLink,
    align: "top",
    dismissed: null,
    render: (finish) => <LinkCard initial={initial} finish={finish} />,
  });
  if (link !== null) openImportCard(link);
};

function LinkCard({
  initial,
  finish,
}: {
  initial: string;
  finish: (link: PlaylistLink | null) => void;
}) {
  const accent = useThemeColor("accent");
  const secondary = useThemeColor("secondary");
  const [value, setValue] = useState(initial);
  const { language, strings } = useLocalisation();
  const check = recognisePlaylistLink(value);

  const confirm = () => {
    if (check.ok) finish(check.link);
  };

  return (
    <>
      <CatalogLine header className="mb-2">
        {strings.imports.importFromLink}
      </CatalogLine>
      <TextInput
        value={value}
        onChangeText={setValue}
        autoFocus
        selectTextOnFocus
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        returnKeyType="go"
        onSubmitEditing={confirm}
        accessibilityLabel={strings.imports.playlistLink}
        placeholder={strings.imports.linkPlaceholder}
        placeholderTextColor={secondary}
        selectionColor={accent}
        cursorColor={accent}
        numberOfLines={1}
        className={FIELD}
        style={{ height: grid.row, padding: 0 }}
      />
      <Hairline />
      {/* The line is reserved so the actions don't jump when a reason appears. */}
      <Text
        variant="footnote"
        tone="secondary"
        accessibilityLiveRegion="polite"
        style={{ minHeight: CELL * 3, paddingTop: CELL / 2 }}
      >
        {check.ok || check.problem === "empty" ? "" : playlistLinkReason(check.problem, language)}
      </Text>
      <View className="flex-row justify-end" style={{ gap: CELL * 3 }}>
        <TextButton label={strings.imports.cancel} onPress={() => finish(null)} />
        <TextButton label={strings.imports.continue} onPress={confirm} disabled={!check.ok} />
      </View>
    </>
  );
}

// ---------------------------------------------------------------------------
// Import card: what the playlist is, Import or Cancel

const COVER = CELL * 9;

const READING: LinkRead = { status: "reading" };

const openImportCard = (link: PlaylistLink): void => {
  openOverlay({
    label: currentLocalisation().strings.imports.importPlaylist,
    render: (close) => <ImportCard link={link} close={close} />,
  });
};

/**
 * Reads [link] as it opens (again on Try Again) and shows Core's
 * `linkImportView` of it. Closing the card (Cancel) or Try Again stops the
 * read: nothing more is requested.
 */
function ImportCard({ link, close }: { link: PlaylistLink; close: () => void }) {
  const { language, strings } = useLocalisation();
  const [attempt, setAttempt] = useState(0);
  // The answer to an earlier attempt isn't shown: Try Again reads as "reading" at once.
  const [answer, setAnswer] = useState<{ readonly attempt: number; readonly read: LinkRead }>();

  useEffect(() => {
    const controller = new AbortController();
    void readLinkImport(link, controller.signal).then((read) => {
      if (!controller.signal.aborted) setAnswer({ attempt, read });
    });
    return () => controller.abort();
  }, [link, attempt]);

  const read: LinkRead = answer?.attempt === attempt ? answer.read : READING;
  const view = linkImportView(read, language);
  const importIt = () => {
    if (read.status !== "read") return;
    close();
    void saveLinkImport(read.plan).catch((error: unknown) =>
      showError(strings.imports.couldntImportPlaylist, error),
    );
  };

  return (
    <>
      <View style={{ paddingTop: CELL, paddingBottom: CELL * 2 }}>
        <CatalogLine header className="mb-2">
          {link.service === "ytMusic"
            ? strings.imports.importFromYtMusic
            : strings.imports.importFromSpotify}
        </CatalogLine>
        <View style={{ gap: CELL * 1.5 }}>
          <View className="flex-row items-center" style={{ gap: CELL * 1.5 }}>
            {view.name !== null && (
              <Artwork uri={view.artworkUrl ?? undefined} size={COVER} radius={RADIUS.row} />
            )}
            <View className="flex-1" style={{ gap: CELL / 2 }}>
              {view.name !== null && (
                <Text variant="title3" numberOfLines={2}>
                  {view.name}
                </Text>
              )}
              <Text variant="subheadline" tone="secondary" accessibilityLiveRegion="polite">
                {view.line}
              </Text>
              {view.source !== null && (
                <Text variant="footnote" tone="secondary">
                  {view.source}
                </Text>
              )}
            </View>
          </View>
          {view.note !== null && (
            <Text variant="footnote" tone="secondary">
              {view.note}
            </Text>
          )}
        </View>
      </View>
      <View className="flex-row items-center justify-end" style={{ gap: CELL * 3 }}>
        <TextButton label={strings.imports.cancel} onPress={close} />
        {view.retry && (
          <TextButton label={strings.imports.tryAgain} onPress={() => setAttempt((n) => n + 1)} />
        )}
        {view.canImport && <TextButton label={strings.imports.import} onPress={importIt} />}
      </View>
    </>
  );
}
