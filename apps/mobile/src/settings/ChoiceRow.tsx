import IconCheck from "@tabler/icons-react-native/IconCheck";
import { ICON } from "@wave/core";
import { View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import type { PersistedSetting } from "@/lib/persistedSetting";
import { TextButton } from "@/components/TextButton";
import type { TitleChoice } from "@/overlay/titleChoices";

/**
 * One choice of a Settings radio list; the current one carries a check.
 * [accessibilityLabel] names it for a screen reader where the label alone
 * doesn't say what it's chosen for (a swipe direction's action).
 */
export function ChoiceRow({
  label,
  line,
  chosen,
  onPress,
  accessibilityLabel = label,
  lineRead = "hint",
}: {
  label: string;
  /** Always shown under the label and, by default, read as the radio entry's hint. */
  line?: string | undefined;
  chosen: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
  /**
   * How screen readers get `line`: as the hint (what the choice does), or
   * with the label (where a choice already sits), so it's heard with the name.
   */
  lineRead?: "hint" | "label";
}) {
  const lineInLabel = lineRead === "label" && line !== undefined;
  return (
    <TextButton
      label={label}
      accessibilityRole="radio"
      accessibilityLabel={lineInLabel ? `${accessibilityLabel}, ${line}` : accessibilityLabel}
      accessibilityHint={lineInLabel ? undefined : line}
      accessibilityState={{ checked: chosen }}
      onPress={onPress}
    >
      {(accent) => (
        <>
          {/* At least a row tall; large text grows it rather than clipping the label. */}
          <View
            className="flex-row items-center"
            style={{ minHeight: grid.row, paddingVertical: CELL / 2 }}
          >
            <View className="flex-1">
              <Text variant="title3">{label}</Text>
              {line !== undefined && (
                <Text
                  variant="subheadline"
                  tone="secondary"
                  style={{ paddingTop: CELL / 4 }}
                  importantForAccessibility="no"
                >
                  {line}
                </Text>
              )}
            </View>
            {chosen && (
              <IconCheck size={ICON.button.size} color={accent} strokeWidth={ICON.button.stroke} />
            )}
          </View>
          <Hairline />
        </>
      )}
    </TextButton>
  );
}

/**
 * A setting picked from a short list, offered both by a title's long press
 * (`openTitleChoices`) and on a Settings page (`ChoiceSection`), so the two
 * can't drift: what it's called, its choices in order, and where it's kept.
 */
export interface ChoiceSetting<T> {
  readonly label: string;
  readonly choices: readonly (TitleChoice<T> & { readonly line?: string | undefined })[];
  readonly setting: PersistedSetting<T>;
}

/**
 * A Settings page's section for [choice]: its name, then a row per choice,
 * [current] checked (the setting's `useValue`), and [note] under them when
 * given. A tap saves it at once, so the screen it shapes shows it straight
 * away.
 */
export function ChoiceSection<T>({
  choice,
  current,
  note,
}: {
  choice: ChoiceSetting<T>;
  current: T;
  note?: string;
}) {
  return (
    <View>
      <CatalogLine className="mb-2">{choice.label}</CatalogLine>
      <Hairline />
      <View accessibilityRole="radiogroup" accessibilityLabel={choice.label}>
        {choice.choices.map(({ value, label, line }) => (
          <ChoiceRow
            key={label}
            label={label}
            line={line}
            chosen={Object.is(value, current)}
            onPress={() => choice.setting.set(value)}
          />
        ))}
      </View>
      {note !== undefined && (
        <Text variant="footnote" tone="secondary" className="mt-2">
          {note}
        </Text>
      )}
    </View>
  );
}
