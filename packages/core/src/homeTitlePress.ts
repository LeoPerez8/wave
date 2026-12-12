import type { Catalogue } from "./localisation.ts";

/** What a press on Home's title opens. */
export type HomeTitleActionId = "edit" | "adjustRecommendations";

export interface HomeTitleAction {
  readonly id: HomeTitleActionId;
  readonly label: string;
}

/** What a tap and a long press on Home's title open. */
export interface HomeTitlePresses {
  readonly tap: HomeTitleAction;
  readonly longPress: HomeTitleAction;
}

/**
 * A tap on Home's title opens Adjust recommendations (Discover's sliders) and a
 * long press opens Edit Home, each card at once, with no menu between. Settings
 * is the gear on Home's title line (#1932). Discover's rows need YT Music, so
 * with it off there is nothing to adjust and a tap opens Edit Home too.
 */
export const homeTitlePresses = (
  { ytMusic }: { readonly ytMusic: boolean },
  strings: Catalogue,
): HomeTitlePresses => {
  const edit: HomeTitleAction = { id: "edit", label: strings.home.edit };
  return {
    tap: ytMusic
      ? { id: "adjustRecommendations", label: strings.home.adjustRecommendations }
      : edit,
    longPress: edit,
  };
};
