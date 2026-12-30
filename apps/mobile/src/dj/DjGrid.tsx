import { useReducedMotion } from "@/motion/motionDuration";
import type { DjOpenedTile } from "@wave/core";
import { useRef, useState, type ReactElement } from "react";
import { ActivityIndicator } from "react-native";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";
import { CELL } from "@/catalog/grid";
import { StagedSections } from "@/components/StagedSections";
import type { Measurable } from "@/motion/measureRect";
import { enterContent, leaveContent } from "@/motion/MotionSlot";

import { SimilarCell } from "./SimilarOut";
import { gridTileTransition } from "./similarPath";

const keysOf = (cells: readonly (ReactElement | null)[]) =>
  cells.flatMap((cell) => (cell?.key == null ? [] : [String(cell.key)]));

/** The first group replaces the placeholders together. Keep its staging parent and each
 * artist's key when the next page arrives, even if it takes several frames to mount.
 * A tile another one opened ([opened]) after this grid was first drawn comes out from behind it. */
export function DjGrid({
  active,
  children,
  appended,
  opened,
  estimate,
  width,
  loading,
  accent,
}: {
  active: boolean;
  children: ReactElement | null | (ReactElement | null)[];
  appended: ReadonlySet<string> | undefined;
  opened: ReadonlyMap<string, DjOpenedTile>;
  estimate: number;
  width: number;
  loading: boolean;
  accent: string;
}) {
  const ready = Array.isArray(children);
  const reduced = useReducedMotion();
  const moving = active && !reduced;
  const views = useRef(new Map<string, Measurable>());
  const register = (key: string) => (view: Measurable | null) => {
    if (view === null) views.current.delete(key);
    else views.current.set(key, view);
  };
  // What a grid first draws is simply there, on the way back from Jam too.
  const [first, setFirst] = useState<ReadonlySet<string> | null>(null);
  if (ready && first === null) setFirst(new Set(keysOf(children)));
  const cells = ready ? children.filter((child) => child !== null) : [];
  const arrived = (key: string | null) =>
    key !== null && first !== null && !first.has(key) && !appended?.has(key);
  return (
    <LayoutAnimationConfig skipEntering>
      <Animated.View
        key={ready ? "artists" : "waiting"}
        entering={moving && ready ? enterContent : undefined}
        exiting={moving && !ready ? leaveContent : undefined}
        style={
          ready
            ? { width, flexDirection: "row", flexWrap: "wrap", columnGap: CELL, rowGap: CELL * 2 }
            : undefined
        }
      >
        {ready ? (
          <>
            <StagedSections
              name="DjCells"
              // A newcomer takes none of its frame's room, so the grid's last tiles aren't put off
              // to a later frame, and drawn again, each time one comes in above them.
              estimate={(index) => (arrived(cells[index]?.key ?? null) ? 0 : estimate)}
            >
              {cells.map((child) => {
                const { key } = child;
                const from = key === null ? undefined : opened.get(key);
                if (key !== null && from !== undefined && arrived(key))
                  return (
                    <SimilarCell
                      key={key}
                      opener={() => views.current.get(from.of)}
                      order={from.order}
                      depth={from.depth}
                      moving={moving}
                      register={register(key)}
                    >
                      {child}
                    </SimilarCell>
                  );
                const waits = key !== null && key.startsWith("placeholder:");
                return (
                  <Animated.View
                    key={key}
                    ref={key === null ? undefined : register(key)}
                    layout={moving ? gridTileTransition : undefined}
                    entering={
                      moving && key !== null && (appended?.has(key) || (waits && arrived(key)))
                        ? enterContent
                        : undefined
                    }
                    exiting={moving && waits ? leaveContent : undefined}
                  >
                    {child}
                  </Animated.View>
                );
              })}
            </StagedSections>
            {loading && (
              <Animated.View
                entering={moving ? enterContent : undefined}
                exiting={moving ? leaveContent : undefined}
                style={{ width, alignItems: "center", paddingVertical: CELL }}
              >
                <ActivityIndicator color={accent} />
              </Animated.View>
            )}
          </>
        ) : (
          children
        )}
      </Animated.View>
    </LayoutAnimationConfig>
  );
}
