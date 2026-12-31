import { useLocalisation } from "@/localisation/localisation";
import { type Catalogue, type SettingsIcon, type SettingsPage } from "@wave/core";
import { memo, type ReactElement, type ReactNode } from "react";
import { View, type RefreshControlProps } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { usePreviewBarRoom } from "@/chrome/previewBarRoom";
import { CatalogLine } from "@/catalog/CatalogLine";
import { HeldAnimatedScrollView } from "@/motion/HeldScrollLock";
import { MotionSlot } from "@/motion/MotionSlot";
import { Hairline } from "@/catalog/Hairline";
import { ScreenHeader } from "@/components/ScreenHeader";
import { SettingsRow } from "@/components/SettingsRow";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { BODY_SIZE } from "@/components/textVariants";
import { StagedSections } from "@/components/StagedSections";
import { useListScroll } from "@/lib/useListScroll";
import { Press } from "@/motion/Press";
import { PageBody, useRowPage } from "@/motion/rowPage";

import { SETTINGS_GLYPH_GAP, SettingsGlyph } from "./SettingsGlyph";
import { PageTopGradient } from "@/pageGradient/PageGradient";

/** Room between a page's sections. */
export const SECTION_GAP = CELL * 5;

/** A Settings group's catalog line, a heading to TalkBack 8dp above its rows. */
export function SettingsSectionHeading({
  children,
  className,
}: {
  children: string;
  className?: string;
}) {
  return (
    <CatalogLine header className={`mb-2 ${className ?? ""}`}>
      {children}
    </CatalogLine>
  );
}

/** Footnote copy below a Settings group's closing hairline. */
export function SettingsNote({
  children,
  swapKey,
  accessibilityLiveRegion,
}: {
  children: ReactNode;
  /** Which note it is, where one gives way to another: they fade and the rows below follow. */
  swapKey?: string | undefined;
  accessibilityLiveRegion?: "none" | "polite" | "assertive";
}) {
  const note = (
    <Text
      accessibilityLiveRegion={swapKey === undefined ? accessibilityLiveRegion : undefined}
      variant="footnote"
      tone="secondary"
      className="mt-3"
    >
      {children}
    </Text>
  );
  if (swapKey === undefined) return note;
  return (
    <View accessibilityLiveRegion={accessibilityLiveRegion}>
      <MotionSlot swapKey={swapKey}>{note}</MotionSlot>
    </View>
  );
}

/** A text action in a full Settings row, with its own top and bottom rules and note. */
export function SettingsActionRow({
  label,
  note,
  disabled,
  onPress,
  destructive = false,
  leadingHairline = true,
}: {
  label: string;
  note: ReactNode;
  disabled?: boolean;
  destructive?: boolean;
  leadingHairline?: boolean;
  onPress: () => void;
}) {
  return (
    <View>
      {leadingHairline && <Hairline />}
      <View className="items-start justify-center" style={{ minHeight: grid.row }}>
        <TextButton
          label={label}
          disabled={disabled}
          tone={destructive ? "destructive" : undefined}
          onPress={onPress}
        />
      </View>
      <Hairline />
      <SettingsNote>{note}</SettingsNote>
    </View>
  );
}

/**
 * A short Settings section's height (a row and its note), for mounting a page's
 * sections across frames; short, so the first frame fills the screen.
 */
const SECTION_ESTIMATE = grid.row + CELL * 6;

/**
 * A Settings page, or a page it opens for one setting (a swipe direction's
 * picker), by its title.
 */
type PageId = { readonly page: SettingsPage } | { readonly title: string };

const pageTitle = (id: PageId, strings: Catalogue): string => {
  return "page" in id ? strings.settings.pages[id.page] : id.title;
};

/**
 * A Settings page: back, its title, then its sections (each one element) with
 * room between them, scrolling. The first frame mounts only the sections on
 * screen and the rest follow a frame later (#1355). It holds still while a long-pressed finger
 * slides on a menu (Touch's sample opens one).
 */
