import { useState, type ReactElement, type ReactNode } from "react";
import { View, useWindowDimensions } from "react-native";
import { CELL, grid } from "@/catalog/grid";
import { CarouselPageDots, MagicQueueCarousel } from "./MagicQueueCarousel";

const PER_PAGE = 6;
type Shortcuts = readonly (ReactElement | null)[];

/** Explicit pairs prevent a fractional Android width from wrapping the second card. */
export function ShortcutGrid({
  shortcuts,
  compact = false,
}: {
  shortcuts: Shortcuts;
  compact?: boolean;
}) {
  const gap = compact ? 6 : CELL;
  return (
    <View style={{ gap }}>
      {Array.from({ length: Math.ceil(shortcuts.length / 2) }, (_, row) => {
        const pair = shortcuts.slice(row * 2, row * 2 + 2);
        return (
          <View key={row} style={{ flexDirection: "row", gap }}>
            {pair.map((child) => (
              <View key={child?.key} className={compact ? "flex-1 justify-center" : "flex-1"}>
                {child}
              </View>
            ))}
            {pair.length === 1 && <View className="flex-1" />}
          </View>
        );
      })}
    </View>
  );
}

export const shortcutPages = (
  shortcuts: Shortcuts,
  pageWidth: number,
  prefix: string,
  compact = false,
) =>
  Array.from({ length: Math.ceil(shortcuts.length / PER_PAGE) }, (_, place) => ({
    key: prefix + place,
    content: (
      <View style={{ width: pageWidth }}>
        <ShortcutGrid
          compact={compact}
          shortcuts={shortcuts.slice(place * PER_PAGE, (place + 1) * PER_PAGE)}
        />
      </View>
    ),
  }));

/** The shelf owns its heading and places the pager beside the title. */
export function ShortcutPages({
  title,
  shortcuts,
  compact = false,
  children,
}: {
  title: string;
  shortcuts: Shortcuts;
  compact?: boolean;
  children: (content: ReactNode, dots?: ReactNode) => ReactNode;
}) {
  const { width } = useWindowDimensions();
  const pageWidth = width - grid.margin * 2;
  const [page, setPage] = useState(0);
  const pages = shortcutPages(shortcuts, pageWidth, "", compact);
  if (!pages.length) return null;
  const index = Math.min(page, pages.length - 1);
  if (page !== index) setPage(index);
  if (pages.length === 1) return children(pages[0]!.content);
  return children(
    <MagicQueueCarousel pages={pages} index={index} onIndex={setPage} width={pageWidth} />,
    <CarouselPageDots
      inline={compact}
      count={pages.length}
      index={index}
      label={title}
      onIndex={setPage}
    />,
  );
}
