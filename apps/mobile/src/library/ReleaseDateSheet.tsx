import {
  formatReleaseDate,
  readTypedReleaseDate,
  releaseAnswerKey,
  typedReleaseDateOf,
  type TypedReleaseDateFields,
} from "@wave/core";
import { useState } from "react";
import { View } from "react-native";

import { Text } from "@/components/Text";
import { TextField } from "@/components/TextField";
import { textStyle } from "@/components/textVariants";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { TextButton } from "@/components/TextButton";
import {
  currentLocalisation,
  useLocalisation,
  type Localisation,
} from "@/localisation/localisation";
import { presentOverlay } from "@/overlay/overlay";

import { releaseAnswers } from "./releaseAnswers";
import { releaseSongDate, type ReleaseDateSong } from "./releaseSong";
import { typedReleaseDates } from "./typedReleaseDates";
import { saveTypedDate } from "./typedReleaseDateSave";

/** The field's text: the title3 role in ink. */
const FIELD = textStyle("title3").className;

/** The date [song] shows, its stored answer read when no list loaded it. */
const shownDate = (
  song: ReleaseDateSong,
  typed?: Readonly<Record<string, string>>,
): string | null => {
  releaseAnswers.readOne(releaseAnswerKey(song));
  return releaseSongDate(song, undefined, typed);
};

/** Release Date's menu entry for [song]: with the date it has, when it has one. */
export const releaseDateMenuLabel = (
  song: ReleaseDateSong,
  { language, strings }: Localisation = currentLocalisation(),
  typed?: Readonly<Record<string, string>>,
): string => {
  const date = shownDate(song, typed);
  return date === null
    ? strings.itemActions.labels.releaseDate
    : strings.itemActions.releaseDateIs(formatReleaseDate(date, language));
};

const pad = (n: number) => String(n).padStart(2, "0");

/** The phone's date today, `YYYY-MM-DD`. */
const today = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

/** What the screen ends with: a date to save, the typed one cleared, or nothing (cancelled). */
type ReleaseDateChoice = { readonly date: string | null } | null;

/** The screen's fields filled with [date] (`1985`, `1985-06` or `1985-06-21`), else empty. */
const fieldsOf = (date: string | null): TypedReleaseDateFields => {
  const [year = "", month = "", day = ""] = date?.split("-") ?? [];
  return { year, month, day };
};

function ReleaseDateCard({
  initial,
  typed,
  finish,
}: {
  initial: string | null;
  typed: boolean;
  finish: (choice: ReleaseDateChoice) => void;
}) {
  const { strings } = useLocalisation();
  const text = strings.playlists;
  const [fields, setFields] = useState(() => fieldsOf(initial));
  const read = readTypedReleaseDate(fields, today());
  const save = () => {
    if (read.ok) finish({ date: read.date });
  };
  const field = (name: keyof TypedReleaseDateFields, label: string, length: number) => (
    <View style={{ flex: length }}>
      <Text variant="footnote" tone="secondary">
        {label}
      </Text>
      <TextField
        value={fields[name]}
        onChangeText={(value) => setFields((before) => ({ ...before, [name]: value }))}
        autoFocus={name === "year"}
        selectTextOnFocus
        keyboardType="number-pad"
        maxLength={length}
        returnKeyType="done"
        onSubmitEditing={save}
        accessibilityLabel={label}
        className={FIELD}
        style={{ height: grid.row, padding: 0 }}
      />
      <Hairline />
    </View>
  );
  return (
    <>
      <CatalogLine header className="mb-2">
        {text.releaseDateTitle}
      </CatalogLine>
      <View className="flex-row" style={{ gap: CELL * 2 }}>
        {field("year", text.releaseDateYear, 4)}
        {field("month", text.releaseDateMonth, 2)}
        {field("day", text.releaseDateDay, 2)}
      </View>
      {/* The line is reserved so the actions don't jump when a problem appears. */}
      <Text
        variant="footnote"
        tone="secondary"
        accessibilityLiveRegion="polite"
        style={{ minHeight: CELL * 3, paddingTop: CELL / 2 }}
      >
        {!read.ok && read.problem === "impossible"
          ? text.releaseDateImpossible
          : text.releaseDateHint}
      </Text>
      <View className="flex-row justify-end" style={{ gap: CELL * 3 }}>
        {typed ? (
          <TextButton label={text.releaseDateClear} onPress={() => finish({ date: null })} />
        ) : null}
        <TextButton label={text.cancel} onPress={() => finish(null)} />
        <TextButton label={text.releaseDateSave} onPress={save} disabled={!read.ok} />
      </View>
    </>
  );
}

/**
 * Release date for [song]: a small screen to type a year, a year and month, or a full date
 * (Core's `readTypedReleaseDate`), filled with the date it shows, or to clear a typed one.
 */
export const openReleaseDate = (song: ReleaseDateSong): void => {
  const typed = typedReleaseDateOf(typedReleaseDates.get(), song);
  const initial = shownDate(song);
  void presentOverlay<ReleaseDateChoice>({
    label: currentLocalisation().strings.playlists.releaseDateTitle,
    align: "top",
    dismissed: null,
    render: (finish) => (
      <ReleaseDateCard initial={initial} typed={typed !== null} finish={finish} />
    ),
  }).then((choice) => {
    if (choice !== null) void saveTypedDate(song, choice.date);
  });
};
