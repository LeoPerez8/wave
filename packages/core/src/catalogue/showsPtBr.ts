import { plural } from "../plural.ts";
import { formatNumber } from "../formatting.ts";
import type { showsEn } from "./showsEn.ts";
import { artistPtBr } from "./untaggedPtBr.ts";
export const showsPtBr: typeof showsEn = {
  country: "País",
  phoneRegion: "Região do celular",
  releases: "Novas músicas",
  level: "Novas músicas e shows",
  shelf: (country: string) => `Shows em ${country}`,
  notificationsOff: "As notificações estão desativadas",
  notificationSettings: "Abrir configurações de notificações",
  signInForShows: "Inicie sessão em uma Conta Wave para acompanhar shows também.",
  channel: "Shows",
  tickets: "Ingressos",
  newReleases: "Novos lançamentos",
  newReleasesAndShows: "Novos lançamentos e shows",
  newReleasesAndShowsIn: (country) => `Novos lançamentos e shows em ${country}`,
  iconFor: (option, artist) => `${option}, ${artistPtBr(artist)}`,
  unfollowed: (artist) => `Você deixou de seguir ${artistPtBr(artist)}`,
  unfollowedHere: "Deixou de seguir",
  undo: "Desfazer",
  showMore: "Mostrar mais",
  dismissSuggestion: (artist) => `Dispensar a sugestão ${artistPtBr(artist)}`,
  suggestionDismissed: "Sugestão dispensada",
  playsInLast90Days: (count) =>
    plural("pt-BR", count, {
      one: `${formatNumber("pt-BR", count)} reprodução nos últimos 90 dias`,
      other: `${formatNumber("pt-BR", count)} reproduções nos últimos 90 dias`,
    }),
  allTimePlays: (count) =>
    plural("pt-BR", count, {
      one: `${formatNumber("pt-BR", count)} reprodução`,
      other: `${formatNumber("pt-BR", count)} reproduções`,
    }),
  keptSongs: (library, playlists) => {
    if (library === 0)
      return plural("pt-BR", playlists, {
        one: `${formatNumber("pt-BR", playlists)} música em uma playlist`,
        other: `${formatNumber("pt-BR", playlists)} músicas em playlists`,
      });
    const inPlaylists = plural("pt-BR", playlists, {
      one: `${formatNumber("pt-BR", playlists)} em uma playlist`,
      other: `${formatNumber("pt-BR", playlists)} em playlists`,
    });
    const inLibrary = plural("pt-BR", library, {
      one: `${formatNumber("pt-BR", library)} música na Biblioteca`,
      other: `${formatNumber("pt-BR", library)} músicas na Biblioteca`,
    });
    return playlists === 0 ? inLibrary : `${inLibrary} · ${inPlaylists}`;
  },
};
