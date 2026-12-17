import type { madeForYouEn } from "./madeForYouEn.ts";

export const madeForYouPtBr: typeof madeForYouEn = {
  preview:{"playlists":"Playlists","play":"Tocar","shuffle":"Aleatório","next":"Tocar a seguir","queue":"Adicionar à fila","edit":"Editar Início","list":"Lista","name":"Nome","offline":"Sem conexão","back":"Voltar","home":"Início","done":"OK","grid":"Grade","recent":"Adicionadas recentemente"},
  kind: "Playlist inteligente",
  mark: "✦",
  names: {
    throwback: (unit, count) =>
      `Lembranças · há ${count} ${unit === "month" ? (count === 1 ? "mês" : "meses") : count === 1 ? "ano" : "anos"}`,
    releasesForYou: "Lançamentos pra você",
    globalTop: "Top global",
    forgottenFavorites: "Favoritas esquecidas",
    justArrived: "Chegaram há pouco",
    neverPlayed: "Nunca tocadas",
  },
  summary: {
    throwback: (week) => `Tocadas em ${week} · muda todo dia`,
    releasesForYou: "Dos artistas que você mais ouviu · atualiza todo dia",
    globalTop: "Parada global do YouTube Music · atualiza toda semana",
    forgottenFavorites: "Favoritas sem tocar há 6 meses ou mais",
    justArrived: "Adicionadas nos últimos 30 dias",
    neverPlayed: "50 que você nunca tocou · sorteio novo todo dia",
  },
  empty: {
    throwback: (fromDay, fromMonth, toDay, toMonth) =>
      `Você não tocou nada entre ${fromDay}${fromMonth === null ? "" : ` de ${fromMonth}`} e ${toDay} de ${toMonth}.`,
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
  offlineCount: (count) => `Sem conexão: tocam só as ${count} da Biblioteca`,
  showInPlaylists: "Mostrar em Playlists",
  card: {
    title: "Playlists inteligentes",
    row: (count) => `${count} em Playlists`,
    lead: "Escolha quais aparecem em Playlists e no Android Auto.",
    needsYtMusic: "Precisa do YouTube Music",
  },
  releaseLine: (type, date) =>
    `${type === "single" ? "Single" : type === "ep" ? "EP" : "Álbum"} · ${date}`,
  actions: "Ações da playlist inteligente",
};
