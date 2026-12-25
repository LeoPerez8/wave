/**
 * Prototype of the Song Details card (canvas only, sample values): its text and data are fixed
 * here so the owner can judge the layout. Not code to merge.
 */
import IconChevronRight from "@tabler/icons-react-native/IconChevronRight";
import { ICON } from "@wave/core";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { currentLocalisation } from "@/localisation/localisation";
import { pressedRect } from "@/motion/pressedRect";
import { MenuRow } from "@/overlay/MenuRow";
import { openOverlay } from "@/overlay/overlay";
import { useThemeColor } from "@/theme/useThemeColor";

const TEXT = {
  "pt-BR": {
    title: "Detalhes da música",
    genre: "Gênero",
    family: "Família",
    plays: "Reproduções",
    last: "Última reprodução",
    lastDate: "12 de dezembro",
    release: "Lançamento",
    probable: "provável",
    none: "Nenhuma",
    add: "Adicionar",
    file: "Arquivo",
    fix: "Corrigir música",
    date: "12 de março de 2001",
    size: "32,4 MB",
  },
  en: {
    title: "Song Details",
    genre: "Genre",
    family: "Family",
    plays: "Plays",
    last: "Last played",
    lastDate: "December 12",
    release: "Released",
    probable: "probable",
    none: "None",
    add: "Add",
    file: "File",
    fix: "Fix Song",
    date: "March 12, 2001",
    size: "32.4 MB",
  },
} as const;

type Value = { readonly text: string; readonly note?: string; readonly opens?: boolean };

function Line({ value }: { value: Value }) {
  const chevron = useThemeColor("tertiary");
  const body = (
    <View
      className="flex-row items-center justify-end"
      style={{ minHeight: value.opens === true ? 48 : undefined, gap: CELL / 2 }}
    >
      <Text variant="body" style={{ flexShrink: 1, textAlign: "right" }}>
        {value.text}
        {value.note !== undefined && (
          <Text variant="body" tone="secondary">
            {` (${value.note})`}
          </Text>
        )}
      </Text>
      {value.opens === true && (
        <View style={{ flexShrink: 0, marginRight: -CELL / 2 }}>
          <IconChevronRight
            size={ICON.settings.size}
            color={chevron}
            strokeWidth={ICON.menu.stroke}
          />
        </View>
      )}
    </View>
  );
  return value.opens === true ? <Pressable accessibilityRole="button">{body}</Pressable> : body;
}

function Detail({
  label,
  last = false,
  children,
}: {
  label: string;
  last?: boolean;
  children: ReactNode;
}) {
  return (
    <View>
      <View
        className="flex-row"
        style={{ gap: CELL * 1.5, minHeight: grid.row, paddingVertical: CELL / 2 }}
      >
        <View className="justify-center" style={{ height: 48 }}>
          <Text variant="body" tone="secondary">
            {label}
          </Text>
        </View>
        <View className="flex-1 justify-center">{children}</View>
      </View>
      {!last && <Hairline />}
    </View>
  );
}

/** Opens the card for a song with a file here, or for a streamed one never played. */
export const openSongDetailsPrototype = (streamed: boolean): void => {
  const text = TEXT[currentLocalisation().language];
  const genres: readonly Value[] = streamed
    ? [{ text: "Trap", note: text.probable, opens: true }]
    : [
        { text: "Rock", opens: true },
        { text: "Nu Metal", note: text.probable, opens: true },
      ];
  const families: readonly Value[] = [
    streamed ? { text: "Hip-Hop", note: text.probable } : { text: "Metal", note: text.probable },
  ];
  openOverlay({
    label: text.title,
    anchor: pressedRect(),
    render: (close) => (
      <>
        <CatalogLine header className="mb-2">
          {text.title}
        </CatalogLine>
        <Detail label={text.genre}>
          {genres.map((value) => (
            <Line key={value.text} value={value} />
          ))}
        </Detail>
        <Detail label={text.family}>
          {families.map((value) => (
            <Line key={value.text} value={value} />
          ))}
        </Detail>
        <Detail label={text.plays}>
          <Line value={{ text: streamed ? text.none : "42" }} />
        </Detail>
        {!streamed && (
          <Detail label={text.last}>
            <Line value={{ text: text.lastDate }} />
          </Detail>
        )}
        <Detail label={text.release} last={streamed}>
          <Line value={{ text: streamed ? text.add : text.date, opens: true }} />
        </Detail>
        {!streamed && (
          <>
            <View style={{ paddingVertical: CELL * 1.5, gap: CELL / 2 }}>
              <Text variant="footnote" tone="secondary">
                {text.file}
              </Text>
              <Text variant="subheadline">{`FLAC · 912 kbps · ${text.size}`}</Text>
              <Text variant="footnote" tone="secondary">
                Music/Wave
              </Text>
            </View>
            <Hairline />
            <MenuRow action="fixSong" label={text.fix} onPress={close} divider={false} />
          </>
        )}
      </>
    ),
  });
};
