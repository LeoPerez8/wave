import { formatNumber } from "../formatting.ts";
import type { statsSongsEn } from "./statsSongsEn.ts";

const n = (count: number) => formatNumber("pt-BR", count);

export const statsSongsPtBr: typeof statsSongsEn = {
  title: "Músicas",
  lists: {
    skipped: "Mais puladas",
    finished: "Ouvidas até o fim",
    repeat: "No repeat",
    dropped: "Paixões que passaram",
    classic: "Clássicos pessoais",
  },
  skippedTimes: (times, of) => `Pulada ${n(times)} de ${n(of)} vezes`,
  finishedTimes: (times, of) => `${n(times)} de ${n(of)} vezes`,
  playsOnDay: (plays, day) => `${n(plays)}× em ${day}`,
  playsInMonth: (plays, month) => `${n(plays)}× em ${month}`,
  playsInTwoMonths: (plays, first, second) => `${n(plays)}× em ${first} e ${second}`,
  playsInMonths: (plays, from, to) => `${n(plays)}× de ${from} a ${to}`,
  differentMonths: (months) => `Tocou em ${n(months)} meses diferentes`,
  noneTitle: "Nada por aqui ainda",
  noneMessage: "As músicas que você pula, repete ou sempre volta a ouvir aparecem aqui.",
};
