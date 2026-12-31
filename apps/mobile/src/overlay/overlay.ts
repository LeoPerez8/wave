import { highlightedOrigin, originOfNewCard } from "@wave/core";
import type { OverlayAlign, OverlayRect } from "@wave/core";
import type { ReactNode } from "react";
import { createContext, useSyncExternalStore } from "react";

import { makeExternalStore } from "@wave/client/externalStore";
import { readCardOriginWith } from "@/motion/cardOrigin";
import { pressedElement, type PressedElement, type PreparedHold } from "@/motion/pressedRect";
import type { Measurable } from "@/motion/measureRect";
import { traceLongPress } from "@/motion/longPressTrace";
import { cancelHeldTouch } from "@/motion/heldTouchState";

/**
 * Wave's dialogs and menus: floating glass cards drawn by `OverlayHost` at the
 * app root (not in a `Modal`, which is a separate Android window the glass
 * can't see through). Open one from anywhere, React or not.
 */
export interface OverlayRequest {
  /** What a screen reader calls the card when it takes focus, e.g. "Shuffle". */
  readonly label: string;
  /** The card's content. `close` fades the card out; call it once a choice is made. */
  readonly render: (close: () => void) => ReactNode;
  /** Runs when Back or a tap outside the card dismisses it (not when content calls `close`). */
  readonly onDismiss?: () => void;
  /** Runs once the host removes the card after its exit, e.g. to start a picked import. */
  readonly onClosed?: () => void;
  /**
   * Float next to this rect in the window (a menu next to its row: below it,
   * or above when there's no room) instead of centred. See `pressedRect`.
   */
  readonly anchor?: OverlayRect | undefined;
  /**
   * A long-press menu about one thing (a song, album, artist, playlist, genre, mix, YT Music
   * item, unavailable entry, Now Playing's ⋯): it opens as a sheet docked to the bottom edge,
   * in the same place whatever row opened it, with its heading always shown (Core's
   * `placeOverlayCard`). What was pressed stays highlighted. Small option cards (Sort, Import,
   * title cards…) leave it unset and stay beside their button.
   */
  readonly sheet?: boolean;
  /** "top" for a card with a text field: it sits near the top, clear of the keyboard. Centred by default. */
  readonly align?: OverlayAlign;
  /**
   * `render` reads no state of its own, its content reading what it shows: the host calls it once
   * per open instead of on every render of the card (#1641). A menu's.
   */
  readonly keepsContent?: boolean;
  /**
   * `render` draws the whole window itself (an album's cover seen large), in place of a card over
   * a veil (`OverlayFill`). Its content is rendered once, as with `keepsContent`.
   */
  readonly fills?: boolean;
  /**
   * The flight (`motion/flight.ts`) its card opens around and closes into: it shows as that
   * arrives. What was pressed is in the card by then, so nothing is highlighted behind it.
   */
  readonly flight?: string;
  /** A full-window transition that drives its own opacity and movement. */
  readonly fillMotionMs?: number;
}

export interface OverlayHandle {
  /** Fades the card out. Does nothing once it is closing. */
  readonly close: () => void;
}

export interface OverlayEntry {
  readonly id: number;
  readonly request: OverlayRequest;
  /** The first sheet uses the permanent shell. Stacked cards keep their own mounts. */
  readonly hosted?: boolean;
  /** Fading out; the host removes it once the animation ends. */
  readonly closing: boolean;
  /** A temporary search takes Back before its card does. */
  readonly search?:
    | {
        readonly close: () => void;
        /** Hide the IME without changing the search's frame or results during fade-out. */
        readonly dismissKeyboard: () => void;
      }
    | undefined;
  /**
   * The row, tile or button whose press opened it (or the card it follows up
   * on), highlighted while it is open; undefined when no press opened it.
   */
  readonly origin: PressedElement | undefined;
  /** It was prepared during a long press's hold (#1611): the UI thread shows it at the delay. */
  readonly hold?: PreparedHold | undefined;
}

/** Open cards, bottom to top. */
const entries = makeExternalStore<readonly OverlayEntry[]>([]);
/**
 * The card a long press prepared during its hold (#1611), hidden from everything but the host:
 * no Back, origin or open-card logic sees it until `revealPreparedFrom` opens it.
 */
