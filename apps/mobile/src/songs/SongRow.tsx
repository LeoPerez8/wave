import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import Animated, {
  LayoutAnimationConfig,
  useSharedValue,
  useAnimatedStyle,
  withTiming,
} from "react-native-reanimated";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { measureRectNow } from "@/motion/measureRect";
import { MOTION_MS, RADIUS } from "@wave/core";
import IconCircle from "@tabler/icons-react-native/IconCircle";
import IconCircleArrowDownFilled from "@tabler/icons-react-native/IconCircleArrowDownFilled";
import IconCircleCheckFilled from "@tabler/icons-react-native/IconCircleCheckFilled";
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
  useLayoutEffect,
  useRef,
  useCallback,
  useMemo,
  useState,
  type ComponentRef,
  type ReactNode,
} from "react";
import {
  useWindowDimensions,
  View,
  type AccessibilityActionEvent,
  type AccessibilityActionInfo,
  type TextStyle,
} from "react-native";

import { Artwork } from "@/catalog/Artwork";
import { mosaicArtworkTag } from "@/motion/sharedArtwork";
import { artworkUri } from "@wave/client/artworkUri";
import { TextButton } from "@/components/TextButton";
import { Text } from "@/components/Text";
import { TITLE3_SIZE } from "@/components/textVariants";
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
import { RankNumber } from "@/catalog/RankNumber";
import { SwipeableRow, swipeAccessibility, type SwipeSide } from "@/catalog/SwipeableRow";
import { usePlayingTitleStyle, WavyUnderline } from "@/catalog/WavyUnderline";
import { Press } from "@/motion/Press";
import { useRenderCount } from "@/perf/perf";
import { useThemeColor } from "@/theme/useThemeColor";
import { useRowChecked } from "./rowChecks";
import type { SongRowPresentation } from "./songListModel";
import { VersionTitle } from "./VersionTitle";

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

const NO_SWIPE = { left: null, right: null };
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

const ROW_GAP = CELL * 1.5;
/**
 * The width a row's title has in a window [width] wide, from what the row draws beside it, in a
 * row between the page's margins; `VersionTitle` takes off the list's own inset (`RowInsetContext`).
 */
