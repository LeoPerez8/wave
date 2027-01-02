import { rowIcon } from "@/components/rowIcon";
import { motionDuration, useReducedMotion } from "@/motion/motionDuration";
import Animated from "react-native-reanimated";
import { MotionMark, usePresences, type Presence } from "@/motion/MotionPresence";
import { enterContent } from "@/motion/MotionSlot";
import { MotionSwap } from "@/motion/MotionSwap";
import { RADIUS } from "@wave/core";
import IconCircleArrowDownFilled from "@tabler/icons-react-native/IconCircleArrowDownFilled";
import IconCloudDownload from "@tabler/icons-react-native/IconCloudDownload";
import IconFileOff from "@tabler/icons-react-native/IconFileOff";
import IconStarFilled from "@tabler/icons-react-native/IconStarFilled";
import {
  ICON,
  swipeActionLabels,
  type RowMenuAction,
  type RowSwipeSide,
  DISABLED_COVER_OPACITY,
  disabledTone,
  drawnTextSize,
  leadNameFits,
  leadTitle,
} from "@wave/core";
import * as Haptics from "expo-haptics";
import {
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type Ref,
} from "react";
import {
  useWindowDimensions,
  View,
  type AccessibilityActionEvent,
  type AccessibilityActionInfo,
  type TextStyle,
} from "react-native";

import { Artwork } from "@/catalog/Artwork";
import { CheckSpace, useRowCheck } from "@/catalog/CheckCell";
import { TextButton } from "@/components/TextButton";
import { Text } from "@/components/Text";
import { FOOTNOTE_SIZE, SUBHEADLINE_SIZE, TITLE3_SIZE } from "@/components/textVariants";
import { drawnTextSizes } from "@/native/drawnTextSizes";
import { ExplicitBadge } from "@/catalog/ExplicitBadge";
import {
  CELL,
  compactRowHeight,
  grid,
  LEAD_INSET,
  lengthUnderTitle,
  songRowHeight,
  twoLineRowHeight,
} from "@/catalog/grid";
import { MEMBER_CIRCLE_ROW, MemberCircle } from "@/catalog/MemberCircle";
import { useLocalisation } from "@/localisation/localisation";
import { CHECK_ROOM } from "@/selection/checkClock";
import { usePassedBy } from "@/catalog/passedBy";
import { RankNumber } from "@/catalog/RankNumber";
import { NO_SWIPE, SwipeableRow, swipeAccessibility, type SwipeSide } from "@/catalog/SwipeableRow";
import { usePlayingTitleStyle, WavyUnderline } from "@/catalog/WavyUnderline";
import type { Measurable } from "@/motion/measureRect";
import { Press } from "@/motion/Press";
import { holdSong, useHeldAway } from "@/overlay/heldSong";
import { useRenderCount } from "@/perf/perf";
import { useThemeColor } from "@/theme/useThemeColor";
import { useRowChecked } from "./rowChecks";
import type { SongRowPresentation } from "./songListModel";
import { ROW_GAP, songRowLine } from "./songRowLine";
import { VersionTitle } from "./VersionTitle";

const RowCircleArrowDownFilled = rowIcon(IconCircleArrowDownFilled);
const RowCloudDownload = rowIcon(IconCloudDownload);
const RowFileOff = rowIcon(IconFileOff);
const RowStarFilled = rowIcon(IconStarFilled);

const nativeMenus =
  process.env.EXPO_PUBLIC_WAVE_PERF === "1" && process.env.EXPO_PUBLIC_WAVE_NATIVE_MENUS === "1"
    ? (require("../library/PlaylistReferenceView") as typeof import("../library/PlaylistReferenceView"))
    : null;

