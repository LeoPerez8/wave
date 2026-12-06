import { en, type Catalogue } from "./catalogueEn.ts";
import { communityLookId, type LookRow } from "./looks.ts";

/** Where a preview was started, which a tap on the preview bar's Look returns to. */
export type LookPreviewOrigin = "appearance" | "community";

/**
 * A Look shown across the app before Apply or Cancel (#1839): the Look, its author for a
 * community Look (the gallery's name; a `LookRow` doesn't carry it), and where it was picked.
 * It is never stored, so Wave killed during one opens in the kept Appearance.
 */
export interface LookPreview {
  readonly look: LookRow;
  readonly author: string | null;
  readonly origin: LookPreviewOrigin;
}

/** What can happen to a preview. */
export type LookPreviewEvent =
  /** A Look's card was tapped (or the menu's Apply previews it first): starts or swaps. */
  | {
      readonly kind: "start";
      readonly look: LookRow;
      readonly author?: string | null;
      readonly origin?: LookPreviewOrigin;
    }
  /** Another screen opened, or Back: the preview follows. */
  | { readonly kind: "navigate" }
  /** The bar's ×. */
  | { readonly kind: "cancel" }
  /** Apply kept the Look [id] (after the icon prompt, if any). */
  | { readonly kind: "apply"; readonly id: string }
  /** An Appearance option was changed here while the preview showed. */
  | { readonly kind: "optionChanged" }
  /** Your Looks changed (saved, renamed, deleted, here or by the Wave account). */
  | { readonly kind: "looksChanged"; readonly rows: readonly LookRow[] };

/** A preview's next state and what the app does about it. */
export interface LookPreviewStep {
  readonly preview: LookPreview | null;
  /**
   * The options to show over the kept ones: a Look's, null for the kept Appearance again, or
   * undefined when what shows stays as it is.
   */
  readonly show: LookRow | null | undefined;
  /** The Look whose options are kept now (Apply, or an option changed during its preview), else null. */
  readonly keep: LookRow | null;
  /** What TalkBack says as a Look starts showing, else null. */
  readonly announce: string | null;
}

const unchanged = (preview: LookPreview | null): LookPreviewStep => ({
  preview,
  show: undefined,
  keep: null,
  announce: null,
});

const ended = (keep: LookRow | null): LookPreviewStep => ({
  preview: null,
  show: null,
  keep,
  announce: null,
});

/**
 * The preview's lifetime: a tap starts it or swaps the Look, navigating never ends it, Cancel
 * ends it showing the kept Appearance, Apply ends it keeping the Look, and changing an option
 * keeps the Look first so the change lands on it. A Look of yours deleted meanwhile ends it; one
 * the account changed shows as it is now.
 */
export const lookPreviewStep = (
  preview: LookPreview | null,
  event: LookPreviewEvent,
  { looks: text }: Catalogue = en,
): LookPreviewStep => {
  switch (event.kind) {
    case "start": {
      if (preview !== null && preview.look === event.look) return unchanged(preview);
      const next: LookPreview = {
        look: event.look,
        author: event.author ?? null,
        origin: event.origin ?? preview?.origin ?? "appearance",
      };
      return {
        preview: next,
        show: next.look,
        keep: null,
        announce: text.previewing(next.look.name),
      };
    }
    case "navigate":
      return unchanged(preview);
    case "cancel":
      return preview === null ? unchanged(null) : ended(null);
    case "apply":
      return preview?.look.id === event.id ? ended(preview.look) : unchanged(preview);
    case "optionChanged":
      return preview === null ? unchanged(null) : ended(preview.look);
    case "looksChanged": {
      if (preview === null || communityLookId(preview.look.id) !== null) return unchanged(preview);
      const now = event.rows.find((row) => row.id === preview.look.id);
      if (now === undefined) return ended(null);
      if (now === preview.look) return unchanged(preview);
      return { preview: { ...preview, look: now }, show: now, keep: null, announce: null };
    }
  }
};

/** The floating preview bar's texts (#1839). */
export interface LookPreviewBar {
  /** The small line over the name: "Preview", or "Preview · by <author>". */
  readonly kicker: string;
  readonly name: string;
  /** The Look's button as TalkBack reads it. */
  readonly spoken: string;
  /** What a tap on the Look does: back to where the preview started. */
  readonly returnHint: string;
  readonly cancel: string;
  readonly apply: string;
  /** The ••• button's label. */
  readonly more: string;
}

export const lookPreviewBar = (
  { look, author, origin }: LookPreview,
  { looks: text }: Catalogue = en,
): LookPreviewBar => {
  const kicker = author === null ? text.preview : text.previewBy(author);
  return {
    kicker,
    name: look.name,
    spoken: `${kicker}, ${look.name}`,
    returnHint: origin === "community" ? text.returnToCommunity : text.returnToAppearance,
    cancel: text.cancelPreview,
    apply: text.apply,
    more: text.moreActions,
  };
};
