import IconPlus from "@tabler/icons-react-native/IconPlus";
import IconSparkles from "@tabler/icons-react-native/IconSparkles";
import IconX from "@tabler/icons-react-native/IconX";
import {
  ICON,
  madeForYouName,
  ownSmartRules,
  sameSmartRules,
  smartLimitText,
  smartRuleAdded,
  smartRuleComplete,
  smartRulesNowLine,
  smartRulesOriginal,
  smartRulesPreview,
  smartRulesSaveable,
  smartRuleText,
  type SmartRule,
  type SmartRules,
  type SmartRulesId,
  withoutTakenOut,
} from "@wave/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, View } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { SegmentedControl } from "@/components/SegmentedControl";
import { SettingsRow } from "@/components/SettingsRow";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useDislikedSongs } from "@/library/dislikes";
import { router } from "@/lib/timingRouter";
import { useScreenContent } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import { useReducedMotion } from "@/motion/motionDuration";
import { enterContent, leaveContent, MotionSlot } from "@/motion/MotionSlot";
import { MotionSwap } from "@/motion/MotionSwap";
import { rowTransition } from "@/motion/rowTransition";
import { confirmAction } from "@/overlay/alert";
import { addScreenBackHandler } from "@/overlay/back";
import { BottomAction } from "@/settings/BottomAction";

import { useSmartPlaylistSongs } from "./madeForYou";
import { madeForYouMoment } from "./madeForYouInputs";
import { openLimitCard } from "./SmartLimitCard";
import { openAddRuleCard, openRuleValueCard } from "./SmartRuleCards";
import { saveSmartRules, useSmartRules } from "./smartRules";
import {
  draftRuleAdded,
  draftRuleChanged,
  draftRuleRemoved,
  smartRulesDraft,
} from "./smartRulesDraft";
import { useTakenOutLists } from "./takenOut";

/** One rule's row: its field over its value, a tap opening its value card, and its ×. */
function RuleRow({
  rule,
  onChange,
  onRemove,
}: {
  rule: SmartRule;
  onChange: (rule: SmartRule) => void;
  onRemove: () => void;
}) {
  const { strings } = useLocalisation();
  const { field, value } = smartRuleText(rule, strings);
  const moving = !useReducedMotion();
  return (
    <Animated.View
      entering={moving ? enterContent : undefined}
      exiting={moving ? leaveContent : undefined}
      layout={moving ? rowTransition : undefined}
    >
      <View className="flex-row items-center" style={{ gap: CELL }}>
        <TextButton
          label={field}
          accessibilityLabel={`${field}, ${value}`}
          onPress={() => openRuleValueCard(rule, onChange)}
          className="flex-1"
          style={{ minHeight: grid.row, paddingVertical: CELL }}
        >
          {() => (
            <>
              <Text variant="body">{field}</Text>
              <MotionSwap swapKey={value} wraps>
                <Text variant="subheadline" tone="secondary">
                  {value}
                </Text>
              </MotionSwap>
            </>
          )}
        </TextButton>
        <IconButton
          icon={IconX}
          label={strings.smartRules.removeRule(field)}
          iconSize={ICON.small.size}
          strokeWidth={ICON.small.stroke}
          onPress={onRemove}
        />
      </View>
      <Hairline />
    </Animated.View>
  );
}

/**
 * The rules editor of Forgotten favorites, Just arrived or Never played (spec #2816, frame 3),
 * over the whole screen: Cancel, the playlist's fixed name, "Songs that match" with All rules
 * and Any rule, one row per rule (its field and value, which opens its value card, and its ×),
 * Add Rule, the limit (its row opens the limit card), and at the bottom the live "Now:
 * 38 songs · 2 h 41 min" from every Library song's light row, and Save. It opens on the rules
 * in force. Save needs a rule; saving the original rules stores nothing. Cancel or Back with
 * changes asks first.
 */
export function SmartRulesEditor({ id }: { id: SmartRulesId }) {
  const { strings } = useLocalisation();
  const texts = strings.smartRules;
  const insets = useSafeAreaInsets();
  const stored = ownSmartRules(id, useSmartRules()[id]);
  const [initial] = useState<SmartRules | null>(() =>
    stored === null ? smartRulesOriginal(id) : stored.kind === "rules" ? stored.rules : null,
  );
  useScreenContent(true);
  if (initial === null) {
    // A newer Wave's rules: this Wave neither shows nor rewrites them.
    return (
      <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
        <EmptyState icon={IconSparkles} title={texts.newer} message="" />
      </View>
    );
  }
  return <Editor id={id} initial={initial} />;
}

/** Smart songs carry their own recording keys: no other keys are needed. */
const NO_KEYS: ReadonlyMap<number, string> = new Map();

