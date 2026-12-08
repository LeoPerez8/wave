import { useWindowDimensions, View } from "react-native";

import { Text } from "@/components/Text";

import { CELL } from "./grid";
import { SECTION_HEAD, titleHeadHeight } from "./sectionHead";

export { SECTION_HEAD, titleHeadHeight };

type Props = {
  children: string;
  tone?: "secondary" | "accent" | "highlight";
  className?: string;
  header?: boolean;
};

/** A label's catalog line: small, tracked caps. Section heads and cover captions. */
export function CatalogLine({
  children,
  tone = "secondary",
  className = "",
  header = false,
}: Props) {
  return (
    <Text
      variant="catalog"
      tone={tone}
      numberOfLines={1}
      accessibilityRole={header ? "header" : undefined}
      className={className === "" ? undefined : className}
    >
      {children}
    </Text>
  );
}

/** A list's section head: its catalog line, sitting on the section below. */
export function SectionHead({ label }: { label: string }) {
  return (
    <View className="justify-end" style={{ height: SECTION_HEAD, paddingBottom: CELL * 1.5 }}>
      <CatalogLine header>{label}</CatalogLine>
    </View>
  );
}

/**
 * A list's section head on a page whose sections are the content (an artist's, #1957): a title,
 * Title 3 500 in ink, 40dp under the section above and 12dp over its group, a heading to TalkBack.
 * A list sizes its slot with `titleHeadHeight(fontScale)`.
 */
export function TitleHead({ label }: { label: string }) {
  const { fontScale } = useWindowDimensions();
  return (
    <View
      className="justify-end"
      style={{ height: titleHeadHeight(fontScale), paddingBottom: CELL * 1.5 }}
    >
      <Text variant="title3" weight={500} numberOfLines={1} accessibilityRole="header">
        {label}
      </Text>
    </View>
  );
}
