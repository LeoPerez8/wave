import { formatNumber } from "../formatting.ts";
import { plural } from "../plural.ts";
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
  genreMonths: "Gêneros em 12 meses",
  otherGenres: "Outros",
  genreMonthsSummary: (from: string, to: string, shares: string) =>
    `Gêneros por mês, de ${from} a ${to}. No total: ${shares}.`,
  genreShare: (name: string, percent: number) => `${name} ${percent}%`,
  libraryHeard: "Biblioteca ouvida",
  songsHeard: (heard: number, songs: number) =>
    plural("pt-BR", songs, {
      one: `Você ouviu ${formatNumber("pt-BR", heard)} de ${formatNumber("pt-BR", songs)} música.`,
      other: `Você ouviu ${formatNumber("pt-BR", heard)} de ${formatNumber("pt-BR", songs)} músicas.`,
    }),
  neverPlayed: "Nunca tocadas",
  devices: "Celular, carro e computador",
  deviceTabs: "Aparelho",
  device: { phone: "Celular", auto: "Carro", desktop: "Computador" },
  deviceShare: (percent: number, time: string) => `${percent}% do tempo, ${time}`,
};
