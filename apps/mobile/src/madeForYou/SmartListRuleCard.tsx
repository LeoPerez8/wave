import {
  formatNumber,
  ICON,
  MOTION_MS,
  smartRuleChoiceList,
  smartRuleChoices,
  smartRuleOps,
  smartRuleWith,
  smartRuleWithValues,
  type SmartListRule,
  type SmartRuleChoice,
  type SmartValueName,
} from "@wave/core";
import * as Effect from "effect/Effect";
import {
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import { View } from "react-native";
import Animated, {
  useSharedValue,
  type EntryAnimationsValues,
  type ExitAnimationsValues,
  type LayoutAnimationFunction,
} from "react-native-reanimated";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { FilterPill } from "@/components/FilterPill";
import { SettingsRow } from "@/components/SettingsRow";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { freeTurnEffect } from "@/lib/backgroundWork";
import { namedWork, runSteps } from "@/lib/stepped";
import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { libraryQuery, useLibraryQuery } from "@/library/sharedQueries";
import { useLocalisation } from "@/localisation/localisation";
import { motionDuration, useReducedMotion } from "@/motion/motionDuration";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { rowTransition } from "@/motion/rowTransition";
import { afterCardDrawn } from "@/overlay/afterCardDrawn";
import { OverlayId } from "@/overlay/overlay";
import { SearchField } from "@/search/SearchField";

import { CardCheck } from "./CardCheck";
import { useSmartPlaylistSongs } from "./madeForYou";

type ListField = SmartListRule["field"];

/** The names of the Library's genres, artists or albums, re-read when its songs change. */
const namesQuery = (field: ListField) =>
  libraryQuery(
    `smartRules:names:${field}`,
    { tracks: true },
    Effect.flatMap(LibraryStore, (store) => store.smartRuleNames(field)),
  );

const NAMES: Readonly<Record<ListField, ReturnType<typeof namesQuery>>> = {
  genre: namesQuery("genre"),
  artist: namesQuery("artist"),
  album: namesQuery("album"),
};

/** What the field finds by and says when nothing matches, as the Library's own lists say it. */
const FIND = { genre: "genres", artist: "artists", album: "albums" } as const;

/** A value's row: its name (an album's artist under it), its songs and its check. */
function ChoiceRow({
  choice,
  chosen,
  onToggle,
}: {
  choice: SmartRuleChoice;
  chosen: boolean;
  onToggle: () => void;
}) {
  const { language, strings } = useLocalisation();
  const count = formatNumber(language, choice.count);
  return (
    <TextButton
      label={choice.name}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: chosen }}
      accessibilityLabel={[choice.name, choice.line, strings.library.songCount(choice.count)]
        .filter((part) => part !== null)
        .join(", ")}
      onPress={onToggle}
    >
      {(accent) => (
        <>
          <SettingsRow
            label={choice.name}
            line={choice.line}
            value={count}
            compact
            padding={CELL * 1.5}
            gap={CELL * 1.5}
            trailing={
              <View style={{ width: ICON.button.size }}>
                <CardCheck shown={chosen} color={accent} />
              </View>
            }
          />
          <Hairline />
        </>
      )}
    </TextButton>
  );
}

/**
 * How the values move when the list changes under the card: those that stay slide, the rest fade.
 * Only for a moment after a change, so a row that scrolling mounts is simply there.
 */
function useListChange(shown: readonly SmartRuleChoice[]) {
  const reduced = useReducedMotion();
  const last = useRef(shown);
  const until = useSharedValue(0);
  useLayoutEffect(() => {
    if (last.current === shown) return;
    last.current = shown;
    until.set(reduced ? 0 : Date.now() + motionDuration(MOTION_MS.skipIn));
  }, [reduced, shown, until]);
  const layout = useCallback<LayoutAnimationFunction>(
    (frame) => {
      "worklet";
      return Date.now() < until.get()
        ? rowTransition(frame)
        : { initialValues: {}, animations: {} };
    },
    [until],
  );
  const entering = useCallback(
    (frame: EntryAnimationsValues) => {
      "worklet";
      return Date.now() < until.get() ? enterContent(frame) : { initialValues: {}, animations: {} };
    },
    [until],
  );
  const exiting = useCallback(
    (frame: ExitAnimationsValues) => {
      "worklet";
      return Date.now() < until.get() ? leaveContent(frame) : { initialValues: {}, animations: {} };
    },
    [until],
  );
  return reduced ? {} : { layout, entering, exiting };
}

