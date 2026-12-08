import { View } from "react-native";

import { Text } from "@/components/Text";

import { CELL } from "./grid";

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

/** A section head's 40dp lead-in, catalog line and 12dp gap to its group. */
export const SECTION_HEAD = CELL * 8.5;

/** A list's section head: its catalog line, sitting on the section below. */
export function SectionHead({ label }: { label: string }) {
  return (
    <View className="justify-end" style={{ height: SECTION_HEAD, paddingBottom: CELL * 1.5 }}>
      <CatalogLine header>{label}</CatalogLine>
    </View>
  );
}

/** A browsed section's 40dp lead-in, Title 3 line and 12dp gap to its group (#1941). */
export const TITLE_HEAD = CELL * 5 + 26 + CELL * 1.5;

/** A section head on a page whose sections are the content (an artist's): a title. */
export function TitleHead({ label }: { label: string }) {
  return (
    <View className="justify-end" style={{ height: TITLE_HEAD, paddingBottom: CELL * 1.5 }}>
      <Text variant="title3" weight={500} numberOfLines={1} accessibilityRole="header">
        {label}
      </Text>
    </View>
  );
}
