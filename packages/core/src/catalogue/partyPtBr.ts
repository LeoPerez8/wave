import type { partyEn } from "./partyEn.ts";
import { artistPtBr } from "./untaggedPtBr.ts";

export const partyPtBr: typeof partyEn = {
  queue: "Fila",
  name: "Seu nome (opcional)",
  join: "Entrar na festa",
  search: "Buscar música ou artista",
  searching: "Buscando…",
  suggestions: "Sugestões",
  results: "Resultados",
  nextSong: (title: string) => `A seguir: ${title}`,
  mine: "Seus pedidos",
  mineCount: (count: number) => `Seus pedidos · ${count}`,
  close: "Fechar",
  ask: "Pedir",
  askSong: (title: string) => `Pedir ${title}`,
  voteSong: (title: string) => `+1 em ${title}`,
  waiting: "Aguardando",
  queuedAt: (position: number) => `Na fila · ${position}ª`,
  startFailed: "Não foi possível iniciar a festa. Confira o Wi-Fi e tente novamente.",

  playing: "Tocando",
  played: "Tocou",
  missed: "Não entrou",
  limit: (count: number) =>
    `Você tem ${count === 1 ? "1 pedido" : `${count} pedidos`} aguardando. Espere uma resposta para pedir outra música.`,
  partyFull: "A lista de pedidos está cheia. Espere uma resposta e tente de novo.",
  cooldown: "Aguarde cinco segundos entre pedidos.",
  offline: "Sem conexão com a festa",
  retry:
    "Confira o Wi-Fi ou peça ao dono para ligar o roteador do celular. Nova tentativa em 10 s.",
  closed: "A festa acabou",
  invalid: "Este link não vale mais",
  scan: "Leia o QR da festa atual.",
  empty: "Nenhuma música encontrada",
  quota: "Busca no YouTube Music indisponível agora.",
  /** The request's own notification, with Decline and Approve. */
  notification: (name: string, title: string) => `Pedido de ${name}: ${title}`,
  intro: "Escolha uma música para tocar na festa.",
  slot: "Botões de Tocando agora",
  title: "Pedidos da festa",
  menuLine: "Convidados no seu Wi-Fi pedem músicas",
  startOnWifi: (network: string | null, ytMusic: boolean) =>
    `Quem estiver ${network === null ? "neste Wi-Fi" : `no Wi-Fi ${network}`} pode buscar na sua Biblioteca${ytMusic ? " e no YouTube Music" : ""} e pedir músicas.`,
  startOnHotspot: (ytMusic: boolean) =>
    `Quem estiver no roteador deste celular pode buscar na sua Biblioteca${ytMusic ? " e no YouTube Music" : ""} e pedir músicas.`,
  privacy: "Ninguém vê suas playlists, seu histórico ou seus arquivos.",
  noWifi:
    "Conecte o celular a um Wi-Fi ou ligue o roteador dele. Os convidados precisam estar na mesma rede.",
  approveEach: "Aprovar cada pedido",
  approveEachOn: "Você aprova cada um na fila",
  approveEachOff: "Os pedidos entram direto no A seguir",
  perGuest: "Pedidos por convidado",
  perGuestLine: "Aguardando ao mesmo tempo",
  cancel: "Cancelar",
  start: "Começar",
  pill: (waiting: number) =>
    `Festa · ${waiting === 0 ? "nenhum pedido" : waiting === 1 ? "1 pedido" : `${waiting} pedidos`}`,
  showQr: "Mostrar o QR",
  showCover: "Ver capa",
  qrLead: "Aponte a câmera para pedir músicas",
  qrLabel: (address: string) => `QR de ${address}`,
  copyLinkOnWifi: (network: string | null) =>
    `Copiar o link da festa para quem está ${network === null ? "neste Wi-Fi" : `no Wi-Fi ${network}`}`,
  copyLinkOnHotspot: "Copiar o link da festa para quem está no roteador deste celular",
  shareQr: "Compartilhar o QR e o link da festa",
  end: "Encerrar",
  endTitle: "Encerrar a festa?",
  endMessage: (waiting: number, approved: number) => {
    const dropped =
      waiting === 0
        ? ""
        : ` ${waiting === 1 ? "1 pedido aguardando vai ser descartado;" : `${waiting} pedidos aguardando vão ser descartados;`}`;
    const kept =
      approved === 0
        ? ""
        : ` ${waiting === 0 ? "A" : "a"}${approved === 1 ? " música aprovada continua" : `s ${approved} aprovadas continuam`} no A seguir.`;
    return `A página dos convidados para de funcionar.${dropped}${kept}`;
  },
  ended: (requested: number, played: number) =>
    `Festa encerrada · ${requested === 1 ? "1 pedido" : `${requested} pedidos`}, ${played} ${played === 1 ? "tocou" : "tocaram"}`,
  waitingHead: (waiting: number) => `Pedidos · ${waiting} aguardando`,
  requestedBy: (name: string) => `pedida por ${name}`,
  requestedByMore: (name: string, more: number) => `por ${name} +${more}`,
  /** A waiting request's line in the Queue: who asked (and how many joined), then the credit. */
  requestLine: (guest: string, more: number, credit: string) =>
    `${more === 0 ? guest : `${guest} +${more}`} · ${artistPtBr(credit)}`,
  playedAgo: (minutes: number) => `tocou há ${minutes} min`,
  ytMusic: "YouTube Music",
  decline: "Recusar",
  approve: "Aprovar",
  declineRequest: (title: string, name: string) => `Recusar ${title}, pedida por ${name}`,
  approveRequest: (title: string, name: string) => `Aprovar ${title}, pedida por ${name}`,
  guest: (number: number) => `Convidado ${number}`,
  requestedSong: (name: string) => `Pedida por ${name}`,
};
