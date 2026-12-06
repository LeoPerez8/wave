import IconCheck from "@tabler/icons-react-native/IconCheck";
import IconPlus from "@tabler/icons-react-native/IconPlus";
import IconWorld from "@tabler/icons-react-native/IconWorld";
import {
  ICON,
  RADIUS,
  communityLookRow,
  lookCardSpoken,
  type GalleryLook,
  type LookCardState,
  type LookChangedNotice,
  type LookRow,
  type YourLookCard,
} from "@wave/core";
import { router } from "expo-router";
import { useEffect, type ReactNode } from "react";
import { ScrollView, View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { pressedRect } from "@/motion/pressedRect";
import { showAlert } from "@/overlay/alert";
import { CardHeading } from "@/overlay/CardHeading";
import { MenuChoices } from "@/overlay/MenuChoices";
import { openOverlay } from "@/overlay/overlay";
import { showToast } from "@/overlay/toast";
import { SettingsSectionHeading } from "@/settings/SettingsPage";
import { useThemeColor } from "@/theme/useThemeColor";

import { AccountPhoto } from "./AccountPhoto";
import { communityLooksAvailable, useCommunityLooks } from "./communityLooks";
import { LOOK_SCREEN, LookScreen } from "./LookScreen";
import { askLookName } from "./LookNameSheet";
import {
  applyLook,
  cancelLookPreview,
  currentSnapshot,
  deleteLook,
  previewLook,
  publishNoticeSeen,
  publishOffer,
  saveLook,
  saveOffer,
  setLookPublished,
  suggestedName,
  undoLookChanges,
  updateLook,
  useCheckedLookId,
  useLookChangedNotice,
  useLooks,
  usePreviewedLook,
  useYourLooksRow,
} from "./looks";
import { WaveAccount } from "@/native/waveAccount";
import { signInWaveAccount, waveAccountAvailable } from "./waveAccount";

/** A card's button: as wide as its screen, and tall enough for the screen and its lines (IconButton is square otherwise). */
const CARD_BUTTON = {
  width: LOOK_SCREEN.width,
  height: "auto",
  justifyContent: "flex-start",
} as const;

/** How many community Looks their row shows; See All shows them all. */
const COMMUNITY_ROW = 8;

/** The line under a card's name keeps one caption line's height, empty or not, so names line up. */
const LINE = { width: LOOK_SCREEN.width, minHeight: CELL * 2 } as const;

/** A card's name under its mini screen. */
function CardName({ children }: { children: string }) {
  return (
    <Text
      variant="footnote"
      numberOfLines={1}
      className="mt-1.5"
      style={{ width: LOOK_SCREEN.width }}
    >
      {children}
    </Text>
  );
}

/** A card's state line: Applied with the check in the primary, Changed in the highlight, Published with the globe. */
function StateLine({ state }: { state: LookCardState }) {
  const { strings } = useLocalisation();
  const [accent, highlight, secondary] = useThemeColor(["accent", "highlight", "secondary"]);
  const icon = { size: ICON.caption.size, strokeWidth: ICON.caption.stroke };
  return (
    <View className="mt-0.5 flex-row items-center" style={{ ...LINE, gap: CELL / 2 }}>
      {state === "applied" ? (
        <>
          <IconCheck {...icon} color={accent} />
          <Text variant="caption" tone="accent" numberOfLines={1}>
            {strings.looks.applied}
          </Text>
        </>
      ) : state === "changed" ? (
        <>
          <View
            className="rounded-full"
            style={{ width: CELL * 0.75, height: CELL * 0.75, backgroundColor: highlight }}
          />
          <Text variant="caption" tone="highlight" numberOfLines={1}>
            {strings.looks.changed}
          </Text>
        </>
      ) : state === "published" ? (
        <>
          <IconWorld {...icon} color={secondary} />
          <Text variant="caption" tone="secondary" numberOfLines={1}>
            {strings.looks.publishedState}
          </Text>
        </>
      ) : null}
    </View>
  );
}

/**
 * One of your Looks: its mini screen, its name and its state line (Core's `yourLooksRow`). A tap
 * previews it; a long press offers Publish (or Unpublish) and Delete.
 */
function LookCard({ card, previewed }: { card: YourLookCard; previewed: boolean }) {
  const { strings } = useLocalisation();
  const { look, state, badge } = card;
  const label = strings.looks.look(look.name);
  const value = lookCardSpoken(state, badge, strings);
  return (
    <IconButton
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={strings.looks.lookHint}
      accessibilityState={{ selected: previewed }}
      accessibilityValue={value === null ? undefined : { text: value }}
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
      <LookScreen snapshot={look.snapshot} ring={previewed} badge={badge} />
      <CardName>{look.name}</CardName>
      <StateLine state={state} />
    </IconButton>
  );
}

/** The first card of Your Looks while the Appearance matches none of them: a tap saves it. */
function CurrentCard({ snapshot }: { snapshot: string }) {
  const { strings } = useLocalisation();
  return (
    <IconButton
      accessibilityRole="button"
      accessibilityLabel={strings.looks.currentLook}
      accessibilityHint={strings.looks.saveHint}
      onPress={() => void saveNewFlow()}
      depth={0.04}
      style={CARD_BUTTON}
    >
      <LookScreen snapshot={snapshot} plus />
      <CardName>{strings.looks.current}</CardName>
      <View className="mt-0.5" style={LINE}>
        <Text variant="caption" tone="secondary" numberOfLines={1}>
          {strings.looks.notSaved}
        </Text>
      </View>
    </IconButton>
  );
}

/**
 * A Look someone published: its mini screen, its name, and its author's photo and name. A tap
 * previews it. [checked]: the applied Look, still matching, which ends the author line with the check.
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
  const accent = useThemeColor("accent");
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
      <LookScreen snapshot={look.snapshot} ring={previewed} />
      <CardName>{look.name}</CardName>
      <View
        className="mt-0.5 flex-row items-center"
        style={{ ...LINE, gap: CELL / 2 }}
        importantForAccessibility="no-hide-descendants"
      >
        <AccountPhoto
          name={look.author.name ?? ""}
          photoUrl={look.author.photoUrl}
          size={CELL * 2}
        />
        <Text variant="caption" tone="secondary" numberOfLines={1} className="flex-1">
          {look.author.name ?? ""}
        </Text>
        {checked ? (
          <IconCheck size={ICON.caption.size} strokeWidth={ICON.caption.stroke} color={accent} />
        ) : null}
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

/**
 * The heading's Save: while the applied Look is Changed, asks Update <name> or Save as New
 * first (Core's `lookSaveOffer`), as the Changed notice offers; else the Save sheet.
 */
const saveFlow = async (): Promise<void> => {
  // Saving takes what's kept, not a Look being previewed.
  cancelLookPreview();
  const offer = saveOffer();
  if (offer.kind === "updateOrNew") {
    const answer = await showAlert(offer.question);
    if (answer === "dismiss") return;
    if (answer === "action") {
      updateFlow(offer.look);
      return;
    }
  }
  await saveNewFlow();
};

/** Update <name>: the Look takes the Appearance as it is kept now. */
const updateFlow = (look: LookRow): void => {
  updateLook(look.id);
  void showToast(lookText().updated(look.name));
};

/**
 * The Save sheet (#1837) for a new Look: the kept Appearance's mini screen, the next free
 * "Look N", and Publish Too on a build with a Wave account, which runs Publish once saved.
 */
const saveNewFlow = async (): Promise<void> => {
  cancelLookPreview();
  const answer = await askLookName({
    heading: lookText().saveTitle,
    name: suggestedName(),
    snapshot: currentSnapshot(),
    publishToo: waveAccountAvailable,
  });
  if (answer === null) return;
  const look = saveLook(answer.name);
  void showToast(lookText().saved(look.name));
  if (answer.publish) await publishFlow(look);
};

/**
 * Under Your Looks while this phone's applied Look of yours is Changed: what differs from it,
 * Save as New and Update <name>, then Undo Changes; for a published one, that Update changes
 * it in Community Looks too.
 */
export function ChangedNotice({ notice }: { notice: LookChangedNotice }) {
  const { strings } = useLocalisation();
  const highlight = useThemeColor("highlight");
  const { look } = notice;
  return (
    <View
      className="mt-3 bg-fill"
      style={{ borderRadius: RADIUS.overlay, padding: CELL * 1.5, paddingBottom: CELL }}
      accessibilityLiveRegion="polite"
    >
      <View className="flex-row items-center" style={{ gap: CELL }}>
        <View
          className="rounded-full"
          style={{ width: CELL, height: CELL, backgroundColor: highlight }}
        />
        <Text
          variant="body"
          weight={600}
          numberOfLines={1}
          className="flex-1"
          accessibilityRole="header"
        >
          {notice.heading}
        </Text>
      </View>
      <Text variant="footnote" tone="secondary" style={{ marginTop: CELL / 2 }}>
        {notice.differences}
      </Text>
      <View className="flex-row" style={{ gap: CELL, marginTop: CELL * 1.5 }}>
        <TextButton
          label={strings.looks.saveAsNew}
          variant="pill"
          labelVariant={{ variant: "subheadline", weight: 500 }}
          onPress={() => void saveNewFlow()}
          className="items-center"
          labelProps={{ numberOfLines: 1 }}
        />
        <TextButton
          label={notice.update}
          variant="pill"
          selected
          labelVariant={{ variant: "subheadline", weight: 500 }}
          onPress={() => updateFlow(look)}
          className="flex-1 items-center"
          labelProps={{ numberOfLines: 1 }}
        />
      </View>
      <TextButton
        label={strings.looks.undoChanges}
        accessibilityHint={strings.looks.undoHint}
        tone="secondary"
        labelVariant={{ variant: "subheadline" }}
        onPress={() => void undoLookChanges(look.id, showAlert)}
        className="items-center"
      />
      {notice.footnote !== null ? (
        <Text variant="footnote" tone="secondary" className="text-center">
          {notice.footnote}
        </Text>
      ) : null}
    </View>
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

/** A row of cards that scrolls sideways, edge to edge. */
function CardRow({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginHorizontal: -grid.margin }}
      contentContainerStyle={{ paddingHorizontal: grid.margin, gap: CELL * 3 }}
    >
      {children}
    </ScrollView>
  );
}

/** Your Looks' heading, with Save (a plus and the word) on its right. */
function YourLooksHeading() {
  const { strings } = useLocalisation();
  return (
    <View className="flex-row items-center justify-between">
      <SettingsSectionHeading className="flex-1">{strings.looks.yourLooks}</SettingsSectionHeading>
      <TextButton
        label={strings.looks.save}
        accessibilityLabel={strings.looks.save}
        accessibilityHint={strings.looks.saveHint}
        onPress={() => void saveFlow()}
      >
        {(color) => (
          <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
            <IconPlus size={ICON.menu.size} strokeWidth={ICON.button.stroke} color={color} />
            <Text variant="body" weight={500} tone="none" style={{ color }}>
              {strings.looks.save}
            </Text>
          </View>
        )}
      </TextButton>
    </View>
  );
}

/** The first most applied community Looks. */
function CommunityRow({
  previewedId,
  checkedId,
}: {
  previewedId: string | null;
  checkedId: string | null;
}) {
  const { looks } = useCommunityLooks();
  return looks.slice(0, COMMUNITY_ROW).map((look) => {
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

/**
 * Settings › Appearance's first section: Your Looks (a Current card first while the Appearance
 * matches none of them, then yours in the order saved, each with its state), then Community Looks
 * (the first most applied, with See All opening the whole gallery). A tap previews a Look across
 * the app; Apply keeps it, Cancel (or leaving the page) restores the Appearance from before.
 */
export function LooksSettingsSection() {
  const { strings } = useLocalisation();
  const row = useYourLooksRow();
  const previewed = usePreviewedLook();
  const checked = useCheckedLookId();
  const notice = useLookChangedNotice();
  // Leaving Appearance with a Look still previewed cancels it.
  useEffect(() => cancelLookPreview, []);
  return (
    <View className="mb-10">
      <YourLooksHeading />
      <CardRow>
        {row.current ? <CurrentCard snapshot={row.snapshot} /> : null}
        {row.cards.map((card) => (
          <LookCard key={card.look.id} card={card} previewed={previewed?.id === card.look.id} />
        ))}
      </CardRow>
      {previewed !== null ? (
        <PreviewBar look={previewed} />
      ) : notice !== null ? (
        <ChangedNotice notice={notice} />
      ) : null}
      {communityLooksAvailable ? (
        <>
          <View className="mt-4 flex-row items-center justify-between">
            <SettingsSectionHeading className="flex-1">
              {strings.looks.communityLooks}
            </SettingsSectionHeading>
            <TextButton
              label={strings.looks.seeAll}
              onPress={() => router.push("/settings/community-looks")}
            />
          </View>
          <CardRow>
            <CommunityRow previewedId={previewed?.id ?? null} checkedId={checked} />
          </CardRow>
        </>
      ) : null}
    </View>
  );
}
