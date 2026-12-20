import type { madeForYouEn } from "./madeForYouEn.ts";

export const madeForYouPtBr: typeof madeForYouEn = {
  kind: "Playlist inteligente",
  mark: "✦",
  names: {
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
    neverPlayed: "Todo dia · 50 que você nunca tocou",
  },
  empty: {
    releasesForYou: "Os artistas que você mais ouviu não lançaram nada nos últimos 30 dias.",
    globalTop: "Nada na parada nesta semana.",
    forgottenFavorites: "Você tocou todas as suas favoritas nos últimos 6 meses.",
    justArrived: "Nada novo na Biblioteca nos últimos 30 dias.",
    neverPlayed: "Você já tocou todas as músicas da Biblioteca.",
  },
  loading: {
    releasesForYou: "Procurando lançamentos…",
    globalTop: "Buscando a parada…",
  },
  offlineCount: (count) =>
    count === 1
      ? "Sem conexão: toca só a 1 da Biblioteca"
      : `Sem conexão: tocam só as ${count} da Biblioteca`,
  releaseLine: (type, day, month) =>
    `${type === "single" ? "Single" : type === "ep" ? "EP" : "Álbum"} · ${day} ${month}`,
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
