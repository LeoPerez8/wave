import type { OverlayRect } from "@wave/core";

/**
 * The long-press menu's veil, armed from the press itself (#1648). `OverlayHost` mounts one veil
 * when Wave starts and registers it here; a `Press` whose long press opens a menu arms it as the
 * finger goes down, with the touch's timestamp, the delay and the row it measured. The UI thread
 * then shows it at the delay, whatever JS is doing, unless the press is called off first. The
 * card that press opens takes the veil over (`adoptMenuVeil`) and takes it away as it closes.
 * This module holds no native code, so `Press` and its tests stay free of the host.
 */
export interface MenuVeilArm {
  /** The `Press` arming it (`PressedElement.key`). */
  readonly key: number;
  /** The finger down, on the touch's clock (a touch event's `timestamp`, the frame clock's). */
  readonly touchAt: number;
  /** The long-press delay. */
  readonly delayMs: number;
  /** Where the row sits in the window, left clear of the veil; undefined dims the whole window. */
  readonly rect: OverlayRect | undefined;
  /** The highlight's corners when not the row's own (the Library | Online toggle's pill). */
  readonly radius: number | undefined;
  /** The row sits on the floating chrome, so the chrome never hides it. */
  readonly onChrome: boolean;
  /** The UI thread showed the veil in the frame at [atMs]. */
  readonly shown: (atMs: number) => void;
}

/** What the host's veil does; every call goes to the UI thread. */
export interface MenuVeilHost {
  /** Places the veil around the row and shows it at the delay, unless disarmed first. */
  readonly arm: (arm: MenuVeilArm) => void;
  /** Stops the delay's count and fades out a veil already shown. */
  readonly hide: () => void;
  /** A card opened by JS over the veil: it shows now, if its delay hasn't shown it already. */
  readonly show: () => void;
}

let host: MenuVeilHost | null = null;
/** The press the veil is armed for, and the card that took it over (null until one does). */
let armed: { readonly key: number; adopted: number | null } | null = null;

/** The host registers its veil as it mounts, and null as it unmounts. */
export const setMenuVeilHost = (next: MenuVeilHost | null): void => {
  host = next;
  armed = null;
};

/** A press whose long press opens a menu went down: the veil shows at its delay. */
export const armMenuVeil = (arm: MenuVeilArm): void => {
  if (host === null) return;
  armed = { key: arm.key, adopted: null };
  host.arm(arm);
};

/**
 * The press known as [key] was called off (lifted early, slid, cancelled, opened nothing): its
 * veil goes. A veil a card has taken over stays with the card.
 */
export const disarmMenuVeil = (key: number): void => {
  if (armed?.key !== key || armed.adopted !== null) return;
  armed = null;
  host?.hide();
};

/**
 * Card [id], opened or prepared by the press known as [key], takes the armed veil over: it draws
 * no veil of its own. Whether it did.
 */
export const adoptMenuVeil = (id: number, key: number | undefined): boolean => {
  if (host === null || armed === null || armed.key !== key) return false;
  if (armed.adopted !== null && armed.adopted !== id) return false;
  armed.adopted = id;
  return true;
};

/** Card [id] shows, opened by JS: the veil it took over shows with it. */
export const menuVeilOpened = (id: number): void => {
  if (armed?.adopted === id) host?.show();
};

/** Card [id] closes or goes: the veil it took over goes with it. */
export const menuVeilClosed = (id: number): void => {
  if (armed?.adopted !== id) return;
  armed = null;
  host?.hide();
};
