import IconCheck from "@tabler/icons-react-native/IconCheck";
import IconPlus from "@tabler/icons-react-native/IconPlus";
import {
  ICON,
  RADIUS,
  checkLookName,
  communityLookRow,
  lookStoredSettings,
  readAppearance,
  readGlassSettings,
  readLookSnapshot,
  readPageGradient,
  readThemeChoice,
  themeFor,
  type GalleryLook,
  type LookRow,
} from "@wave/core";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, TextInput, useColorScheme, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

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

import { AccountPhoto } from "./AccountPhoto";
import { communityLooksAvailable, useCommunityLooks } from "./communityLooks";
import {
  applyLook,
  cancelLookPreview,
  deleteLook,
  previewLook,
  publishNoticeSeen,
  publishOffer,
  saveLook,
  saveOffer,
  setLookPublished,
  updateLook,
  useCheckedLookId,
  useLooks,
  usePreviewedLook,
} from "./looks";
import { WaveAccount } from "@/native/waveAccount";
import { signInWaveAccount, waveAccountAvailable } from "./waveAccount";

/** A card's mini screen. */
const CARD = { width: CELL * 14, height: CELL * 20 } as const;

/** A card's button: as wide as its screen, and tall enough for the screen and its lines (IconButton is square otherwise). */
const CARD_BUTTON = { width: CARD.width, height: "auto", justifyContent: "flex-start" } as const;

/** How many community Looks the carousel shows after yours; See All shows them all. */
const CAROUSEL_COMMUNITY = 8;

/** What a Look's card draws, from its snapshot alone: its mode's colours (else the scheme shown), Colour at the Top and glass. */
const lookPicture = (snapshot: string, shown: "light" | "dark") => {
  const stored = lookStoredSettings(readLookSnapshot(snapshot));
  const appearance = stored.appearance === undefined ? "system" : readAppearance(stored.appearance);
  const scheme = appearance === "system" ? shown : appearance;
  return {
    colours: themeFor(readThemeChoice(stored.theme ?? null))[scheme],
    gradient: readPageGradient(stored.pageGradient ?? null),
    glass: readGlassSettings(stored.glass ?? null),
  };
};

/**
 * A Look's mini screen: its ground with Colour at the Top over it, a card with its ink and
 * secondary, and a glass bar holding its primary and highlight. [checked]: the applied Look.
 */