const titleRoom = (
  props: SongRowPresentation & SongRowActions,
  width: number,
  fontScale: number,
): number => {
  const numbered =
    props.leading !== "artwork" && props.leading !== "cover" && props.leading !== "rankedCover";
  let taken =
    grid.margin * 2 +
    (props.accessory === undefined ? 0 : (props.accessoryWidth ?? grid.upNextTrailing));
  taken +=
    (numbered ? grid.stateCell : props.compact ? grid.compactCover : grid.rowCover) + ROW_GAP;
  if (props.leading === "rankedCover") taken += grid.rankCell + ROW_GAP;
  if (props.selecting) taken += grid.stateCell + ROW_GAP;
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

/** Own the gap too, so the title gives way while the length stays at the far edge. */
function SelectionCheck({
  visible,
  initial,
  gap,
  children,
}: {
  visible: boolean;
  initial: boolean;
  gap: number;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const { height, width } = useWindowDimensions();
  const glyph = useRef<ComponentRef<typeof View>>(null);
  const progress = useSharedValue((reduced ? visible : initial) ? 1 : 0);
  const previous = useRef(initial);
  useLayoutEffect(() => {
    const changed = previous.current !== visible;
    previous.current = visible;
    if (!changed && !reduced) return;
    const rect = reduced ? undefined : measureRectNow(glyph.current);
    const target = visible ? 1 : 0;
    progress.set(
      rect && rect.bottom > 0 && rect.top < height && rect.right > 0 && rect.left < width
        ? withTiming(target, timingConfig(motionDuration(MOTION_MS.tabSwitch)))
        : target,
    );
  }, [visible, reduced, progress, height, width]);
  const space = useAnimatedStyle(() => ({
    width: progress.get() * (grid.stateCell + gap),
    opacity: progress.get(),
  }));
  return (
    <Animated.View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      style={[{ overflow: "hidden", marginRight: -gap }, space]}
    >
      <View
        ref={glyph}
        collapsable={false}
        className="items-center"
        style={{ width: grid.stateCell }}
      >
        {children}
      </View>
    </Animated.View>
  );
}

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
  const { extraActions = NO_ACTIONS, onExtraAction } = props;
  const { language } = useLocalisation();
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
  // Allocate a check only once this cell selects. A recycled cell starts at its new song's state.
  const [mode, setMode] = useState({ rowKey, initial: props.selecting, changed: false });
  if (mode.rowKey !== rowKey) setMode({ rowKey, initial: props.selecting, changed: false });
  else if (!mode.changed && mode.initial !== props.selecting) setMode({ ...mode, changed: true });
  const press = useCallback(() => onPress(rowKey), [onPress, rowKey]);
  const preparesMenu = props.preparesMenu ?? true;
  // A menu prepared during the hold (#1611) gets its haptic from `Press`; any other at the delay.
  const longPress = useCallback(() => {
    if (!preparesMenu) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onLongPress?.(rowKey);
  }, [onLongPress, rowKey, preparesMenu]);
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
    <IconFileOff size={FILE_MARK} color={tertiary} strokeWidth={ICON.button.stroke} />
  );
  const check = (props.selecting || mode.changed) && (
    <SelectionCheck
      key={rowKey}
      initial={mode.initial}
      visible={props.selecting}
      gap={props.leading === "lead" ? LEAD_GAP : ROW_GAP}
    >
      {checked ? (
        <IconCircleCheckFilled size={ICON.button.size} color={accent} />
      ) : (
        <IconCircle size={ICON.button.size} color={tertiary} strokeWidth={ICON.button.stroke} />
      )}
    </SelectionCheck>
  );
  // At large text the row's end goes on the second line, the title over all of it (#2741).
  const under = props.trailing && lengthUnderTitle(fontScale);
  const star = props.starred && <IconStarFilled size={STATE_MARK} color={glyph(highlight)} />;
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
      <LeadSong {...props} check={check} star={glyph(highlight)} downloadedColor={glyph(accent)} />
    ) : null;
  const details = content === null && (
    <Details className="flex-1" {...(reveal ? { entering: enterContent } : {})}>
      <SongTitle
        {...props}
        line={{ fontScale, room: titleRoom(props, width, fontScale) }}
        // A one-line row with no second line keeps its downloaded mark beside the title.
        mark={
          props.downloadedMark === "title" && (
            <Animated.View entering={reduced ? undefined : enterContent}>
              <IconCircleArrowDownFilled size={STATE_MARK} color={glyph(accent)} />
            </Animated.View>
          )
        }
      />
      {/* A one-line row's second line shows only a download, a missing file or, at large text, its length. */}
      {props.secondLine !== "" || !props.oneLine || under ? (
        <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
          {props.downloadedMark === "secondLine" && (
            <IconCircleArrowDownFilled size={STATE_MARK} color={glyph(accent)} />
          )}
          {(props.starUnder || under) && star}
          <Text variant="footnote" tone="secondary" numberOfLines={1} className="flex-1">
            {props.secondLine}
          </Text>
          {under && adder}
          {under && length}
        </View>
      ) : null}
      {props.progress !== null &&
        (props.oneLine && !reduced ? (
          <Animated.View exiting={leaveContent}>
            <ProgressBar progress={props.progress} flush={rowHeight === grid.lineRow} />
          </Animated.View>
        ) : (
          <ProgressBar progress={props.progress} flush={rowHeight === grid.lineRow} />
        ))}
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
      onLongPress={onLongPress === undefined || props.selecting ? undefined : longPress}
      preparesMenu={preparesMenu}
      {...actions}
      depth={0.015}
    >
      {content ?? (
        <View className="flex-row items-center" style={{ height: rowHeight, gap: ROW_GAP }}>
          {check}
          {props.leading === "rankedCover" && (
            <RankNumber rank={props.number} top={props.top} width={grid.rankCell} />
          )}
          {props.leading === "artwork" ||
          props.leading === "cover" ||
          props.leading === "rankedCover" ? (
            props.fadedCover || props.dimmed ? (
              <View style={{ opacity: DISABLED_COVER_OPACITY }}>
                <Artwork
                  identity={coverIdentity(props)}
                  uri={props.artworkUri}
                  size={cover}
                  radius={RADIUS.row}
                  timed
                  sharedTransitionTag={
                    props.artworkUri
                      ? mosaicArtworkTag(
                          artworkUri(props.artworkUri, "original") ?? props.artworkUri,
                        )
                      : undefined
                  }
                />
              </View>
            ) : (
              <Artwork
                identity={coverIdentity(props)}
                uri={props.artworkUri}
                size={cover}
                radius={RADIUS.row}
                timed
                sharedTransitionTag={
                  props.artworkUri
                    ? mosaicArtworkTag(artworkUri(props.artworkUri, "original") ?? props.artworkUri)
                    : undefined
                }
              />
            )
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
          {props.oneLine ? (
            <LayoutAnimationConfig key={props.coverVideo ?? rowKey} skipEntering skipExiting>
              {details}
            </LayoutAnimationConfig>
          ) : (
            details
          )}
          {props.fileNotFoundIcon === "trailing" && (
            <View className="items-center" style={{ width: CELL * 3 }}>
              {fileIcon}
            </View>
          )}
          {/* Bare, so a row that isn't a favorite gives its text the star's room. */}
          {props.trailing && !under && star}
          {!under && adder}
          {!under && length}
        </View>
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
 * in.
 */
function SongTitle({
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
> & { line: LeadName | TitleRoom; mark?: ReactNode }) {
  const tone = titleTone({ fileNotFound, fadedCover, dimmed });
  return (
    <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
      <View style={{ flexShrink: 1 }}>
        {"lines" in set ? (
          playing ? (
            <PlayingTitle title={title} variant={set.variant} lines={set.lines} />
          ) : (
            <Text verbatim variant={set.variant} weight={500} tone={tone} numberOfLines={set.lines}>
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
      </View>
      {explicit && <ExplicitBadge />}
      {mark}
    </View>
  );
}

/** How far the song has downloaded: an accent bar on the separator, under the row's text. */
function ProgressBar({ progress, flush = false }: { progress: number; flush?: boolean }) {
  return (
    <View className="bg-separator" style={{ height: 2, marginTop: flush ? 0 : CELL / 2 }}>
      <View className="bg-accent" style={{ height: 2, width: `${Math.round(progress * 100)}%` }} />
    </View>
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
  star,
  downloadedColor,
  ...props
}: SongRowPresentation & {
  check: ReactNode;
  /** The star's and the downloaded mark's colours, the disabled tone on an unavailable row. */
  star: string;
  downloadedColor: string;
}) {
  const secondary = useThemeColor("secondary");
  const { width, fontScale } = useWindowDimensions();
  const { name, note } = useMemo(() => leadTitle(props.title), [props.title]);
  const room =
    width -
    grid.margin * 2 -
    LEAD_COVER -
    LEAD_GAP -
    (props.selecting ? grid.stateCell + LEAD_GAP : 0) -
    (props.explicit ? CELL / 2 + STATE_MARK * fontScale : 0);
  const large = leadNameFits(name, room, drawnTextSize(drawnTextSizes(fontScale), TITLE3_SIZE));
  const cover =
    props.artworkUri === undefined && !props.downloaded ? (
      <View
        className="items-center justify-center bg-fill"
        style={{ width: LEAD_COVER, height: LEAD_COVER, borderRadius: RADIUS.tile }}
      >
        <IconCloudDownload size={CELL * 3.75} color={secondary} strokeWidth={ICON.button.stroke} />
      </View>
    ) : (
      <Artwork
        identity={coverIdentity(props)}
        uri={props.artworkUri}
        size={LEAD_COVER}
        radius={RADIUS.tile}
        sharedTransitionTag={
          props.artworkUri
            ? mosaicArtworkTag(artworkUri(props.artworkUri, "original") ?? props.artworkUri)
            : undefined
        }
      />
    );
  return (
    <View className="flex-row items-start" style={{ gap: LEAD_GAP, paddingVertical: LEAD_INSET }}>
      {check}
      {props.dimmed ? <View style={{ opacity: DISABLED_COVER_OPACITY }}>{cover}</View> : cover}
      <View className="flex-1 justify-center" style={LEAD_TEXT}>
        <SongTitle
          {...props}
          title={name}
          line={{ variant: large ? "title3" : "body", lines: large || note !== null ? 1 : 2 }}
        />
        {note !== null && (
          <Text variant="footnote" tone={titleTone(props)} numberOfLines={1}>
            {note}
          </Text>
        )}
        <Text variant="subheadline" tone="secondary" numberOfLines={1}>
          {props.secondLine}
        </Text>
        <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
          {props.downloaded && (
            <IconCircleArrowDownFilled size={STATE_MARK} color={downloadedColor} />
          )}
          <Text variant="footnote" tone="secondary" tabular style={{ flexShrink: 1 }}>
            {props.leadLine}
          </Text>
          {props.starred && <IconStarFilled size={STATE_MARK} color={star} />}
        </View>
        {props.progress !== null && <ProgressBar progress={props.progress} flush />}
      </View>
    </View>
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
