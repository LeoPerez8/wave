import type { madeForYouEn } from "./madeForYouEn.ts";

export const madeForYouPtBr: typeof madeForYouEn = {
  mark: "✦",
  names: {
    globalTop: "Top global",
    justArrived: "Chegaram há pouco",
  },
  summary: {
    globalTop: "Toda semana · parada do YouTube Music",
    justArrived: "Adicionadas nos últimos 30 dias",
  },
  empty: {
    globalTop: "Nada na parada nesta semana.",
    justArrived: "Nada novo na Biblioteca nos últimos 30 dias.",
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