export interface SongRowActions {
  readonly summaryMenu?:
    | {
        id: number;
        facts: import("@wave/core").ActionItem;
        select: ((key: string) => void) | undefined;
      }
    | undefined;
  readonly onPress: (key: string) => void;
  /** A finger came down on it: the row may show another song by the time it lifts. */
  readonly onTouched?: ((key: string) => void) | undefined;
  readonly onLongPress?: ((key: string) => void) | undefined;
  /** [action] is the direction's entry, as the row offered it. */
  readonly onSwipe?:
    | ((key: string, side: RowSwipeSide, action: RowMenuAction) => ReturnType<SwipeSide["run"]>)
    | undefined;
  readonly swipeRight?: RowMenuAction | null | undefined;
  readonly swipeLeft?: RowMenuAction | null | undefined;
  /** Remove from Playlist, or from History, takes the row out at once: it slides out as it goes. */
  readonly removes?: boolean | undefined;
  /** Screen-reader actions besides the swipes' (a playlist's Move up), from a stable list. */
  readonly extraActions?: readonly AccessibilityActionInfo[] | undefined;
  readonly onExtraAction?: ((key: string, name: string) => void) | undefined;
  readonly accessibilityHint?: string | undefined;
  /**
   * Controls after the row's pressable part, sliding with it (a playlist's
   * grip, Up Next's remove and grip). Keep the node stable, or the row renders again.
   */
  readonly accessory?: ReactNode;
  /** The width [accessory] takes off the row, in dp; Up Next's two cells when left out. */
  readonly accessoryWidth?: number | undefined;
  /** How much of the row's end its drag handle takes, in dp: no swipe begins there. */
  readonly handleWidth?: number | undefined;
  /** In a collaborative playlist, the initial of who added the song, at the row's end. */
  readonly addedByInitial?: string | undefined;
  /** Their photo, shown in place of [addedByInitial]; null or absent shows the initial. */
  readonly addedByPhotoUrl?: string | null | undefined;
  /** A DJ Jam's song several people's taste brought: the others, stacked after the first. */
  readonly addedByMore?:
    readonly { readonly initial: string; readonly photoUrl: string | null }[] | undefined;
  /**
   * The adder's cell stays where no one shows (an Up Next song lined up by hand in a
   * collaborative playlist's queue), so the rows line up.
   */
  readonly reservesAddedBy?: boolean | undefined;
  /**
   * The long press only opens a menu, prepared during the hold (`Press`'s `preparesMenu`, #1611).
   * Settings' Touch sample turns it off: its handler also ends the fill, at the delay.
   */
  readonly preparesMenu?: boolean | undefined;
}

/** A missing file's glyph, in the cell it takes from the title. */
const FILE_MARK = 18;
/** The downloaded and starred marks, sized to sit on the artist line's type. */
const STATE_MARK = 14;

const NO_ACTIONS: readonly AccessibilityActionInfo[] = [];
/**
 * The trailing column: the length's width, which grows with its text; a ranking's compact plays ("5×") from that width,
 * growing for a long count or a large font instead of clipping; or a wider label.
 */
const TRAILING = {
  length: (fontScale: number) =>
    ({ width: CELL * 5 * Math.max(1, fontScale), textAlign: "right" }) as const,
  count: () => ({ minWidth: CELL * 5, textAlign: "right" }) as const,
  wide: () => ({ minWidth: CELL * 9, textAlign: "right" }) as const,
};
/** The place of what is in the held song's menu. */
const AWAY = { opacity: 0 } as const;
const LINE_GAP = { gap: ROW_GAP } as const;
/** Search's lead song's cover (#2372): 72dp. */
const LEAD_COVER = CELL * 9;
const LEAD_GAP = CELL * 2;
/** The empty part of a line above its capitals and under its last baseline. */
const LINE_TRIM = LEAD_INSET;
/**
 * The lead's text beside its cover: centred on it when shorter. The trim hangs past the cover into the row's own inset (a list clips past the row), so
 * the capitals line up with its top edge when the text is as tall or taller.
 */
const LEAD_TEXT = { minHeight: LEAD_COVER + LINE_TRIM * 2, marginVertical: -LINE_TRIM } as const;
/** A title's tone: quieter on a row that can't play as it stands. */
const titleTone = (
  props: Pick<SongRowPresentation, "fileNotFound" | "fadedCover" | "dimmed">,
): "secondary" | "foreground" =>
  props.fileNotFound || props.fadedCover || props.dimmed ? "secondary" : "foreground";
