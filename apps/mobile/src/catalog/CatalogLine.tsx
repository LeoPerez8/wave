import { View } from "react-native";

import { Text } from "@/components/Text";
import { MotionSwap } from "@/motion/MotionSwap";

import { CELL } from "./grid";
import { SECTION_HEAD } from "./sectionHead";

export { SECTION_HEAD };

type Props = {
  children: string;
  tone?: "secondary" | "accent" | "highlight";
  className?: string;
  header?: boolean;
  /** Drawn as given: a playlist's name. */
  verbatim?: boolean;
};

/** A label's catalog line: small, tracked caps. Section heads and cover captions. */
export function CatalogLine({
  children,
  tone = "secondary",
  className = "",
  header = false,
  verbatim = false,
}: Props) {
  return (
    <Text
      verbatim={verbatim}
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
    <View className="justify-end" style={{ height: SECTION_HEAD, paddingBottom: CELL }}>
      <CatalogLine header>{label}</CatalogLine>
    </View>
  );
}

/** A list's count, which fades to its new number. */
export function CountLine({ children }: { children: string }) {
  return (
    <MotionSwap swapKey={children} align="start">
      <CatalogLine>{children}</CatalogLine>
    </MotionSwap>
  );
}
