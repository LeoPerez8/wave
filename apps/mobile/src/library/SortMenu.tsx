import {
  entryDivider,
  sortMenuFor,
  sortMenuLayout,
  type MenuSort,
  type SortMenuChoice,
  type SortMenuKey,
} from "@wave/core";
import * as Haptics from "expo-haptics";
import { useCallback, useRef, useState, type ComponentRef, type RefObject } from "react";
import { View, type GestureResponderEvent } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { useSharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { CardChoiceRow } from "@/catalog/CardChoiceRow";
import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { measureRectNow, type Measurable } from "@/motion/measureRect";
import { pressedRect } from "@/motion/pressedRect";
import { CardEntries } from "@/overlay/CardEntries";
import { useOverlayFlow } from "@/overlay/flow";
import { openOverlay } from "@/overlay/overlay";
import { useThemeColor } from "@/theme/useThemeColor";

import { SortHighlight } from "./SortHighlight";
import { sortTargetAt, type SortTarget } from "./sortSlide";

/** A criterion's row: taller than a plain choice, as the mock's 64dp rows. */
const ROW = CELL * 8;

/**
 * A direction pill, its touch target 48dp tall and at least 56dp wide: its short word, filled in
 * the foreground with the ground's ink when it's the sort shown. Screen readers read the full
 * option ("Date added, newest first"). Its fill is left to `SortHighlight` once that is [lit].
 */
function DirectionPill<S>({
  choice,
  choose,
  lit,
  track,
}: {
  choice: SortMenuChoice<S>;
  choose: () => void;
  lit: boolean;
  track: (node: Measurable | null) => void;
}) {
  const ground = useThemeColor("background");
  const { selected } = choice;
  const filled = selected && !lit;
  return (
    <TextButton
      tone="on-glass"
      label={choice.label}
      accessibilityLabel={choice.label}
      accessibilityState={{ selected }}
      onPress={choose}
      style={{ minWidth: CELL * 7, alignItems: "center" }}
    >
      {(ink) => (
        <View
          ref={track}
          collapsable={false}
          className={filled ? "rounded-full bg-foreground" : "rounded-full"}
          style={{ minHeight: CELL * 4, paddingHorizontal: CELL * 1.5, justifyContent: "center" }}
        >
          <Text
            variant="footnote"
            weight={500}
            tone="none"
            style={{ color: filled ? ground : ink }}
          >
            {choice.pill}
          </Text>
        </View>
      )}
    </TextButton>
  );
}

/** The choices' places when a finger came down, and the list's in the window. */
interface Touched {
  readonly targets: readonly SortTarget[];
  readonly list: { readonly left: number; readonly top: number; width: number; height: number };
}

/** How far a finger goes before it slides over the choices rather than taps one. */
const SLOP = CELL;
/** Farther than a finger goes: the pan's limits in a direction it doesn't watch. */
const NEVER = 1_000_000;

/**
 * The finger on the Sort card: the highlight heads for the choice it touches and follows it from one
 * to another, with a tick for each. Only letting go chooses, so the list behind sorts once. A card
 * that [scrolls] keeps up and down for its scroll.
 */
function useSortSlide(
  list: RefObject<ComponentRef<typeof View> | null>,
  rows: readonly boolean[],
  current: number,
  scrolls: boolean,
  pick: (index: number) => void,
) {
  const [nodes] = useState(() => new Map<number, Measurable>());
  const [touched, setTouched] = useState<Touched | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const aim = useSharedValue(current);
  const picked = useRef(false);

  const track = useCallback(
    (index: number) => (node: Measurable | null) => {
      if (node === null) nodes.delete(index);
      else nodes.set(index, node);
    },
    [nodes],
  );
  const measured = (): Touched | null => {
    const frame = measureRectNow(list.current);
    if (frame === undefined) return null;
    const targets: SortTarget[] = [];
    for (const [index, row] of rows.entries()) {
      const rect = measureRectNow(nodes.get(index));
      if (rect === undefined) return null;
      const { left, top } = frame;
      targets.push({
        row,
        rect: {
          left: rect.left - left,
          top: rect.top - top,
          right: rect.right - left,
          bottom: rect.bottom - top,
        },
      });
    }
    const { left, top, right, bottom } = frame;
    return { targets, list: { left, top, width: right - left, height: bottom - top } };
  };
  const onTouchStart = ({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) => {
    const now = measured();
    if (now === null) return;
    setTouched(now);
    const x = pageX - now.list.left;
    const y = pageY - now.list.top;
    const index = sortTargetAt(x, y, now.targets, now.list);
    const target = now.targets[index];
    // Beside a pill a finger may only be resting: the highlight waits for it to slide.
    if (target !== undefined && !target.row && x >= target.rect.left && x <= target.rect.right)
      aim.set(index);
  };
  const choose = (index: number) => {
    if (picked.current) return;
    picked.current = true;
    aim.set(index);
    pick(index);
  };
  const reach = (index: number) => {
    setOver(index);
    if (index >= 0) void Haptics.selectionAsync();
  };
  const letGo = (index: number) => {
    if (index >= 0) choose(index);
  };
  const rest = () => {
    setOver(null);
    if (!picked.current) aim.set(current);
  };
  const under = (x: number, y: number): number => {
    "worklet";
    if (touched === null) return -1;
    const { list: frame, targets } = touched;
    return sortTargetAt(x - frame.left, y - frame.top, targets, frame);
  };
  const pan = usePanGesture({
    activeOffsetX: [-SLOP, SLOP],
    activeOffsetY: scrolls ? [-NEVER, NEVER] : [-SLOP, SLOP],
    failOffsetY: scrolls ? [-SLOP, SLOP] : [-NEVER, NEVER],
    onUpdate: (event) => {
      "worklet";
      const index = under(event.absoluteX, event.absoluteY);
      const next = index < 0 ? current : index;
      if (aim.get() === next) return;
      aim.set(next);
      scheduleOnRN(reach, index);
    },
    onDeactivate: (event) => {
      "worklet";
      scheduleOnRN(letGo, event.canceled ? -1 : under(event.absoluteX, event.absoluteY));
    },
    // A tap ends here too: its pill's own press chooses.
    onFinalize: () => {
      "worklet";
      scheduleOnRN(rest);
    },
  });
  return { track, touched, over, aim, pan, onTouchStart, choose };
}

/**
 * The Sort menu's card (Core's `sortMenuFor`): a row per criterion, its directions as pills on
 * the right, the sort shown filled; a criterion offered one way is a choice row of its own. When
 * any row's name won't fit on one line beside its pills (a large font, a long name), every row
 * puts its pills under its name (Core's `sortMenuLayout`, #2402); the card shows once it knows.
 */
function SortMenu<S extends MenuSort>({
  sorts,
  current,
  choose,
}: {
  sorts: readonly S[];
  current: MenuSort;
  choose: (sort: S) => void;
}) {
  const flow = useOverlayFlow();
  const { language, strings } = useLocalisation();
  const rows = sortMenuFor(language)(sorts, current);
  const [nameLines, setNameLines] = useState<Partial<Record<SortMenuKey, number>>>({});
  const pillRows = rows.filter((row) => row.choices.some((choice) => choice.pill !== null));
  const layout = sortMenuLayout(pillRows.map((row) => nameLines[row.key]));
  const stacked = layout === "stacked";
  const choices = rows.flatMap((row) => row.choices);
  const [scrolls, setScrolls] = useState(false);
  const start = choices.findIndex((choice) => choice.selected);
  const list = useRef<ComponentRef<typeof View>>(null);
  const slide = useSortSlide(
    list,
    choices.map((choice) => choice.pill === null),
    start,
    scrolls,
    (index) => choose(choices[index]!.sort),
  );
  const { touched, over } = slide;
  // Where a finger is, else the sort shown: a row's check follows it as the pills' highlight does.
  const shown = over === null || over < 0 ? start : over;
  return (
    <>
      <CatalogLine header className="mb-2 shrink-0">
        {strings.library.sortBy}
      </CatalogLine>
      {/* Shrinks to the card's room, so CardEntries sees its overflow and scrolls (stacked rows at a large font). */}
      <GestureDetector gesture={slide.pan}>
        <View
          collapsable={false}
          onTouchStart={slide.onTouchStart}
          style={layout === "pending" ? { flexShrink: 1, opacity: 0 } : { flexShrink: 1 }}
        >
          <CardEntries onOverflowChange={setScrolls}>
            {/* Scrolls with the choices, so their places are read against it. */}
            <View
              ref={list}
              collapsable={false}
              pointerEvents="none"
              className="absolute inset-0"
            />
            {rows.map((row, index) => {
              const divider = entryDivider(index, rows.length, flow);
              const [only] = row.choices;
              if (row.choices.length === 1 && only !== undefined && only.pill === null)
                return (
                  <View key={row.key} ref={slide.track(choices.indexOf(only))} collapsable={false}>
                    <CardChoiceRow
                      label={only.label}
                      selected={choices[shown] === only}
                      highlighted={over !== null && choices[over] === only}
                      divider={divider}
                      onPress={() => slide.choose(choices.indexOf(only))}
                    />
                  </View>
                );
              return (
                <View key={row.key}>
                  <View
                    className={stacked ? "items-start justify-center" : "flex-row items-center"}
                    style={
                      stacked
                        ? { minHeight: ROW, paddingVertical: CELL }
                        : { minHeight: ROW, columnGap: CELL }
                    }
                  >
                    <Text
                      variant="body"
                      // Each pill reads the whole option, name included.
                      importantForAccessibility="no"
                      accessibilityElementsHidden
                      // Inline, the name says whether it fits beside its pills; stacked, it's settled.
                      onTextLayout={
                        stacked
                          ? undefined
                          : ({ nativeEvent }) => {
                              const lines = nativeEvent.lines.length;
                              setNameLines((known) =>
                                known[row.key] === lines ? known : { ...known, [row.key]: lines },
                              );
                            }
                      }
                      style={
                        stacked
                          ? { paddingVertical: CELL / 2 }
                          : { flexGrow: 1, flexShrink: 1, paddingVertical: CELL / 2 }
                      }
                    >
                      {row.name}
                    </Text>
                    <View
                      className={stacked ? "flex-row flex-wrap" : "flex-row"}
                      style={{ gap: CELL, flexShrink: 0 }}
                    >
                      {row.choices.map((choice) => (
                        <DirectionPill
                          key={choice.label}
                          choice={choice}
                          choose={() => slide.choose(choices.indexOf(choice))}
                          lit={touched !== null}
                          track={slide.track(choices.indexOf(choice))}
                        />
                      ))}
                    </View>
                  </View>
                  {divider && (
                    <View
                      pointerEvents="none"
                      style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}
                    >
                      <Hairline />
                    </View>
                  )}
                </View>
              );
            })}
            {touched === null ? null : (
              <SortHighlight
                targets={touched.targets}
                words={choices.map((choice) => choice.pill)}
                aim={slide.aim}
                start={start}
              />
            )}
          </CardEntries>
        </View>
      </GestureDetector>
    </>
  );
}

/**
 * Opens the Sort menu next to the button whose press calls it: the [sorts] on offer, [current]
 * filled. A tap, or a finger lifted after sliding over the choices, closes the card and hands the sort to [choose].
 */
export const openSortMenu = <S extends MenuSort>(
  sorts: readonly S[],
  current: MenuSort,
  choose: (sort: S) => void,
): void => {
  openOverlay({
    label: currentLocalisation().strings.library.sortBy,
    anchor: pressedRect(),
    render: (close) => (
      <SortMenu
        sorts={sorts}
        current={current}
        choose={(sort) => {
          close();
          choose(sort);
        }}
      />
    ),
  });
};