/** How the lead's name is set: Title 3, or Body for one that needs more room. */
type LeadName = { readonly variant: "title3" | "body"; readonly lines: number };
/** What `VersionTitle` judges a one-line title by. */
type TitleRoom = { readonly fontScale: number; readonly room: number };

/**
 * The width a row's title has in a window [width] wide, from what the row draws beside it, in a
 * row between the page's margins; `VersionTitle` takes off the list's own inset (`RowInsetContext`).
 */
const titleRoom = (
  props: SongRowPresentation & SongRowActions,
  width: number,
  fontScale: number,
  checkRoom: number,
): number => {
  const numbered =
    props.leading !== "artwork" && props.leading !== "cover" && props.leading !== "rankedCover";
  let taken =
    grid.margin * 2 +
    (props.accessory === undefined ? 0 : (props.accessoryWidth ?? grid.upNextTrailing));
  taken +=
    (numbered ? grid.stateCell : props.compact ? grid.compactCover : grid.rowCover) + ROW_GAP;
  if (props.leading === "rankedCover") taken += grid.rankCell + ROW_GAP;
  taken += checkRoom;
  if (props.fileNotFoundIcon === "trailing") taken += CELL * 3 + ROW_GAP;
  if (props.explicit) taken += CELL / 2 + STATE_MARK * fontScale;
  if (props.downloadedMark === "title") taken += CELL / 2 + STATE_MARK;
  if (props.trailing && lengthUnderTitle(fontScale)) return width - taken;
  if (props.addedByInitial !== undefined || props.reservesAddedBy)
    taken += MEMBER_CIRCLE_ROW * (1 + (props.addedByMore?.length ?? 0)) + ROW_GAP;
  if (props.trailing) {
    taken += CELL * (props.trailingWidth === "wide" ? 9 : 5) * Math.max(1, fontScale) + ROW_GAP;
    if (props.starred) taken += STATE_MARK + ROW_GAP;
  }
  return width - taken;
};

/** A star or downloaded mark that opens its place in the row; at rest it is the bare glyph. */
const stateMark = (at: Presence | undefined, gap: number, glyph: ReactNode): ReactNode =>
  at?.moving ? (
    <MotionMark at={at} space={STATE_MARK} gap={gap}>
      {glyph}
    </MotionMark>
  ) : (
    at && glyph
  );

/** A download's progress, and what it last was for the way out once the download ends. */
const useLastProgress = (progress: number | null): number => {
  const [last, setLast] = useState(progress ?? 0);
  if (progress !== null && progress !== last) setLast(progress);
  return progress ?? last;
};

/** One memoized song leaf. Its list owns all changing stores and menu planning. */
const coverIdentity = (props: SongRowPresentation) =>
  props.coverArtist
    ? {
        title: props.title,
        artist: props.coverArtist,
        album: props.coverAlbum,
        videoId: props.coverVideo,
      }
    : undefined;

