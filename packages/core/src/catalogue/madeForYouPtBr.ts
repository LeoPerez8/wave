import type { madeForYouEn, ThrowbackDay } from "./madeForYouEn.ts";

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** "16", "16 dez" or "29 dez 2025". */
const diaDaSemana = ({ day, month, year }: ThrowbackDay): string =>
  `${day}${month === null ? "" : ` ${MESES[month - 1]}`}${year === null ? "" : ` ${year}`}`;

/** A day in a sentence: "14", "20 de nov". */
const diaNaFrase = (day: number, month: number | null): string =>
  month === null ? `${day}` : `${day} de ${MESES[month - 1]}`;

/** "há 1 ano", "há 3 meses". */
const passo = (unit: "month" | "year", count: number): string =>
  `${count}\u00a0${unit === "month" ? (count === 1 ? "mês" : "meses") : count === 1 ? "ano" : "anos"}`;

export const madeForYouPtBr: typeof madeForYouEn = {
  kind: "Playlist inteligente",
  mark: "✦",
  names: {
    throwback: (unit, count) => `Lembranças · há\u00a0${passo(unit, count)}`,
    forgottenFavorites: "Favoritas esquecidas",
    justArrived: "Chegaram há pouco",
    neverPlayed: "Nunca tocadas",
  },
  summary: {
    forgottenFavorites: "Sem tocar há 6 meses ou mais",
    justArrived: "Adicionadas nos últimos 30 dias",
    neverPlayed: "Todo dia · 50 que você nunca tocou",
  },
  empty: {
    forgottenFavorites: "Você tocou todas as suas favoritas nos últimos 6 meses.",
    justArrived: "Nada novo na Biblioteca nos últimos 30 dias.",
    neverPlayed: "Você já tocou todas as músicas da Biblioteca.",
  },
  throwback: {
    name: "Lembranças",
    step: (unit, count) => `Há\u00a0${passo(unit, count)}`,
    week: ({ first, last }) => `Semana de ${diaDaSemana(first)}–${diaDaSemana(last)}`,
    // "out." abbreviates mid-sentence; the sentence's own full stop closes the last month.
    empty: (first, last) =>
      `Você não tocou nada entre ${diaNaFrase(first.day, first.month)}${first.month === null ? "" : "."} e ${diaNaFrase(last.day, last.month)}.`,
  },
  gone: {
    title: "Esta playlist não está aqui hoje",
    message: "As playlists inteligentes mudam com o que você ouve. Veja as de hoje no Início.",
  },
  showInPlaylists: "Mostrar em Playlists",
  removeFromPlaylists: "Tirar de Playlists",
  actions: "Ações da playlist inteligente",
  card: {
    title: "Playlists inteligentes",
    row: (count) => `${count} em Playlists`,
    lead: "Escolha quais aparecem em Playlists e no Android Auto.",
    needsYtMusic: "Precisa do YouTube Music",
  },
};
