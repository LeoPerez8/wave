import { formatNumber } from "../formatting.ts";
import type { listeningHistoryEn } from "./listeningHistoryEn.ts";

export const listeningHistoryPtBr: typeof listeningHistoryEn = {
  today: "Hoje",
  yesterday: "Ontem",
  empty: "Nenhum histórico de ouvidas ainda.",
  failed: "Não foi possível carregar o histórico de ouvidas.",
  tryAgain: "Tentar novamente",
  unknownSong: "Música desconhecida",
  goToMoment: "Ir para este momento",
  goTo: "Ir para",
  previousMonth: "Mês anterior",
  nextMonth: "Próximo mês",
  goToMonth: (day) => `${day}, ir para um mês`,
  timeColumn: "Hora",
  playsRemoved: (count) =>
    count === 1 ? "Reprodução removida" : `${formatNumber("pt-BR", count)} reproduções removidas`,
  couldntRemove: (count) =>
    count === 1
      ? "Não foi possível remover a reprodução"
      : "Não foi possível remover as reproduções",
  couldntRestore: (count) =>
    count === 1
      ? "Não foi possível trazer a reprodução de volta"
      : "Não foi possível trazer as reproduções de volta",
};