function LookScreen({
  snapshot,
  previewed,
  checked,
}: {
  snapshot: string;
  previewed: boolean;
  checked: boolean;
}) {
  const shown = useColorScheme() === "dark" ? "dark" : "light";
  const { colours, gradient, glass } = lookPicture(snapshot, shown);
  // Cover colours come from the song playing: drawn as the primary into the highlight.
  const top = gradient === "off" ? null : gradient === "cover" ? colours.highlight : colours.accent;
  return (
    <View
      className={`overflow-hidden ${previewed ? "border-2 border-foreground" : "border border-separator"}`}
      style={{
        ...CARD,
        borderRadius: RADIUS.choice,
        backgroundColor: colours.background,
        padding: CELL * 1.5,
      }}
    >
      {top !== null ? (
        <Svg
          width={CARD.width}
          height={CARD.height * 0.45}
          style={{ position: "absolute", top: 0, left: 0 }}
        >
          <Defs>
            <LinearGradient id="top" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={top} stopOpacity={0.7} />
              <Stop offset="1" stopColor={top} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#top)" />
        </Svg>
      ) : null}
      <View
        style={{
          marginTop: CELL * 3,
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
      <View
        className="mt-auto flex-row items-center rounded-full"
        style={{
          gap: CELL,
          paddingHorizontal: CELL,
          height: CELL * 5,
          backgroundColor: colours.surface,
          opacity: 0.35 + Math.min(1, glass.tint / 100) * 0.6,
          borderWidth: glass.rim > 0 ? 1 : 0,
          borderColor: colours.foreground,
        }}
      >
        <View
          className="rounded-full"
          style={{ width: CELL * 2.5, height: CELL * 2.5, backgroundColor: colours.accent }}
        />
        <View
          className="rounded-full"
          style={{ width: CELL * 2.5, height: CELL * 2.5, backgroundColor: colours.highlight }}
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
  );
}

/**
 * One of your Looks: its mini screen and name. A tap previews it; a long press offers
 * Publish (or Unpublish) and Delete. [checked]: the applied Look, still matching.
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
      style={CARD_BUTTON}
    >
      <LookScreen snapshot={look.snapshot} previewed={previewed} checked={checked} />
      <Text variant="footnote" numberOfLines={1} className="mt-1.5" style={{ width: CARD.width }}>
        {look.name}
      </Text>
    </IconButton>
  );
}

/**
 * A Look someone published: its mini screen, its name, and its author's photo and name. A tap
 * previews it. [checked]: the applied Look, still matching.
 */
export function CommunityLookCard({
  look,
  previewed,
  checked,
}: {
  look: GalleryLook;
  previewed: boolean;
  checked: boolean;
}) {
  const { strings } = useLocalisation();
  return (
    <IconButton
      accessibilityRole="button"
      accessibilityLabel={strings.looks.communityLook(look.name, look.author.name)}
      accessibilityHint={strings.looks.communityHint}
      accessibilityState={{ selected: previewed }}
      accessibilityValue={checked ? { text: strings.looks.applied } : undefined}
      onPress={() => previewLook(communityLookRow(look))}
      depth={0.04}
      style={CARD_BUTTON}
    >
      <LookScreen snapshot={look.snapshot} previewed={previewed} checked={checked} />
      <Text variant="footnote" numberOfLines={1} className="mt-1.5" style={{ width: CARD.width }}>
        {look.name}
      </Text>
      <View
        className="mt-1 flex-row items-center"
        style={{ gap: CELL, width: CARD.width }}
        importantForAccessibility="no-hide-descendants"
      >
        <AccountPhoto
          name={look.author.name ?? ""}
          photoUrl={look.author.photoUrl}
          size={CELL * 4}
        />
        <Text variant="caption" tone="secondary" numberOfLines={1} className="flex-1">
          {look.author.name ?? ""}
        </Text>
      </View>
    </IconButton>
  );
}

/** The Looks texts in the language shown now. */
const lookText = () => currentLocalisation().strings.looks;

/**
 * Publish for the Look [id]: signed out, sign in first; before the first publish, the note that
 * it shows the account's Google name and photo; at 20 published, the alert saying so. A
 * published Look is unpublished.
 */
const publishFlow = async (look: LookRow, signInAsked = false): Promise<void> => {
  const session = await WaveAccount.session().catch(() => null);
  const offer = publishOffer(look.id, session?.status === "signedIn");
  switch (offer.kind) {
    case "unpublish":
      setLookPublished(look.id, false);
      void showToast(lookText().unpublished(look.name));
      return;
    case "signIn": {
      if (signInAsked) return;
      const outcome = await signInWaveAccount();
      if (outcome.type === "signedIn") await publishFlow(look, true);
      return;
    }
    case "limit":
      await showAlert(offer.alert);
      return;
    case "notice":
      if ((await showAlert(offer.question)) !== "action") return;
      publishNoticeSeen();
      break;
    case "publish":
      break;
  }
  setLookPublished(look.id, true);
  void showToast(lookText().published(look.name));
};

/** A Look's long-press menu: Publish or Unpublish (on a build with a Wave account), and Delete. */
function LookMenu({ look, close }: { look: LookRow; close: () => void }) {
  const { strings } = useLocalisation();
  const publishing = waveAccountAvailable
    ? [
        {
          action: look.published ? ("unpublishLook" as const) : ("publishLook" as const),
          label: look.published ? strings.looks.unpublish : strings.looks.publish,
          onPress: () => {
            close();
            void publishFlow(look);
          },
        },
      ]
    : [];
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
          ...publishing,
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
      style={CARD_BUTTON}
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

/** While a Look is previewed: its name, then Publish (for one of yours, on a build with a Wave account), Cancel and Apply. */
export function PreviewBar({ look }: { look: LookRow }) {
  const { strings } = useLocalisation();
  // Yours, as it is now (published may have changed since the preview started).
  const own = useLooks().find((row) => row.id === look.id) ?? null;
  return (
    <View className="mt-2">
      <Text
        variant="subheadline"
        tone="secondary"
        numberOfLines={1}
        accessibilityLiveRegion="polite"
      >
        {strings.looks.previewing(look.name)}
      </Text>
      <View className="mt-1 flex-row items-center" style={{ gap: CELL * 3 }}>
        {own !== null && waveAccountAvailable ? (
          <TextButton
            label={own.published ? strings.looks.unpublish : strings.looks.publish}
            onPress={() => void publishFlow(own)}
          />
        ) : null}
        <View className="flex-1" />
        <TextButton label={strings.looks.cancel} onPress={cancelLookPreview} />
        <TextButton label={strings.looks.apply} onPress={() => void applyLook(showAlert)} />
      </View>
    </View>
  );
}

/**
 * Settings › Appearance's first section: Your Looks, a carousel of the saved Looks, then some
 * community ones and a Save card, with See All opening the whole gallery. A tap previews a Look
 * across the app; Apply keeps it, Cancel (or leaving the page) restores the Appearance from before.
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
      <View className="flex-row items-center justify-between">
        <SettingsSectionHeading className="flex-1">
          {strings.looks.yourLooks}
        </SettingsSectionHeading>
        {communityLooksAvailable ? (
          <TextButton
            label={strings.looks.seeAll}
            onPress={() => router.push("/settings/community-looks")}
          />
        ) : null}
      </View>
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
        {communityLooksAvailable ? (
          <CarouselCommunity previewedId={previewed?.id ?? null} checkedId={checked} />
        ) : null}
        <SaveCard />
      </ScrollView>
      {previewed !== null ? <PreviewBar look={previewed} /> : null}
    </View>
  );
}

/** The first Popular community Looks, after yours in the carousel. */
function CarouselCommunity({
  previewedId,
  checkedId,
}: {
  previewedId: string | null;
  checkedId: string | null;
}) {
  const { looks } = useCommunityLooks("popular");
  return looks.slice(0, CAROUSEL_COMMUNITY).map((look) => {
    const id = communityLookRow(look).id;
    return (
      <CommunityLookCard
        key={look.id}
        look={look}
        previewed={previewedId === id}
        checked={checkedId === id}
      />
    );
  });
}
