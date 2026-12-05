import IconChevronDown from "@tabler/icons-react-native/IconChevronDown";
import type { GestureResponderEvent } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";

import { CELL } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { heldTouchFree } from "@/motion/heldTouchFree";

import { closeNowPlaying, pressFollowsUiTap, tapCloseNowPlayingOnUi } from "./sheet";
import { useUiTap } from "./uiTap";

/** Travel before the sheet's drag down takes the touch over, as `DismissArea`'s, in dp. */
const DRAG_SLOP = CELL * 1.5;

const tapClose = (): void => {
  "worklet";
  tapCloseNowPlayingOnUi();
};

/** A press the UI thread didn't take first (a screen reader's, or one at the edge of its slop). */
const close = (event: GestureResponderEvent): void => {
  if (!pressFollowsUiTap("closeHandle", event.nativeEvent.timestamp))
    closeNowPlaying(undefined, "chevron");
};

/**
 * The chevron at the top of Now Playing. A tap starts the sheet's closing spring on the UI
 * thread, before JS hears the press (#1604); it has no long press, so any hold is a tap.
 */
export function CloseHandle({ label, ink }: { label: string; ink?: string | undefined }) {
  const tap = useUiTap({
    enabled: heldTouchFree,
    longPressMs: Number.POSITIVE_INFINITY,
    slop: DRAG_SLOP,
    onTap: tapClose,
  });
  return (
    <GestureDetector gesture={tap}>
      <IconButton icon={IconChevronDown} label={label} ink={ink} onPress={close} />
    </GestureDetector>
  );
}
