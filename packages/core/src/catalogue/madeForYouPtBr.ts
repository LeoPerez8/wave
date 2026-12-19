import type { madeForYouEn } from "./madeForYouEn.ts";

export const madeForYouPtBr: typeof madeForYouEn = {
  mark: "✦",
  names: {
    releasesForYou: "Lançamentos pra você",
    justArrived: "Chegaram há pouco",
  },
  summary: {
    releasesForYou: "Todo dia · dos seus 20 artistas",
    justArrived: "Adicionadas nos últimos 30 dias",
  },
  empty: {
    releasesForYou: "Os artistas que você mais ouviu não lançaram nada nos últimos 30 dias.",
    justArrived: "Nada novo na Biblioteca nos últimos 30 dias.",
  },
  loading: {
    releasesForYou: "Procurando lançamentos…",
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
};
