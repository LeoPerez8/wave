import IconStarFilled from "@tabler/icons-react-native/IconStarFilled";
import { favoriteToast, type FavoriteSource, ICON } from "@wave/core";

import { currentLocalisation } from "@/localisation/localisation";
import { useThemeColor } from "@/theme/useThemeColor";

import { showToast } from "./toast";

function FavoriteIcon() {
  const highlight = useThemeColor("highlight");
  return <IconStarFilled size={ICON.small.size} color={highlight} />;
}

/** Confirms a favorite where the song's star doesn't already show the change. */
export const showFavoriteToast = (source: FavoriteSource, on: boolean, count: number): void => {
  const text = favoriteToast(source, on, count, currentLocalisation().language);
  if (text !== null) void showToast(text, null, <FavoriteIcon />);
};
