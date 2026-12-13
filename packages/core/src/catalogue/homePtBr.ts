import type { homeEn } from "./homeEn.ts";
import { plural } from "../plural.ts";

export const homePtBr: typeof homeEn = {
  title: "Wave",
  sections: {
    dj: "DJ",
    discover: "Descobrir",
    "in-your-orbit": "Na sua órbita",
    "other-orbits": "Outras órbitas",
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
      orbit: "Fila Mágica",
      dj: "DJ",
      discoverMix: "Mix",
      mix: "Mix",
      related: "Relacionadas",
      newReleases: "Lançamentos",
    },
    playAgain: (mix: string) => `Tocar ${mix} de novo`,
    playAgainFailed: "Não foi possível tocar o mix de novo",
  },
  seeAll: "Ver tudo",
  emptyTitle: "Nada por aqui ainda",
  emptyMessage:
    "O Início mostra a Fila Mágica e as novidades dos artistas que você segue. Adicione músicas, e o que você ouvir se junta a eles: as tocadas recentemente, as mais tocadas e as Favoritas.",
  noSections: "Mantenha Início pressionado para adicionar as seções de volta.",
  playHint: "Reproduza algo, e o que você ouvir aparece aqui.",
  edit: "Editar Início",
  djCard: {
    selection: (names: readonly string[], more: number) =>
      names.length === 0 && more > 0
        ? `${more} ${plural("pt-BR", more, { one: "seleção", other: "seleções" })}`
        : names.join(", ") + (more > 0 ? ` e mais ${more}` : ""),
  },
  adjustRecommendations: "Ajustar recomendações",
  notOnHome: "Fora do Início",
  otherOrbits: {
    edit: "Editar",
    play: (name: string) => `Tocar a órbita de ${name} como Fila Mágica`,
    startFrom: (title: string, artist: string, name: string) =>
      `${title}, ${artist}. Começa uma Fila Mágica guiada pelo gosto de ${name}`,
    invitationTitle: "Ouça pelo gosto de alguém",
    invitation:
      "Escolha pessoas com perfil público. A órbita delas aparece aqui, e um toque toca uma Fila Mágica guiada pelo gosto delas.",
    choosePeople: "Escolher pessoas",
    place: { from: "de Outras órbitas", to: "a Outras órbitas" },
    notChosen: "Perfis públicos",
    unavailable: "Indisponível",
    notServed: "Não é mais público",
    editNote:
      "Só aparecem perfis públicos com uma órbita. Quem estiver indisponível volta sozinho.",
    listening: (title: string, artist: string) => `Ouvindo · ${title} — ${artist}`,
    listened: (minutes: number, title: string, artist: string) =>
      `Ouviu há ${minutes} min · ${title} — ${artist}`,
    listeningLabel: (name: string, title: string, artist: string) =>
      `${name} está ouvindo ${title}, de ${artist}. Começa uma Fila Mágica guiada pelo gosto de ${name}`,
    listenedLabel: (name: string, minutes: number, title: string, artist: string) =>
      `${name} ouviu ${title}, de ${artist}, há ${minutes} ${minutes === 1 ? "minuto" : "minutos"}. Começa uma Fila Mágica guiada pelo gosto de ${name}`,
  },
};