const prepared = makeExternalStore<OverlayEntry | null>(null);
let nextId = 1;
/** Origins kept by `followUp` across async work, innermost last. */
let held: readonly { readonly origin: PressedElement | undefined }[] = [];
let interactionRevision = 0;

/** Identifies the card consuming a held touch, including while it fades out. */
export const OverlayId = createContext<number | undefined>(undefined);

/** Where a view of the card's content rests, whatever the card's entrance or exit has moved it by. */
export const OverlayPlace = createContext<
  ((node: Measurable | null) => OverlayRect | undefined) | undefined
>(undefined);

/** Height available to card content after the host's vertical padding, in dp. */
export const OverlayContentHeight = createContext(Infinity);

/** Width available to card content between the host's side paddings, in dp. */
export const OverlayContentWidth = createContext(Infinity);

/** Async measurements must not run choices on dismissed or covered cards. */
const isOverlayInteractive = (id: number): boolean =>
  entries.get().findLast((entry) => !entry.closing)?.id === id;

/** Covering a card invalidates its old finger, even if the card becomes frontmost again. */
export const captureOverlayTouch = (id: number): (() => boolean) => {
  const revision = interactionRevision;
  return () => revision === interactionRevision && isOverlayInteractive(id);
};

/** What a card opening now is about (see Core `originOfNewCard`). */
const originNow = (): PressedElement | undefined =>
  originOfNewCard({ pressed: pressedElement(), held: held.at(-1)?.origin, cards: entries.get() });

/**
 * A long press is preparing its menu during the hold (#1611): the card fills in hidden,
 * replacing any older prepared card. Closing it before it opens drops it.
 */
const prepareOverlay = (request: OverlayRequest, hold: PreparedHold): OverlayHandle => {
  const id = nextId++;
  const origin = originNow();
  if (origin !== undefined) traceLongPress(origin.key, "overlay-prepared", `id=${id}`);
  const hosted = request.sheet === true && entries.get().length === 0;
  prepared.set({ id, request, closing: false, origin, hold, hosted });
  return { close: () => closeOverlay(id) };
};

/**
 * The long press of the `Press` known as [key] reached its delay: the card it prepared opens,
 * as `openOverlay` would have opened it, in place (no new render of its content). Whether it had
 * one.
 */
export const revealPreparedFrom = (key: number): boolean => {
  const card = prepared.get();
  if (card === null || card.origin?.key !== key) return false;
  interactionRevision += 1;
  if (entries.get().some((entry) => !entry.closing)) cancelHeldTouch();
  traceLongPress(key, "overlay-opened", `id=${card.id} prepared`);
  // The delay has elapsed. Even an unfinished card now commits at normal event priority.
  entries.update((list) => [...list, card]);
  prepared.set(null);
  return true;
};

/** The long press of the `Press` known as [key] was called off: the card it prepared goes. */
export const dropPreparedFrom = (key: number): void => {
  const card = prepared.get();
  if (card === null || card.origin?.key !== key) return;
  traceLongPress(key, "overlay-dropped", `id=${card.id}`);
  prepared.set(null);
};

/** Fades a card out (the host passes this to `render`). */
export const closeOverlay = (id: number): void => {
  if (prepared.get()?.id === id) {
    prepared.set(null);
    return;
  }
  const closingEntry = entries.get().find((entry) => entry.id === id);
  if (isOverlayInteractive(id)) {
    interactionRevision += 1;
    cancelHeldTouch();
  }
  entries.update((list) =>
    list.some((entry) => entry.id === id && !entry.closing)
      ? list.map((entry) => (entry.id === id ? { ...entry, closing: true } : entry))
      : list,
  );
  if (closingEntry?.closing === false) closingEntry.search?.dismissKeyboard();
};

/** Shows a card over everything; it stays until closed or dismissed. */
export const openOverlay = (request: OverlayRequest): OverlayHandle => {
  const hold = originNow()?.hold;
  if (hold?.hidden() === true) return prepareOverlay(request, hold);
  interactionRevision += 1;
  // A follow-up card starts with no inherited finger. The original native
  // player callbacks remain invalid even though the held touch is cleared.
  if (entries.get().some((entry) => !entry.closing)) cancelHeldTouch();
  const id = nextId++;
  const origin = request.flight === undefined ? originNow() : undefined;
  if (origin?.menuAllowed !== undefined) traceLongPress(origin.key, "overlay-opened", `id=${id}`);
  const hosted = request.sheet === true && entries.get().length === 0 && prepared.get() === null;
  entries.update((list) => [...list, { id, request, closing: false, origin, hosted }]);
  return { close: () => closeOverlay(id) };
};

