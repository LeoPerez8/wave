import { ICON } from "@wave/core";
import IconCircle from "@tabler/icons-react-native/IconCircle";
import IconCircleCheckFilled from "@tabler/icons-react-native/IconCircleCheckFilled";
import { useState } from "react";
import { View } from "react-native";

import { useThemeColor } from "@/theme/useThemeColor";
import { MotionPresence } from "@/motion/MotionPresence";
import { MotionSwap } from "@/motion/MotionSwap";

import { CELL, grid } from "./grid";

const MARK = ICON.button.size;

/** Whose check it is, in a recycled row or tile: another's shows as it stands. */
type Owner = string | undefined;

/** The check itself: a filled accent check when checked, an empty ring otherwise. */
function CheckMark({ checked, ring, owner }: { checked: boolean; ring: string; owner: Owner }) {
  const accent = useThemeColor("accent");
  return (
    <MotionSwap swapKey={checked ? "checked" : "unchecked"} owner={owner}>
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

/**
 * `CheckCell` in a row whose list can enter selection ([checked] undefined outside it): its cell
 * and the row's [gap] open and close as the selection starts and ends. First in the row.
 */
export function CheckSpace({
  checked,
  owner,
  gap = CELL * 1.5,
  className,
}: {
  checked: boolean | undefined;
  owner: Owner;
  gap?: number;
  className?: string;
}) {
  const last = useLastChecked(checked);
  return (
    <MotionPresence
      shown={checked !== undefined}
      owner={owner}
      space={grid.stateCell}
      gap={gap}
      className={className}
    >
      <CheckCell checked={last} owner={owner} />
    </MotionPresence>
  );
}

/**
 * A tile's check in selection mode (albums…): in the artwork's top-right
 * corner, on a background disc so it reads over any cover; it comes and goes with
 * the selection ([checked] undefined outside it). Place it inside a box the size
 * of the artwork.
 */
export function TileCheck({ checked, owner }: { checked: boolean | undefined; owner?: Owner }) {
  const secondary = useThemeColor("secondary");
  const last = useLastChecked(checked);
  return (
    <MotionPresence
      shown={checked !== undefined}
      owner={owner}
      className="absolute items-center justify-center rounded-full bg-background"
      style={{ top: CELL, right: CELL, width: MARK + 4, height: MARK + 4 }}
    >
      <CheckMark checked={last} ring={secondary} owner={owner} />
    </MotionPresence>
  );
}
