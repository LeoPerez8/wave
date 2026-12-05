/** Content of the import and export glass cards; the root overlay host owns their exit. */
import { useContext, useRef, type ReactNode } from "react";
import { View } from "react-native";

import { Text } from "@/components/Text";

import { CELL } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { OverlayContentHeight } from "@/overlay/overlay";

/** A picker action runs after the glass card has left. */
export interface PickerSheetAction {
  readonly label: string;
  readonly disabled: boolean;
  readonly afterwards: () => Promise<boolean>;
}

/** Ask the host to close, optionally starting an action after its exit. */
export type PickerSheetClose = (afterwards?: () => Promise<boolean>) => void;

export function PickerSheetFrame({
  title,
  selectAll,
  onSelectAll,
  onClosed,
  actions,
  children,
}: {
  title: string;
  /** Select All's label (or Deselect All's); none hides it. */
  selectAll: string | null;
  onSelectAll: () => void;
  onClosed: PickerSheetClose;
  actions: readonly PickerSheetAction[];
  children: ReactNode;
}) {
  const { strings } = useLocalisation();
  const height = useContext(OverlayContentHeight);
  const leaving = useRef(false);
  const leave: PickerSheetClose = (action) => {
    if (leaving.current) return;
    leaving.current = true;
    onClosed(action);
  };
  return (
    <View style={{ height, flexShrink: 1 }}>
      <Text variant="body" weight={500} accessibilityRole="header">
        {title}
      </Text>
      <View className="flex-row items-center justify-between" style={{ flexWrap: "wrap" }}>
        <TextButton label={strings.imports.cancel} onPress={() => leave()} />
        {selectAll !== null && <TextButton label={selectAll} onPress={onSelectAll} />}
      </View>
      <Hairline />
      <View className="flex-1" style={{ minHeight: 0 }}>
        {children}
      </View>
      <Hairline />
      <View
        className="flex-row items-center justify-center"
        style={{ paddingTop: CELL, gap: CELL * 2, flexWrap: "wrap" }}
      >
        {actions.map(({ label, disabled, afterwards }) => (
          <TextButton
            key={label}
            label={label}
            disabled={disabled}
            onPress={() => {
              if (!disabled) leave(afterwards);
            }}
          />
        ))}
      </View>
    </View>
  );
}
