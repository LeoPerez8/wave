import type { songStatsEn } from "./songStatsEn.ts";

export const songStatsPtBr: typeof songStatsEn = {
  open: "Estatísticas",
  title: "Estatísticas da música",
  thisYear: "No ranking deste ano",
  record: (day: string) => `Recorde num dia, ${day}`,
  firstPlay: "Primeira vez",
  lastPlay: "Última vez",
  date: (day: number, month: string, year: number | null) =>
    `${day} ${month}${year === null ? "" : ` ${year}`}`,
  months: "Reproduções por mês",
  toTheEnd: "Até o fim",
  heardInFull: (percent: number) => `Ouvida inteira em ${percent}% das vezes`,
  hours: "Hora em que mais toca",
  hour: (hour: number) => `${hour}h`,
  monthsSummary: (from: string, to: string, most: string, plays: string) =>
    `Reproduções por mês, de ${from} a ${to}. Mais: ${most}, ${plays}`,
  hoursSummary: (most: string, plays: string) =>
    `Reproduções por hora do dia. Mais: ${most}, ${plays}`,
};
