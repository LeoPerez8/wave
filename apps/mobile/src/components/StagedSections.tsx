import { stagedMounts, topDownMounts } from "@wave/core";
import { Children, Fragment, type ReactNode } from "react";
import { View, useWindowDimensions } from "react-native";

import { useSplitRenderCost } from "@/lib/renderCost";
import { useStagedCount } from "@/lib/stagedCount";
import type { StageHold } from "@/lib/stageHold";

/**
 * A scrolling page's sections, mounted across frames (#1355, Fluidity): the
 * first frame draws only the ones that start on screen, and each following
 * frame mounts about one screen more, so a push's first frame stays cheap and
 * what lies below is there before a scroll reaches it. `estimate` is a
 * section's height (or each one's, by index), erring short so the first frame
 * never leaves the bottom of the screen empty; `gap` is the room
 * the container puts between them. `viewport` is the window's height unless a
 * row that scrolls sideways passes its width, or a page passes the room under
 * what sits over its sections (Home's large title).
 *
 * `topDown` builds the page from the top down instead (#1487): after the
 * first screen, each section takes a frame of its own (Core's
 * `topDownMounts`), none of them before `waitFor` is true, and each one not
 * yet mounted keeps its estimated height empty, so a section arriving fills
 * room already there and moves nothing on screen. With a `hold`, those later
 * sections render in transitions, and one that isn't near the screen waits
 * while the page is touched or scrolled (#3443).
 *
 * Each frame that mounts more renders only this component and what it adds, so
 * it times its own renders under `name` (#1558): a staged frame's render is
 * never "rendering untimed components" in the app log.
 */
export function StagedSections({
  name,
  children,
  estimate,
  gap = 0,
  viewport,
  topDown = false,
  waitFor = true,
  hold,
}: {
  name: string;
  children: ReactNode;
  estimate: number | ((index: number) => number);
  gap?: number;
  viewport?: number;
  topDown?: boolean;
  waitFor?: boolean;
  hold?: StageHold;
}) {
  "use no memo";
  const renderEnd = useSplitRenderCost(name, name === "HomeSections");
  const { height } = useWindowDimensions();
  const sections = Children.toArray(children);
  const estimates = sections.map((_, index) =>
    typeof estimate === "number" ? estimate : estimate(index),
  );
  const input = { estimates, viewport: viewport ?? height, gap };
  const room = (some: readonly number[]) => some.reduce((sum, value) => sum + gap + value, 0);
  const mounted = useStagedCount(
    topDown ? topDownMounts(input) : stagedMounts(input),
    !waitFor,
    hold,
    (count) => ({
      place: room(estimates.slice(0, count)),
      reserved: room(estimates.slice(count)),
      viewport: input.viewport,
    }),
  );
  if (!topDown)
    return (
      <Fragment>
        {sections.slice(0, mounted)}
        {renderEnd}
      </Fragment>
    );
  const reserved = room(estimates.slice(mounted));
  return (
    <Fragment>
      {sections.slice(0, mounted)}
      {reserved > 0 && <View style={{ height: reserved }} />}
      {renderEnd}
    </Fragment>
  );
}
