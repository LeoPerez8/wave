import type { OverlayRect } from "@wave/core";
import { makeExternalStore } from "@wave/client/externalStore";
import { useSyncExternalStore } from "react";

import type { FlightPlace } from "@/motion/flight";
import { pressedKey } from "@/motion/pressedRect";

/**
 * The song held for its menu, whose cover, title and artist go from its row to the menu's head
 * and come back as it closes. The row says what it draws as the press begins; the head
 * (`HeldPart`) takes it from there, and only the held row follows it.
 */
export type HeldPartName = "cover" | "title" | "line";

export interface HeldSong {
  /** The cover the row is showing; none while it shows no picture. */
  readonly cover: string | undefined;
  readonly title: string;
  /** Its second line as drawn, which starts with the artist where the menu's head says it. */
  readonly line: string;
  /** Where each part sits; nothing once the row shows another song. */
  readonly from: Readonly<Record<HeldPartName, FlightPlace>>;
  /** The row follows its parts, to leave the place of those that are away. */
  readonly follow: (following: boolean) => void;
}

interface Held extends HeldSong {
  line: string;
  /** The press that opens the menu (`PressedElement.key`). */
  readonly key: number | undefined;
  /** The card whose head takes the song: not one that opens over it later. */
  card: number | undefined;
}

let held: Held | null = null;

/** A row's long press, before it asks for its menu. */
export const holdSong = (song: HeldSong): void => {
  held = { ...song, key: pressedKey(), card: undefined };
};

/**
 * The song held for [part] of the head of the card [id], which the press [key] opened: only the
 * first such card has it, and only a part that shows what its row does ([text]) can come from
 * there. The head may say less than the row's second line; what flies is what the head says.
 */
export const heldFor = (
  { id, key }: { id: number | undefined; key: number | undefined },
  part: HeldPartName,
  text = "",
): HeldSong | null => {
  if (held === null || id === undefined || key === undefined || held.key !== key) return null;
  if ((held.card ?? id) !== id) return null;
  if (part === "cover" && held.cover === undefined) return null;
  if (part === "title" && held.title !== text) return null;
  if (part === "line") {
    if (text === "" || !held.line.startsWith(text)) return null;
    held.line = text;
  }
  held.card = id;
  return held;
};

/** The parts away from the held row now, by name. */
export const heldAway = makeExternalStore("");

const NEVER = () => () => {};
const NOTHING = () => "";

/** The parts of this row that are away, followed only while [following]: other rows never render. */
export const useHeldAway = (following: boolean): string =>
  useSyncExternalStore(following ? heldAway.subscribe : NEVER, following ? heldAway.get : NOTHING);

/**
 * Where [node] rests in a sheet docked to the foot of [veil], wherever the sheet's entrance has
 * got to: its place in the [card], on the card at rest [lowered] by what a finger dragged it.
 */
export const restingInSheet = (
  node: OverlayRect | undefined,
  card: OverlayRect | undefined,
  veil: OverlayRect | undefined,
  lowered: number,
): OverlayRect | undefined => {
  if (node === undefined || card === undefined || veil === undefined) return undefined;
  const by = veil.bottom - card.bottom + lowered;
  return { ...node, top: node.top + by, bottom: node.bottom + by };
};