/**
 * A genre, artist or album rule's card (spec #2816, frame 6): Is / Is not as pills, a search
 * field, then the Library's own values with their song counts (Core's `smartRuleChoices`), the
 * rule's chosen ones first and checked, and OK, which keeps the choice and needs one value. The
 * counts come from the light rows the editor already holds; the names are read after the card's
 * first frame, and the rows are laid out as they scroll, so a large Library opens it as fast as
 * a small one. The search finds values as the Library's Find does, its index built between
 * frames once the field has the focus.
 */
export function ListRuleCard({
  rule,
  onDone,
  close,
}: {
  rule: SmartListRule;
  onDone: (rule: SmartListRule) => void;
  close: () => void;
}) {
  const { strings } = useLocalisation();
  const texts = strings.smartRules;
  const card = useContext(OverlayId);
  const songs = useSmartPlaylistSongs(true);
  const names = useLibraryQuery<readonly SmartValueName[] | undefined>(
    NAMES[rule.field],
    undefined,
  );
  const [op, setOp] = useState(rule.op);
  const [chosen, setChosen] = useState<ReadonlySet<string> | null>(null);

  // Worked out once, after the card is drawn: the order holds while it's open.
  const [choices, setChoices] = useState<readonly SmartRuleChoice[] | null>(null);
  const ready = songs !== undefined && names !== undefined;
  useEffect(() => {
    if (choices !== null || !ready) return;
    return afterCardDrawn(card, () => {
      const listed = smartRuleChoices(rule, names, songs);
      setChoices(listed);
      setChosen(new Set(listed.filter((choice) => choice.chosen).map(keyOf)));
    });
  }, [card, choices, ready, rule, names, songs]);

  const list = useMemo(() => (choices === null ? null : smartRuleChoiceList(choices)), [choices]);
  const [query, setQuery] = useState("");
  const found = useDeferredValue(query);
  const shown = useMemo(() => list?.show(found).songs ?? [], [list, found]);
  const { layout, entering, exiting } = useListChange(shown);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (list === null || !focused) return;
    const preparing = new AbortController();
    void appRuntime
      .runPromise(runSteps(list.prepare(), freeTurnEffect).pipe(namedWork("Find a rule value")), {
        signal: preparing.signal,
      })
      .catch(() => {});
    return () => preparing.abort();
  }, [list, focused]);

  const values = (choices ?? []).filter((choice) => chosen?.has(choice.key) === true);
  const toggle = (key: string) =>
    setChosen((keys) => {
      const next = new Set(keys);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const ops = smartRuleOps(rule.field) as readonly SmartListRule["op"][];

  return (
    <View style={{ flexShrink: 1 }}>
      <View
        className="flex-row flex-wrap"
        accessibilityRole="radiogroup"
        accessibilityLabel={texts.fields[rule.field]}
        style={{ gap: CELL, paddingTop: CELL, paddingBottom: CELL }}
      >
        {ops.map((one) => (
          <FilterPill
            key={one}
            label={texts.ops.list[one]}
            selected={op === one}
            onPress={() => setOp(one)}
          />
        ))}
      </View>
      <SearchField
        value={query}
        onChange={setQuery}
        placeholder={strings.library.find[FIND[rule.field]]}
        accessibilityLabel={strings.library.find[FIND[rule.field]]}
        onFocusChange={setFocused}
      />
      <Animated.FlatList
        itemLayoutAnimation={
          layout as ComponentProps<typeof Animated.FlatList>["itemLayoutAnimation"]
        }
        data={shown}
        keyExtractor={keyOf}
        style={{ flexShrink: 1, minHeight: grid.row * 2 }}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={5}
        renderItem={({ item }) => (
          <Animated.View entering={entering} exiting={exiting}>
            <ChoiceRow
              choice={item}
              chosen={chosen?.has(item.key) === true}
              onToggle={() => toggle(item.key)}
            />
          </Animated.View>
        )}
        ListEmptyComponent={
          list !== null && found !== "" ? (
            <Animated.View entering={entering} exiting={exiting}>
              <Text
                variant="body"
                tone="secondary"
                accessibilityLiveRegion="polite"
                style={{ paddingVertical: CELL * 2 }}
              >
                {strings.library.noMatch[FIND[rule.field]]}
              </Text>
            </Animated.View>
          ) : undefined
        }
      />
      <View className="flex-row justify-end" style={{ paddingTop: CELL * 2 }}>
        <TextButton
          label={texts.ok}
          variant="pill"
          selected
          disabled={values.length === 0}
          onPress={() => {
            if (values.length === 0) return;
            close();
            onDone(
              smartRuleWithValues(
                smartRuleWith(rule, op),
                values.map((choice) => choice.value) as SmartListRule["value"],
              ),
            );
          }}
          style={{ minWidth: CELL * 12 }}
          className="items-center"
        />
      </View>
    </View>
  );
}

const keyOf = (choice: SmartRuleChoice): string => choice.key;
