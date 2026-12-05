import IconCheck from "@tabler/icons-react-native/IconCheck";
import IconPlus from "@tabler/icons-react-native/IconPlus";
import {
  ICON,
  RADIUS,
  checkLookName,
  lookStoredSettings,
  readAppearance,
  readLookSnapshot,
  readThemeChoice,
  themeFor,
  type LookRow,
} from "@wave/core";
import { useEffect, useState } from "react";
import { ScrollView, TextInput, useColorScheme, View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { IconButton } from "@/components/IconButton";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { textStyle } from "@/components/textVariants";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { pressedRect } from "@/motion/pressedRect";
import { showAlert } from "@/overlay/alert";
import { CardHeading } from "@/overlay/CardHeading";
import { MenuChoices } from "@/overlay/MenuChoices";
import { openOverlay, presentOverlay } from "@/overlay/overlay";
import { showToast } from "@/overlay/toast";
import { SettingsSectionHeading } from "@/settings/SettingsPage";
import { useThemeColor } from "@/theme/useThemeColor";

import {
  applyLook,
  cancelLookPreview,
  deleteLook,
  previewLook,
  saveLook,
  saveOffer,
  updateLook,
  useCheckedLookId,
  useLooks,
  usePreviewedLook,
} from "./looks";

/** A card's mini screen. */
const CARD = { width: CELL * 14, height: CELL * 20 } as const;

/** The colours a Look's card draws, from its snapshot alone: its mode's scheme, else the one shown. */
const lookColours = (look: LookRow, shown: "light" | "dark") => {
  const stored = lookStoredSettings(readLookSnapshot(look.snapshot));
  const appearance = stored.appearance === undefined ? "system" : readAppearance(stored.appearance);
  const scheme = appearance === "system" ? shown : appearance;
  return themeFor(readThemeChoice(stored.theme ?? null))[scheme];
};

/**
 * A Look's mini screen: its ground, a card, and its primary and secondary.
 * [checked]: it is the applied Look and the Appearance still matches it.
 */
function LookCard({
  look,
  previewed,
  checked,
}: {
  look: LookRow;
  previewed: boolean;
  checked: boolean;
}) {
  const { strings } = useLocalisation();
  const shown = useColorScheme() === "dark" ? "dark" : "light";
  const colours = lookColours(look, shown);
  const label = strings.looks.look(look.name);
  return (
    <IconButton
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={strings.looks.lookHint}
      accessibilityState={{ selected: previewed }}
      accessibilityValue={checked ? { text: strings.looks.applied } : undefined}
      onPress={() => previewLook(look)}
      onLongPress={() =>
        openOverlay({
          label,
          anchor: pressedRect(),
          render: (close) => <LookMenu look={look} close={close} />,
        })
      }
      depth={0.04}
      style={{ width: CARD.width }}
    >
      <View
        className={`overflow-hidden ${previewed ? "border-2 border-foreground" : "border border-separator"}`}
        style={{
          ...CARD,
          borderRadius: RADIUS.choice,
          backgroundColor: colours.background,
          padding: CELL * 1.5,
        }}
      >
        <View
          style={{
            height: CELL * 6,
            borderRadius: RADIUS.tile,
            backgroundColor: colours.surface,
            padding: CELL,
          }}
        >
          <View
            className="rounded-full"
            style={{ height: CELL, width: "70%", backgroundColor: colours.foreground }}
          />
          <View
            className="mt-1 rounded-full"
            style={{ height: CELL, width: "45%", backgroundColor: colours.secondary }}
          />
        </View>
        <View className="mt-auto flex-row items-center" style={{ gap: CELL }}>
          <View
            className="rounded-full"
            style={{ width: CELL * 3, height: CELL * 3, backgroundColor: colours.accent }}
          />
          <View
            className="rounded-full"
            style={{ width: CELL * 3, height: CELL * 3, backgroundColor: colours.highlight }}
          />
          {checked ? (
            <View className="ml-auto">
              <IconCheck
                size={ICON.menu.size}
                strokeWidth={ICON.menu.stroke}
                color={colours.foreground}
              />
            </View>
          ) : null}
        </View>
      </View>
      <Text variant="footnote" numberOfLines={1} className="mt-1.5" style={{ width: CARD.width }}>
        {look.name}
      </Text>
    </IconButton>
  );
}

/** A Look's long-press menu: Delete. */
function LookMenu({ look, close }: { look: LookRow; close: () => void }) {
  const { strings } = useLocalisation();
  return (
    <>
      <CardHeading>
        <Text numberOfLines={1} variant="body" weight={500} className="flex-1">
          {look.name}
        </Text>
      </CardHeading>
      <MenuChoices
        cards={[]}
        entries={[
          {
            action: "delete",
            label: strings.looks.delete,
            onPress: () => {
              close();
              deleteLook(look.id);
              void showToast(currentLocalisation().strings.looks.deleted(look.name));
            },
          },
        ]}
      />
    </>
  );
}

/** The card that ends the carousel: saves the Appearance as it is now. */
function SaveCard() {
  const { strings } = useLocalisation();
  const [foreground] = useThemeColor(["foreground"]);
  return (
    <IconButton
      accessibilityRole="button"
      accessibilityLabel={strings.looks.save}
      accessibilityHint={strings.looks.saveHint}
      onPress={() => void saveFlow()}
      depth={0.04}
      style={{ width: CARD.width }}
    >
      <View
        className="items-center justify-center border border-dashed border-separator"
        style={{ ...CARD, borderRadius: RADIUS.choice }}
      >
        <IconPlus size={ICON.button.size} strokeWidth={ICON.button.stroke} color={foreground} />
      </View>
      <Text variant="footnote" numberOfLines={1} className="mt-1.5" style={{ width: CARD.width }}>
        {strings.looks.save}
      </Text>
    </IconButton>
  );
}

/** The field's text: the title3 role in ink. */
const FIELD = textStyle("title3").className;

/**
 * Saves the Appearance: after an option of the applied Look changed, asks
 * Update <name> or Save as New first; a new Look asks for a name.
 */
const saveFlow = async (): Promise<void> => {
  // Saving takes what's kept, not a Look being previewed.
  cancelLookPreview();
  const offer = saveOffer();
  if (offer.kind === "updateOrNew") {
    const answer = await showAlert(offer.question);
    if (answer === "dismiss") return;
    if (answer === "action") {
      updateLook(offer.look.id);
      void showToast(currentLocalisation().strings.looks.updated(offer.look.name));
      return;
    }
  }
  const text = currentLocalisation().strings.looks;
  const name = await presentOverlay<string | null>({
    label: text.saveTitle,
    align: "top",
    dismissed: null,
    render: (finish) => <NameCard finish={finish} />,
  });
  if (name === null) return;
  saveLook(name);
  void showToast(currentLocalisation().strings.looks.saved(name));
};

/** The name prompt: required, trimmed, at most 40 characters (Core's `checkLookName`). */
function NameCard({ finish }: { finish: (name: string | null) => void }) {
  const [accent, secondary] = useThemeColor(["accent", "secondary"]);
  const [value, setValue] = useState("");
  const { strings } = useLocalisation();
  const check = checkLookName(value);
  const confirm = () => {
    if (check.ok) finish(check.name);
  };
  return (
    <>
      <CatalogLine className="mb-1">{strings.looks.saveTitle}</CatalogLine>
      <TextInput
        value={value}
        onChangeText={setValue}
        autoFocus
        returnKeyType="done"
        onSubmitEditing={confirm}
        accessibilityLabel={strings.looks.name}
        placeholder={strings.looks.name}
        placeholderTextColor={secondary}
        selectionColor={accent}
        cursorColor={accent}
        className={FIELD}
        style={{ height: grid.row, padding: 0 }}
      />
      <Hairline />
      <Text
        variant="footnote"
        tone="secondary"
        accessibilityLiveRegion="polite"
        style={{ minHeight: CELL * 4, paddingTop: CELL * 1.5 }}
      >
        {!check.ok && check.problem === "tooLong" ? strings.looks.nameTooLong : ""}
      </Text>
      <View className="flex-row justify-end" style={{ gap: CELL * 3 }}>
        <TextButton label={strings.looks.cancel} onPress={() => finish(null)} />
        <TextButton label={strings.looks.save} onPress={confirm} disabled={!check.ok} />
      </View>
    </>
  );
}

/** While a Look is previewed: its name, Cancel and Apply. */
function PreviewBar({ look }: { look: LookRow }) {
  const { strings } = useLocalisation();
  return (
    <View className="mt-2 flex-row items-center" style={{ gap: CELL * 3 }}>
      <Text
        variant="subheadline"
        tone="secondary"
        numberOfLines={1}
        className="flex-1"
        accessibilityLiveRegion="polite"
      >
        {strings.looks.previewing(look.name)}
      </Text>
      <TextButton label={strings.looks.cancel} onPress={cancelLookPreview} />
      <TextButton label={strings.looks.apply} onPress={() => void applyLook(showAlert)} />
    </View>
  );
}

/**
 * Settings › Appearance's first section: Your Looks, a carousel of the saved
 * Looks and a Save card. A tap previews a Look across the app; Apply keeps
 * it, Cancel (or leaving the page) restores the Appearance from before.
 */
export function LooksSettingsSection() {
  const { strings } = useLocalisation();
  const looks = useLooks();
  const previewed = usePreviewedLook();
  const checked = useCheckedLookId();
  // Leaving Appearance with a Look still previewed cancels it.
  useEffect(() => cancelLookPreview, []);
  return (
    <View className="mb-10">
      <SettingsSectionHeading>{strings.looks.yourLooks}</SettingsSectionHeading>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -grid.margin }}
        contentContainerStyle={{ paddingHorizontal: grid.margin, gap: CELL * 3 }}
      >
        {looks.map((look) => (
          <LookCard
            key={look.id}
            look={look}
            previewed={previewed?.id === look.id}
            checked={checked === look.id}
          />
        ))}
        <SaveCard />
      </ScrollView>
      {previewed !== null ? <PreviewBar look={previewed} /> : null}
    </View>
  );
}
