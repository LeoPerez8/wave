import type { madeForYouEn } from "./madeForYouEn.ts";

export const madeForYouPtBr: typeof madeForYouEn = {
  mark: "✦",
  names: {
    globalTop: "Top global",
    forgottenFavorites: "Favoritas esquecidas",
    justArrived: "Chegaram há pouco",
    neverPlayed: "Nunca tocadas",
  },
  summary: {
    globalTop: "Toda semana · parada do YouTube Music",
    forgottenFavorites: "Sem tocar há 6 meses ou mais",
    justArrived: "Adicionadas nos últimos 30 dias",
    neverPlayed: "Todo dia · 50 que você nunca tocou",
  },
  empty: {
    globalTop: "Nada na parada nesta semana.",
    forgottenFavorites: "Você tocou todas as suas favoritas nos últimos 6 meses.",
    justArrived: "Nada novo na Biblioteca nos últimos 30 dias.",
    neverPlayed: "Você já tocou todas as músicas da Biblioteca.",
  },
  loading: {
    globalTop: "Buscando a parada…",
  },
  offlineCount: (count) =>
    count === 1
      ? "Sem conexão: toca só a 1 da Biblioteca"
      : `Sem conexão: tocam só as ${count} da Biblioteca`,
  needsYtMusic: "Precisa do YouTube Music",
  gone: {
    title: "Esta playlist não está aqui hoje",
    message: "As playlists inteligentes mudam com o que você ouve. Veja as de hoje no Início.",
  },
};
