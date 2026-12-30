import { formatNumber } from "../formatting.ts";
import { plural } from "../plural.ts";
import type { statsDiscoveryEn } from "./statsDiscoveryEn.ts";

export const statsDiscoveryPtBr: typeof statsDiscoveryEn = {
  title: "Descoberta",
  notEnough: "Poucas reproduções nos últimos 30 dias",
  newMusic: "Novas e conhecidas",
  newSongs: (count: number) =>
    plural("pt-BR", count, {
      one: `${formatNumber("pt-BR", count)} música que você nunca tinha ouvido.`,
      other: `${formatNumber("pt-BR", count)} músicas que você nunca tinha ouvido.`,
    }),
  newShare: (percent: number) => `Novas, ${percent}%`,
  knownShare: (percent: number) => `Conhecidas, ${percent}%`,
  songs: "Músicas descobertas",
  all: "Ver todas",
  allArtists: "Ver todos",
  less: "Mostrar menos",
  artists: "Artistas descobertos",
  cameInWith: (plays: string, song: string) => `${plays}, entrou por ${song}`,
  thenStopped: (plays: string) => `${plays}, parou por aí`,
  sources: "De onde vêm suas músicas",
  source: {
    magicQueue: "Fila Mágica",
    dj: "DJ",
    mixes: "Mixes",
    playlists: "Playlists",
    albums: "Álbuns",
    artists: "Páginas de artista",
    songs: "Lista de músicas",
    search: "Busca",
    other: "Outros",
  },
  sourceShare: (source: string, percent: number) => `${source} ${percent}%`,
  skipped: (percent: number) => `${percent}% puladas`,
};
