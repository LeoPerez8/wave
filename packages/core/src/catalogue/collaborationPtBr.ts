import { formatNumber } from "../formatting.ts";
import { plural } from "../plural.ts";
import type { collaborationEn } from "./collaborationEn.ts";

const n = (count: number): string => formatNumber("pt-BR", count);

export const collaborationPtBr: typeof collaborationEn = {
  title: "Colaboração",
  membersButton: (count) =>
    `Colaboração, ${plural("pt-BR", count, { one: "1 membro", other: `${n(count)} membros` })}`,
  members: (count) => `Membros · ${n(count)}`,
  invited: (count) => `Convites pendentes · ${n(count)}`,
  invitePeople: "Convidar pessoas",
  invitedBy: (name) => `Convidado por ${name}`,
  invitedByYou: "Convidado por você",
  awaitingResponse: (invitedBy) => `Aguardando resposta · ${invitedBy}`,
  cancel: "Cancelar",
  cancelLabel: (name) => `Cancelar o convite de ${name}`,
  minutesLabel: (name, length) => `${name}, ${length} adicionados`,
  end: "Encerrar colaboração",
  leave: "Sair da playlist",

  inviteTitle: "Convidar",
  searchPlaceholder: "Buscar pelo nome",
  searchHint: "Busque pelo nome da conta Google.",
  noMatch: "Ninguém no Wave com esse nome.",
  invite: "Convidar",
  inviteLabel: (name) => `Convidar ${name}`,
  alreadyInvited: "Convidado",
  alreadyMember: "Membro",

  invites: (count) => `Convites · ${n(count)}`,
  viewInvite: "Ver",
  inviteLine: (name, songs) => `${name} te convidou · ${songs}`,
  decline: "Recusar",
  accept: "Aceitar",
  waiting: "Convites esperando",
  invitedYou: (name) => `${name} te convidou`,
  gone: "Este convite não vale mais",
  invitedYouTo: (name, playlist) => `${name} te convidou para ${playlist}`,
  invitedYouToPlaylist: (name) => `${name} te convidou para uma playlist`,
  notificationChannel: "Convites para playlists",
};
