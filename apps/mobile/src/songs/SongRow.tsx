import { RADIUS } from "@wave/core";
import IconCircle from "@tabler/icons-react-native/IconCircle";
import IconCircleArrowDownFilled from "@tabler/icons-react-native/IconCircleArrowDownFilled";
import IconCircleCheckFilled from "@tabler/icons-react-native/IconCircleCheckFilled";
import IconFileOff from "@tabler/icons-react-native/IconFileOff";
import IconStarFilled from "@tabler/icons-react-native/IconStarFilled";
import {
  ICON,
  swipeActionLabels,
  type RowMenuAction,
  type RowSwipeSide,
  DISABLED_COVER_OPACITY,
  disabledTone,
} from "@wave/core";
import * as Haptics from "expo-haptics";
import { memo, useCallback, useMemo, type ReactNode } from "react";
import {
  useWindowDimensions,
  View,
  type AccessibilityActionEvent,
  type AccessibilityActionInfo,
} from "react-native";

import { Artwork } from "@/catalog/Artwork";
import { Text } from "@/components/Text";
import { ExplicitBadge } from "@/catalog/ExplicitBadge";
import { CELL, grid, songRowHeight } from "@/catalog/grid";
import { MEMBER_CIRCLE_ROW, MemberCircle } from "@/catalog/MemberCircle";
import { useLocalisation } from "@/localisation/localisation";
import { RankNumber } from "@/catalog/RankNumber";
import { SwipeableRow, swipeAccessibility, type SwipeSide } from "@/catalog/SwipeableRow";
import { usePlayingTitleStyle, WavyUnderline } from "@/catalog/WavyUnderline";
import { Press } from "@/motion/Press";
import { useRenderCount } from "@/perf/perf";
import { useThemeColor } from "@/theme/useThemeColor";
import type { SongRowPresentation } from "./songListModel";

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
  readonly onSwipe?: ((key: string, side: RowSwipeSide, action: RowMenuAction) => void) | undefined;
  readonly swipeRight?: RowMenuAction | null | undefined;
  readonly swipeLeft?: RowMenuAction | null | undefined;
  /** Remove from Playlist takes the row out at once: it slides out as it goes. */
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
/** The trailing column: the length's width, or a ranking's plays in a wider one. */
const TRAILING = { width: CELL * 5, textAlign: "right" } as const;
const WIDE_TRAILING = { minWidth: CELL * 9, textAlign: "right" } as const;

