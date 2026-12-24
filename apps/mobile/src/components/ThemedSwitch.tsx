import { SWITCH_COLOURS, SWITCH_TRACK_OPACITY, withOpacity } from "@wave/core";
import { Switch, type SwitchProps } from "react-native";

import { countInteraction } from "@/lib/interactionCounts";
import { useThemeColor } from "@/theme/useThemeColor";

/** Android's switch in Core's switch tokens (`SWITCH_COLOURS`), whose thumb always stands out. */
export function ThemedSwitch(
  props: Omit<SwitchProps, "trackColor" | "thumbColor"> & { value: boolean },
) {
  const [onTrack, offTrack, onThumb, offThumb] = useThemeColor([
    SWITCH_COLOURS.on.track,
    SWITCH_COLOURS.off.track,
    SWITCH_COLOURS.on.thumb,
    SWITCH_COLOURS.off.thumb,
  ]);
  return (
    <Switch
      {...props}
      onValueChange={(value) => {
        countInteraction("switch");
        return props.onValueChange?.(value);
      }}
      trackColor={{
        false: withOpacity(offTrack, SWITCH_TRACK_OPACITY),
        true: withOpacity(onTrack, SWITCH_TRACK_OPACITY),
      }}
      thumbColor={props.value ? onThumb : offThumb}
    />
  );
}
