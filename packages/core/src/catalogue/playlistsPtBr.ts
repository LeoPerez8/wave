import { formatNumber } from "../formatting.ts";
import { plural } from "../plural.ts";
import type { playlistsEn } from "./playlistsEn.ts";

const n = (count: number): string => formatNumber("pt-BR", count);

const MONTHS = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

const songs = (count: number): string =>
  plural("pt-BR", count, {
    zero: "Nenhuma música",
    one: `${n(count)} música`,
    other: `${n(count)} músicas`,
  });

/** "1 música" without the zero form, where a count follows another word. */
const counted = (count: number): string =>
  plural("pt-BR", count, { one: `${n(count)} música`, other: `${n(count)} músicas` });

export const playlistsPtBr: typeof playlistsEn = {
  restore: "Restaurar",
  removeFromGraveyard: "Remover do Cemitério",
  emptyGraveyard: "Esvaziar Cemitério",
  emptyGraveyardQuestion: "Esvaziar Cemitério?",
  emptyGraveyardMessage: "Esquecer todas as músicas removidas? Sua playlist fica como está.",
  couldntForget: "Não foi possível remover as músicas do Cemitério",
  removedFromGraveyard: "Removida do Cemitério",
  graveyardEmptied: "Cemitério esvaziado",
  graveyard: "Cemitério",
  removedOn: (date: string): string => `Removida em ${date}`,
  timeline: "Linha do tempo",
  timelineChanges: "Alterações",
  timelineRemoved: "Removidas",
  timelineEndOfDay: "Fim do dia",
  timelineBefore: "Antes",
  timelineAfter: "Depois",
  timelineSaveCopy: "Salvar cópia",
  timelineRecover: "Recuperar",
  timelineRecoverSelected: "Recuperar selecionadas",
  timelineHide: "Ocultar",
  timelineUnhide: "Reexibir",
  timelineNoChanges: "Nenhuma alteração na playlist",
  timelineSearch: "Buscar alterações",
  timelineCalendar: "Escolher um dia",
  timelineAllDays: "Todos os dias",
  timelineHiddenRemovals: "Remoções ocultas",
  timelineVersion: "Versão da playlist",
  timelinePlay: "Tocar",
  timelineNoSongs: "Nenhuma música nesta versão",
  timelineCopySuffix: "cópia",
  timelineSelectSong: (title: string): string => `Selecionar ${title} para recuperar`,
  timelineLegacy: "Remoção antiga · sem versões salvas",
  timelineUnavailable: "Indisponível",
  timelineHidden: "Alteração ocultada",
  timelineKinds: {
    add: "Adicionadas",
    remove: "Removidas",
    recover: "Recuperadas",
    move: "Movidas",
  },

  releaseNoticeTitle: "Buscar datas de lançamento",
  releaseNotice:
    "O Wave envia títulos e artistas ao Deezer e ao MusicBrainz, e os ISRCs das gravações ao MusicBrainz, para buscar as primeiras datas de lançamento. A busca segue a opção Buscar online enquanto o YT Music está ativado, para músicas da Biblioteca e músicas do YT Music em playlists. Ordenar uma playlist por data de lançamento também busca as datas de suas músicas. As primeiras datas encontradas são salvas na Biblioteca e nos arquivos sem data original.",
  releaseProgress: (done: number, total: number): string =>
    `Buscando datas de lançamento: ${n(done)} de ${n(total)}`,
  releaseOffline: "Busca de datas pausada: sem conexão ou serviço indisponível",
  releaseDate: (year, month, day) =>
    month === null
      ? String(year)
      : day === null
        ? `${MONTHS[month - 1]} de ${year}`
        : `${day === 1 ? "1º" : day} de ${MONTHS[month - 1]} de ${year}`,
  releaseDateTitle: "Data de lançamento",
  releaseDateYear: "Ano",
  releaseDateMonth: "Mês",
  releaseDateDay: "Dia",
  releaseDateHint: "Só o ano, ou com o mês, ou a data completa.",
  releaseDateImpossible: "Essa data não existe, ou ainda não chegou.",
  releaseDateSave: "Salvar",
  releaseDateClear: "Limpar",
  releaseDateCleared: "Data removida",
  releaseDateFull: "O Wave não consegue guardar mais datas de lançamento digitadas.",
  sortsFull: "O Wave não consegue guardar a ordem desta playlist na sua conta Wave.",
  releaseDateCouldntSave: "Não foi possível salvar a data de lançamento.",
  releaseDateNotInFile: "Salva no Wave, mas o arquivo da música não aceitou a data.",
  defaultName: "Nova playlist",
  newPlaylist: "Nova playlist",
  newPlaylistTitle: "Nova playlist",
  create: "Criar",
  renamePlaylist: "Renomear playlist",
  rename: "Renomear",
  playlistName: "Nome da playlist",
  cancel: "Cancelar",
  nameEmpty: "Dê um nome à playlist.",
  nameTaken: "Outra playlist já tem esse nome.",
  nameTooLong: "O nome pode ter até 100 caracteres.",
  addToPlaylist: "Adicionar à playlist",
  addSongs: "Adicionar músicas",
  addedToPlaylist: (playlist: string): string => `Adicionada à ${playlist}`,
  created: (name: string): string => `${name} criada`,
  couldntList: "Não foi possível listar as playlists",
  couldntAdd: "Não foi possível adicionar à playlist",
  couldntUndoAdd: "Não foi possível remover da playlist",
  couldntCreate: "Não foi possível criar a playlist",
  couldntRename: "Não foi possível renomear a playlist",
  couldntChangeImage: "Não foi possível alterar a imagem",
  couldntAdjustImage: "Não foi possível ajustar a imagem",
  couldntRemoveImage: "Não foi possível remover a imagem",
  imageRemoved: "Imagem removida",
  playlistReplaced: "Músicas substituídas",
  couldntDelete: (count: number): string =>
    count === 1 ? "Não foi possível apagar a playlist" : "Não foi possível apagar as playlists",
  playlistActions: "Ações da playlist",
  playlistImage: "Imagem da playlist",
  statusDetails: "Detalhes do status da playlist",
  noSongsYet: "Nenhuma música ainda",
  addSongsHint: "Toque e segure uma música, um álbum ou um artista e escolha Adicionar à playlist.",
  deleted: "Ela foi apagada.",
  noPlaylists: "Nenhuma playlist",
  personalTab: "Pessoais",
  smartTab: "Inteligentes",
  noSmartPlaylists: "As playlists inteligentes aparecem aqui quando têm músicas.",
  playlistCount: (count: number): string =>
    plural("pt-BR", count, {
      zero: "Nenhuma playlist",
      one: `${n(count)} playlist`,
      other: `${n(count)} playlists`,
    }),
  importPlaylists: "Importar playlists",
  moveUp: "Mover para cima",
  moveDown: "Mover para baixo",
  pinned: "Fixada",
  removed: (count: number): string =>
    plural("pt-BR", count, {
      one: "Música removida da playlist",
      other: `${n(count)} músicas removidas da playlist`,
    }),
  undo: "Desfazer",
  couldntRestore: "Não foi possível restaurar as músicas",
  playlistsDeleted: (count: number): string =>
    plural("pt-BR", count, { one: "Playlist apagada", other: `${n(count)} playlists apagadas` }),
  couldntRestorePlaylists: (count: number): string =>
    count === 1
      ? "Não foi possível restaurar a playlist"
      : "Não foi possível restaurar as playlists",
  songs,
  presence: {
    alreadyHere: "Já está aqui",
    allAlreadyHere: "Todas já estão aqui",
    someAlreadyHere: (present, total) =>
      plural("pt-BR", present, {
        zero: `${n(present)} de ${n(total)} já estão aqui`,
        one: `${n(present)} de ${n(total)} já está aqui`,
        other: `${n(present)} de ${n(total)} já estão aqui`,
      }),
    adds: (count) => `+${n(count)}`,
    someAlreadyHereSpoken: (present, total) =>
      plural("pt-BR", present, {
        zero: `${n(present)} de ${n(total)} já estão aqui, adiciona ${n(total - present)}`,
        one: `${n(present)} de ${n(total)} já está aqui, adiciona ${n(total - present)}`,
        other: `${n(present)} de ${n(total)} já estão aqui, adiciona ${n(total - present)}`,
      }),
  },
  unavailable: (count: number): string =>
    plural("pt-BR", count, {
      one: `${n(count)} indisponível`,
      other: `${n(count)} indisponíveis`,
    }),
  noSongsToAdd: "Nenhuma música para adicionar",
  alreadyIn: (playlist: string): string => `Já está em ${playlist}`,
  allAlreadyIn: (count: number, playlist: string): string =>
    `As ${n(count)} músicas já estão em ${playlist}`,
  added: (count: number, playlist: string): string =>
    `${counted(count)} ${count === 1 ? "adicionada" : "adicionadas"} a ${playlist}`,
  someAlreadyIn: (count: number): string =>
    plural("pt-BR", count, {
      one: `${n(count)} já estava nela`,
      other: `${n(count)} já estavam nela`,
    }),
  deleteOne: (name: string): string => `Apagar ${name}?`,
  deleteMany: (count: number): string => `Apagar ${n(count)} playlists?`,
  itsSongsStay: "As músicas dela continuam na sua Biblioteca.",
  theirSongsStay: "As músicas delas continuam na sua Biblioteca.",
  delete: "Apagar",
  showAs: "Mostrar playlists como",
  chooseLayout: "Escolher como as playlists aparecem",
  showAndSort: "Mostrar e ordenar playlists",
  layouts: { list: "Lista", grid: "Grade", large: "Cartões grandes" },
  sortBy: "Ordenar por",
  sorts: {
    name: "Nome",
    added: "Adicionadas recentemente",
    played: "Tocadas recentemente",
    custom: "Personalizada",
  },
  goToSuggestions: "Ir para sugestões",
  recommendedSongs: "Músicas recomendadas",
  loading: "Carregando…",
  loadingRecommended: "Carregando músicas recomendadas",
  loadingAnother: "Carregando outra recomendação",
  tryAgain: "Tentar novamente",
  refreshRecommendations: "Atualizar",
  addRecommendation: (title: string): string => `Adicionar ${title} à playlist`,
  dismissRecommendation: (title: string): string => `Dispensar a recomendação ${title}`,
  adding: (title: string): string => `Adicionando ${title}`,
  dismissing: (title: string): string => `Dispensando ${title}`,
  addedSong: (title: string): string => `${title} adicionada à playlist.`,
  dismissedSong: (title: string): string => `${title} dispensada.`,
  couldntAddSong: (title: string): string =>
    `Não foi possível adicionar ${title}. Tente novamente.`,
  couldntDismissSong: (title: string): string =>
    `Não foi possível dispensar ${title}. Tente novamente.`,
  next: (title: string): string => `Próxima recomendação: ${title}.`,
  couldntLoadAnother: "Não foi possível carregar outra recomendação.",
  noMoreMatching: "Nenhuma outra música combina no momento.",
  recommendationsUpdated: "Recomendações atualizadas.",
  savedButNoAnother: "Sua escolha foi salva. Não foi possível carregar outra recomendação.",
  couldntSaveChoice: "Não foi possível salvar sua escolha. Tente a ação da música de novo.",
  couldntLoadRecommendations: "Não foi possível carregar as recomendações. Tente novamente.",
  addSongsForRecommendations: "Adicione músicas para receber recomendações para esta playlist.",
};
