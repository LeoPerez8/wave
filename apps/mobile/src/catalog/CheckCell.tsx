import { ICON } from "@wave/core";
import IconCircle from "@tabler/icons-react-native/IconCircle";
import IconCircleCheckFilled from "@tabler/icons-react-native/IconCircleCheckFilled";
import { useState } from "react";
import { View } from "react-native";

import { useThemeColor } from "@/theme/useThemeColor";
import { MotionMark, usePresence, type Presence } from "@/motion/MotionPresence";
import { MotionSwap } from "@/motion/MotionSwap";
import { selectionDelay } from "@/selection/selectionSpread";

import { CELL, grid } from "./grid";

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
        <IconCircleCheckFilled size={MARK} color={accent} />
      ) : (
        <IconCircle size={MARK} color={ring} strokeWidth={ICON.button.stroke} />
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

/** What a check last showed, for the way out once the selection ends. */
const useLastChecked = (checked: boolean | undefined): boolean => {
  const [last, setLast] = useState(checked ?? false);
  if (checked !== undefined && checked !== last) setLast(checked);
  return checked ?? last;
};

/** A row's or tile's check while its list is in selection, or leaving it. */
interface Check {
  readonly at: Presence;
  readonly checked: boolean;
  readonly owner: Owner;
}

/**
 * The check of a row or tile whose list can enter selection ([checked] undefined outside it), for
 * `CheckSpace` or `TileCheck`; undefined while there is none to draw.
 */
export function useCheck(checked: boolean | undefined, owner: Owner): Check | undefined {
  const last = useLastChecked(checked);
  const at = usePresence(owner, checked !== undefined);
  return at && { at, checked: last, owner };
}

/**
 * `CheckCell` first in a row, its cell and the row's [gap] opening and closing with the selection.
 * An [empty] one only makes the same room, for what lines up with such a row.
 */
export function CheckSpace({
  check,
  gap = CELL * 1.5,
  empty = false,
  className,
}: {
  check: Check;
  gap?: number;
  empty?: boolean;
  className?: string;
}) {
  return (
    <MotionMark
      at={check.at}
      space={grid.stateCell}
      gap={gap}
      wait={selectionDelay}
      className={className}
    >
      {empty ? null : <CheckCell checked={check.checked} owner={check.owner} />}
    </MotionMark>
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
    <MotionMark
      at={check.at}
      wait={selectionDelay}
      className="absolute items-center justify-center rounded-full bg-background"
      style={{ top: CELL, right: CELL, width: MARK + 4, height: MARK + 4 }}
    >
      <CheckMark checked={check.checked} ring={secondary} owner={check.owner} />
    </MotionMark>
  );
}
