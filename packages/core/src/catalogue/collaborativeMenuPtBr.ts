import { formatNumber } from "../formatting.ts";
import { plural } from "../plural.ts";
import type { collaborativeMenuEn } from "./collaborativeMenuEn.ts";

const n = (count: number): string => formatNumber("pt-BR", count);

const othersKeepACopy = (count: number): string =>
  plural("pt-BR", count, {
    one: "O outro membro fica com uma cópia.",
    other: `Os ${n(count)} outros membros ficam com uma cópia.`,
  });

export const collaborativeMenuPtBr: typeof collaborativeMenuEn = {
  makeTitle: (name) => `Tornar “${name}” colaborativa?`,
  makeMessage:
    "Os membros poderão adicionar, remover e reordenar músicas, mudar o nome e convidar pessoas. Só você remove membros, encerra a colaboração e apaga a playlist.",
  makeAction: "Tornar colaborativa",
  signInTitle: "Inicie sessão na conta Wave",
  signInMessage:
    "Playlists colaborativas usam a conta Wave. Inicie sessão e depois torne a playlist colaborativa.",
  signIn: "Iniciar sessão",

  leaveTitle: (name) => `Sair de “${name}”?`,
  leaveMessage:
    "A playlist sai da sua Biblioteca. As músicas que você adicionou continuam para os outros.",
  leave: "Sair",
  removeTitle: (name) => (name === null ? "Remover este membro?" : `Remover ${name}?`),
  removeMessage: "A pessoa fica com uma cópia só dela.",
  remove: "Remover",
  endTitle: "Encerrar a colaboração?",
  endMessage: (others) =>
    others === 0
      ? "A playlist volta a ser só sua."
      : `A playlist volta a ser só sua. ${othersKeepACopy(others)}`,
  end: "Encerrar",
  deleteMessage: (others) => `Ela é apagada para você. ${othersKeepACopy(others)}`,

  owner: "Dono",
  you: "Você",
  collaborator: "Colaborador",
  ownerAndYou: "Dono · você",
  memberActions: "Ações do membro",
  noName: "Sem nome",

  failed: {
    make: "Não foi possível tornar a playlist colaborativa",
    sendInvite: "Não foi possível enviar o convite",
    cancelInvite: "Não foi possível cancelar o convite",
    remove: "Não foi possível remover o membro",
    end: "Não foi possível encerrar a colaboração",
    leave: "Não foi possível sair da playlist",
    accept: "Não foi possível aceitar o convite",
    decline: "Não foi possível recusar o convite",
  },
  why: {
    offline: "Você está offline. Tente novamente quando estiver online.",
    notMember: "Esta playlist não é mais colaborativa, ou você não faz mais parte dela.",
    notOwner: "Só o dono pode fazer isso.",
    ownerCannotLeave: "O dono não pode sair da playlist. Encerre a colaboração.",
    deleted: "O dono apagou esta playlist.",
    notFound: "A playlist ou o membro não está mais lá.",
    taken: "Esta playlist não pode ser tornada colaborativa.",
    alreadyMember: "Essa pessoa já está na playlist.",
    alreadyInvited: "Essa pessoa já tem um convite para esta playlist.",
    notInviter: "Só quem enviou o convite, ou o dono, pode cancelá-lo.",
    noInvite: "Este convite não vale mais.",
    full: "A conta Wave chegou a um limite das playlists colaborativas.",
    failed: "Algo deu errado. Tente novamente mais tarde.",
  },
};
