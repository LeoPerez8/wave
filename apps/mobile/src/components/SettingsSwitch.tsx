import { CELL } from "@/catalog/grid";
import { SettingsRow } from "./SettingsRow";
import { SwitchPress } from "./SwitchPress";

/**
 * Settings' switch: a label, then the switch in Core's switch tokens, whose off thumb stands out
 * on every ground. The whole row toggles it, and screen readers hear the row as one switch with
 * its state; the native switch inside stays out of their way.
 */
export function SettingsSwitch({
  label,
  line,
  value,
  onValueChange,
  disabled = false,
}: {
  label: string;
  /** Under the label, in the secondary tone; screen readers hear it as the switch's hint. */
  line?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <SwitchPress
      label={label}
      line={line}
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
    >
      {(control) => (
        <SettingsRow label={label} line={line} lineHidden gap={CELL * 2} trailing={control} />
      )}
    </SwitchPress>
  );
}