/**
 * Shows a card that answers with a value: `finish(value)` resolves with it and
 * closes the card, Back or a tap outside resolves with `dismissed`.
 */
export const presentOverlay = <T>(request: {
  readonly label: string;
  readonly render: (finish: (value: T) => void) => ReactNode;
  readonly dismissed: T;
  readonly align?: OverlayAlign;
}): Promise<T> =>
  new Promise<T>((resolve) => {
    let settled = false;
    const settle = (value: T): void => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const handle = openOverlay({
      label: request.label,
      align: request.align,
      render: () =>
        request.render((value) => {
          settle(value);
          handle.close();
        }),
      onDismiss: () => settle(request.dismissed),
    });
  });

/**
 * Runs async work that ends in a follow-up card (a name prompt after loading
 * names), keeping what the press or card that started it is about, so the
 * follow-up highlights the same element. Call it from the press or the card's
 * choice, before anything awaits. Work that ends, failed or not, with no card
 * of that press open and none still coming tells the press (`nothingOpened`).
 */
export const followUp = <T>(work: () => Promise<T>): Promise<T> => {
  const hold = { origin: originNow() };
  held = [...held, hold];
  const release = (): void => {
    held = held.filter((other) => other !== hold);
    // Each press has its own, handed on with it: [origin.key] only names the row, which an older
    // press's read or fading card shares.
    const nothingOpened = hold.origin?.nothingOpened;
    if (nothingOpened === undefined) return;
    const cards = [prepared.get(), ...entries.get(), ...held];
    if (!cards.some((card) => card?.origin?.nothingOpened === nothingOpened)) nothingOpened();
  };
  return work().finally(release);
};

/**
 * Whether the `Press` known as `key` is what the frontmost card is about: it
 * reads as selected while its card (or a follow-up) is open.
 */
export const useIsOverlayOrigin = (key: number): boolean =>
  useSyncExternalStore(entries.subscribe, () => highlightedOrigin(entries.get())?.key === key);

/** Consume Back using live state, including while the last card is fading away. */
export const dismissTopOverlay = (): boolean => {
  const list = entries.get();
  const top = list.findLast((entry) => !entry.closing);
  if (top?.search !== undefined) top.search.close();
  else if (top !== undefined) dismissOverlay(top);
  return list.length > 0;
};

/**
 * The card's search field reports whether it is open. A prepared card's content reports while
 * it is still hidden (#1611): the card carries it as it opens.
 */
export const setOverlaySearch = (id: number, search: OverlayEntry["search"]): void => {
  const card = prepared.get();
  if (card?.id === id) {
    if (card.search !== search) prepared.set({ ...card, search });
    return;
  }
  entries.update((list) =>
    list.some((entry) => entry.id === id && entry.search !== search)
      ? list.map((entry) => (entry.id === id ? { ...entry, search } : entry))
      : list,
  );
};

/**
 * Runs [run] once the card [id] is open: now, unless it is a card prepared during a hold (#1611),
 * which content mounts before it opens; then when `revealPreparedFrom` opens it, after the
 * finger is held and the card is frontmost. Never, if it is dropped first. Gives the function
 * that stops waiting.
 */
export const whenOverlayOpens = (id: number, run: () => void): (() => void) => {
  if (prepared.get()?.id !== id) {
    run();
    return () => {};
  }
  const stop = (): void => {
    stopEntries();
    stopPrepared();
  };
  const stopEntries = entries.subscribe(() => {
    if (!entries.get().some((entry) => entry.id === id)) return;
    stop();
    run();
  });
  const stopPrepared = prepared.subscribe(() => {
    if (prepared.get()?.id !== id && !entries.get().some((entry) => entry.id === id)) stop();
  });
  return stop;
};

/** Whether the card closing now is put away (Back, a tap outside, a drag), not by an entry of it. */
let dismissing = false;