export const SongRow = memo(function SongRow(props: SongRowPresentation & SongRowActions) {
  useRenderCount("SongRow");
  const { width, fontScale } = useWindowDimensions();
  const [highlight, tertiary, accent, disabledGlyph] = useThemeColor([
    "highlight",
    "tertiary",
    "accent",
    disabledTone("glyph"),
  ]);
  // An unavailable row draws in the disabled tone (Core's `disabledTone`), not translucent.
  const glyph = (colour: string) => (props.dimmed ? disabledGlyph : colour);
  const { rowKey, onPress, onLongPress, onSwipe, swipeRight, swipeLeft, removes } = props;
  const { extraActions = NO_ACTIONS, onExtraAction, onTouched } = props;
  const { language } = useLocalisation();
  const passed = usePassedBy(rowKey);
  const reduced = useReducedMotion();
  // Only a cell that actually displayed this unavailable entry can reveal its recording.
  const [unresolved, setUnresolved] = useState<string | null>(null);
  const missing = props.recycleType === "unavailableEntry";
  if (missing && unresolved !== rowKey) setUnresolved(rowKey);
  else if (!missing && unresolved !== null && unresolved !== rowKey) setUnresolved(null);
  const reveal = !reduced && !missing && unresolved === rowKey;
  const Details = reveal ? Animated.View : View;
  // Its list's selection as it is now, so a check flipping renders this row alone (#2488).
  const checked = useRowChecked(rowKey, props.checked);
  const { check: checkAt, beside } = useRowCheck(props.selecting ? checked : undefined, rowKey);
  // A downloaded recording's key becomes its library song's, and the row is still the same song's.
  const owner = props.oneLine ? (props.coverVideo ?? rowKey) : rowKey;
  const lead = props.leading === "lead";
  const marks = usePresences(owner, {
    star: !lead && props.starred,
    title: !lead && props.downloadedMark === "title",
    line: !lead && props.downloadedMark === "secondLine",
    bar: !lead && props.progress !== null,
  });
  const progress = useLastProgress(props.progress);
  const press = useCallback(() => onPress(rowKey), [onPress, rowKey]);
  const preparesMenu = props.preparesMenu ?? true;
  // A menu prepared during the hold (#1611) gets its haptic from `Press`; any other at the delay.
  // What a held row's menu takes from it (`heldSong`): the parts as drawn, while it shows this song.
  const showing = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    showing.current = rowKey;
  }, [rowKey]);
  const coverView = useRef<ComponentRef<typeof View>>(null);
  const titleView = useRef<ComponentRef<typeof View>>(null);
  const lineView = useRef<ComponentRef<typeof Text>>(null);
  const shownCover = useRef<string | undefined>(undefined);
  const coverReady = useCallback((uri: string | undefined) => {
    shownCover.current = uri;
  }, []);
  const [held, setHeld] = useState<string | null>(null);
  const away = useHeldAway(held);
  const leaves = !props.dimmed && !props.fadedCover && !props.fileNotFound;
  const { title, secondLine } = props;
  const titleColour = props.playing ? highlight : undefined;
  const longPress = useCallback(() => {
    if (leaves && motionDuration(1) > 0) {
      const at = (view: { readonly current: Measurable | null }) => () =>
        showing.current === rowKey ? view.current : null;
      holdSong({
        cover: shownCover.current,
        title,
        line: secondLine,
        from: {
          cover: { at: at(coverView), radius: lead ? RADIUS.tile : RADIUS.row },
          title: { at: at(titleView), size: SUBHEADLINE_SIZE, colour: titleColour },
          line: { at: at(lineView), size: lead ? SUBHEADLINE_SIZE : FOOTNOTE_SIZE },
        },
        follow: setHeld,
      });
    }
    if (!preparesMenu) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onLongPress?.(rowKey);
  }, [onLongPress, rowKey, preparesMenu, leaves, lead, title, secondLine, titleColour]);
  const extra = useCallback(
    (event: AccessibilityActionEvent) => onExtraAction?.(rowKey, event.nativeEvent.actionName),
    [onExtraAction, rowKey],
  );
  const swipe = useMemo(() => {
    if (onSwipe === undefined) return undefined;
    const side = (
      action: RowMenuAction | null | undefined,
      direction: RowSwipeSide,
    ): SwipeSide | null =>
      action == null
        ? null
        : {
            action,
            ...swipeActionLabels(action, language),
            leaves:
              removes === true &&
              (action === "removeFromPlaylist" ||
                action === "removeFromHistory" ||
                action === "takeOut"),
            run: () => onSwipe(rowKey, direction, action),
          };
    const right = side(swipeRight, "right");
    const left = side(swipeLeft, "left");
    return right === null && left === null ? undefined : { right, left };
  }, [rowKey, onSwipe, swipeRight, swipeLeft, removes, language]);
  const actions =
    swipe === undefined || props.selecting
      ? extraActions.length === 0
        ? {}
        : { accessibilityActions: [...extraActions], onAccessibilityAction: extra }
      : swipeAccessibility(swipe, extraActions, extra);
  if (props.recycleType === "loadingRow")
    return (
      <View
        accessible
        accessibilityLabel={props.accessibilityLabel}
        className="flex-row items-center"
        style={{ height: twoLineRowHeight(fontScale) }}
      >
        <Artwork uri={undefined} size={grid.rowCover} radius={RADIUS.row} />
      </View>
    );
  const cover = props.compact ? grid.compactCover : grid.rowCover;
  const rowHeight = props.compact
    ? compactRowHeight(fontScale)
    : songRowHeight(props.oneLine, fontScale);
  const fileIcon = (
    <RowFileOff size={FILE_MARK} color={tertiary} strokeWidth={ICON.button.stroke} />
  );
  // It moves the cover and the title aside; the length stays put.
  const check = checkAt && <CheckSpace check={checkAt} />;
  // At large text the row's end goes on the second line, the title over all of it (#2741).
  const under = props.trailing && lengthUnderTitle(fontScale);
  const starUnder = props.starUnder || under;
  const star = stateMark(
    marks.star,
    starUnder ? CELL / 2 : ROW_GAP,
    <RowStarFilled size={STATE_MARK} color={glyph(highlight)} />,
  );
  const downloaded = <RowCircleArrowDownFilled size={STATE_MARK} color={glyph(accent)} />;
  const length = props.trailing && (
    <Text
      variant="footnote"
      tone="secondary"
      tabular
      numberOfLines={1}
      // Under the title it needs its cell only to keep the adders' column.
      style={
        under && props.addedByInitial === undefined
          ? undefined
          : TRAILING[props.trailingWidth](fontScale)
      }
    >
      {props.trailingText}
    </Text>
  );
  const adder =
    props.addedByInitial !== undefined ? (
      <View className="flex-row items-center">
        <MemberCircle initial={props.addedByInitial} photoUrl={props.addedByPhotoUrl} />
        {props.addedByMore?.map((person, at) => (
          <MemberCircle key={at} initial={person.initial} photoUrl={person.photoUrl} stacked />
        ))}
      </View>
    ) : (
      props.reservesAddedBy === true && <View style={{ width: MEMBER_CIRCLE_ROW }} />
    );
  const content =
    props.leading === "lead" ? (
      <LeadSong
        {...props}
        check={check}
        beside={beside}
        star={glyph(highlight)}
        downloadedColor={glyph(accent)}
        away={away}
        coverView={coverView}
        lineView={lineView}
        onCoverReady={coverReady}
      />
    ) : null;
  const details = content === null && (
    <Details className="flex-1" {...(reveal ? { entering: enterContent } : {})}>
      {songTitle({
        ...props,
        owner,
        view: titleView,
        away: away.includes("title"),
        line: { fontScale, room: titleRoom(props, width, fontScale, check ? CHECK_ROOM : 0) },
        // A one-line row with no second line keeps its downloaded mark beside the title.
        mark: stateMark(marks.title, 0, downloaded),
      })}
      {/* A one-line row's second line shows only a download, a missing file or, at large text, its length. */}
      {props.secondLine !== "" || !props.oneLine || under ? (
        <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
          {stateMark(marks.line, CELL / 2, downloaded)}
          {starUnder && star}
          <Text
            ref={lineView}
            variant="footnote"
            tone="secondary"
            numberOfLines={1}
            className="flex-1"
            style={away.includes("line") ? AWAY : undefined}
          >
            {props.secondLine}
          </Text>
          {under && adder}
          {under && length}
        </View>
      ) : null}
      {marks.bar && (
        <ProgressBar at={marks.bar} progress={progress} flush={rowHeight === grid.lineRow} />
      )}
    </Details>
  );
  const row = (
    <Press
      accessibilityRole={props.accessibilityRole}
      accessibilityLabel={props.accessibilityLabel}
      accessibilityHint={props.accessibilityHint}
      accessibilityState={
        props.selecting
          ? { disabled: props.disabled, checked }
          : { disabled: props.disabled, selected: props.playing }
      }
      disabled={props.disabled}
      onPress={press}
      onTouchStart={onTouched && (() => onTouched(rowKey))}
      onLongPress={onLongPress === undefined || props.selecting ? undefined : longPress}
      preparesMenu={preparesMenu}
      {...actions}
      // The row's line itself: a view fewer in every row.
      {...(content ? undefined : songRowLine(rowHeight))}
      depth={0.015}
    >
      {content ?? (
        <>
          <Animated.View className="flex-1 flex-row items-center" style={[LINE_GAP, beside]}>
            {check}
            {props.leading === "rankedCover" && (
              <RankNumber rank={props.number} top={props.top} width={grid.rankCell} />
            )}
            {props.leading === "artwork" ||
            props.leading === "cover" ||
            props.leading === "rankedCover" ? (
              <View
                ref={coverView}
                style={{
                  opacity: away.includes("cover")
                    ? 0
                    : props.fadedCover || props.dimmed
                      ? DISABLED_COVER_OPACITY
                      : 1,
                }}
              >
                <Artwork
                  identity={coverIdentity(props)}
                  uri={props.artworkUri}
                  size={cover}
                  radius={RADIUS.row}
                  onReady={coverReady}
                  timed
                  waiting={passed}
                />
              </View>
            ) : !props.fileNotFound && props.number !== undefined ? (
              <RankNumber
                rank={props.number}
                top={props.top}
                small={props.leading === "trackNumber"}
              />
            ) : (
              <View className="items-center" style={{ width: grid.stateCell }}>
                {props.fileNotFound && fileIcon}
              </View>
            )}
            {details}
          </Animated.View>
          {props.fileNotFoundIcon === "trailing" && (
            <View className="items-center" style={{ width: CELL * 3 }}>
              {fileIcon}
            </View>
          )}
          {/* Bare, so a row that isn't a favorite gives its text the star's room. */}
          {props.trailing && !under && star}
          {!under && adder}
          {!under && length}
        </>
      )}
    </Press>
  );
  const menu =
    nativeMenus &&
    preparesMenu &&
    onLongPress &&
    !props.disabled &&
    !props.selecting &&
    !extraActions.length
      ? nativeMenus
      : null;
  // Only a row whose whole Core plan is published ahead of the hold opens the native menu
  // (#2251): a paged Songs or Genre row's. Others keep the React menu, never a partial sheet.
  const target =
    menu && props.summaryMenu ? (
      <menu.NativeSummaryTarget
        songId={props.summaryMenu.id}
        facts={props.summaryMenu.facts}
        starred={props.starred}
        title={props.title}
        description={props.accessibilityLabel}
        onOpen={press}
        onSelect={props.summaryMenu.select ? () => props.summaryMenu?.select?.(rowKey) : undefined}
      >
        {row}
      </menu.NativeSummaryTarget>
    ) : (
      row
    );
  const full =
    props.accessory === undefined ? (
      target
    ) : (
      <View className="flex-row items-center">
        <View className="flex-1">{target}</View>
        {props.accessory}
      </View>
    );
  return swipe === undefined ? (
    full
  ) : (
    <SwipeableRow
      enabled={!props.selecting}
      swipe={props.selecting ? NO_SWIPE : swipe}
      rowKey={rowKey}
      handleWidth={props.handleWidth}
    >
      {full}
    </SwipeableRow>
  );
});

