import { useRenderCost } from "@/lib/renderCost";
import { useLocalisation } from "@/localisation/localisation";
import { activeTiming, beginTiming, timingSurfaceCommitted } from "@/lib/timing";
import IconDotsVertical from "@tabler/icons-react-native/IconDotsVertical";
import {
  currentEntry,
  MOTION_MS,
  NOW_PLAYING_FOOTER_SLOTS,
  NOW_PLAYING_TRANSPORT_SLOTS,
  isUnsearchedTrackId,
  nowPlayingPageSwipesEnabled,
  nowPlayingRelatedSwipeEnabled,
  nowPlayingRelatedMount,
  nowPlayingSlotRunsSongMenu,
  nowPlayingSlotShow,
  nowPlayingSongMenuShow,
  groundTops,
  topButtonInk,
  type NowPlayingSlotSong,
} from "@wave/core";
import type { ComponentRef, ReactNode } from "react";
import {
  Activity,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, {
  LayoutAnimationConfig,
  useAnimatedProps,
  useEvent,
  useReducedMotion,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL, grid } from "@/catalog/grid";
import { BACKDROP } from "@/chrome/chrome";
import { usePreviewBarRoom } from "@/chrome/previewBarRoom";
import { IconButton } from "@/components/IconButton";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { NativeCover } from "@/glass/waveGlass";
import { CoveredByNowPlaying } from "@/lib/screenSight";
import { fingerDown } from "@/lib/backgroundWork";
import { Crossfade } from "@/motion/Crossfade";
import { endFlight, startFlight } from "@/motion/flight";
import { MotionPresence } from "@/motion/MotionPresence";
import { NativeVisibilitySurface } from "@/native/NativeVisibilitySurface";

import { useCardsShownWhile } from "@/overlay/overlay";
import { useIsSelecting } from "@/selection/selection";
import { useAlbumFlightAloft } from "./albumFlight";
import { useNowPlayingBack } from "./useNowPlayingBack";
import { endSelectionIn } from "@/selection/selection";
import { useRenderCount } from "@/perf/perf";
import type { TrackDetails } from "@wave/client";
import { openPlayingActions } from "@/playback/ActionsMenu";
import { queueState } from "@/playback/Queue";
import { useClosedCatchUpWaitsFor, useFollowWhileShown } from "./closedFollow";
import { playbackState, type PlaybackState } from "@/playback/Player";
import { LyricCardLayer } from "@/share/LyricCardLayer";
import { useLyricCardShown } from "@/share/lyricCard";
import { useSongShareShown } from "@/share/songShare";
import { shareNowPlaying } from "@/share/songShare";
import { moveSavedNowPlayingButton, useNowPlayingButtons } from "@/settings/nowPlayingButtons";
import { showNowPlayingEditHint } from "@/settings/nowPlayingEditHint";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { useThemeColor } from "@/theme/useThemeColor";

import { Background, useBackgroundColors, type GroundColors } from "./Background";
import { useDimming } from "@/motion/useDimming";
import { CloseHandle, TopGlyph } from "./CloseHandle";
import { NowPlayingSelectionChrome } from "./NowPlayingSelectionChrome";
import { DismissArea } from "./DismissArea";
import {
  useDownloadedFile,
  type LibraryFile,
  useNowPlayingGround,
  useNowPlayingPalette,
  usePlayingYtSong,
  playingTrackDetails,
  useTrackDetails,
} from "./hooks";
import { LyricsView } from "./LyricsView";
import { MiniCopies } from "./MiniCopies";
import {
  ArrivingGround,
  ArrivingHeader,
  ArrivingPart,
  ContainerHairline,
  ContainerShadow,
  DimmedBehind,
  PagesTurned,
  playerContent,
  useMorphContainer,
  usePlayerDraws,
} from "./playerMorph";
import { PlayerView } from "./PlayerView";
import { LYRICS_FLIGHT, playerParts, setPlayerInFront } from "./playerCarry";
import { PlayerOrLyrics } from "./PlayerOrLyrics";
import { PlayingFrom } from "./PlayingFrom";
import { PartyPill } from "@/party/PartyPill";
import { PartyCoverScreen } from "@/party/party";
import { QueueHeader, UpNextList } from "./QueueView";
import { usePlayingVideoId } from "./relatedSongs";
import { RelatedPanel } from "./RelatedPanel";
import { RelatedView } from "./RelatedView";
import {
  QueueEdgeMark,
  RelatedRiseArea,
  ScreenPage,
  useScreenPages,
  type RelatedRise,
} from "./ScreenPages";
import { Scrubber } from "./Scrubber";
import { usePlayheadSource } from "./playhead";
import {
  backOnUi,
  noteUiTap,
  pressFollowsUiTap,
  nowPlayingContentCommitted,
  onNowPlayingHidden,
  resizeNowPlaying,
  sheetHeight,
  sheetOffset,
  sheetTouchEdge,
  useNowPlayingShown,
  useNowPlayingSettled,
} from "./sheet";
import { onRelatedOpened } from "./openRelated";
import { useNowPlayingView } from "./panelsTurned";
import { onPartyQrRequested } from "@/party/revealPartyQr";
import { onPlayingLyricsRequested, showPlayingLyrics } from "./openLyrics";
import { EditSlot, SlotButton, SlotDragPreview, SlotPlace, type SlotContext } from "./SlotButtons";
import { useNowPlayingSlotDrag } from "./slotDrag";
import { useWarmPanes } from "./useWarmPanes";
import { usePlayingSongMenu } from "./songMenuSlots";
import { Transport } from "./Transport";
import {
  nowPlayingSongLookup,
  songActionFailed,
  usePlayingSongTarget,
  usePreparePlayingSong,
} from "./playingSong";

type Item = NonNullable<PlaybackState["item"]>;

/**
 * The Queue screen: what's playing in the drag-to-dismiss area, then the
 * list, at the page's full height. While the sheet is open the native page
 * keeps a viewport ready, including its gestures. Closing the sheet suspends
 * the list's effects and subscriptions until the next opening.
 */
const QueuePane = memo(function QueuePane({
  item,
  active,
  visible,
  ground,
  top,
  onShowPlayer,
}: {
  item: Item;
  active: boolean;
  visible: boolean;
  ground: GroundColors;
  /** Where the page sits on the sheet: the list's sticky bar draws the ground there. */
  top: number;
  onShowPlayer: () => void;
}) {
  return (
    <View className="flex-1">
      <DismissArea>
        <QueueHeader item={item} onShowPlayer={onShowPlayer} visible={visible} />
      </DismissArea>
      <UpNextList
        active={active}
        visible={visible}
        bottomInset={CELL * 2}
        ground={ground}
        paneTop={top}
      />
    </View>
  );
});

const PLAYER_AREA = { flex: 1, paddingTop: CELL } as const;

/**
 * The player view. It stays laid out behind the Queue. While
 * Lyrics shows or Related covers it,
 * it follows nothing (links, the route, the star). While Now Playing is
 * closed it shows (out of sight) and follows the playing track, so an open's
 * first frame is right.
 */
const PlayerPane = memo(function PlayerPane({
  item,
  details,
}: {
  item: Item;
  details: TrackDetails | null;
}) {
  return (
    <RelatedRiseArea style={{ flex: 1 }}>
      <DismissArea style={PLAYER_AREA}>
        <PlayerView item={item} details={details} />
      </DismissArea>
    </RelatedRiseArea>
  );
});

/**
 * The scrubber, transport and footer. No margin over them: the scrubber's own touch box is the
 * air over its bar, so the album line sits close to it (#1707).
 */
const CONTROLS = { gap: CELL * 2 } as const;

/** Edit mode's look for everything but the slots and Done. */

/** The ⋮ opens the playing song's full card: no action leaves it for being in a slot (story 37a). */
const openFullPlayingCard = (): void => openPlayingActions("full");

/** Done sits on the side margin, where the header's icons draw their glyphs. */
const DONE = { marginRight: 12 } as const;
const HEADER = {
  flex: 1,
  flexDirection: "row",
  alignItems: "center",
  justifyContent: "space-between",
} as const;
const EDIT_HEADER = { ...HEADER, justifyContent: "flex-end" } as const;
const FILLS = { flex: 1 } as const;

/** Edit mode's line under the footer. */
const EDIT_NOTE = {
  position: "absolute",
  left: 0,
  right: 0,
  top: "100%",
  marginTop: CELL / 2,
} as const;

/** One of the container's two clips, as large as the window. */
const CLIP = {
  position: "absolute",
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  overflow: "hidden",
} as const;

/** `nativeID` of the screens under Now Playing, which the sheet's cover hides (`NativeCover`). */
const UNDER_NOW_PLAYING = "wave-under-now-playing";

/**
 * Wraps the screens under Now Playing: screen readers skip them while it is
 * up, and their shared Library queries pause (`CoveredByNowPlaying`). Once the
 * sheet settles open over them they aren't drawn, glass included, until it
 * moves again (`NativeCover`).
 */
export function UnderNowPlaying({ children }: { children: ReactNode }) {
  const sharing = useSongShareShown();
  const focus = useAnimatedProps(() => ({
    importantForAccessibility:
      sharing || sheetOffset.get() < sheetHeight.get()
        ? ("no-hide-descendants" as const)
        : ("auto" as const),
  }));
  return (
    <Animated.View
      nativeID={UNDER_NOW_PLAYING}
      collapsable={false}
      style={{ flex: 1 }}
      animatedProps={focus}
    >
      <CoveredByNowPlaying.Provider value>{children}</CoveredByNowPlaying.Provider>
    </Animated.View>
  );
}

/**
 * Now Playing: a sheet over the app, tinted by the artwork. The player view
 * (artwork, title, artist and album) or the Lyrics view sits above the
 * scrubber and transport; the Queue is a screen of its own, a swipe to the
 * right of them (`ScreenPages`), and Related a panel that rises over all of
 * it (`RelatedPanel`). Drag it down or tap the chevron to dismiss it; Back
 * leaves edit mode first, then the Queue or Related.
 *
 * A long press on a slot starts edit mode: all seven slots show outlined
 * (`EditSlot`), a tap on one opens the card that changes it, the rest of the
 * player dims and takes no touches, and the header shows Done.
 *
 * Opening, it grows out of the mini player and closing it goes back into it (`playerMorph.tsx`).
 *
 * It stays mounted out of sight below the screen, following the playing track
 * (its colours, artwork and links) while closed, so opening it only starts the
 * spring and its first frame is already right.
 */
export function NowPlayingSheet() {
  const { strings } = useLocalisation();
  useRenderCount("NowPlayingSheet");
  useRenderCost("NowPlayingSheet");
  // The closed player's catch-up waits for the owner's finger, a native scroll's takeover
  // included: it never renders and draws the player under a scroll, a drag or a hold (#2247).
  useClosedCatchUpWaitsFor(fingerDown);
  usePlayheadSource();
  const insets = useSafeAreaInsets();
  // The Look preview bar floats at the bottom: the action row sits above it.
  const previewBarRoom = usePreviewBarRoom();
  const { height } = useWindowDimensions();
  const shown = useNowPlayingShown();
  const songSharing = useSongShareShown();
  const lyricSharing = useLyricCardShown();
  // Keep the sheet mounted while playback exists. Closed, it catches up with the playing song
  // once playback is quiet, so an open finds it drawn (`closedFollow.ts`, #2237).
  useEffect(() => playingTrackDetails.start(), []);
  const playing = useSyncExternalStore(
    playbackState.subscribe,
    () => playbackState.get().item !== null,
  );
  const item = useFollowWhileShown(
    playbackState.subscribe,
    () => playbackState.get().item,
    shown,
    playing,
  );
  const trackId = useFollowWhileShown(
    queueState.subscribe,
    () => currentEntry(queueState.get())?.trackId ?? null,
    shown,
    playing,
  );
  const details = useTrackDetails(trackId, shown);
  const ytSong = usePlayingYtSong(trackId, shown);
  const songTarget = usePlayingSongTarget(trackId, ytSong);
  const settled = useNowPlayingSettled();
  usePreparePlayingSong(songTarget, shown, settled);
  const palette = useNowPlayingPalette(trackId, details, shown);
  const [view, setView] = useNowPlayingView();
  const ytMusic = useYtMusicEnabled();
  const showPlayer = useCallback(() => setView("player"), [setView]);
  // The player and the Queue, side by side; the Queue mounts as `useWarmPanes` says.
  // Related rises over them.
  const warm = useWarmPanes(shown, settled);
  const pages = useScreenPages(warm.queue && shown && item !== null);
  const still = useReducedMotion();
  const { move } = pages.turn;
  const { screen, editing, page, turning, send } = pages;
  const dimStyle = useDimming(editing);
  // Lyrics and the Queue set text all down the ground; the player only from its title.
  const nowPlayingGround = useNowPlayingGround(palette, view === "lyrics" || screen !== "player");
  const ground = useBackgroundColors(nowPlayingGround, shown);
  // The top buttons sit on the artwork's colour as it is: the text ink, or the ground's where
  // that reads better (a light cover in dark mode), never the primary colour (#1770). They
  // read over both corners, and while the ground crossfades on the colours fading out and in.
  const [textInk, groundInk] = useThemeColor(["foreground", "background"]);
  const { base, incoming } = ground.layers;
  const tops = [...groundTops(base), ...(incoming === null ? [] : groundTops(incoming))];
  const topInk = topButtonInk(tops, [textInk, groundInk]);
  // Related needs YouTube Music: turned off, it goes in this render, ahead of
  // the effect that takes the screens back to the player.
  // Settled, Related covers the pages: what is under it rests until it moves.
  const covered = ytMusic && screen === "related" && !pages.relatedMoving;
  // Related's panel and contents wait mounted below the sheet while the panes are warm, so a
  // drag up moves them, loading look laid out, from its first frame instead of after a mount
  // reaches the screen (#2247). Its reads start with the drag or on Related, and stay while its
  // panel leaves.
  const related = nowPlayingRelatedMount({
    screen,
    moving: pages.relatedMoving,
    warm: warm.related,
    ytMusic,
    playing: item !== null,
  });
  const relatedShowing = related.reads;
  // The page gestures sit under Related's carousel, so they must stand down while it shows.
  const pageSwipesEnabled = nowPlayingPageSwipesEnabled({ screen, editing }) && !relatedShowing;
  // A drag up on the player raises Related. It doesn't wait on `relatedShowing`: the drag
  // itself draws the panel, which turns the page swipes off under the finger.
  const { panel, relatedRiseBegan, relatedRiseEnded } = pages;
  const riseEnabled = nowPlayingRelatedSwipeEnabled({
    screens: { screen, editing },
    ytMusic,
    playing: item !== null,
  });
  const rise = useMemo<RelatedRise>(
    () => ({ enabled: riseEnabled, panel, relatedRiseBegan, relatedRiseEnded }),
    [riseEnabled, panel, relatedRiseBegan, relatedRiseEnded],
  );
  const { videoId, findAgain } = usePlayingVideoId(relatedShowing ? trackId : null, ytSong);
  // A settled sheet prepares the Queue behind the native surface.
  // A cold Queue mounts only after a committed request.
  const queueMounted = warm.queue || (shown && (screen === "queue" || page === "queue" || turning));
  const playerPageInSight = !covered;
  const leaveQueue = useCallback(() => void send({ type: "headerTap" }), [send]);
  // Where the pages sit on the sheet, for the Queue's sticky bar.
  const [pagesTop, setPagesTop] = useState(0);
  useLayoutEffect(() => {
    if (shown) nowPlayingContentCommitted();
  }, [shown]);
  // The first open on this phone says the screen is editable.
  useEffect(() => showNowPlayingEditHint(shown), [shown]);
  useLayoutEffect(() => {
    if (screen !== "queue") return;
    const active = activeTiming();
    if (active?.kind === "queue") timingSurfaceCommitted(active.id);
  }, [screen]);
  useLayoutEffect(() => {
    const active = activeTiming();
    if (
      active !== null &&
      ((screen === "related" && active.kind === "relatedOpen") ||
        (screen !== "related" && active.kind === "relatedClose"))
    )
      timingSurfaceCommitted(active.id);
  }, [screen]);
  // A streamed song downloaded since it was queued: Lyrics reads its file, as for a Library song.
  const downloaded = useDownloadedFile(ytSong, shown);
  const lyricsFile: LibraryFile | null =
    details === null ? (downloaded ?? null) : { id: details.id, path: details.path };
  // A non-D song's search waits until the Library is read: a song with a file reads it instead.
  const nonDTrackId = lyricsFile === null && downloaded !== undefined ? trackId : null;

  useEffect(() => resizeNowPlaying(height), [height]);

  // Every open starts on the player, unless its playing-song card asked for Lyrics.
  useEffect(
    () =>
      onNowPlayingHidden(() => {
        endSelectionIn("nowPlaying");
        endFlight(LYRICS_FLIGHT);
        setView("player");
        send({ type: "closed" });
      }),
    [send, setView],
  );
  useEffect(
    () =>
      onPartyQrRequested(() => {
        showPlayer();
        if (screen !== "player") send({ type: "show", screen: "player" });
      }),
    [screen, send, showPlayer],
  );
  // Related controls ask the sheet to show its Related screen.
  useEffect(() => onRelatedOpened(() => void send({ type: "show", screen: "related" })), [send]);
  // Related needs YouTube Music: turned off, the player comes back.
  useEffect(() => {
    if (!ytMusic && (screen === "related" || pages.relatedMoving)) send({ type: "ytMusicOff" });
  }, [ytMusic, screen, pages.relatedMoving, send]);
  // The Queue is the playing song's: with nothing playing, the player shows.
  const nothingPlaying = item === null;
  useEffect(() => {
    if (nothingPlaying) send({ type: "show", screen: "player" });
  }, [nothingPlaying, send]);

  useNowPlayingBack(shown, send);

  // The mini player's pill grows into the player and back (`playerMorph.tsx`, #3267). Which
  // touches are the sheet's follows the UI thread too (`PlayerSurface`).
  const container = useMorphContainer();
  usePlayerDraws(view === "player" && screen === "player", screen === "player");

  // The Queue slot's button and the edge mark open the Queue screen (a swipe times its own open).
  const tapQueue = () => {
    "worklet";
    noteUiTap("queue");
    move("queue", still);
  };
  const openQueue = (event: import("react-native").GestureResponderEvent) => {
    if (pressFollowsUiTap("queue", event.nativeEvent.timestamp)) return;
    if (item === null) return;
    if (screen !== "queue") beginTiming("queue", "Queue");
    send({ type: "show", screen: "queue" });
  };
  const startEditing = useCallback(() => void send({ type: "edit" }), [send]);
  const toggleLyrics = useCallback(() => {
    if (view !== "lyrics" && songTarget !== null)
      void nowPlayingSongLookup.acquire(songTarget).catch(songActionFailed);
    // Not from a sheet on its way in, nor from under another screen: nothing to carry from there.
    if (view !== "lyrics" && settled && screen === "player")
      startFlight(LYRICS_FLIGHT, { ms: MOTION_MS.coverToLyrics, parts: playerParts([0, 0.85]) });
    setView(view === "lyrics" ? "player" : "lyrics");
  }, [screen, setView, settled, songTarget, view]);
  const openLyricsFromCard = useCallback(() => {
    showPlayingLyrics(
      screen,
      view === "lyrics",
      () => send({ type: "show", screen: "player" }),
      toggleLyrics,
    );
  }, [screen, send, toggleLyrics, view]);
  useEffect(() => onPlayingLyricsRequested(openLyricsFromCard), [openLyricsFromCard]);
  const playerInFront = shown && settled && screen === "player" && view === "player";
  useLayoutEffect(() => {
    setPlayerInFront(playerInFront);
    return () => setPlayerInFront(false);
  }, [playerInFront]);
  const share = () => {
    if (item === null) return;
    shareNowPlaying(
      {
        title: item.title ?? strings.playbackText.unknownTitle,
        artist: item.artist ?? strings.playbackText.unknownArtist,
        album: item.album,
        artworkUri: item.artworkUri ?? undefined,
        palette,
      },
      trackId,
      ytSong,
    );
  };
  const buttons = useNowPlayingButtons();
  // The playing song's card, read while a slot runs one of its entries (Magic Queue, Go to).
  const slotMenu = usePlayingSongMenu(
    trackId,
    ytSong,
    shown &&
      buttons.some(
        (action) => action !== null && (nowPlayingSlotRunsSongMenu(action) || action === "delete"),
      ),
  );
  const slotContext: SlotContext = {
    trackId,
    ytSong,
    title: item?.title ?? strings.playbackText.unknownTitle,
    lyricsShown: view === "lyrics",
    toggleLyrics,
    queueShown: screen === "queue",
    openQueue,
    tapQueue: pages.prepared ? tapQueue : undefined,
    share,
    edit: startEditing,
    runSongMenu: slotMenu.run,
  };
  const slotSong: NowPlayingSlotSong =
    item === null
      ? "nothing"
      : trackId !== null && isUnsearchedTrackId(trackId)
        ? "unsearched"
        : "song";
  const applySlotMove = useCallback(
    (from: number, to: number) => moveSavedNowPlayingButton(from, to),
    [],
  );
  // The sheet the dragged slot's preview is drawn in, and the slots are measured against.
  const sheet = useRef<ComponentRef<typeof View>>(null);
  const contentRef = useCallback((content: ComponentRef<typeof View> | null) => {
    sheet.current = content;
    playerContent(content);
  }, []);
  const slotDrag = useNowPlayingSlotDrag(applySlotMove, sheet);
  // A slot's button; null while the slot is None or its action hides for what's on.
  // In edit mode every slot shows, outlined, and opens its card instead.
  const slotButton = (slot: number) => {
    const action = buttons[slot] ?? null;
    const place = (face: string, button: ReactNode) => (
      <SlotPlace key={slot} face={face} moving={shown && !still}>
        {button}
      </SlotPlace>
    );
    if (editing) return place("edit", <EditSlot slot={slot} action={action} drag={slotDrag} />);
    const show =
      action === null ? "hidden" : nowPlayingSlotShow(action, slotSong, slotMenu.actions);
    if (action === null || show === "hidden") return null;
    return place(action, <SlotButton action={action} off={show === "off"} context={slotContext} />);
  };
  // What edit mode dims: it shows through, takes no touches and screen readers skip it.
  const dimmed = {
    style: dimStyle,
    pointerEvents: editing ? "none" : "auto",
    importantForAccessibility: editing ? "no-hide-descendants" : "auto",
    accessibilityElementsHidden: editing,
  } as const;
  // The footer's buttons, spread evenly; an empty slot leaves the row.
  const footer = Array.from({ length: NOW_PLAYING_FOOTER_SLOTS }, (_, slot) =>
    slotButton(slot),
  ).filter((button) => button !== null);
  const songMenu = nowPlayingSongMenuShow(slotSong);
  const handlesBack =
    shown &&
    settled &&
    screen !== "related" &&
    !turning &&
    !editing &&
    !relatedShowing &&
    view === "player" &&
    !songSharing &&
    !lyricSharing;

  return (
    <PlayerSurface handlesBack={handlesBack} turn={pages.turn}>
      <DimmedBehind />
      <ContainerShadow top={container.top} bottom={container.bottom} />
      <Animated.View style={[CLIP, container.top]}>
        {/*
         * Opaque and settled over the screens under it, the sheet stops their drawing (#721). It
         * moves with the container's edge, so they are drawn from the first frame it leaves.
         */}
        <NativeCover
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
          coveredNativeId={UNDER_NOW_PLAYING}
          settled={settled}
        />
        <Animated.View style={[CLIP, container.bottom]}>
          <Animated.View
            ref={contentRef}
            collapsable={false}
            // Out of sight, screen readers skip it.
            style={[StyleSheet.absoluteFill, container.content]}
            importantForAccessibility={songSharing ? "no-hide-descendants" : "auto"}
            accessibilityElementsHidden={songSharing}
          >
            {/* The sheet's ground and content: what its selection bar's glass shows through. */}
            <View
              nativeID={BACKDROP.nowPlaying}
              collapsable={false}
              style={StyleSheet.absoluteFill}
            >
              <ArrivingGround>
                <Background colors={ground} />
              </ArrivingGround>
              <View
                className="flex-1"
                importantForAccessibility={
                  lyricSharing || screen === "related" ? "no-hide-descendants" : "auto"
                }
                accessibilityElementsHidden={screen === "related"}
                style={{
                  paddingTop: insets.top,
                  paddingBottom: insets.bottom + CELL * 2 + previewBarRoom,
                  paddingHorizontal: grid.margin,
                }}
              >
                <DismissArea
                  // Over the pages: riding down with the container, its buttons still take a tap.
                  style={{
                    zIndex: 1,
                    marginHorizontal: -grid.margin,
                    paddingHorizontal: grid.margin - 12,
                  }}
                >
                  <ArrivingHeader className="flex-row" style={{ height: CELL * 7 }}>
                    {/* In edit mode the header holds only Done, at the right; a drag down still closes. */}
                    <Crossfade
                      active={shown}
                      swapKey={editing ? "edit" : "play"}
                      duration={MOTION_MS.tabSwitch}
                      style={editing ? EDIT_HEADER : HEADER}
                    >
                      {editing ? (
                        <TextButton
                          label={strings.playbackText.doneEditing}
                          onPress={() => void send({ type: "done" })}
                          ink={topInk}
                          style={DONE}
                        />
                      ) : (
                        <>
                          <CloseHandle label={strings.playbackText.closeNowPlaying} ink={topInk} />
                          <PlayingFrom
                            ink={topInk}
                            showing={screen === "player" && view === "player"}
                          />
                          {/* A party running: its pill, the requests waiting (#48). */}
                          <PartyPill
                            ink={topInk}
                            showing={
                              screen === "queue" ? "queue" : view === "lyrics" ? "lyrics" : "cover"
                            }
                            openQueue={() => send({ type: "show", screen: "queue" })}
                          />
                          {/* The playing song's card, anchored here; off while an unsearched entry's search runs. */}
                          {songMenu !== "hidden" && (
                            <IconButton
                              icon={IconDotsVertical}
                              renderIcon={(color) => (
                                <TopGlyph icon={IconDotsVertical} color={color} />
                              )}
                              ink={topInk}
                              label={strings.playbackText.songMenu}
                              disabled={songMenu === "off"}
                              opensMenu
                              onPress={openFullPlayingCard}
                            />
                          )}
                        </>
                      )}
                    </Crossfade>
                  </ArrivingHeader>
                </DismissArea>

                <View
                  className="flex-1"
                  onLayout={(event) => setPagesTop(event.nativeEvent.layout.y)}
                >
                  <PagesTurned value={pages.position}>
                    {item !== null && queueMounted && (
                      <ScreenPage screen="queue" pages={pages} swipes={pageSwipesEnabled}>
                        <Activity
                          mode={shown && !covered ? "visible" : "hidden"}
                          name={strings.playbackText.queue}
                        >
                          <ArrivingPart when="screen" style={{ flex: 1 }}>
                            <QueuePane
                              active={page === "queue" || turning}
                              visible={screen === "queue"}
                              item={item}
                              ground={ground}
                              top={pagesTop}
                              onShowPlayer={leaveQueue}
                            />
                          </ArrivingPart>
                        </Activity>
                      </ScreenPage>
                    )}
                    {/*
                     * The player's page: a swipe to the left anywhere but the scrubber brings the Queue,
                     * and a drag up anywhere but the lyrics themselves raises Related (`RelatedRiseArea`).
                     */}
                    <ScreenPage
                      screen="player"
                      pages={pages}
                      swipes={pageSwipesEnabled && item !== null}
                      rise={rise}
                    >
                      <Animated.View className="flex-1" {...dimmed}>
                        <Crossfade
                          active={shown}
                          swapKey={item === null ? "nothing" : "playing"}
                          style={FILLS}
                        >
                          {item === null ? (
                            <DismissArea style={{ flex: 1 }}>
                              <View className="flex-1 items-center justify-center">
                                <Text variant="subheadline" tone="secondary">
                                  {strings.playbackText.nothingIsPlaying}
                                </Text>
                              </View>
                            </DismissArea>
                          ) : (
                            // Hidden while Related covers it, Lyrics stays open but follows no
                            // playhead, and Back goes to the screens first.
                            <PlayerOrLyrics
                              view={view}
                              inSight={playerPageInSight}
                              lyricsName={strings.playbackText.lyrics}
                              lyrics={
                                <ArrivingPart when="screen" style={{ flex: 1 }}>
                                  <LyricsView
                                    file={lyricsFile}
                                    nonDTrackId={nonDTrackId}
                                    item={item}
                                    palette={palette}
                                    gradient={nowPlayingGround.stops}
                                    inSight={shown && screen === "player" && view === "lyrics"}
                                    onShowPlayer={showPlayer}
                                  />
                                </ArrivingPart>
                              }
                              player={
                                <PartyCoverScreen
                                  value={shown && view === "player" ? screen : null}
                                >
                                  <PlayerPane item={item} details={details} />
                                </PartyCoverScreen>
                              }
                            />
                          )}
                        </Crossfade>
                      </Animated.View>

                      <RelatedRiseArea>
                        <DismissArea style={CONTROLS}>
                          <ArrivingPart when="scrubber">
                            <Animated.View {...dimmed}>
                              <Scrubber />
                            </Animated.View>
                          </ArrivingPart>
                          <Transport
                            left={slotButton(NOW_PLAYING_TRANSPORT_SLOTS.left)}
                            right={slotButton(NOW_PLAYING_TRANSPORT_SLOTS.right)}
                            editing={editing}
                          />
                          {/*
                           * The five footer slots (Settings › Layout's Now Playing editor). Empty, the row keeps
                           * its height, so the transport stays put. The song controls share one lookup
                           * after settlement or their own early tap.
                           */}
                          <ArrivingPart when="foot">
                            <View
                              className={`flex-row items-center ${footer.length === 1 ? "justify-center" : "justify-between"}`}
                              style={{ minHeight: CELL * 6 }}
                            >
                              <LayoutAnimationConfig skipEntering>{footer}</LayoutAnimationConfig>
                            </View>
                            {/* Under the slots, in the sheet's bottom margin, so nothing above it moves. */}
                            <MotionPresence shown={editing} fades style={EDIT_NOTE}>
                              <Text
                                variant="caption"
                                tone="secondary"
                                className="text-center"
                                numberOfLines={1}
                              >
                                {strings.playbackText.tapASlotToChooseItsAction}
                              </Text>
                            </MotionPresence>
                          </ArrivingPart>
                        </DismissArea>
                      </RelatedRiseArea>
                      {item !== null && (
                        <ArrivingPart
                          when="foot"
                          pointerEvents="box-none"
                          style={StyleSheet.absoluteFill}
                        >
                          <QueueEdgeMark
                            shown={!editing}
                            front={shown && screen === "player"}
                            onPress={openQueue}
                            tapQueue={slotContext.tapQueue}
                          />
                        </ArrivingPart>
                      )}
                    </ScreenPage>
                  </PagesTurned>
                </View>
              </View>
              {item !== null && related.panel && (
                <ArrivingPart
                  when="screen"
                  pointerEvents="box-none"
                  style={StyleSheet.absoluteFill}
                >
                  <RelatedPanel pages={pages} ground={ground}>
                    {related.contents && (
                      <RelatedView
                        item={item}
                        // Until the drag, the loading look: nothing is read from YouTube Music.
                        videoId={relatedShowing ? videoId : undefined}
                        findAgain={findAgain}
                        pages={pages}
                      />
                    )}
                  </RelatedPanel>
                </ArrivingPart>
              )}
              <MiniCopies />
            </View>
            {/* While one of its lists is selecting: the selection's heading and bar, over everything. */}
            <NowPlayingSelectionChrome ground={ground} />
            {/* The lyrics card's preview, over the whole sheet (Share in the Lyrics view). */}
            <LyricCardLayer />
            {slotDrag.dragging !== null && (
              <SlotDragPreview drag={slotDrag} action={buttons[slotDrag.dragging] ?? null} />
            )}
          </Animated.View>
        </Animated.View>
        <ContainerHairline bottom={container.bottom} />
      </Animated.View>
    </PlayerSurface>
  );
}

/** Keep overlay and selection subscriptions off the full sheet. */
function PlayerSurface({
  turn,
  handlesBack,
  children,
}: {
  turn: ReturnType<typeof useScreenPages>["turn"];
  handlesBack: boolean;
  children: import("react").ReactNode;
}) {
  // Only a player that handles Back follows the cards: a closed one re-rendered its surface
  // in every long-press menu's first frame (#2239).
  const cardsShown = useCardsShownWhile(handlesBack);
  const selecting = useIsSelecting("nowPlaying");
  const leaving = useAlbumFlightAloft();
  const { back } = turn;
  const still = useReducedMotion();
  const nativeBack = useEvent(() => {
    "worklet";
    if (back(still) === "close") backOnUi();
  }, ["onSurfaceBack", "topSurfaceBack"]);
  return (
    <NativeVisibilitySurface
      style={StyleSheet.absoluteFill}
      handlesBack={handlesBack && !selecting && !cardsShown && !leaving}
      onSurfaceBack={nativeBack}
      value={sheetOffset}
      boundary={sheetHeight}
      relation="below"
      touchEdge={sheetTouchEdge}
      // Closed, the sheet sits below the screen: drawn there, the first open has it ready.
      drawsHidden
    >
      {children}
    </NativeVisibilitySurface>
  );
}
