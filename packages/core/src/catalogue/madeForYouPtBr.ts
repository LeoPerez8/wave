import { formatNumber } from "../formatting.ts";
import type { madeForYouEn, ThrowbackDay } from "./madeForYouEn.ts";

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** "16", "16 dez" or "29 dez 2025". */
const diaDaSemana = ({ day, month, year }: ThrowbackDay): string =>
  `${day}${month === null ? "" : ` ${MESES[month - 1]}`}${year === null ? "" : ` ${year}`}`;

/** A day in a sentence: "14", "20 de nov". */
const diaNaFrase = (day: number, month: number | null): string =>
  month === null ? `${day}` : `${day} de ${MESES[month - 1]}`;

/** A step, kept together: "1 ano", "3 meses". */
const passo = (unit: "month" | "year", count: number): string =>
  `${count}\u00a0${unit === "month" ? (count === 1 ? "mês" : "meses") : count === 1 ? "ano" : "anos"}`;

export const madeForYouPtBr: typeof madeForYouEn = {
  kind: "Playlist inteligente",
  mark: "✦",
  names: {
    throwback: (unit, count) => `Lembranças · há\u00a0${passo(unit, count)}`,
    releasesForYou: "Lançamentos pra você",
    globalTop: "Top global",
    forgottenFavorites: "Favoritas esquecidas",
    justArrived: "Chegaram há pouco",
    neverPlayed: "Nunca tocadas",
  },
  summary: {
    releasesForYou: "Todo dia · dos seus 20 artistas",
    globalTop: "Toda semana · parada do YouTube Music",
    forgottenFavorites: "Sem tocar há 6 meses ou mais",
    justArrived: "Adicionadas nos últimos 30 dias",
    neverPlayed: "Todo dia · 50 nunca tocadas",
  },
  reason: {
    "forgotten-favorites": "Favoritas que você não ouve há pelo menos 6 meses.",
    "just-arrived": "Músicas que você adicionou à Biblioteca nos últimos 30 dias.",
    "never-played":
      "Todo dia, o Wave sorteia até 50 músicas que você nunca tinha ouvido antes de hoje.",
  },
  favoriteCriterion: "★ Favoritas",
  cutoff: (field, period) => `${field} há ${period} ou mais`,
  empty: {
    releasesForYou: "Os artistas que você mais ouviu não lançaram nada nos últimos 30 dias.",
    globalTop: "Nada na parada nesta semana.",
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
  loading: {
    releasesForYou: "Procurando lançamentos…",
    globalTop: "Buscando a parada…",
  },
  offlineCount: (count) =>
    count === 0
      ? "Nenhuma destas músicas toca sem conexão"
      : count === 1
        ? "Sem conexão: toca só a 1 da Biblioteca"
        : `Sem conexão: tocam só as ${count} da Biblioteca`,
  notHere: (count) => `${formatNumber("pt-BR", count)} ${count === 1 ? "ausente" : "ausentes"}`,
  releaseLine: (type, day, month) =>
    `${type === "single" ? "Single" : type === "ep" ? "EP" : "Álbum"} · ${day} ${month}`,
  gone: {
    title: "Esta playlist não está aqui hoje",
    message: "As playlists inteligentes mudam com o que você ouve. Veja as de hoje no Início.",
  },
  showInPlaylists: "Mostrar em Playlists",
  removeFromPlaylists: "Tirar de Playlists",
  takenOut: {
    toast: (name) => `Tirada de ${name}`,
    full: (name) => `Não dá para tirar mais músicas de ${name}. Restaure algumas antes.`,
    title: "Tiradas desta playlist",
    removedOn: (date) => `Tirada em ${date}`,
    restore: "Restaurar",
    empty: "Esvaziar lista",
    emptyQuestion: "Esvaziar a lista?",
    emptyMessage: (name) => `Todas estas músicas podem voltar para ${name}.`,
    actions: "Ações da lista",
  },
  actions: "Ações da playlist inteligente",
  card: {
    title: "Playlists inteligentes",
    row: (count) => `${count} em Playlists`,
    lead: "Escolha quais aparecem em Playlists e no Android Auto.",
    needsYtMusic: "Precisa do YouTube Music",
  },
};