/** The playing row's title: ember, easing to the secondary colour while the network holds it up. */
function PlayingTitle({
  title,
  variant = "subheadline",
  lines = 1,
  style,
}: {
  title: string;
  variant?: LeadName["variant"] | "subheadline";
  lines?: number;
  style?: TextStyle | undefined;
}) {
  const colour = usePlayingTitleStyle();
  return (
    <Text
      verbatim
      animated
      variant={variant}
      weight={500}
      tone="none"
      numberOfLines={lines}
      style={style === undefined ? colour : [colour, style]}
    >
      {title}
    </Text>
  );
}

/**
 * A song row's title and explicit badge: ember and underlined while playing, else in the
 * secondary tone when the row is faded (its file is gone, its cover faded or the row dimmed).
 * [line] is the lead's name's size and lines, or the room any other title keeps its version note
 * in. Called, not mounted: a component of its own would cost every row one more.
 */
function songTitle({
  owner,
  view,
  away = false,
  title,
  playing,
  explicit,
  fileNotFound,
  fadedCover,
  dimmed,
  line: set,
  mark,
}: Pick<
  SongRowPresentation,
  "title" | "playing" | "explicit" | "fileNotFound" | "fadedCover" | "dimmed"
> & {
  owner: string;
  view?: Ref<ComponentRef<typeof View>> | undefined;
  /** Its words are in the held song's menu. */
  away?: boolean;
  line: LeadName | TitleRoom;
  mark?: ReactNode;
}) {
  const tone = titleTone({ fileNotFound, fadedCover, dimmed });
  return (
    <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
      <View ref={view} style={{ flexShrink: 1, opacity: away ? 0 : 1 }}>
        {/* The same words in another ink; the playing one's underline comes and goes with it. */}
        <MotionSwap
          swapKey={playing ? "playing" : tone}
          blend={playing ? "covers" : "uncovers"}
          owner={owner}
        >
          {"lines" in set ? (
            playing ? (
              <PlayingTitle title={title} variant={set.variant} lines={set.lines} />
            ) : (
              <Text
                verbatim
                variant={set.variant}
                weight={500}
                tone={tone}
                numberOfLines={set.lines}
              >
                {title}
              </Text>
            )
          ) : (
            // One line keeps a version note in sight; the lead shows its notes on their own line.
            <VersionTitle
              title={title}
              {...set}
              line={(text, style) =>
                playing ? (
                  <PlayingTitle title={text} style={style} />
                ) : (
                  <Text
                    verbatim
                    variant="subheadline"
                    weight={500}
                    tone={tone}
                    numberOfLines={1}
                    style={style}
                  >
                    {text}
                  </Text>
                )
              }
            />
          )}
          {playing && <WavyUnderline />}
        </MotionSwap>
      </View>
      {explicit && <ExplicitBadge />}
      {mark}
    </View>
  );
}

