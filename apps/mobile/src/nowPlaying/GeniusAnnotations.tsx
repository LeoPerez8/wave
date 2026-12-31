import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import {
  geniusLineReferents,
  geniusLineSegments,
  geniusSection,
  withOpacity,
  type GeniusHighlight,
  type GeniusReferent,
} from "@wave/core";
import * as Haptics from "expo-haptics";
import type { ComponentProps, ReactNode } from "react";
import { View } from "react-native";
import Animated from "react-native-reanimated";

import { CELL } from "@/catalog/grid";
import { CatalogLine } from "@/catalog/CatalogLine";
import { Hairline } from "@/catalog/Hairline";
import { Text, TextSpan } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { CardEntries } from "@/overlay/CardEntries";
import { openOverlay } from "@/overlay/overlay";
import { useThemeColor } from "@/theme/useThemeColor";

import type { HighlightGlow } from "./highlightFade";

/** A line without highlights, shared so memoised lines keep their props. */
export const NO_HIGHLIGHTS: readonly GeniusHighlight[] = [];

/** How many lines of an annotation "More insights" shows before a tap opens all of it. */
const FOLDED_LINES = 3;

/** "By Ana", "By Ana and Bo", "By Ana, Bo and Cy"; empty with no one named. */
const byLine = (authors: readonly string[]): string =>
  currentLocalisation().strings.playbackText.byAuthors(authors);

/**
 * What an annotation explains: its fragment as Genius quotes it, its lines
 * run together, or a section's name ("Verse 1") for a section heading.
 */
const explained = (fragment: string): string =>
  geniusSection(fragment) ?? `“${fragment.trim().replace(/\s*\n\s*/g, " / ")}”`;

/**
 * The annotation card: each referent's fragment (or section), then its
 * annotations with who wrote them, an unreviewed one marked as genius.com
 * marks it. [title], the lines held for it, says a lone fragment already.
 */
export function AnnotationCard({
  referents,
  title,
  close,
}: {
  referents: readonly GeniusReferent[];
  title?: ReactNode;
  close: () => void;
}) {
  const { strings } = useLocalisation();
  return (
    <>
      <CardEntries>
        <View style={{ gap: CELL, paddingTop: CELL, paddingBottom: CELL * 2 }}>
          <CatalogLine header>{strings.playbackText.geniusAnnotations}</CatalogLine>
          {title}
          <View style={{ gap: CELL }}>
            {referents.map((referent) => (
              <View key={referent.id} style={{ gap: CELL }}>
                {(title === undefined || referents.length > 1) && (
                  <Text
                    variant="subheadline"
                    weight={500}
                    tone={title === undefined ? "foreground" : "secondary"}
                  >
                    {explained(referent.fragment)}
                  </Text>
                )}
                {referent.annotations.map((annotation, at) => (
                  <View key={at} style={{ gap: CELL / 2, paddingTop: CELL }}>
                    {annotation.state === "pending" && (
                      <Text variant="footnote" weight={500} tone="secondary">
                        {strings.playbackText.unreviewed}
                      </Text>
                    )}
                    <Text variant="body">{annotation.text}</Text>
                    {annotation.authors.length > 0 && (
                      <Text variant="footnote" tone="secondary">
                        {byLine(annotation.authors)}
                      </Text>
                    )}
                  </View>
                ))}
              </View>
            ))}
          </View>
        </View>
      </CardEntries>
      <View className="flex-row items-center justify-end">
        <TextButton label={strings.playbackText.done} onPress={close} />
      </View>
    </>
  );
}

/**
 * How screen readers name the annotations on [referents]: the fragment, or
 * each of them when a line's long press opens several.
 */
export const annotationLabel = (referents: readonly GeniusReferent[]): string =>
  currentLocalisation().strings.playbackText.annotationOn(
    referents.map((referent) => explained(referent.fragment)).join(", "),
  );

/**
 * Opens [referents]' annotations (a line's, or one of More insights) on a
 * card over the lyrics (docs/spec.md, "Genius annotations").
 */
const openAnnotations = (referents: readonly GeniusReferent[]): void => {
  openOverlay({
    label: annotationLabel(referents),
    render: (close) => <AnnotationCard referents={referents} close={close} />,
  });
};

/** The soft backdrop under an annotated fragment, as genius.com's: the ink, faint. */
const useHighlightFill = (): string => withOpacity(useThemeColor("foreground"), 0.1);

/**
 * A lyric line's text with its annotated fragments on a soft backdrop. The
 * fragments take no press of their own: a tap anywhere on the line is the
 * line's, and a long press on it opens them (`lineAnnotations`). [lit] says
 * which of its words are in ink (Karaoke's sung words; none given leaves the
 * colour to the line). Put it inside the line's Text.
 */
