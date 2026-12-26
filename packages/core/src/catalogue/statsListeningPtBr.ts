import type { statsListeningEn } from "./statsListeningEn.ts";

export const statsListeningPtBr: typeof statsListeningEn = {
  title: "Tempo ouvido",
  axisDay: (month: string, day: number) => `${day} ${month}`,
  summary: (from: string, to: string, most: string, time: string) =>
    `Tempo ouvido de ${from} a ${to}. Mais: ${most}, ${time}`,
  open: (when: string, time: string) => `Abrir ${when} no Histórico de ouvidas, ${time}`,
  average: {
    week: "Média por dia",
    month: "Média por dia",
    year: "Média por mês",
    all: "Média por ano",
  },
  most: {
    week: "Dias com mais música",
    month: "Dias com mais música",
    year: "Meses com mais música",
    all: "Anos com mais música",
  },
};
