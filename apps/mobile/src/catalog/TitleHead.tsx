import { useWindowDimensions, View } from "react-native";

import { Text } from "@/components/Text";

import { CELL } from "./grid";
import { titleHeadHeight } from "./sectionHead";

export { titleHeadHeight };

/**
 * A list's section head on a page whose sections are the content (an artist's, #1957): a title,
 * Title 3 500 in ink, 40dp under the section above and 12dp over its group, a heading to TalkBack.
 * A list sizes its slot with `titleHeadHeight(fontScale)`, so the title keeps one line; with
 * `wraps`, in a measured page header rather than a list slot, it takes its own height and wraps.
 */
export function TitleHead({ label, wraps = false }: { label: string; wraps?: boolean }) {
  const { fontScale } = useWindowDimensions();
  return (
    <View
      className="justify-end"
      style={
        wraps
          ? { paddingTop: CELL * 5, paddingBottom: CELL * 1.5 }
          : { height: titleHeadHeight(fontScale), paddingBottom: CELL * 1.5 }
      }
    >
      <Text
        variant="title3"
        weight={500}
        numberOfLines={wraps ? undefined : 1}
        accessibilityRole="header"
      >
        {label}
      </Text>
    </View>
  );
}
