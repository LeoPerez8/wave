import IconStarFilled from "@tabler/icons-react-native/IconStarFilled";
import { favoriteToast, type FavoriteSource, ICON } from "@wave/core";

import { currentLocalisation } from "@/localisation/localisation";
import { useThemeColor } from "@/theme/useThemeColor";

import { showToast } from "./toast";
import { showUndoToast } from "./undoToast";

function FavoriteIcon() {
  const highlight = useThemeColor("highlight");
  return <IconStarFilled size={ICON.small.size} color={highlight} />;
}

/**
 * Confirms starring [count] songs where the star doesn't already show the change, or unstarring
 * them, with Undo ([undo] puts the stars back). Core's `favoriteToast` says where.
 */
export const showFavoriteToast = (
  source: FavoriteSource,
  on: boolean,
  count: number,
  undo: () => void,
): void => {
  const text = favoriteToast(source, on, count, currentLocalisation().language);
  if (text === null) return;
  if (on) void showToast(text, null, <FavoriteIcon />);
  else void showUndoToast(text, undo);
};
