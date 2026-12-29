import type { statsListeningEn } from "./statsListeningEn.ts";

export const statsListeningPtBr: typeof statsListeningEn = {
  range: (from, to) => `${from} a ${to}`,
  clock: (hours, minutes) => `${hours} h ${minutes} min`,
  total: {
    week: "Total da semana",
    month: "Total do período",
    year: "Total do período",
    all: "Total geral",
  },
  span: { week: "Tempo no dia", month: "Tempo no dia", year: "Tempo no mês", all: "Tempo no ano" },
  through: {
    week: "Acumulado até o dia",
    month: "Acumulado até o dia",
    year: "Acumulado até o mês",
    all: "Acumulado até o ano",
  },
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
