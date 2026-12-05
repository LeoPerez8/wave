import type { Catalogue } from "./localisation.ts";

/** What an entry of Home's menu does. */
export type HomeMenuId = "edit" | "adjustRecommendations" | "settings";

export interface HomeMenuEntry {
  readonly id: HomeMenuId;
  readonly label: string;
}

/**
 * Home's menu, opened by the title's ⋯ and its long press (#1696): Edit Home,
 * Adjust recommendations (Discover's sliders) and Settings. Discover's rows
 * need YT Music, so with it off there is nothing to adjust and the entry is
 * left out.
 */
export const homeMenu = (
  { ytMusic }: { readonly ytMusic: boolean },
  strings: Catalogue,
): readonly HomeMenuEntry[] => [
  { id: "edit", label: strings.home.edit },
  ...(ytMusic
    ? [{ id: "adjustRecommendations" as const, label: strings.home.adjustRecommendations }]
    : []),
  { id: "settings", label: strings.home.settings },
];
