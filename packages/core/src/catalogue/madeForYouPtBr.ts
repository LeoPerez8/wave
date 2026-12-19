import type { madeForYouEn } from "./madeForYouEn.ts";

export const madeForYouPtBr: typeof madeForYouEn = {
  kind: "Playlist inteligente",
  mark: "✦",
  names: {
    justArrived: "Chegaram há pouco",
  },
  summary: {
    justArrived: "Adicionadas nos últimos 30 dias",
  },
  empty: {
    justArrived: "Nada novo na Biblioteca nos últimos 30 dias.",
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
