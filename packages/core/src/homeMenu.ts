import type { Catalogue } from "./localisation.ts";

/** What an entry of Home's menu does. */
export type HomeMenuId = "edit" | "adjustRecommendations";

export interface HomeMenuEntry {
  readonly id: HomeMenuId;
  readonly label: string;
}

/**
 * Home's menu, opened by a long press on its title (#1696): Edit Home and
 * Adjust recommendations (Discover's sliders). Settings is the gear on Home's
 * title line instead (#1932). Discover's rows need YT Music, so with it off
 * there is nothing to adjust and the entry is left out.
 */
export const homeMenu = (
  { ytMusic }: { readonly ytMusic: boolean },
  strings: Catalogue,
): readonly HomeMenuEntry[] => [
  { id: "edit", label: strings.home.edit },
  ...(ytMusic
    ? [{ id: "adjustRecommendations" as const, label: strings.home.adjustRecommendations }]
    : []),
];
