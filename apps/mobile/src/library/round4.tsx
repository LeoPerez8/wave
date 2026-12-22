import IconArrowUp from "@tabler/icons-react-native/IconArrowUp";
import { makeExternalStore } from "@wave/client/externalStore";
import type { IndexEntry } from "@wave/core";
import { useSyncExternalStore } from "react";
import { CardChoiceRow } from "@/catalog/CardChoiceRow";
import { CatalogLine } from "@/catalog/CatalogLine";
import { FloatingPill } from "@/components/FloatingPill";
import { currentLocalisation } from "@/localisation/localisation";
import { pressedRect } from "@/motion/pressedRect";
import { CardEntries } from "@/overlay/CardEntries";
import { openOverlay } from "@/overlay/overlay";

/** Prototype of design round 4: canvas only, never merged. */
export const playingPill = makeExternalStore(false);
export const allDownloaded = makeExternalStore(false);
export const useAllDownloaded = () =>
  useSyncExternalStore(allDownloaded.subscribe, allDownloaded.get);

export function PlayingPill({ bottom }: { bottom: number }) {
  const on = useSyncExternalStore(playingPill.subscribe, playingPill.get);
  return on ? (
    <FloatingPill
      icon={IconArrowUp}
      label={currentLocalisation().strings.playbackText.currentSong}
      bottom={bottom}
      onPress={() => playingPill.set(false)}
    />
  ) : null;
}

/** Years on the spine; months when every date falls in one year. */
export const dateEntries = (dates: readonly number[]): readonly IndexEntry[] => {
  const years = new Set(dates.map((date) => new Date(date).getFullYear()));
  const entries: IndexEntry[] = [];
  dates.forEach((date, index) => {
    const day = new Date(date);
    const letter =
      years.size > 1
        ? String(day.getFullYear())
        : day.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
    if (entries.at(-1)?.letter !== letter) entries.push({ letter, index });
  });
  return entries;
};

export const yearEntries = (years: readonly (number | null)[]): readonly IndexEntry[] => {
  const entries: IndexEntry[] = [];
  years.forEach((year, index) => {
    if (year !== null && entries.at(-1)?.letter !== String(year))
      entries.push({ letter: String(year), index });
  });
  return entries;
};

export const openMonths = (): void => {
  const months = [
    "Dezembro de 2026",
    "Novembro de 2026",
    "Outubro de 2026",
    "Setembro de 2026",
    "Agosto de 2026",
    "Julho de 2026",
    "Junho de 2026",
  ];
  openOverlay({
    label: "Ir para",
    anchor: pressedRect(),
    render: (close) => (
      <>
        <CatalogLine header className="mb-2">
          Ir para
        </CatalogLine>
        <CardEntries>
          {months.map((month, index) => (
            <CardChoiceRow
              key={month}
              label={month}
              selected={index === 0}
              divider={index < months.length - 1}
              onPress={close}
            />
          ))}
        </CardEntries>
      </>
    ),
  });
};
