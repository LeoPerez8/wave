import IconCheck from "@tabler/icons-react-native/IconCheck";
import { ICON } from "@wave/core";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import type { PersistedSetting } from "@/lib/persistedSetting";
import { SettingsRow } from "@/components/SettingsRow";
import { TextButton } from "@/components/TextButton";
import { MotionPresence } from "@/motion/MotionPresence";
import type { TitleChoice } from "@/overlay/titleChoices";

import { SettingsNote, SettingsSectionHeading } from "./SettingsPage";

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
  role = "radio",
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
  /** A list where several can be chosen is of checkboxes. */
  role?: "radio" | "checkbox";
}) {
  const lineInLabel = lineRead === "label" && line !== undefined;
  return (
    <TextButton
      label={label}
      accessibilityRole={role}
      accessibilityLabel={lineInLabel ? `${accessibilityLabel}, ${line}` : accessibilityLabel}
      accessibilityHint={lineInLabel ? undefined : line}
      accessibilityState={{ checked: chosen }}
      onPress={onPress}
    >
      {(accent) => (
        <>
          <SettingsRow
            label={label}
            line={line}
            lineHidden
            lineGap={CELL / 4}
            padding={CELL}
            trailing={
              <MotionPresence shown={chosen} owner={label} space={ICON.button.size}>
                <IconCheck
                  size={ICON.button.size}
                  color={accent}
                  strokeWidth={ICON.button.stroke}
                />
              </MotionPresence>
            }
          />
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
      <SettingsSectionHeading>{choice.label}</SettingsSectionHeading>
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
      {note !== undefined && <SettingsNote>{note}</SettingsNote>}
    </View>
  );
}