/** How far the song has downloaded: an accent bar on the separator, under the row's text. */
function ProgressBar({
  at,
  progress,
  flush = false,
}: {
  at: Presence;
  progress: number;
  flush?: boolean;
}) {
  return (
    <MotionMark at={at} tall={2 + (flush ? 0 : CELL / 2)}>
      <View className="bg-separator" style={{ height: 2, marginTop: flush ? 0 : CELL / 2 }}>
        <View
          className="bg-accent"
          style={{ height: 2, width: `${Math.round(progress * 100)}%` }}
        />
      </View>
    </MotionMark>
  );
}

/**
 * Search's lone song shown once as its top result (Core's `searchLeadSong`, #2372): a 72dp
 * cover (a cloud where a song not on the phone has none), its name, the title's notes, the
 * credit, then its kind, state and length. The text is centred on the cover and no taller than
 * it at font scale 1 (#2675): a name too long for one large line steps down to Body, on two
 * lines when no notes follow it. The row sizes itself, so larger text grows past the cover.
 */
function LeadSong({
  check,
  beside,
  star,
  downloadedColor,
  away,
  coverView,
  lineView,
  onCoverReady,
  ...props
}: SongRowPresentation & {
  check: ReactNode;
  beside: ReturnType<typeof useRowCheck>["beside"];
  /** The star's and the downloaded mark's colours, the disabled tone on an unavailable row. */
  star: string;
  downloadedColor: string;
  /** The parts in the held song's menu, by name. */
  away: string;
  coverView: Ref<ComponentRef<typeof View>>;
  lineView: Ref<ComponentRef<typeof Text>>;
  onCoverReady: (uri: string | undefined) => void;
}) {
  const secondary = useThemeColor("secondary");
  const marks = usePresences(props.rowKey, {
    star: props.starred,
    downloaded: props.downloaded,
    bar: props.progress !== null,
  });
  const progress = useLastProgress(props.progress);
  const { width, fontScale } = useWindowDimensions();
  const { name, note } = useMemo(() => leadTitle(props.title), [props.title]);
  const room =
    width -
    grid.margin * 2 -
    LEAD_COVER -
    LEAD_GAP -
    (check ? CHECK_ROOM : 0) -
    (props.explicit ? CELL / 2 + STATE_MARK * fontScale : 0);
  const large = leadNameFits(name, room, drawnTextSize(drawnTextSizes(fontScale), TITLE3_SIZE));
  const cover =
    props.artworkUri === undefined && !props.downloaded ? (
      <View
        className="items-center justify-center bg-fill"
        style={{ width: LEAD_COVER, height: LEAD_COVER, borderRadius: RADIUS.tile }}
      >
        <RowCloudDownload size={CELL * 3.75} color={secondary} strokeWidth={ICON.button.stroke} />
      </View>
    ) : (
      <Artwork
        identity={coverIdentity(props)}
        uri={props.artworkUri}
        size={LEAD_COVER}
        radius={RADIUS.tile}
        onReady={onCoverReady}
      />
    );
  return (
    <Animated.View
      className="flex-row items-start"
      style={[{ gap: LEAD_GAP, paddingVertical: LEAD_INSET }, beside]}
    >
      {check}
      <View
        ref={coverView}
        style={{
          opacity: away.includes("cover") ? 0 : props.dimmed ? DISABLED_COVER_OPACITY : 1,
        }}
      >
        {cover}
      </View>
      <View className="flex-1 justify-center" style={LEAD_TEXT}>
        {songTitle({
          ...props,
          owner: props.rowKey,
          title: name,
          line: { variant: large ? "title3" : "body", lines: large || note !== null ? 1 : 2 },
        })}
        {note !== null && (
          <Text variant="footnote" tone={titleTone(props)} numberOfLines={1}>
            {note}
          </Text>
        )}
        <Text
          ref={lineView}
          variant="subheadline"
          tone="secondary"
          numberOfLines={1}
          style={away.includes("line") ? AWAY : undefined}
        >
          {props.secondLine}
        </Text>
        <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
          {stateMark(
            marks.downloaded,
            CELL / 2,
            <RowCircleArrowDownFilled size={STATE_MARK} color={downloadedColor} />,
          )}
          <Text variant="footnote" tone="secondary" tabular style={{ flexShrink: 1 }}>
            {props.leadLine}
          </Text>
          {stateMark(marks.star, 0, <RowStarFilled size={STATE_MARK} color={star} />)}
        </View>
        {marks.bar && <ProgressBar at={marks.bar} progress={progress} flush />}
      </View>
    </Animated.View>
  );
}