function Editor({ id, initial }: { id: SmartRulesId; initial: SmartRules }) {
  const { strings } = useLocalisation();
  const texts = strings.smartRules;
  const insets = useSafeAreaInsets();
  const [edited, setEdited] = useState(() => smartRulesDraft(initial));
  const draft = edited.rules;
  const setDraft = (change: (rules: SmartRules) => SmartRules) =>
    setEdited((last) => ({ ...last, rules: change(last.rules) }));
  const changed = !sameSmartRules(draft, initial);
  const saveable = smartRulesSaveable(draft);

  const songs = useSmartPlaylistSongs(true);
  const dislikes = useDislikedSongs();
  const takenOut = useTakenOutLists();
  // The songs taken out of this playlist never enter it, so the live line leaves them out too.
  const candidates = useMemo(
    () =>
      songs === undefined
        ? undefined
        : withoutTakenOut(
            id,
            songs,
            { lists: takenOut, arrivedKeys: NO_KEYS },
            (song) => song.recordingKey,
          ),
    [id, songs, takenOut],
  );
  const preview = useMemo(
    () =>
      candidates === undefined
        ? null
        : smartRulesPreview(draft, candidates, madeForYouMoment(), (song) =>
            dislikes.has(String(song.id)),
          ),
    [draft, candidates, dislikes],
  );

  const nowLine = preview === null ? "" : smartRulesNowLine(preview, strings);

  const leave = useCallback(async () => {
    if (
      !changed ||
      (await confirmAction({
        title: texts.leave.title,
        message: texts.leave.message,
        action: { label: texts.leave.discard, destructive: true },
        dismissLabel: texts.leave.keepEditing,
      }))
    ) {
      router.back();
    }
  }, [changed, texts]);
  useEffect(
    () =>
      addScreenBackHandler(() => {
        void leave();
        return true;
      }),
    [leave],
  );

  const setRule = (id: number, rule: SmartRule) =>
    setEdited((last) => draftRuleChanged(last, id, rule));
  const addRule = (field: SmartRule["field"]) => {
    const rule = smartRuleAdded(field);
    const added = edited.next;
    const add = (chosen: SmartRule) => setEdited((last) => draftRuleAdded(last, chosen));
    // A list rule (genre, artist, album) has no value yet: it's added once its card's OK picks one.
    if (!smartRuleComplete(rule)) {
      openRuleValueCard(rule, add);
      return;
    }
    add(rule);
    // Its value card opens where Add Rule's was, on the rule just added.
    openRuleValueCard(rule, (chosen) => setRule(added, chosen));
  };

  return (
    <View className="flex-1 bg-background">
      <View
        className="flex-row items-center"
        style={{ paddingTop: insets.top + 4, paddingHorizontal: grid.margin }}
      >
        <TextButton label={texts.cancel} onPress={() => void leave()} />
      </View>
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: CELL * 3 }}
      >
        <View style={{ gap: CELL * 3, paddingTop: CELL }}>
          <Text variant="title1" accessibilityRole="header">
            {madeForYouName(id, strings)}
          </Text>
          <View style={{ gap: CELL * 1.5 }}>
            <Text variant="footnote" tone="secondary">
              {texts.matchLead}
            </Text>
            <SegmentedControl<SmartRules["match"]>
              label={texts.matchLead}
              fill
              selected={draft.match}
              onSelect={(match) => setDraft((rules) => ({ ...rules, match }))}
              segments={[
                { id: "all", label: texts.match.all },
                { id: "any", label: texts.match.any },
              ]}
            />
          </View>
          <View>
            <Hairline />
            <MotionSlot>
              {draft.rules.map((rule, index) => {
                const rowId = edited.ids[index]!;
                return (
                  <RuleRow
                    key={rowId}
                    rule={rule}
                    onChange={(chosen) => setRule(rowId, chosen)}
                    onRemove={() => setEdited((last) => draftRuleRemoved(last, rowId))}
                  />
                );
              })}
            </MotionSlot>
            <TextButton
              label={texts.addRule}
              accessibilityLabel={texts.addRule}
              onPress={() => openAddRuleCard(addRule)}
            >
              {(accent) => (
                <View className="flex-row items-center" style={{ minHeight: grid.row, gap: CELL }}>
                  <IconPlus
                    size={ICON.button.size}
                    color={accent}
                    strokeWidth={ICON.button.stroke}
                  />
                  <Text variant="body" weight={500} tone="none" style={{ color: accent }}>
                    {texts.addRule}
                  </Text>
                </View>
              )}
            </TextButton>
          </View>
          <View>
            <Hairline />
            <TextButton
              label={texts.limit}
              accessibilityLabel={`${texts.limit}, ${smartLimitText(draft.limit, strings)}`}
              onPress={() =>
                openLimitCard(draft.limit, (limit) => setDraft((rules) => ({ ...rules, limit })))
              }
            >
              {() => (
                <SettingsRow
                  label={texts.limit}
                  value={smartLimitText(draft.limit, strings)}
                  animateValue
                  padding={CELL * 1.5}
                />
              )}
            </TextButton>
            <Hairline />
          </View>
        </View>
      </ScrollView>
      <BottomAction>
        <View style={{ gap: CELL * 1.5 }}>
          {/* The line fades in views of its own, so it's the box that says each change once. */}
          <View
            accessible
            accessibilityLabel={nowLine}
            accessibilityLiveRegion="polite"
            style={{ minHeight: 20 }}
          >
            <MotionSwap swapKey={nowLine} wraps>
              <Text variant="subheadline" tone="secondary" tabular>
                {nowLine}
              </Text>
            </MotionSwap>
          </View>
          <TextButton
            label={texts.save}
            variant="pill"
            selected
            disabled={!saveable}
            className="items-center"
            onPress={() => {
              if (!saveable) return;
              if (changed) saveSmartRules(id, draft);
              router.back();
            }}
          />
        </View>
      </BottomAction>
    </View>
  );
}
