import IconCheck from "@tabler/icons-react-native/IconCheck";
import IconPlus from "@tabler/icons-react-native/IconPlus";
import IconWorld from "@tabler/icons-react-native/IconWorld";
import {
  ICON,
  RADIUS,
  communityLookRow,
  lookAuthorLine,
  lookCardSpoken,
  type GalleryLook,
  type LookCardState,
  type LookChangedNotice,
  type LookPreviewOrigin,
  type YourLookCard,
} from "@wave/core";
import { useCallback, useRef, type ComponentRef, type ReactNode } from "react";
import { View } from "react-native";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { currentPath } from "@/library/routes";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { HeldScrollView } from "@/motion/HeldScrollLock";
import { Crossfade } from "@/motion/Crossfade";
import { useReducedMotion } from "@/motion/motionDuration";
import { MotionPresence } from "@/motion/MotionPresence";
import { enterContent, leaveContent, MotionSlot } from "@/motion/MotionSlot";
import { measureRectNow } from "@/motion/measureRect";
import { pressedRect } from "@/motion/pressedRect";
import { tileTransition } from "@/motion/rowTransition";
import { isNowPlayingShown } from "@/nowPlaying/sheet";
import { showAlert } from "@/overlay/alert";
import { showToast } from "@/overlay/toast";
import { useThemeColor } from "@/theme/useThemeColor";

import { AccountPhoto } from "./AccountPhoto";
import { communityLooksAvailable, useCommunityLooks } from "./communityLooks";
import { LOOK_SCREEN, LookScreen } from "./LookScreen";
import { publishFlow, updateFlow } from "./lookActions";
import { openLookMenu } from "./LookMenu";
import { askLookName } from "./LookNameSheet";
import {
  cancelLookPreview,
  currentSnapshot,
  LOOKS_PATH,
  previewLook,
  saveLook,
  saveOffer,
  suggestedName,
  undoLookChanges,
  useCheckedLookId,
  useLookChangedNotice,
  usePreviewedLook,
  useYourLooksRow,
} from "./looks";
import type { RevealCardPlace } from "./themeReveal";
import { router } from "@/lib/timingRouter";
import { waveAccountAvailable } from "./waveAccount";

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

/**
 * A card's mini screen and where it is: the app grows out of it as its Look is tried, and goes
 * back into it on Cancel while its page is the one in sight.
 */
const useLookPlace = (origin: LookPreviewOrigin) => {
  const screen = useRef<ComponentRef<typeof View>>(null);
  const card = useCallback<RevealCardPlace>(() => {
    if (currentPath() !== LOOKS_PATH[origin] || isNowPlayingShown()) return undefined;
    const rect = measureRectNow(screen.current);
    return rect && { ...rect, radius: RADIUS.choice };
  }, [origin]);
  return { screen, card };
};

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
      <Crossfade swapKey={state}>
        {state === "applied" ? (
          <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
            <IconCheck {...icon} color={accent} />
            <Text variant="caption" tone="accent" numberOfLines={1}>
              {strings.looks.applied}
            </Text>
          </View>
        ) : state === "changed" ? (
          <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
            <View
              className="rounded-full"
              style={{ width: CELL * 0.75, height: CELL * 0.75, backgroundColor: highlight }}
            />
            <Text variant="caption" tone="highlight" numberOfLines={1}>
              {strings.looks.changed}
            </Text>
          </View>
        ) : state === "published" ? (
          <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
            <IconWorld {...icon} color={secondary} />
            <Text variant="caption" tone="secondary" numberOfLines={1}>
              {strings.looks.publishedState}
            </Text>
          </View>
        ) : (
          <View />
        )}
      </Crossfade>
    </View>
  );
}

/**
 * One of your Looks: its mini screen, its name and its state line (Core's `yourLooksRow`). A tap
 * previews it; a long press opens its menu (`openLookMenu`).
 */