export function HighlightedLine({
  text,
  highlights,
  wordStarts,
  lit,
  bare = false,
}: {
  text: string;
  highlights: readonly GeniusHighlight[];
  wordStarts?: readonly number[];
  lit?: (word: number) => boolean;
  /** Without their backdrops, which are fading in behind the words. */
  bare?: boolean;
}) {
  const ground = useHighlightFill();
  const fill = bare ? undefined : ground;
  if (highlights.length === 0 && wordStarts === undefined) return text;
  return geniusLineSegments(text, highlights, wordStarts).map((segment) => (
    <TextSpan
      verbatim
      key={segment.start}
      tone={lit?.(segment.word) ? "foreground" : "none"}
      style={
        segment.referents.length > 0 && fill !== undefined ? { backgroundColor: fill } : undefined
      }
    >
      {text.slice(segment.start, segment.end)}
    </TextSpan>
  ));
}

const UNSEEN = { color: "transparent" } as const;
const BEHIND = { position: "absolute", top: 0, left: 0, right: 0, opacity: 0 } as const;
const COME = { ...BEHIND, opacity: 1 } as const;

/**
 * The backdrops of a line on their way in or out, behind its words and laid out as they are
 * ([style] is the words' own): only this fades, so the words are drawn once.
 */
export function HighlightsPassing({
  text,
  glow: { highlights, fade, arriving },
  style,
}: {
  text: string;
  glow: HighlightGlow;
  style: ComponentProps<typeof Text<"title2">>["style"];
}) {
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      entering={fade}
      style={arriving ? COME : BEHIND}
    >
      <Text verbatim variant="title2" weight={500} tone="none" animated style={[style, UNSEEN]}>
        <HighlightedLine text={text} highlights={highlights} />
      </Text>
    </Animated.View>
  );
}

/** A highlight's accessibility action, named after the referent placed there first. */
const actionName = (referents: readonly GeniusReferent[]): string => `genius-${referents[0]!.id}`;

/**
 * A lyric line's way to its annotations, spread on its `Press`: a long press
 * (after Settings' long-press delay) gives the long-press haptic and opens
 * every annotation on the line, and screen readers get one action for each
 * highlight. Nothing for a line without highlights. [hold] opens them its own way.
 */
export const lineAnnotations = (
  highlights: readonly GeniusHighlight[],
  hold: () => void = () => openAnnotations(geniusLineReferents(highlights)),
): {
  readonly onLongPress?: () => void;
  readonly accessibilityActions?: { name: string; label: string }[];
  readonly onAccessibilityAction?: (event: { nativeEvent: { actionName: string } }) => void;
} => {
  if (highlights.length === 0) return {};
  // One action a place: the parts of a highlight running over lines share their referents,
  // and a fragment repeated on the line opens the same annotations.
  const places = [
    ...new Map(
      highlights.map((highlight) => [actionName(highlight.referents), highlight.referents]),
    ).values(),
  ];
  return {
    onLongPress: () => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      hold();
    },
    accessibilityActions: places.map((referents) => ({
      name: actionName(referents),
      label: annotationLabel(referents),
    })),
    onAccessibilityAction: (event) => {
      const referents = places.find((each) => actionName(each) === event.nativeEvent.actionName);
      if (referents !== undefined) openAnnotations(referents);
    },
  };
};

/**
 * After the last line: the annotations whose fragment isn't in these lyrics
 * or that explain a whole section, each with its fragment (or the section's
 * name) and the start of its annotation, flat rows between hairlines (#1691); a tap opens it.
 */
export function MoreInsights({ referents }: { referents: readonly GeniusReferent[] }) {
  const { strings } = useLocalisation();
  if (referents.length === 0) return null;
  return (
    <View style={{ paddingTop: CELL * 5, gap: CELL }}>
      <CatalogLine header>{strings.playbackText.moreInsights}</CatalogLine>
      <View>
        {referents.map((referent) => (
          <View key={referent.id}>
            <Hairline />
            <TextButton
              label={`${explained(referent.fragment)}. ${referent.annotations[0]!.text}`}
              tone="primary"
              accessibilityHint={strings.playbackText.showsGeniussAnnotation}
              onPress={() => openAnnotations([referent])}
              style={{ paddingVertical: CELL * 1.5 }}
            >
              <View style={{ gap: CELL / 2 }}>
                <Text variant="subheadline" weight={500}>
                  {explained(referent.fragment)}
                </Text>
                <Text variant="subheadline" tone="secondary" numberOfLines={FOLDED_LINES}>
                  {referent.annotations[0]!.text}
                </Text>
              </View>
            </TextButton>
          </View>
        ))}
      </View>
    </View>
  );
}