/** One memoized song leaf. Its list owns all changing stores and menu planning. */
export const SongRow = memo(function SongRow(props: SongRowPresentation & SongRowActions) {
  useRenderCount("SongRow");
  const { fontScale } = useWindowDimensions();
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
    if (props.selecting || props.disabled || onSwipe === undefined) return undefined;
    const side = (
      action: RowMenuAction | null | undefined,
      direction: RowSwipeSide,
    ): SwipeSide | null =>
      action == null
        ? null
        : {
            action,
            ...swipeActionLabels(action, language),
            leaves: removes === true && action === "removeFromPlaylist",
            run: () => onSwipe(rowKey, direction, action),
          };
    const right = side(swipeRight, "right");
    const left = side(swipeLeft, "left");
    return right === null && left === null ? undefined : { right, left };
  }, [rowKey, onSwipe, swipeRight, swipeLeft, removes, props.selecting, props.disabled, language]);
  const actions =
    swipe === undefined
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
        style={{ height: grid.row }}
      >
        <Artwork uri={undefined} size={CELL * 5} radius={RADIUS.row} />
      </View>
    );
  const fileIcon = (
    <IconFileOff size={FILE_MARK} color={tertiary} strokeWidth={ICON.button.stroke} />
  );
  const row = (
    <Press
      accessibilityRole={props.accessibilityRole}
      accessibilityLabel={props.accessibilityLabel}
      accessibilityHint={props.accessibilityHint}
      accessibilityState={
        props.selecting
          ? { disabled: props.disabled, checked: props.checked }
          : { disabled: props.disabled, selected: props.playing }
      }
      disabled={props.disabled}
      onPress={press}
      onLongPress={onLongPress === undefined || props.selecting ? undefined : longPress}
      preparesMenu={preparesMenu}
      {...actions}
      depth={0.015}
    >
      <View
        className="flex-row items-center"
        style={{ height: songRowHeight(props.oneLine, fontScale), gap: CELL * 1.5 }}
      >
        {props.selecting && (
          <View className="items-center" style={{ width: grid.stateCell }}>
            {props.checked ? (
              <IconCircleCheckFilled size={ICON.button.size} color={accent} />
            ) : (
              <IconCircle
                size={ICON.button.size}
                color={tertiary}
                strokeWidth={ICON.button.stroke}
              />
            )}
          </View>
        )}
        {props.leading === "rankedCover" && (
          <RankNumber rank={props.number} top={props.top} width={grid.rankCell} />
        )}
        {props.leading === "artwork" ||
        props.leading === "cover" ||
        props.leading === "rankedCover" ? (
          props.fadedCover || props.dimmed ? (
            <View style={{ opacity: DISABLED_COVER_OPACITY }}>
              <Artwork uri={props.artworkUri} size={CELL * 5} radius={RADIUS.row} />
            </View>
          ) : (
            <Artwork uri={props.artworkUri} size={CELL * 5} radius={RADIUS.row} />
          )
        ) : !props.fileNotFound && props.number !== undefined ? (
          <RankNumber rank={props.number} top={props.top} small={props.leading === "trackNumber"} />
        ) : (
          <View className="items-center" style={{ width: grid.stateCell }}>
            {props.fileNotFound && fileIcon}
          </View>
        )}
        <View className="flex-1">
          <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
            <View style={{ flexShrink: 1 }}>
              {props.playing ? (
                <PlayingTitle title={props.title} />
              ) : (
                <Text
                  variant="body"
                  weight={500}
                  tone={
                    props.fileNotFound || props.fadedCover || props.dimmed
                      ? "secondary"
                      : "foreground"
                  }
                  numberOfLines={1}
                >
                  {props.title}
                </Text>
              )}
              {props.playing && <WavyUnderline />}
            </View>
            {props.explicit && <ExplicitBadge />}
            {/* A one-line row with no second line keeps its downloaded mark beside the title. */}
            {props.downloadedMark === "title" && (
              <IconCircleArrowDownFilled size={STATE_MARK} color={glyph(accent)} />
            )}
          </View>
          {/* A one-line row's second line shows only a download or a missing file. */}
          {props.secondLine !== "" || !props.oneLine ? (
            <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
              {props.downloadedMark === "secondLine" && (
                <IconCircleArrowDownFilled size={STATE_MARK} color={glyph(accent)} />
              )}
              <Text variant="body" tone="secondary" numberOfLines={1} className="flex-1">
                {props.secondLine}
              </Text>
            </View>
          ) : null}
          {props.progress !== null && (
            <View
              className="bg-separator"
              // Two lines and the bar fit a one-line row's 48dp without the gap.
              style={{
                height: 2,
                marginTop: songRowHeight(props.oneLine, fontScale) === grid.lineRow ? 0 : CELL / 2,
              }}
            >
              <View
                className="bg-accent"
                style={{ height: 2, width: `${Math.round(props.progress * 100)}%` }}
              />
            </View>
          )}
        </View>
        {props.fileNotFoundIcon === "trailing" && (
          <View className="items-center" style={{ width: CELL * 3 }}>
            {fileIcon}
          </View>
        )}
        {props.trailing && (
          <View className="items-center" style={{ width: CELL * 3 }}>
            {props.starred && <IconStarFilled size={STATE_MARK} color={glyph(highlight)} />}
          </View>
        )}
        {props.addedByInitial !== undefined ? (
          <View className="flex-row items-center">
            <MemberCircle initial={props.addedByInitial} photoUrl={props.addedByPhotoUrl} />
            {props.addedByMore?.map((person, at) => (
              <MemberCircle key={at} initial={person.initial} photoUrl={person.photoUrl} stacked />
            ))}
          </View>
        ) : (
          props.reservesAddedBy === true && <View style={{ width: MEMBER_CIRCLE_ROW }} />
        )}
        {props.trailing && (
          <Text
            variant="footnote"
            tone="secondary"
            tabular
            numberOfLines={1}
            style={props.wideTrailing ? WIDE_TRAILING : TRAILING}
          >
            {props.trailingText}
          </Text>
        )}
      </View>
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
  const target =
    menu && props.summaryMenu ? (
      <menu.NativeSummaryTarget
        songId={props.summaryMenu.id}
        facts={props.summaryMenu.facts}
        starred={props.starred}
        title={props.title}
        description={props.accessibilityLabel}
        onOpen={press}
        onMore={longPress}
        onSelect={props.summaryMenu.select ? () => props.summaryMenu?.select?.(rowKey) : undefined}
      >
        {row}
      </menu.NativeSummaryTarget>
    ) : menu && swipe && !swipe.left?.leaves && !swipe.right?.leaves ? (
      <menu.NativeActionTarget
        identity={rowKey}
        title={props.title}
        description={props.accessibilityLabel}
        entries={[swipe.left, swipe.right].flatMap((side) =>
          side ? [{ action: side.action, label: side.accessibilityLabel, onPress: side.run }] : [],
        )}
        onOpen={press}
        onMore={longPress}
      >
        {row}
      </menu.NativeActionTarget>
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
    <SwipeableRow swipe={swipe} handleWidth={props.handleWidth}>
      {full}
    </SwipeableRow>
  );
});

/** The playing row's title: ember, easing to the secondary colour while the network holds it up. */
function PlayingTitle({ title }: { title: string }) {
  return (
    <Text
      animated
      variant="body"
      weight={500}
      tone="none"
      numberOfLines={1}
      style={usePlayingTitleStyle()}
    >
      {title}
    </Text>
  );
}
