import type { homeEn } from "./homeEn.ts";
import { plural } from "../plural.ts";
import { artistPtBr, namePtBr } from "./untaggedPtBr.ts";

export const homePtBr: typeof homeEn = {
  title: "Wave",
  saveToLibrary: "Salvar na Biblioteca",
  savePlaylistFailed: "Não foi possível salvar a playlist",
  orbits: "Órbitas",
  playlists: "Playlists",
  followedArtistsMix: "Mix de artistas seguidos",
  newReleasesMix: "Mix de novidades",
  mixesAndPlaylists: "Mixes e playlists",
  artistMixes: "Feitos pra você",
  yourPlaylists: "Suas playlists",
  newSection: "Nova",
  sections: {
    dj: "DJ",
    discover: "Descobrir",
    "in-your-orbit": "Na sua órbita",
    "other-orbits": "Outras órbitas",
    "made-for-you": "Feitas pra você",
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
  opensStats: "Abre as estatísticas",
  seeAll: "Ver tudo",
  emptyTitle: "Nada por aqui ainda",
  emptyMessage:
    "Explore a Fila Mágica e as novidades dos artistas que você segue. Adicione músicas para ver suas favoritas e as mais tocadas aqui.",
  noSections: "Mantenha Início pressionado para adicionar as seções de volta.",
  playHint: "Reproduza algo, e o que você ouvir aparece aqui.",
  edit: "Editar Início",
  djCard: {
    selection: (names: readonly string[], more: number) =>
      names.length === 0 && more > 0
        ? `${more} ${plural("pt-BR", more, { one: "seleção", other: "seleções" })}`
        : names.map(namePtBr).join(", ") + (more > 0 ? ` e mais ${more}` : ""),
    jam: (names: readonly string[], more: number) =>
      names.length === 0
        ? `Jam com ${more} ${plural("pt-BR", more, { one: "pessoa", other: "pessoas" })}`
        : `Jam com ${names.join(", ")}${more > 0 ? ` e mais ${more}` : ""}`,
  },
  adjustRecommendations: "Ajustar recomendações",
  previewShorter: "Ver Início mais curto",
  applyPreview: "Aplicar",
  cancelPreview: "Cancelar",
  undoPreview: "Desfazer",
  abovePlayer: "Acima do miniplayer",
  partialSection: "Parcialmente visível",
  notOnHome: "Fora do Início",
  otherOrbits: {
    mine: "Você",
    liveName: (name) => `${name}, ouvindo agora`,
    all: (count: number) => `Todas (${count})`,
    search: "Buscar pessoa",
    empty: "Nenhuma pessoa encontrada.",

    edit: "Editar",
    startFrom: (title: string, artist: string, name: string) =>
      `${title}, ${artistPtBr(artist)}. Começa uma Fila Mágica guiada pelo gosto de ${name}`,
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
    line: (line) =>
      line.kind === "listening"
        ? `Ouvindo agora · ${line.song.title} — ${artistPtBr(line.song.credit)}`
        : `Última ouvida · ${line.song.title} — ${artistPtBr(line.song.credit)}`,
    lineLabel: (name, line) =>
      line.kind === "listening"
        ? `${name ?? "Você"} está ouvindo ${line.song.title}, de ${artistPtBr(line.song.credit)}. Toca a música`
        : `A última música que ${name ?? "você"} ouviu foi ${line.song.title}, de ${artistPtBr(line.song.credit)}. Toca a música`,
  },
};
