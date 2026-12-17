import { RADIUS, selectionRangeLine, type SelectionRangeKind } from "@wave/core";
import { AccessibilityInfo } from "react-native";

import { ArtistImage } from "@/catalog/ArtistImage";
import { CELL } from "@/catalog/grid";
import { Mosaic } from "@/catalog/Mosaic";
import { currentLocalisation } from "@/localisation/localisation";
import { pressedRect } from "@/motion/pressedRect";
import { CardHeading, CardHeadingLines } from "@/overlay/CardHeading";
import { MenuRow } from "@/overlay/MenuRow";
import { openOverlay } from "@/overlay/overlay";
import { targetHeading, type ActionItems, type Heading } from "@/playback/actionTargets";

import {
  currentSelection,
  selectRangeTo,
  selectionItem,
  selectionRangeTo,
  selectionTargetOf,
} from "./selection";

/** The kind Select to Here counts in: a mixed list (an artist's page) counts its songs. */
const rangeKind = (target: ActionItems | null): SelectionRangeKind => {
  switch (target?.kind) {
    case "album":
    case "artist":
    case "playlist":
    case "genre":
      return target.kind;
    default:
      return "track";
  }
};

/** One item of the selecting list as its menu's heading names it. */
const headingOf = (key: string): { target: ActionItems | null; heading: Heading | undefined } => {
  const item = selectionItem(key);
  const target = item === undefined ? null : selectionTargetOf([item]);
  return { target, heading: target === null ? undefined : targetHeading(target, undefined) };
};

/**
 * A long press while selecting (#A3): a sheet drawn like the row's menu (its heading) with one
 * action, Select to Here, whose line says from where to where and how many before the tap
 * ("Say where a tap goes"). Blocked, the action shows dimmed with why. The anchor itself opens
 * nothing.
 */
export const openSelectToHere = (key: string): void => {
  const planned = selectionRangeTo(key);
  if (planned === null) return;
  const { range, searching } = planned;
  const to = headingOf(key);
  const from = range.anchor === undefined ? null : headingOf(range.anchor).heading;
  const { language, strings } = currentLocalisation();
  const line = selectionRangeLine(
    range,
    { from: from?.title ?? "", to: to.heading?.title ?? "" },
    rangeKind(to.target),
    searching,
    language,
  );
  if (line === null) return;
  const label = strings.library.selectToHere.action;
  openOverlay({
    label: to.heading?.title ?? label,
    anchor: pressedRect(),
    sheet: true,
    keepsContent: true,
    render: (close) => (
      <>
        {to.heading !== undefined && (
          <CardHeading>
            {to.heading.covers !== undefined && (
              <Mosaic paths={to.heading.covers} size={CELL * 5} radius={RADIUS.badge} />
            )}
            {to.heading.artist !== undefined && (
              <ArtistImage artist={to.heading.artist} size={CELL * 5} />
            )}
            <CardHeadingLines title={to.heading.title} subtitle={to.heading.subtitle} />
          </CardHeading>
        )}
        <MenuRow
          action="select"
          label={label}
          line={line.line}
          lineRead="label"
          disabled={!line.enabled}
          divider={false}
          onPress={() => {
            close();
            selectRangeTo(key);
          }}
        />
      </>
    ),
  });
};

/** TalkBack's Select to Here on a row: the range at once, then the new count announced. */
export const selectToHereNow = (key: string): void => {
  if (!selectRangeTo(key)) return;
  const { strings } = currentLocalisation();
  const count = currentSelection().keys.size;
  const kind = rangeKind(headingOf(key).target);
  AccessibilityInfo.announceForAccessibility(
    kind === "track" ? strings.library.selected(count) : strings.library.kindCounts[kind](count),
  );
};
