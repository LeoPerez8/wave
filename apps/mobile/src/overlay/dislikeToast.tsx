import IconThumbDownFilled from "@tabler/icons-react-native/IconThumbDownFilled";
import { dislikeToast, ICON } from "@wave/core";

import { currentLocalisation } from "@/localisation/localisation";
import { useThemeColor } from "@/theme/useThemeColor";

import { showUndoToast } from "./undoToast";

function ToastIcon() {
  const foreground = useThemeColor("foreground");
  return <IconThumbDownFilled size={ICON.small.size} color={foreground} />;
}

/** Confirms disliking [count] songs, with Undo ([undo] puts back what was there before). */
export const showDislikeToast = (on: boolean, count: number, undo: () => void): void => {
  const text = dislikeToast(on, count, currentLocalisation().language);
  if (text !== null) void showUndoToast(text, undo, <ToastIcon />);
};
