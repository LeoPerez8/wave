import type { statsListeningEn } from "./statsListeningEn.ts";

export const statsListeningPtBr: typeof statsListeningEn = {
  title: "Tempo ouvido",
  axisDay: (month: string, day: number) => `${day} ${month}`,
  summary: (from: string, to: string, most: string, time: string) =>
    `Tempo ouvido de ${from} a ${to}. Mais: ${most}, ${time}`,
  open: (when: string, time: string) => `Abrir ${when} no Histórico de ouvidas, ${time}`,
};
