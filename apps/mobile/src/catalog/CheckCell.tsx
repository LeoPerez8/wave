import { ICON } from "@wave/core";
import IconCircle from "@tabler/icons-react-native/IconCircle";
import IconCircleCheckFilled from "@tabler/icons-react-native/IconCircleCheckFilled";
import { useCallback, useLayoutEffect, useState } from "react";
import { View } from "react-native";
import Animated, { makeMutable } from "react-native-reanimated";

import { rowIcon } from "@/components/rowIcon";
import { useThemeColor } from "@/theme/useThemeColor";
import { useReducedMotion } from "@/motion/motionDuration";
import { MotionSwap } from "@/motion/MotionSwap";
import { CHECK_ROOM, checkSeen, followChecks, rowAside } from "@/selection/checkClock";

import { CELL, grid } from "./grid";

const RowCircle = rowIcon(IconCircle);
const RowCircleCheckFilled = rowIcon(IconCircleCheckFilled);

const MARK = ICON.button.size;

/** Whose check it is, in a recycled row or tile: another's shows as it stands. */
type Owner = string | number | undefined;

/** The check itself: a filled accent check when checked, an empty ring otherwise. */
function CheckMark({ checked, ring, owner }: { checked: boolean; ring: string; owner: Owner }) {
  const accent = useThemeColor("accent");
  return (
    <MotionSwap
      swapKey={checked ? "checked" : "unchecked"}
      blend={checked ? "covers" : "uncovers"}
      owner={owner}
    >
      {checked ? (
        <RowCircleCheckFilled size={MARK} color={accent} />
      ) : (
        <RowCircle size={MARK} color={ring} strokeWidth={ICON.button.stroke} />
      )}
    </MotionSwap>
  );
}

/**
 * A row's leading check cell in selection mode (tracks, artists, genres,
 * playlists): one state cell wide, so rows line up whatever they lead
 * with next.
 */
export function CheckCell({ checked, owner }: { checked: boolean; owner?: Owner }) {
  const tertiary = useThemeColor("tertiary");
  return (
    <View className="items-center" style={{ width: grid.stateCell }}>
      <CheckMark checked={checked} ring={tertiary} owner={owner} />
    </View>
  );
}

/** A row's or tile's check while its list is in selection, or leaving it. */
interface Check {
  /** False on its way out. */
  readonly shown: boolean;
  readonly moving: boolean;
  /** Whether it stood there as the move began: what React says of it until the move ends. */
  readonly stood: boolean;
  /** What it says, or last said once the selection ended. */
  readonly checked: boolean;
  readonly owner: Owner;
  readonly land: () => void;
}

/** What a view stands at with the shared clock, or with nothing moving. */
const aside = (by: typeof rowAside | number) => ({ transform: [{ translateX: by }] });
const MOVES = aside(rowAside);
const STANDS = aside(CHECK_ROOM);
// Reanimated keeps the last place it gave a view over what React says, so a view that moved is told
// where it stands by a value too.
const HELD_ASIDE = aside(makeMutable(CHECK_ROOM));
const HELD_BACK = aside(makeMutable(0));
const ROOM = { marginRight: CHECK_ROOM } as const;
const SEEN = { opacity: checkSeen };
const UNSEEN = { opacity: 0 } as const;

/**
 * The check of a row whose list can enter selection ([checked] undefined outside it), for
 * `CheckSpace`, and the style of the `Animated.View` that holds it with what moves aside for it.
 * That view takes its narrower width in the render that starts the move; only the transform moves.
 */
export function useRowCheck(checked: boolean | undefined, owner: Owner) {
  const reduced = useReducedMotion();
  const shown = checked !== undefined;
  const [state, setState] = useState({
    owner,
    shown,
    checked: checked ?? false,
    moving: false,
    moved: false,
    stood: shown,
  });
  let now = state;
  const turned = state.shown !== shown;
  if (state.owner !== owner) {
    // Another row in this cell goes along with the list's move, but starts none.
    const moving = state.moving && !turned;
    const stood = moving ? state.stood : shown;
    now = { ...state, owner, shown, checked: checked ?? false, moving, stood };
  } else if (turned || (shown && state.checked !== checked)) {
    const moving = !reduced && (turned || state.moving);
    const says = checked ?? state.checked;
    const stood = moving ? (state.moving ? state.stood : state.shown) : shown;
    now = { owner, shown, checked: says, moving, moved: state.moved || moving, stood };
  }
  if (now !== state) setState(now);
  const land = useCallback(
    () => setState((last) => ({ ...last, moving: false, stood: last.shown })),
    [],
  );
  const { moving, moved, stood } = now;
  const check: Check | undefined =
    shown || moving ? { shown, moving, stood, checked: now.checked, owner, land } : undefined;
  const beside = check
    ? [ROOM, stood ? STANDS : undefined, moving ? MOVES : moved ? HELD_ASIDE : undefined]
    : moved
      ? HELD_BACK
      : undefined;
  return { check, beside };
}

/** The check of a tile whose list can enter selection, for `TileCheck`; undefined with none to draw. */
export const useCheck = (checked: boolean | undefined, owner: Owner): Check | undefined =>
  useRowCheck(checked, owner).check;

/** Joins the list's move with [check], and gives the check's own style in it. */
export const useCheckMove = (check: Check | undefined) => {
  const { moving = false, shown = false, stood = false, land } = check ?? {};
  useLayoutEffect(
    () => (moving && land !== undefined ? followChecks(shown, land) : undefined),
    [moving, shown, land],
  );
  // The first frame of one coming in is empty whatever the last move left.
  return moving ? [SEEN, stood ? undefined : UNSEEN] : undefined;
};

/** `CheckCell` standing before its row's content, in the view `useRowCheck` moves. */
export function CheckSpace({ check }: { check: Check }) {
  return (
    <Animated.View
      pointerEvents={check.shown ? "auto" : "none"}
      importantForAccessibility={check.shown ? "auto" : "no-hide-descendants"}
      className="absolute bottom-0 top-0 justify-center"
      style={[{ left: -CHECK_ROOM }, useCheckMove(check)]}
    >
      <CheckCell checked={check.checked} owner={check.owner} />
    </Animated.View>
  );
}

/**
 * A tile's check in selection mode (albums…): in the artwork's top-right
 * corner, on a background disc so it reads over any cover. Place it inside a box the size
 * of the artwork.
 */
export function TileCheck({ check }: { check: Check }) {
  const secondary = useThemeColor("secondary");
  return (
    <Animated.View
      pointerEvents={check.shown ? "auto" : "none"}
      importantForAccessibility={check.shown ? "auto" : "no-hide-descendants"}
      className="absolute items-center justify-center rounded-full bg-background"
      style={[{ top: CELL, right: CELL, width: MARK + 4, height: MARK + 4 }, useCheckMove(check)]}
    >
      <CheckMark checked={check.checked} ring={secondary} owner={check.owner} />
    </Animated.View>
  );
}
