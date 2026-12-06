import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import IconArrowsShuffle from "@tabler/icons-react-native/IconArrowsShuffle";
import IconLayoutBottombar from "@tabler/icons-react-native/IconLayoutBottombar";
import { entryDivider, shuffleLineShows, type ShuffleKind } from "@wave/core";
import { View } from "react-native";

import { MenuRow } from "@/overlay/MenuRow";
import { EvenShuffleIcon } from "@/components/EvenShuffleIcon";
import { SmartShuffleIcon } from "@/components/SmartShuffleIcon";
import { pressedRect } from "@/motion/pressedRect";
import { CardEntries } from "@/overlay/CardEntries";
import { useOverlayFlow } from "@/overlay/flow";
import { openOverlay } from "@/overlay/overlay";
import { useSlideToChoose } from "@/overlay/useSlideToChoose";
import { chooseShuffleKind } from "@/playback/actions";
import type { ActionIcon } from "@/playback/actionIcons";
import type { ChoiceSetting } from "@/settings/ChoiceRow";
import { countShuffleCardOpening } from "@/settings/shuffleCardOpenings";
import { shuffleKindSetting, useShuffleKind } from "@/settings/shuffleKind";

/**
 * Each kind of shuffle: its name and the line saying what it does, on the
 * card and Settings page; what the shuffle button says and shows while it's
 * chosen (the plain shuffle arrows, the spark, #320, or the braid, #702). The card lists them
 * in this order.
 */
const SHUFFLES: Record<
  ShuffleKind,
  {
    readonly name: string;
    readonly line: string;
    readonly buttonLabel: string;
    readonly icon: ActionIcon;
  }
> = {
  real: {
    get name() {
      return currentLocalisation().strings.playbackText.realShuffle;
    },
    get line() {
      return currentLocalisation().strings.playbackText.anyOrderEveryOneAsLikely;
    },
    get buttonLabel() {
      return currentLocalisation().strings.playbackText.shuffle;
    },
    icon: IconArrowsShuffle,
  },
  smart: {
    get name() {
      return currentLocalisation().strings.playbackText.smartShuffle;
    },
    get line() {
      return currentLocalisation().strings.playbackText.yourMostPlayedSpreadAmongTheRest;
    },
    get buttonLabel() {
      return currentLocalisation().strings.playbackText.smartShuffle;
    },
    icon: SmartShuffleIcon,
  },
  even: {
    get name() {
      return currentLocalisation().strings.playbackText.evenShuffle;
    },
    get line() {
      return currentLocalisation().strings.playbackText.artistsTakeTurnsNeverTwiceInARow;
    },
    get buttonLabel() {
      return currentLocalisation().strings.playbackText.evenShuffle;
    },
    icon: EvenShuffleIcon,
  },
};

/** The card's entries, in order. */
const KINDS = Object.keys(SHUFFLES) as ShuffleKind[];

/**
 * The kind of shuffle as Settings › Layout offers it: the
 * card's kinds, under their card names. It's the card's own preference, so a
 * choice in either place shows in the other. Choosing here only saves it;
 * the next shuffle uses it.
 */
export const shuffleKindChoice: ChoiceSetting<ShuffleKind> = {
  get label() {
    return currentLocalisation().strings.playbackText.shuffle;
  },
  get choices() {
    return KINDS.map((kind) => ({
      value: kind,
      label: SHUFFLES[kind].name,
      line: SHUFFLES[kind].line,
    }));
  },
  setting: shuffleKindSetting,
};

/** Every shuffle control follows the saved choice and opens the same card. */
export const useShuffleControl = () => {
  const { strings } = useLocalisation();
  const kind = useShuffleKind();
  return {
    icon: SHUFFLES[kind].icon,
    label: SHUFFLES[kind].buttonLabel,
    onLongPress: openPlainShuffleMenu,
    accessibilityHint: strings.playbackText.longPressShuffle,
  };
};

/**
 * The shuffle card: Real Shuffle, Smart Shuffle and Even Shuffle, the chosen
 * one checked. Picking one saves it and shuffles with it. Opened by a long press, the
 * finger can slide onto an entry and lift to pick it. Each entry's line says
 * what it does: on every entry for the card's first openings
 * ([openedBefore], Core's `shuffleLineShows`), then only on the entry under
 * the sliding finger. Opened from a Now Playing slot, it ends with Edit
 * Buttons, which starts that screen's edit mode ([edit], #1809).
 */
function ShuffleMenu({
  close,
  openedBefore,
  edit,
}: {
  close: () => void;
  openedBefore: number;
  edit: (() => void) | undefined;
}) {
  const { strings } = useLocalisation();
  const chosen = useShuffleKind();
  const flow = useOverlayFlow();
  const count = KINDS.length + (edit === undefined ? 0 : 1);
  const choose = (index: number) => {
    const kind = KINDS[index];
    if (kind === undefined && (index !== KINDS.length || edit === undefined)) return;
    close();
    if (kind === undefined) edit?.();
    else void chooseShuffleKind(kind);
  };
  const { underFinger, trackEntry, trackList } = useSlideToChoose(choose);
  return (
    <CardEntries listRef={trackList}>
      {KINDS.map((kind, index) => (
        <View key={kind} ref={trackEntry(index)} collapsable={false}>
          <MenuRow
            action="shuffle"
            icon={SHUFFLES[kind].icon}
            label={SHUFFLES[kind].name}
            line={SHUFFLES[kind].line}
            lineShown={shuffleLineShows({ openedBefore, underFinger, index })}
            selected={kind === chosen}
            divider={entryDivider(index, count, flow)}
            highlighted={index === underFinger}
            onPress={() => choose(index)}
          />
        </View>
      ))}
      {edit === undefined ? null : (
        <View ref={trackEntry(KINDS.length)} collapsable={false}>
          <MenuRow
            icon={IconLayoutBottombar}
            label={strings.playbackText.editButtons}
            divider={entryDivider(KINDS.length, count, flow)}
            highlighted={KINDS.length === underFinger}
            onPress={() => choose(KINDS.length)}
          />
        </View>
      )}
    </CardEntries>
  );
}

/**
 * Opens the shuffle card next to the shuffle button whose long press calls it;
 * with [edit], a Now Playing slot's, it ends with Edit Buttons.
 */
export const openShuffleMenu = (edit?: () => void): void => {
  const openedBefore = countShuffleCardOpening();
  openOverlay({
    label: currentLocalisation().strings.playbackText.shuffle,
    anchor: pressedRect(),
    render: (close) => <ShuffleMenu close={close} openedBefore={openedBefore} edit={edit} />,
  });
};

/** A shuffle button's long press outside Now Playing's slots: the three kinds alone. */
const openPlainShuffleMenu = (): void => openShuffleMenu();
