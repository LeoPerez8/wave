import { formatNumber } from "../formatting.ts";
import { plural } from "../plural.ts";
import type { removeDownloadsEn } from "./removeDownloadsEn.ts";

const n = (count: number): string => formatNumber("pt-BR", count);
const p = (count: number, one: string, other: string): string =>
  plural("pt-BR", count, { one, other });

export const removeDownloadsPtBr: typeof removeDownloadsEn = {
  title: (count) => p(count, `Remover ${n(count)} download?`, `Remover ${n(count)} downloads?`),
  frees: (size) => `Libera ${size}.`,
  stayInPlaylist: (count) =>
    p(
      count,
      "A música sai da Biblioteca, mas continua na playlist e toca online.",
      "As músicas saem da Biblioteca, mas continuam na playlist e tocam online.",
    ),
  leaveLibrary: (count) =>
    p(
      count,
      "A música sai da sua Biblioteca e toca online.",
      "As músicas saem da sua Biblioteca e tocam online.",
    ),
  staying: (count, groups) => `${p(count, "Fica", "Ficam")} no celular ${groups.join(" e ")}.`,
  kept: {
    anotherPlaylist: (count) =>
      `${n(count)} que ${p(count, "está", "estão")} em outra playlist ou nas Favoritas`,
    aPlaylist: (count) =>
      `${n(count)} que ${p(count, "está", "estão")} em uma playlist ou nas Favoritas`,
  },
  onlyHere: (count) => `${n(count)} que não ${p(count, "existe", "existem")} no YouTube Music`,
  wontPlay: {
    offline: (count) =>
      `Você está offline: ${p(count, "ela só volta", "elas só voltam")} a tocar quando a conexão voltar.`,
    ytMusicOff: (count) =>
      `O YT Music está desativado: ${p(count, "ela só volta", "elas só voltam")} a tocar quando você o ativar nos Ajustes.`,
    ytMusicOffAndOffline: (count) =>
      `O YT Music está desativado e você está offline: ${p(count, "ela só volta", "elas só voltam")} a tocar quando você o ativar nos Ajustes e a conexão voltar.`,
  },
  remove: "Remover",
  nothing: "Nada para remover",
  noDownloads: "Nenhuma dessas músicas tem arquivo no seu celular.",
};
