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

/** A section head's height in a list of artist sections (Albums, Songs…). */
export const SECTION_HEAD = CELL * 6;

/** A list's section head: its catalog line, sitting on the section below. */
export function SectionHead({ label }: { label: string }) {
  return (
    <View className="justify-end" style={{ height: SECTION_HEAD, paddingBottom: CELL * 1.5 }}>
      <CatalogLine>{label}</CatalogLine>
    </View>
  );
}