function LookCard({ card, previewed }: { card: YourLookCard; previewed: boolean }) {
  const { strings } = useLocalisation();
  const { look, state, badge } = card;
  const label = strings.looks.look(look.name);
  const value = lookCardSpoken(state, badge, strings);
  const { screen, card: place } = useLookPlace("appearance");
  return (
    <IconButton
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={strings.looks.lookHint}
      accessibilityState={{ selected: previewed }}
      accessibilityValue={value === null ? undefined : { text: value }}
      onPress={() => previewLook(look, { origin: "appearance", card: place })}
      onLongPress={() => openLookMenu(look, { anchor: pressedRect() })}
      depth={0.04}
      style={CARD_BUTTON}
    >
      <View ref={screen} collapsable={false}>
        <LookScreen snapshot={look.snapshot} ring={previewed} badge={badge} />
      </View>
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
 * previews it; a long press opens its menu (Apply, Save to My Looks). [checked]: the applied Look, still matching, which ends the author line with the check.
 */
export function CommunityLookCard({
  look,
  previewed,
  checked,
  origin = "appearance",
}: {
  look: GalleryLook;
  previewed: boolean;
  checked: boolean;
  /** Where the preview bar's Look returns to: Appearance's row, or See All. */
  origin?: LookPreviewOrigin;
}) {
  const { strings } = useLocalisation();
  const accent = useThemeColor("accent");
  const { screen, card } = useLookPlace(origin);
  return (
    <IconButton
      accessibilityRole="button"
      accessibilityLabel={strings.looks.communityLook(look.name, look.author.name)}
      accessibilityHint={strings.looks.communityHint}
      accessibilityState={{ selected: previewed }}
      accessibilityValue={checked ? { text: strings.looks.applied } : undefined}
      onPress={() =>
        previewLook(communityLookRow(look), { author: look.author.name, origin, card })
      }
      onLongPress={() =>
        openLookMenu(communityLookRow(look), { anchor: pressedRect(), author: look.author.name })
      }
      depth={0.04}
      style={CARD_BUTTON}
    >
      <View ref={screen} collapsable={false}>
        <LookScreen snapshot={look.snapshot} ring={previewed} />
      </View>
      <CardName>{look.name}</CardName>
      <View
        className="mt-0.5 flex-row items-center"
        style={{ ...LINE, gap: CELL / 2 }}
        importantForAccessibility="no-hide-descendants"
      >
        <AccountPhoto
          name={lookAuthorLine(look.author)}
          photoUrl={look.author.photoUrl}
          size={CELL * 2}
        />
        <Text variant="caption" tone="secondary" numberOfLines={1} className="flex-1">
          {lookAuthorLine(look.author)}
        </Text>
        <MotionPresence shown={checked} space={ICON.caption.size} gap={CELL / 2}>
          <IconCheck size={ICON.caption.size} strokeWidth={ICON.caption.stroke} color={accent} />
        </MotionPresence>
      </View>
    </IconButton>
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

/**
 * The Save sheet (#1837) for a new Look: the kept Appearance's mini screen, the next free
 * "Look N", and Publish Too on a build with a Wave account, which runs Publish once saved.
 */
const saveNewFlow = async (): Promise<void> => {
  cancelLookPreview();
  const answer = await askLookName({
    heading: currentLocalisation().strings.looks.saveTitle,
    name: suggestedName(),
    snapshot: currentSnapshot(),
    publishToo: waveAccountAvailable,
  });
  if (answer === null) return;
  const look = saveLook(answer.name);
  void showToast(currentLocalisation().strings.looks.saved(look.name));
  if (answer.publish) await publishFlow(look);
};

/**
 * Under Your Looks while this phone's applied Look of yours is Changed: what differs from it,
 * Save as New and Update <name>, then Undo Changes; for a published one, that Update changes
 * it in Community Looks too.
 */
function ChangedNotice({ notice }: { notice: LookChangedNotice }) {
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

/** A row of cards that scrolls sideways, edge to edge. */
function CardRow({ children }: { children: ReactNode }) {
  return (
    <View style={{ marginHorizontal: -grid.margin }}>
      <MotionSlot>
        <HeldScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: grid.margin, gap: CELL * 3 }}
        >
          <LayoutAnimationConfig skipEntering>{children}</LayoutAnimationConfig>
        </HeldScrollView>
      </MotionSlot>
    </View>
  );
}

/** A card's place in its row: it fades in and out while the others close up or make room. */
function CardPlace({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <Animated.View
      layout={reduced ? undefined : tileTransition}
      entering={reduced ? undefined : enterContent}
      exiting={reduced ? undefined : leaveContent}
    >
      {children}
    </Animated.View>
  );
}

/**
 * A text action beside a Looks head: secondary, so the head leads, on the label's bottom edge,
 * with a 48dp target through slop.
 */
const HEAD_ACTION = {
  style: { minHeight: 0 },
  hitSlop: { top: CELL * 3, bottom: CELL / 4 },
} as const;

/** Your Looks' heading, 8dp over its cards, with Save (a plus and the word) on its right. */
function YourLooksHeading() {
  const { strings } = useLocalisation();
  return (
    <View className="mb-2 flex-row items-end justify-between">
      <CatalogLine header className="flex-1">
        {strings.looks.yourLooks}
      </CatalogLine>
      <TextButton
        label={strings.looks.save}
        tone="secondary"
        accessibilityLabel={strings.looks.save}
        accessibilityHint={strings.looks.saveHint}
        onPress={() => void saveFlow()}
        {...HEAD_ACTION}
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
      <CardPlace key={look.id}>
        <CommunityLookCard look={look} previewed={previewedId === id} checked={checkedId === id} />
      </CardPlace>
    );
  });
}

/**
 * Settings › Appearance's first section: Your Looks (a Current card first while the Appearance
 * matches none of them, then yours in the order saved, each with its state), then Community Looks
 * (the first most applied, with See All opening the whole gallery). A tap previews a Look across
 * the app with the floating preview bar (`LookPreviewHost`): Apply keeps it, Cancel restores the
 * Appearance from before, and leaving the page keeps it showing.
 */
export function LooksSettingsSection() {
  const { strings } = useLocalisation();
  const row = useYourLooksRow();
  const previewed = usePreviewedLook();
  const checked = useCheckedLookId();
  const notice = useLookChangedNotice();
  return (
    <View className="mb-10">
      <YourLooksHeading />
      <CardRow>
        {row.current ? (
          <CardPlace key="current">
            <CurrentCard snapshot={row.snapshot} />
          </CardPlace>
        ) : null}
        {row.cards.map((card) => (
          <CardPlace key={card.look.id}>
            <LookCard card={card} previewed={previewed?.id === card.look.id} />
          </CardPlace>
        ))}
      </CardRow>
      {/* While a Look is previewed the floating bar (`LookPreviewHost`) speaks for it. */}
      <MotionSlot swapKey={notice?.look.id ?? "no-change-notice"}>
        {previewed === null && notice !== null ? <ChangedNotice notice={notice} /> : null}
      </MotionSlot>
      {communityLooksAvailable ? (
        <>
          {/* 40dp under Your Looks, 8dp over its cards. */}
          <View className="mt-10 mb-2 flex-row items-end justify-between">
            <CatalogLine header className="flex-1">
              {strings.looks.communityLooks}
            </CatalogLine>
            <TextButton
              label={strings.looks.seeAll}
              tone="secondary"
              onPress={() => router.push(LOOKS_PATH.community)}
              {...HEAD_ACTION}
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
