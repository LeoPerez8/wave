import { useState, type ReactElement, type ReactNode } from "react";
import { View, useWindowDimensions } from "react-native";
import { useSharedValue } from "react-native-reanimated";
import { CELL, grid } from "@/catalog/grid";
import { UnderlinedTabs, sectionTabMargins } from "@/components/UnderlinedTabs";
import { useLocalisation } from "@/localisation/localisation";
import { Appear } from "@/motion/Appear";
import { MotionSlot } from "@/motion/MotionSlot";
import { CarouselPageDots, MagicQueueCarousel } from "./MagicQueueCarousel";
import { PER_PAGE, shortcutPages } from "./ShortcutPages";

type List = "artists" | "playlists";

/** A single scroll axis. Swipes cross at the boundary, tab presses recall a page in each list. */
export function ShortcutTabs({
  artists,
  playlists,
  selected,
  onSelect,
  selecting,
  children,
}: {
  artists: readonly ReactElement[];
  playlists: readonly ReactElement[];
  selected: List;
  onSelect: (list: List) => void;
  selecting: boolean;
  children: (content: ReactNode, dots?: ReactNode) => ReactNode;
}) {
  const {
    strings: { home },
  } = useLocalisation();
  const width = useWindowDimensions().width - grid.margin * 2;
  const mixes = shortcutPages(artists, width, "mix");
  const [saved, save] = useState({ artists: 0, playlists: 0 });
  const personalPages = Math.ceil(playlists.length / PER_PAGE);
  const personal = shortcutPages(
    playlists,
    width,
    "playlist",
    false,
    Math.min(saved.playlists, personalPages - 1),
  );
  const active = selected === "artists" ? mixes : personal;
  const page = Math.min(saved[selected], active.length - 1);
  const offset = selecting || selected === "artists" ? 0 : mixes.length;
  const index = offset + page;
  const position = useSharedValue(index);
  const labels = { artists: home.artistMixes, playlists: home.yourPlaylists };
  const show = (next: number) => {
    const list = selecting ? selected : next < mixes.length ? "artists" : "playlists";
    const local = !selecting && list === "playlists" ? next - mixes.length : next;
    save((previous) => ({ ...previous, [list]: local }));
    if (list !== selected) onSelect(list);
  };
  return (
    <>
      <View style={selecting ? undefined : sectionTabMargins}>
        <MotionSlot>
          {!selecting && (
            <View className="flex-row items-center justify-between">
              <View className="shrink">
                <UnderlinedTabs
                  label={home.mixesAndPlaylists}
                  segments={[
                    { id: "artists", label: labels.artists },
                    { id: "playlists", label: labels.playlists },
                  ]}
                  selected={selected}
                  onSelect={onSelect}
                  swipe={{ position, boundary: mixes.length - 1 }}
                />
              </View>
              <View style={{ marginLeft: CELL }}>
                <Appear swapKey={selected}>
                  {active.length > 1 && (
                    <CarouselPageDots
                      count={active.length}
                      index={page}
                      label={labels[selected]}
                      onIndex={(next) => show(offset + next)}
                    />
                  )}
                </Appear>
              </View>
            </View>
          )}
        </MotionSlot>
      </View>
      {children(
        <MagicQueueCarousel
          liquid="mixes"
          pages={selecting ? active : [...mixes, ...personal]}
          index={index}
          onIndex={show}
          width={width}
          position={position}
        />,
      )}
    </>
  );
}