/** Immutable playlist snapshots have no live playback, swipe or download state. */
export const HistoricalSongRow = memo(function HistoricalSongRow({
  id,
  title,
  subtitle,
  artworkUri,
  position,
  selected,
  onToggle,
  label,
  ink,
  Highlight,
  query,
}: {
  id: string;
  title: string;
  subtitle: string;
  artworkUri: string | null;
  position?: number;
  selected?: boolean;
  onToggle?: (id: string) => void;
  label?: string;
  ink?: string;
  Highlight?: React.ComponentType<{ text: string; query: string }>;
  query?: string;
}) {
  const batch = position === undefined;
  const size = batch ? 40 : 44;
  const line = (text: string) => (Highlight ? <Highlight text={text} query={query ?? ""} /> : text);
  return (
    <View
      style={batch ? undefined : { borderRadius: RADIUS.choice }}
      className={
        batch
          ? "bg-elevated px-3 flex-row items-center gap-3 py-1"
          : "mt-3 min-h-14 flex-row items-center gap-3 bg-elevated px-3"
      }
    >
      {!batch && (
        <Text variant="footnote" tone="secondary" className="w-6">
          {position}
        </Text>
      )}
      <Artwork uri={artworkUri ?? undefined} size={size} radius={RADIUS.row} />
      <View className="flex-1">
        <Text variant="body">{line(title)}</Text>
        <Text variant="footnote" tone="secondary">
          {line(subtitle)}
        </Text>
      </View>
      {onToggle && ink && label && (
        <TextButton
          label={selected ? "✓" : "+"}
          ink={ink}
          accessibilityLabel={label}
          onPress={() => onToggle(id)}
        />
      )}
    </View>
  );
});
