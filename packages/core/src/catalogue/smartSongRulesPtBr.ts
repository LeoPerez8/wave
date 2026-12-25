import type { SmartPlayWindow as Window } from "../smartSongRules.ts";
import type { smartSongRulesEn } from "./smartSongRulesEn.ts";

const em: Readonly<Record<Window, string>> = {
  allTime: "",
  days30: " nos últimos 30\u00a0dias",
  days90: " nos últimos 90\u00a0dias",
  thisYear: " neste ano",
};

const vezes = (count: number): string => `${count}\u00a0${count === 1 ? "vez" : "vezes"}`;
const minutos = (count: number): string => `${count}\u00a0min`;
const kbps = (count: number): string => `${count}\u00a0kbps`;

export const smartSongRulesPtBr: typeof smartSongRulesEn = {
  ops: {
    released: { before: "Antes de", after: "Depois de", between: "Entre" },
    duration: { moreThan: "Mais de", lessThan: "Menos de" },
    quality: { lossless: "Sem perdas", below: "Abaixo de", from: "A partir de" },
    plays: { moreThan: "Mais de", lessThan: "Menos de" },
  },
  year: "Ano",
  fromYear: "De",
  toYear: "Até",
  yearHint: "Um ano, como 1985",
  minutes: minutos,
  kbps,
  timesHeading: "Vezes",
  windowHeading: "Contadas em",
  windows: {
    allTime: "Desde sempre",
    days30: "Últimos 30 dias",
    days90: "Últimos 90 dias",
    thisYear: "Este ano",
  },
  value: {
    released: {
      before: (year) => `antes de ${year}`,
      after: (year) => `depois de ${year}`,
      between: (from, to) => `de ${from} a ${to}`,
    },
    duration: {
      moreThan: (count) => `mais de ${minutos(count)}`,
      lessThan: (count) => `menos de ${minutos(count)}`,
    },
    quality: {
      lossless: "sem perdas",
      below: (count) => `abaixo de ${kbps(count)}`,
      from: (count) => `a partir de ${kbps(count)}`,
    },
    plays: {
      moreThan: (count, window) => `mais de ${vezes(count)}${em[window]}`,
      lessThan: (count, window) => `menos de ${vezes(count)}${em[window]}`,
    },
  },
  line: {
    released: {
      before: (year) => `lançada antes de ${year}`,
      after: (year) => `lançada depois de ${year}`,
      between: (from, to) => `lançada de ${from} a ${to}`,
    },
    duration: {
      moreThan: (count) => `com mais de ${minutos(count)}`,
      lessThan: (count) => `com menos de ${minutos(count)}`,
    },
    quality: {
      lossless: "sem perdas",
      below: (count) => `abaixo de ${kbps(count)}`,
      from: (count) => `a partir de ${kbps(count)}`,
    },
    plays: {
      moreThan: (count, window) => `tocada mais de ${vezes(count)}${em[window]}`,
      lessThan: (count, window) => `tocada menos de ${vezes(count)}${em[window]}`,
    },
  },
};
