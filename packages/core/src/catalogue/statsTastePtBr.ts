import type { statsTasteEn } from "./statsTasteEn.ts";

export const statsTastePtBr: typeof statsTasteEn = {
  title: "Gosto e biblioteca",
  notEnough: "Ainda há poucas reproduções",
  age: "Sua idade musical",
  yearsOld: "anos",
  decades: "Décadas",
  decade: (first: number) => `Anos ${first}`,
  mostHeard: (percent: number, first: number) =>
    `${percent}% do que você ouve é da década de ${first}.`,
  decadesSummary: (from: number, to: number, percent: number, most: number) =>
    `Reproduções por década, de ${from} a ${to}. A de ${most} tem mais, ${percent}%.`,
  openDecade: (first: number, plays: string) => `Abrir a década de ${first}, ${plays}`,
};