/**
 * Runs [run] once, as the card [id] starts to close or goes, telling it whether the card was
 * dismissed. Gives the function that stops waiting.
 */
export const whenOverlayCloses = (id: number, run: (dismissed: boolean) => void): (() => void) => {
  const open = (): boolean =>
    prepared.get()?.id === id || entries.get().some((entry) => entry.id === id && !entry.closing);
  let seen = open();
  const stop = entries.subscribe(() => {
    if (open()) seen = true;
    else if (seen) {
      stop();
      run(dismissing);
    }
  });
  return stop;
};

/** The `Press` (`PressedElement.key`) that opened the card [id], prepared or open. */
export const overlayOriginKey = (id: number): number | undefined =>
  (prepared.get()?.id === id ? prepared.get() : entries.get().find((entry) => entry.id === id))
    ?.origin?.key;

/** Whether a card is open now (one fading out doesn't count). */
export const isOverlayOpen = (): boolean => entries.get().some((entry) => !entry.closing);

/**
 * Counts every card opened or prepared so far: work that ends in a card asks it before and after,
 * so that it opens nothing over what the listener has since opened.
 */
export const cardsSoFar = (): number => nextId - 1;

// A card its own entry is closing counts: Select closes the menu, then starts the selection.
readCardOriginWith(() => entries.get().at(-1)?.origin?.rect);

/** Calls [listener] when a card opens or closes; gives the function that stops it. */
export const onOverlaysChange = (listener: () => void): (() => void) => entries.subscribe(listener);

/**
 * Whether any card is on screen (one fading out counts), followed only while [following]: until
 * then it's false and a card opening renders nothing here. The closed player stays out of a
 * long-press menu's first frame this way (#2239).
 */
export const useCardsShownWhile = (following: boolean): boolean =>
  useSyncExternalStore(entries.subscribe, () => following && entries.get().length > 0);

// For OverlayHost.

export const useOverlayEntries = (): readonly OverlayEntry[] =>
  useSyncExternalStore(entries.subscribe, entries.get);

/** What the host draws: the open cards, bottom to top, then the prepared one (hidden). */
export interface HostCards {
  readonly entries: readonly OverlayEntry[];
  readonly prepared: OverlayEntry | null;
}
export const hostCards = (): HostCards => ({ entries: entries.get(), prepared: prepared.get() });
/** Calls [changed] when an open or prepared card changes. */
export const onHostCardsChange = (changed: () => void): (() => void) => {
  const stopEntries = entries.subscribe(changed);
  const stopPrepared = prepared.subscribe(changed);
  return () => {
    stopEntries();
    stopPrepared();
  };
};

/** Back or a tap outside: closes the card and tells its opener. */
export const dismissOverlay = (entry: OverlayEntry): void => {
  if (entry.closing) return;
  dismissing = true;
  try {
    closeOverlay(entry.id);
  } finally {
    dismissing = false;
  }
  entry.request.onDismiss?.();
};

/**
 * Dismisses every card the `Press` known as `key` opened (and its follow-ups).
 */
export const dismissOverlaysFrom = (key: number): void => {
  for (const entry of entries.get()) {
    if (entry.origin?.key === key) dismissOverlay(entry);
  }
};

/**
 * Dismisses every open card, topmost first, as Back would. Something that
 * replaces what was on screen (a share to Wave, Now Playing sliding away)
 * leaves no card behind.
 */
export const dismissAllOverlays = (): void => {
  for (const entry of [...entries.get()].reverse()) dismissOverlay(entry);
};

/** Called by the host once a closing card has faded out. */
export const removeOverlay = (id: number): void => {
  const removed = entries.get().find((entry) => entry.id === id);
  enteredCards.delete(id);
  entries.update((list) => list.filter((entry) => entry.id !== id));
  removed?.request.onClosed?.();
};

/** Cards whose entrance has ended: they stand where they stay (`overlayEntered`). */
const enteredCards = new Set<number>();

/** The host's: card [id]'s entrance ended, so slide to choose can trust what it measures there. */
export const overlayEntered = (id: number): void => {
  enteredCards.add(id);
};

/** Whether card [id] has come in all the way: measured now, its entries are where they stay. */
export const hasOverlayEntered = (id: number): boolean => enteredCards.has(id);
