import IconStack2 from "@tabler/icons-react-native/IconStack2";
import IconWorld from "@tabler/icons-react-native/IconWorld";
import type { Catalogue, OnlineToggleForm, YtPick } from "@wave/core";
import { useMemo, type ComponentType } from "react";
import { View, type LayoutChangeEvent } from "react-native";

import { widthOf } from "@/catalog/grid";
import { SegmentedControl } from "@/components/SegmentedControl";
import type { LineToggle } from "@/catalog/PlayShuffle";
import { useLocalisation } from "@/localisation/localisation";
import { openSearchOnlineChoices } from "@/settings/searchOnline";

type IconProps = { size?: number; color?: string; strokeWidth?: number };

const segments = ({
  library,
}: Catalogue): readonly {
  readonly pick: YtPick;
  readonly label: string;
  readonly icon: ComponentType<IconProps>;
  readonly hint: string;
}[] => [
  { pick: "library", label: library.library, icon: IconStack2, hint: library.libraryHint },
  { pick: "online", label: library.online, icon: IconWorld, hint: library.onlineHint },
];

type Props = {
  selected: YtPick;
  onPick: (pick: YtPick) => void;
  /** Labelled, or icons alone where the row is tight (labels stay for screen readers). */
  form: OnlineToggleForm;
  /** A long press on either segment: the Search online card (`openSearchOnlineChoices`). */
  onLongPress?: () => void;
};

/**
 * The Library | Online toggle (Core's `onlineToggle.ts`). Prototype for #1682: drawn by the
 * shared `SegmentedControl`. Library is the Library's own content; Online (the globe) merges
 * in what YouTube Music has. Where the row is tight it shows the icons alone
 * (`listActionsForms`), each still named for TalkBack.
 */
export function OnlineToggle({ selected, onPick, form, onLongPress }: Props) {
  const { strings } = useLocalisation();
  const choices = segments(strings).map((segment) => ({
    id: segment.pick,
    label: segment.label,
    icon: segment.icon,
    hint: onLongPress === undefined ? segment.hint : strings.library.longPressOnline(segment.hint),
  }));
  return (
    <SegmentedControl
      segments={choices}
      selected={selected}
      onSelect={(pick) => {
        if (pick !== selected || pick === "online") onPick(pick);
      }}
      repeat
      label={strings.library.searchOnline}
      iconsOnly={form === "icons"}
      onLongPress={onLongPress}
    />
  );
}

/**
 * The toggle drawn unseen in both forms, so a row can measure it ahead
 * (`listActionsForms`): [onLabelled] and [onIcons] get its widths.
 */
export function OnlineToggleFaces({
  onLabelled,
  onIcons,
}: {
  onLabelled: (width: number) => void;
  onIcons: (width: number) => void;
}) {
  return (
    <>
      <View className="flex-row" onLayout={measure(onLabelled)}>
        <OnlineToggle selected="library" onPick={ignore} form="labelled" />
      </View>
      <View className="flex-row" onLayout={measure(onIcons)}>
        <OnlineToggle selected="library" onPick={ignore} form="icons" />
      </View>
    </>
  );
}

const ignore = () => undefined;

/** Hands a layout pass's width to [report]. */
const measure = (report: (width: number) => void) => (event: LayoutChangeEvent) =>
  report(widthOf(event));

/**
 * The toggle a list's line or the search field carries: [selected] with [onPick], its long press
 * the Search online card (`openSearchOnlineChoices`). Null while there's no toggle to show.
 */
export const useLineToggle = (
  selected: YtPick | null | undefined,
  onPick: (pick: YtPick) => void,
): LineToggle | null =>
  useMemo(
    () => (selected == null ? null : { selected, onPick, onLongPress: openSearchOnlineChoices }),
    [selected, onPick],
  );
