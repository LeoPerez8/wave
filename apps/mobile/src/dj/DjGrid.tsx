import { useReducedMotion } from "@/motion/motionDuration";
import type { ReactElement } from "react";
import { ActivityIndicator } from "react-native";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";
import { CELL } from "@/catalog/grid";
import { StagedSections } from "@/components/StagedSections";
import { enterContent, leaveContent } from "@/motion/MotionSlot";

/** The first group replaces the placeholders together. Keep its staging parent and each
 * artist's key when the next page arrives, even if it takes several frames to mount. */
export function DjGrid({
  active,
  children,
  appended,
  estimate,
  width,
  loading,
  accent,
}: {
  active: boolean;
  children: ReactElement | null | (ReactElement | null)[];
  appended: ReadonlySet<string> | undefined;
  estimate: number;
  width: number;
  loading: boolean;
  accent: string;
}) {
  const ready = Array.isArray(children);
  const reduced = useReducedMotion();
  const moving = active && !reduced;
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
            <StagedSections name="DjCells" estimate={estimate}>
              {children.map(
                (child) =>
                  child && (
                    <Animated.View
                      key={child.key}
                      entering={
                        moving && child.key !== null && appended?.has(child.key)
                          ? enterContent
                          : undefined
                      }
                    >
                      {child}
                    </Animated.View>
                  ),
              )}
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
