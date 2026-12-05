import type { homeEn } from "./homeEn.ts";
import { plural } from "../plural.ts";

export const homePtBr: typeof homeEn = {
  title: "Wave",
  sections: {
    dj: "DJ",
    discover: "Descobrir",
    "in-your-orbit": "Na sua órbita",
    "from-your-library": "Da sua Biblioteca",
    "recently-added": "Adicionadas recentemente",
    "recently-played": "Tocadas recentemente",
    "most-played": "Mais tocadas",
    "most-played-albums": "Álbuns mais tocados",
    "most-played-artists": "Artistas mais tocados",
    favorites: "Favoritas",
    stats: "Estatísticas",
  },
  recentlyPlayed: {
    playlist: "Playlist",
    mixes: {
      magic: "Fila Mágica",
      dj: "DJ",
      discoverMix: "Mix",
      mix: "Mix",
      related: "Relacionadas",
      newReleases: "Lançamentos",
    },
    playAgain: (mix: string) => `Tocar ${mix} de novo`,
    playAgainFailed: "Não foi possível tocar o mix de novo",
  },
  settings: "Ajustes",
  seeAll: "Ver tudo",
  emptyTitle: "Nada por aqui ainda",
  emptyMessage:
    "O Início mostra a Fila Mágica e as novidades dos artistas que você segue. Adicione músicas, e o que você ouvir se junta a eles: as tocadas recentemente, as mais tocadas e as Favoritas.",
  noSections: "Mantenha Início pressionado para adicionar as seções de volta.",
  playHint: "Reproduza algo, e o que você ouvir aparece aqui.",
  edit: "Editar Início",
  djCard: {
    edit: "Editar",
    selection: (names: readonly string[], more: number) =>
      names.length === 0 && more > 0
        ? `${more} ${plural("pt-BR", more, { one: "seleção", other: "seleções" })}`
        : names.join(", ") + (more > 0 ? ` e mais ${more}` : ""),
  },
  options: "Opções do Início",
  adjustRecommendations: "Ajustar recomendações",
  notOnHome: "Fora do Início",
};