export function SettingsPageScreen({
  children,
  refreshControl,
  contiguousRows = false,
  ...id
}: PageId & {
  children: ReactNode;
  /** Adjacent disclosure rows share dividers instead of section gaps. */
  contiguousRows?: boolean;
  /** A pull's control (Version History's update check). */
  refreshControl?: ReactElement<RefreshControlProps>;
}) {
  const { strings } = useLocalisation();
  // The Look preview bar floats at the bottom: the last row scrolls clear of it.
  const previewBarRoom = usePreviewBarRoom();
  const gap = contiguousRows ? 0 : SECTION_GAP;
  // Its scroll moves the page-top gradient.
  const { scrollRef } = useListScroll(0);
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={pageTitle(id, strings)} />
      <PageBody>
        <HeldAnimatedScrollView
          ref={scrollRef}
          scrollEventThrottle={16}
          refreshControl={refreshControl}
          contentContainerStyle={{
            paddingHorizontal: grid.margin,
            paddingBottom: SECTION_GAP + previewBarRoom,
            gap,
          }}
        >
          <StagedSections
            name="SettingsSections"
            estimate={contiguousRows ? grid.row : SECTION_ESTIMATE}
            gap={gap}
          >
            {children}
          </StagedSections>
        </HeldAnimatedScrollView>
      </PageBody>
    </View>
  );
}

/**
 * A Settings page whose content scrolls itself, filling the page under the
 * header: an arrangement editor, whose drag holds the scrolling still, or
 * Settings › Downloads' virtualized list.
 */
export function SettingsEditorScreen({
  children,
  actions,
  ...id
}: PageId & { children: ReactNode; actions?: ReactNode }) {
  const { strings } = useLocalisation();
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={pageTitle(id, strings)} actions={actions} />
      <PageBody>{children}</PageBody>
    </View>
  );
}

/**
 * A row in Settings opening one of its pages, with a line on what's there when
 * it has one. Settings' own rows lead with their page's glyph, in the
 * secondary tone their list reads once (`glyphColor`); the rows inside a page
 * (Layout's) have none. `trailing` sits on its right edge, outside the
 * row's own press (Version History's Install Now). Memoized: a summary that
 * changes redraws its own row, not the list (#1355).
 */
export const SettingsPageRow = memo(function SettingsPageRow({
  title,
  summary,
  icon,
  glyphColor,
  leading,
  disabled = false,
  accessibilityHint,
  trailing,
  detail,
  wrapSummary = false,
  animateSummary = false,
  destructive = false,
  opens,
  onPress,
}: {
  title: string;
  summary: string | null;
  trailing?: ReactNode;
  /** At the right edge, inside the row's press: a small picture of what the summary says. */
  detail?: ReactNode;
  /** The second line wraps instead of stopping at one line (steps to follow). */
  wrapSummary?: boolean;
  animateSummary?: boolean;
  destructive?: boolean;
  leading?: ReactNode;
  disabled?: boolean;
  accessibilityHint?: string;
  /** The page a tap opens (`pushPage`), when it has this row's title: the title goes there. */
  opens?: string | undefined;
  onPress: () => void;
} & (
  | {
      icon: SettingsIcon;
      /** The glyph's colour, read once by the list (`useThemeColor`). */
      glyphColor: string;
    }
  | { icon?: undefined; glyphColor?: undefined }
)) {
  const page = useRowPage(opens, { name: { text: title, size: BODY_SIZE } });
  return (
    <View>
      <View className="flex-row items-center" style={{ gap: CELL }}>
        <Press
          className="flex-1"
          accessibilityRole="button"
          accessibilityLabel={summary === null ? title : `${title}, ${summary}`}
          accessibilityState={disabled ? { disabled: true } : undefined}
          accessibilityHint={accessibilityHint}
          disabled={disabled}
          onPress={() => {
            page.fly();
            onPress();
          }}
          haptic="selection"
        >
          <SettingsRow
            label={title}
            labelRef={opens === undefined ? undefined : page.title}
            labelAway={page.nameAway}
            line={summary}
            animateLine={animateSummary}
            lineLines={wrapSummary ? undefined : 1}
            padding={CELL}
            gap={SETTINGS_GLYPH_GAP}
            dimmed={disabled}
            destructive={destructive}
            trailing={detail}
            leading={
              leading ??
              (icon !== undefined && glyphColor !== undefined ? (
                <SettingsGlyph icon={icon} color={glyphColor} />
              ) : undefined)
            }
          />
        </Press>
        {trailing}
      </View>
      <Hairline />
    </View>
  );
});
