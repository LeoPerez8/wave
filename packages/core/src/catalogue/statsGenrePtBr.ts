import type { statsGenreEn } from "./statsGenreEn.ts";

export const statsGenrePtBr: typeof statsGenreEn = {
  tabs: "Músicas ou artistas",
  shareOf: {
    week: (percent: string) => `${percent} das reproduções dos últimos 7 dias`,
    month: (percent: string) => `${percent} das reproduções dos últimos 30 dias`,
    year: (percent: string) => `${percent} das reproduções dos últimos 12 meses`,
    all: (percent: string) => `${percent} de todas as reproduções`,
  },
  all: "Todos os gêneros",
  months: "Gêneros em 12 meses",
  other: "Outros",
  monthsSummary: (from: string, to: string, shares: string) =>
    `Gêneros por mês, de ${from} a ${to}. No total: ${shares}.`,
  monthsShare: (name: string, percent: number) => `${name} ${percent}%`,
};
