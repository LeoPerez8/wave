import { checkLookName, withOpacity } from "@wave/core";
import { useState } from "react";
import { TextInput, View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { SettingsSwitch } from "@/components/SettingsSwitch";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { textStyle } from "@/components/textVariants";
import { useLocalisation } from "@/localisation/localisation";
import { presentOverlay } from "@/overlay/overlay";
import { useThemeColor } from "@/theme/useThemeColor";

import { LookScreen } from "./LookScreen";

/** The mini screen beside the name, as in the mock. */
const PREVIEW_WIDTH = CELL * 9;

/** The field's text: the title3 role in ink. */
const FIELD = textStyle("title3").className;

/**
 * What the Save sheet asks: its heading, the name it starts with (selected, so typing replaces
 * it), the snapshot its mini screen draws, and whether it offers Publish Too. A rename (#1838)
 * passes its own heading, the Look's name and snapshot, and `publishToo: false`.
 */
export interface LookNameRequest {
  readonly heading: string;
  readonly name: string;
  readonly snapshot: string;
  readonly publishToo: boolean;
}

/** The sheet's answer: the name, checked by Core's `checkLookName`, and whether Publish Too was on. */
export interface LookNameAnswer {
  readonly name: string;
  readonly publish: boolean;
}

/**
 * Opens the Save sheet (#1837) and gives its answer, or null for Cancel, Back or a tap outside.
 * It floats near the top, clear of the keyboard.
 */
export const askLookName = (request: LookNameRequest): Promise<LookNameAnswer | null> =>
  presentOverlay<LookNameAnswer | null>({
    label: request.heading,
    align: "top",
    dismissed: null,
    render: (finish) => <LookNameSheet request={request} finish={finish} />,
  });

/**
 * The Save sheet: the mini screen on the left; on the right the heading, the name field and
 * "Up to 40 characters" (or why the name can't be saved); then Publish Too when offered, and
 * Cancel and Save.
 */
function LookNameSheet({
  request,
  finish,
}: {
  request: LookNameRequest;
  finish: (answer: LookNameAnswer | null) => void;
}) {
  const [accent, secondary] = useThemeColor(["accent", "secondary"]);
  const [value, setValue] = useState(request.name);
  const [publish, setPublish] = useState(false);
  const { strings } = useLocalisation();
  const check = checkLookName(value);
  const confirm = () => {
    if (check.ok) finish({ name: check.name, publish: request.publishToo && publish });
  };
  return (
    <>
      <View className="flex-row items-start" style={{ gap: CELL * 2 }}>
        <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <LookScreen snapshot={request.snapshot} width={PREVIEW_WIDTH} />
        </View>
        <View className="flex-1">
          <CatalogLine header className="mb-2">
            {request.heading}
          </CatalogLine>
          <TextInput
            value={value}
            onChangeText={setValue}
            autoFocus
            selectTextOnFocus
            returnKeyType="done"
            onSubmitEditing={confirm}
            accessibilityLabel={strings.looks.name}
            placeholder={strings.looks.name}
            placeholderTextColor={secondary}
            // The name starts selected: a translucent primary keeps it readable behind the highlight.
            selectionColor={withOpacity(accent, 0.35)}
            selectionHandleColor={accent}
            cursorColor={accent}
            className={FIELD}
            style={{ height: grid.row, padding: 0 }}
          />
          <Hairline />
          <Text
            variant="footnote"
            tone="secondary"
            accessibilityLiveRegion="polite"
            style={{ paddingTop: CELL }}
          >
            {!check.ok && check.problem === "tooLong"
              ? strings.looks.nameTooLong
              : strings.looks.nameLimit}
          </Text>
        </View>
      </View>
      {request.publishToo ? (
        <View style={{ marginTop: CELL }}>
          <SettingsSwitch
            label={strings.looks.publishToo}
            line={strings.looks.publishTooLine}
            value={publish}
            onValueChange={setPublish}
          />
        </View>
      ) : null}
      <View className="flex-row" style={{ gap: CELL * 1.5, marginTop: CELL * 2 }}>
        <TextButton
          label={strings.looks.cancel}
          variant="pill"
          onPress={() => finish(null)}
          className="flex-1 items-center"
        />
        <TextButton
          label={strings.looks.save}
          variant="pill"
          selected
          disabled={!check.ok}
          onPress={confirm}
          className="flex-1 items-center"
        />
      </View>
    </>
  );
}
