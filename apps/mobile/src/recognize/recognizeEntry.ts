import {
  recognizeEntryAction,
  type RecognizeMatch,
  type RecognizeSource,
  type YtSong,
} from "@wave/core";

/** Subscribe before taking the cold-start request, so a warm request cannot fall between them. */
export const followRecognizeRequests = (
  inbox: {
    readonly take: () => boolean;
    readonly subscribe: (listener: () => void) => () => void;
  },
  open: () => void,
): (() => void) => {
  const receive = (): void => {
    if (inbox.take()) open();
  };
  const stop = inbox.subscribe(receive);
  receive();
  return stop;
};

export const followRecognizeMatches = <T>(
  inbox: {
    readonly take: () => T | null;
    readonly subscribe: (listener: () => void) => () => void;
  },
  open: (match: T) => void,
): (() => void) => {
  const receive = (): void => {
    const match = inbox.take();
    if (match !== null) open(match);
  };
  const stop = inbox.subscribe(receive);
  receive();
  return stop;
};

export type RecognizeOpening<S extends YtSong = YtSong> =
  | { readonly kind: "capture"; readonly source: RecognizeSource | "auto" }
  | { readonly kind: "match"; readonly match: RecognizeMatch<S> }
  /** The tile tap whose session the Listening notification's tap hands to the card. */
  | { readonly kind: "session"; readonly tap: number };

/** All entry points share this card lifetime, including before React mounts it. */
export const createRecognizeEntry = <S extends YtSong = YtSong>(deps: {
  readonly foreground: () => boolean;
  readonly cancelTile: () => void;
  /** Whether the tile session a Listening notification's tap names would open a card. */
  readonly sessionOpens?: (tap: number) => boolean;
  /** A Listening notification's tap [tap] opened no card. */
  readonly dropped?: (tap: number) => void;
  readonly show: (source: RecognizeOpening<S>, closed: () => void) => void | (() => void);
}) => {
  let cardOpen = false;
  /** The tile tap whose session the open card follows, if it does. */
  let followed: number | null = null;
  let dismiss: (() => void) | void;
  let generation = 0;
  let pending: RecognizeOpening<S> | null = null;
  const resume = (): void => {
    const action = recognizeEntryAction({
      pending: pending !== null,
      opening: pending?.kind ?? "capture",
      foreground: deps.foreground(),
      cardOpen,
      cardFollowsSession: pending?.kind === "session" && pending.tap === followed,
      sessionGone: pending?.kind === "session" && deps.sessionOpens?.(pending.tap) === false,
    });
    if (action === "wait") return;
    const source = pending!;
    pending = null;
    if (action === "drop" && source.kind === "session") deps.dropped?.(source.tap);
    if (action === "keep" || action === "drop") return;
    if (source.kind === "capture") deps.cancelTile();
    const current = ++generation;
    if (typeof dismiss === "function") dismiss();
    cardOpen = true;
    followed = source.kind === "session" ? source.tap : null;
    dismiss = deps.show(source, () => {
      if (current !== generation) return;
      cardOpen = false;
      followed = null;
    });
  };
  return {
    request: (source: RecognizeOpening<S> = { kind: "capture", source: "auto" }): void => {
      pending = source;
      resume();
    },
    resume,
  };
};
