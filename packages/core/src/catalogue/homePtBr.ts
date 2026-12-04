import type { homeEn } from "./homeEn.ts";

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
    "As músicas adicionadas recentemente, tocadas recentemente e mais tocadas aparecem aqui.",
  noSections: "Mantenha Início pressionado para adicionar as seções de volta.",
  playHint: "Reproduza algo, e o que você ouvir aparece aqui.",
  edit: "Editar Início",
  options: "Opções do Início",
  adjustRecommendations: "Ajustar recomendações",
  notOnHome: "Fora do Início",
};
