import { formatNumber } from "../formatting.ts";
import { plural } from "../plural.ts";
import type { downloadsEn } from "./downloadsEn.ts";

const n = (count: number): string => formatNumber("pt-BR", count);
const songs = (count: number): string =>
  plural("pt-BR", count, { one: `${n(count)} música`, other: `${n(count)} músicas` });

export const downloadsPtBr: typeof downloadsEn = {
  albumActions: {
    downloadAlbum: "Baixar álbum",
    retryFailed: "Tentar falhas novamente",
    cancelAlbumDownload: "Cancelar download do álbum",
  },
  playlistActions: {
    downloadPlaylist: "Baixar playlist",
    retryFailed: "Tentar falhas novamente",
    cancelPlaylistDownload: "Cancelar download da playlist",
  },
  favoritesActions: {
    downloadPlaylist: "Baixar favoritas",
    retryFailed: "Tentar falhas novamente",
    cancelPlaylistDownload: "Cancelar download das favoritas",
  },
  buttons: {
    download: "Baixar",
    retryFailed: "Tentar falhas novamente",
    cancel: "Cancelar",
  },
  downloaded: "Baixado",
  progress: (saved, total) => `Baixando · ${saved} de ${total}`,
  pausedProgress: (saved, total) => `Pausado · ${saved} de ${total}`,
  songsGroup: "Músicas",
  pausedSongsLeft: (count) =>
    plural("pt-BR", count, {
      one: `Pausado · ${n(count)} música restante`,
      other: `Pausado · ${n(count)} músicas restantes`,
    }),
  songsLeft: (count) =>
    plural("pt-BR", count, {
      one: `${n(count)} música restante`,
      other: `${n(count)} músicas restantes`,
    }),
  qualityGroups: {
    upgrade: "Melhoria de qualidade",
    downgrade: "Liberar espaço",
  },
  megabytes: (size) => `${size} MB`,
  gigabytes: (size) => `${size} GB`,
  quality: {
    downgradeTitle: (size, count) =>
      `Liberar cerca de ${size} substituindo ${songs(count)} por cópias do YouTube Music?`,
    downgradeRow: (count) => `Liberar espaço: substituir ${songs(count)}`,
    downgradeEstimate: (size) => `Libera cerca de ${size}`,
    copies: (kbps, exact) =>
      `As cópias do YouTube Music são AAC a ${exact ? "" : "cerca de "}${kbps} kbps.`,
    mobileData: (size) => `Baixa cerca de ${size}, e o celular não está no Wi-Fi.`,
    replace: "Substituir",
    notNow: "Agora não",
  },
  run: {
    pause: "Pausar",
    resume: "Retomar",
    cancelAll: "Cancelar tudo",
    cancelAllTitle: (count) =>
      `Cancelar ${n(count)} ${plural("pt-BR", count, { one: "download", other: "downloads" })}?`,
    cancelAllMessage:
      "As músicas já baixadas ficam, e as que falharam continuam na lista de falhas.",
    keepDownloading: "Continuar baixando",
    cancelGroup: "Cancelar Downloads",
    cancelGroupMessage: "As músicas já baixadas ficam.",
    cancelled: (count) =>
      plural("pt-BR", count, {
        one: `${n(count)} download cancelado`,
        other: `${n(count)} downloads cancelados`,
      }),
    failedCleared: (count) =>
      plural("pt-BR", count, {
        one: `${n(count)} falha removida`,
        other: `${n(count)} falhas removidas`,
      }),
    couldntRestore: "Não foi possível trazer os downloads de volta",
    couldntRestoreMessage: "Baixe as músicas de novo.",
  },
};
