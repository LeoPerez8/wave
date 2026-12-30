import IconChevronRight from "@tabler/icons-react-native/IconChevronRight";
import { artworkUri } from "@wave/client/artworkUri";
import { ICON, RADIUS, statsSongLine } from "@wave/core";
import type { ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";

import { Artwork } from "@/catalog/Artwork";
import { CELL, grid } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { openStatsSongs, openStatsTaste } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { Crossfade } from "@/motion/Crossfade";
import { useThemeColor } from "@/theme/useThemeColor";

import { useStatsSongs } from "./statsSongsRead";
import { useStatsTaste } from "./taste";

/** What a card's lines take at font scale 1 (its title may need two), and the rest of it. */
const ROOM = { text: 2 * 20 + 20 + 18, rest: grid.rowCover + CELL * 5 };

/** One page of Stats: its title over a fact of the listener's own, all of it a button. */
function PageCard({
  title,
  fact,
  onOpen,
  children,
}: {
  title: string;
  /** What [children] say, for a screen reader; undefined while it is read. */
  fact: string | undefined;
  onOpen: () => void;
  children: ReactNode;
}) {
  const { strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const secondary = useThemeColor("secondary");
  return (
    <View className="flex-1">
      <Press
        accessibilityRole="button"
        accessibilityLabel={fact === undefined ? title : `${title}, ${fact}`}
        accessibilityHint={strings.stats.opens(title)}
        onPress={onOpen}
        haptic="selection"
        depth={0.03}
        className="flex-1"
      >
        <View
          className="flex-1 justify-between bg-fill"
          style={{
            minHeight: ROOM.text * fontScale + ROOM.rest,
            padding: CELL * 1.75,
            borderRadius: RADIUS.recap,
          }}
        >
          <View className="flex-row items-start" style={{ gap: CELL / 2 }}>
            <Text variant="subheadline" weight={500} numberOfLines={2} className="flex-1">
              {title}
            </Text>
            <IconChevronRight
              size={ICON.menu.size}
              color={secondary}
              strokeWidth={ICON.menu.stroke}
            />
          </View>
          <View>
            <Crossfade swapKey={fact ?? "loading"}>{children}</Crossfade>
          </View>
        </View>
      </Press>
    </View>
  );
}

function CardNote({ children }: { children: string }) {
  return (
    <Text variant="footnote" tone="secondary" numberOfLines={2}>
      {children}
    </Text>
  );
}

/** Taste and Library's: the musical age, else how much of the Library was heard, else the top decade. */
function TasteCard({ taste }: { taste?: ReturnType<typeof useStatsTaste> }) {
  const text = useLocalisation().strings.statsTaste;
  const age = taste?.age ?? null;
  const share = taste?.library?.share;
  const decades = taste?.decades ?? null;
  const fact =
    taste === undefined
      ? undefined
      : age !== null
        ? { value: String(age), unit: text.yearsOld, note: text.age }
        : share !== undefined
          ? { value: `${Math.round(share * 100)}%`, unit: "", note: text.libraryHeard }
          : decades !== null
            ? {
                value: `${decades.percent}%`,
                unit: "",
                note: text.decade(decades.bars[decades.strongest]!.decade),
              }
            : { value: "", unit: "", note: text.notEnough };
  return (
    <PageCard
      title={text.title}
      fact={fact && `${fact.note} ${fact.value} ${fact.unit}`.trim()}
      onOpen={openStatsTaste}
    >
      {fact !== undefined && (
        <>
          {fact.value !== "" && (
            <View className="flex-row items-baseline" style={{ gap: CELL / 2 }}>
              <Text variant="title1" tabular>
                {fact.value}
              </Text>
              <Text variant="subheadline" numberOfLines={1} className="shrink">
                {fact.unit}
              </Text>
            </View>
          )}
          <CardNote>{fact.note}</CardNote>
        </>
      )}
    </PageCard>
  );
}

/** Songs': the first song of its first list, and why it is there. */
function SongsCard({ lists }: { lists?: ReturnType<typeof useStatsSongs> }) {
  const { language, strings } = useLocalisation();
  const text = strings.statsSongs;
  const first = lists?.[0]?.songs[0];
  if (first === undefined)
    return (
      <PageCard
        title={text.title}
        fact={lists === undefined ? undefined : text.noneTitle}
        onOpen={openStatsSongs}
      >
        {lists !== undefined && <CardNote>{text.noneTitle}</CardNote>}
      </PageCard>
    );
  const { item, reason } = first;
  const { title } = item.source === "library" ? item.track : item.song;
  // "9 of 10 times" says nothing without its list's title.
  const why = (as: "shown" | "spoken") =>
    `${reason.kind === "finished" ? `${text.lists.finished}: ` : ""}${statsSongLine(reason, language, as)}`;
  return (
    <PageCard title={text.title} fact={`${title}, ${why("spoken")}`} onOpen={openStatsSongs}>
      <View style={{ marginBottom: CELL }}>
        <Artwork
          uri={
            item.source === "library"
              ? artworkUri(item.track, "thumbnail")
              : (item.song.artworkUrl ?? undefined)
          }
          size={grid.rowCover}
          radius={RADIUS.row}
        />
      </View>
      <Text variant="subheadline" numberOfLines={1}>
        {title}
      </Text>
      <CardNote>{why("shown")}</CardNote>
    </PageCard>
  );
}

function Cards({ children }: { children: ReactNode }) {
  return (
    <View className="flex-row" style={{ marginTop: CELL * 5, gap: CELL * 1.5 }}>
      {children}
    </View>
  );
}

function ReadCards() {
  const taste = useStatsTaste();
  const lists = useStatsSongs();
  return (
    <Cards>
      <TasteCard taste={taste} />
      <SongsCard lists={lists} />
    </Cards>
  );
}

/**
 * Stats' two cards under its time listened, Taste and Library and Songs. What they say is read
 * once they are [near] the screen, for their pages too.
 */
export function StatsPageCards({ near }: { near: boolean }) {
  return near ? (
    <ReadCards />
  ) : (
    <Cards>
      <TasteCard />
      <SongsCard />
    </Cards>
  );
}
