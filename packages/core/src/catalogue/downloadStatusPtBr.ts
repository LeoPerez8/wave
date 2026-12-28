import { formatNumber } from "../formatting.ts";
import { plural } from "../plural.ts";
import type { downloadStatusEn } from "./downloadStatusEn.ts";

export const downloadStatusPtBr: typeof downloadStatusEn = {
  queued: "Aguardando download",
  validating: "Verificando o download",
  downloading: "Baixando",
  downloadingPercent: (percent) => `Baixando · ${percent}%`,
  saving: "Salvando na Biblioteca",
  done: "Na Biblioteca",
  failures: {
    offline: "O download falhou: offline",
    failed: "O download falhou",
    timedOut: "O download falhou",
    noFolder: "O download falhou: nenhuma pasta de música",
    storage: "O download falhou: não foi possível salvar o arquivo",
    account: "O download falhou",
    accountRejected: "O download falhou",
    unreachable: "O download falhou",
    unavailable: "O download falhou",
    noSource: "Ative YT Music em Ajustes",
    ytUnavailable: "Esta música não está disponível no YouTube Music",
    notFound: "Não encontrada online",
  },
  youtubePaused: (minutes) =>
    `Pausado: o YouTube está limitando os downloads. Próxima tentativa em ${formatNumber("pt-BR", minutes)} min`,
  downloadingCount: (n) => `${formatNumber("pt-BR", n)} baixando`,
  savingCount: (n) => `${formatNumber("pt-BR", n)} salvando`,
  waitingCount: (n) => `${formatNumber("pt-BR", n)} aguardando`,
  waitingForWifi: "Aguardando Wi-Fi",
  waitingForWifiCount: (n) =>
    `Aguardando Wi-Fi · ${formatNumber("pt-BR", n)} ${plural("pt-BR", n, { one: "música", other: "músicas" })}`,
  failureCount: (n: number) =>
    `${formatNumber("pt-BR", n)} ${plural("pt-BR", n, { one: "falha", other: "falhas" })}`,
  failedSongs: (n) =>
    `${formatNumber("pt-BR", n)} ${plural("pt-BR", n, { one: "música falhou", other: "músicas falharam" })}`,
};
