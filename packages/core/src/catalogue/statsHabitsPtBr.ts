import { formatNumber } from "../formatting.ts";
import type { statsHabitsEn } from "./statsHabitsEn.ts";
import { artistPtBr } from "./untaggedPtBr.ts";

const n = (count: number) => formatNumber("pt-BR", count);

export const statsHabitsPtBr: typeof statsHabitsEn = {
  title: "Hábitos",
  hours: "Mapa de horas",
  yourHour: (day: string, hour: string) => `${day} às ${hour} é a sua hora.`,
  hourHeard: (day: string, from: string, to: string, time: string, artist: string | null) =>
    `${day}, das ${from} às ${to}: ${time}${artist === null ? "" : `, mais ${artistPtBr(artist)}`}`,
  hourQuiet: (day: string, from: string, to: string) =>
    `${day}, das ${from} às ${to}: nenhuma música ainda`,
  hourLabel: (day: string, from: string, to: string) => `${day}, das ${from} às ${to}`,
  hourLabelQuiet: "Nenhuma música ainda",
  hoursSummary: (day: string, hour: string, time: string) =>
    `Tempo ouvido por dia da semana e hora. Mais: ${day} às ${hour}, ${time}`,
  days: "Seu ano, dia a dia",
  daysSummary: (from: string, to: string, most: string, time: string) =>
    `Tempo ouvido de ${from} a ${to}. Mais: ${most}, ${time}`,
  daysQuiet: (from: string, to: string) => `Nenhuma música de ${from} a ${to}`,
  streak: "Sequência",
  dayCount: (days: number) => `${n(days)} dias`,
  untilToday: "Seguidos, até hoje",
  untilYesterday: "Seguidos, até ontem",
  longest: "Recorde",
  records: "Recordes",
  mostInADay: "Dia com mais música",
  longestSession: "Sessão mais longa",
  artistInADay: (artist: string) => `${artistPtBr(artist)} num só dia`,
  partsOfDay: "Cada parte do dia",
  parts: { morning: "Manhã", afternoon: "Tarde", evening: "Noite", night: "Madrugada" },
  partSpoken: (part: string, from: string, to: string) => `${part}, das ${from} às ${to}`,
  noneTitle: "Nada por aqui ainda",
  noneMessage: "Os dias e as horas em que você ouve vão aparecer aqui.",
};
