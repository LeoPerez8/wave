import { formatNumber } from "../formatting.ts";
import { plural } from "../plural.ts";
import type { libraryHealthEn } from "./libraryHealthEn.ts";
import { artistPtBr } from "./untaggedPtBr.ts";

const count = (n: number): string => formatNumber("pt-BR", n);
const songs = (n: number): string =>
  `${count(n)} ${plural("pt-BR", n, { one: "música", other: "músicas" })}`;

export const libraryHealthPtBr: typeof libraryHealthEn = {
  title: "Saúde da biblioteca",
  summary: (percent, toSee) => `${percent}% em ordem · ${songs(toSee)} para ver`,
  allInOrder: "Tudo em ordem",
  waitingForScan: "Esperando a verificação",
  header: (total, percent) => `${songs(total)} · ${percent}% em ordem`,
  headerTotal: (total) => songs(total),
  fixedHere: (n) =>
    `${songs(n)} ${plural("pt-BR", n, { one: "corrigida", other: "corrigidas" })} neste aparelho`,
  fixedAlone: (n) => `O Wave corrigiu ${songs(n)} sem você pedir nesta semana`,
  headerCounting: (total) => (total === null ? "Contando…" : `${songs(total)} · Contando…`),
  offline: "Sem conexão. Corrigir volta quando o celular estiver online.",
  problems: {
    cover: "Sem capa",
    genre: "Gêneros para atualizar",
    lyrics: "Sem letra",
    place: "Sem ano ou faixa",
    duplicates: "Duplicadas",
    videos: "Videoclipes",
  },
  sections: { automatic: "Correções automáticas", manual: "Decisões manuais" },
  clearCategories: (n) =>
    `${count(n)} ${plural("pt-BR", n, { one: "categoria em ordem", other: "categorias em ordem" })}`,
  expandClear: "Mostrar categorias em ordem",
  collapseClear: "Ocultar categorias em ordem",
  sources: {
    genres: "Last.fm, iTunes, Deezer",
    deezer: "Buscar no Deezer",
    lrclib: "Buscar no LRCLIB",
    bestCopy: "Manter a melhor cópia",
    swap: "Trocar pela original",
    swapping: "Trocando…",
    none: "Nenhuma",
    noneVideos: "Nenhum",
    notFound: "Não encontradas",
    fixing: "Corrigindo…",
    queued: "Na fila",
    stopped: (service) => `Parou: o ${service} não respondeu`,
  },
  repair: {
    fixing: (done, total, time) =>
      [`Corrigindo · ${count(done)} de ${count(total)}`, time].filter(Boolean).join(" · "),
    done: (n, time) =>
      [`${count(n)} ${plural("pt-BR", n, { one: "pronta", other: "prontas" })}`, time]
        .filter(Boolean)
        .join(" · "),
    notFound: (done, total, left) =>
      `${count(done)} de ${count(total)} · ${count(left)} ${plural("pt-BR", left, { one: "não encontrada", other: "não encontradas" })}`,
    failed: (done, total, failed) =>
      `${count(done)} de ${count(total)} · ${count(failed)} ${plural("pt-BR", failed, { one: "falhou", other: "falharam" })}`,
    stopped: (done, total) => `Parou em ${count(done)} de ${count(total)}`,
    tryAgain: "Tenta estas músicas de novo",
  },
  actions: {
    fix: "Corrigir",
    see: "Ver",
    retry: "De novo",
  },
  fixAll: (n) => `Corrigir ${songs(n)}`,
  cancel: "Cancelar",
  lookupsOff: "Ative “Corrigir músicas online” para buscar os dados que faltam.",
  turnOn: "Ligar",
  allInOrderLine:
    "Toda música tem capa, gênero, letra, ano e número da faixa, nenhuma tem dois arquivos e nenhuma é um videoclipe no lugar da música.",
  left: "Deixadas como estão",
  leftCount: (n) => songs(n),
  undo: "Desfazer",
  undoFor: (title) => `Desfazer Deixar como está de “${title}”`,
  leftLine: (problems, artist) =>
    [...problems.map((problem) => libraryHealthPtBr.problems[problem]), artistPtBr(artist)].join(
      " · ",
    ),
  listLine: {
    cover: (n, albums) =>
      `${songs(n)} em ${count(albums)} ${plural("pt-BR", albums, { one: "álbum", other: "álbuns" })}`,
    songs: (n) => songs(n),
    notFound: (n) => `${songs(n)} · nada encontrado`,
    duplicates: (n) =>
      `${count(n)} ${plural("pt-BR", n, { one: "música", other: "músicas" })} com mais de um arquivo`,
  },
  fixCount: (n) => `Corrigir ${count(n)}`,
  albumLine: (artist, n) => `${artistPtBr(artist)} · ${songs(n)}`,
  leaveAsIs: "Deixar como está",
  leaveAlbumAsIs: "Deixar como está no álbum",
  mergeNote:
    "Escolha a cópia que fica. Depois da confirmação, ela leva as reproduções, a favorita e as playlists das outras; os outros arquivos vão para a lixeira do Android.",
  keepCopies: (groups, chosen) => {
    if (groups === 1) return "Manter a cópia escolhida";
    return chosen ? "Manter as escolhas em todas" : "Manter a melhor em todas";
  },
  stays: "Fica",
  goes: "Sai",
  selectCopyToKeep: (title, format) => `Selecionar a cópia ${format} de ${title} para manter`,
  copyAlreadySelected:
    "Esta cópia está selecionada para ficar. Confirme abaixo para resolver as duplicadas.",
  copyWillBeKept:
    "Seleciona esta cópia para ficar. Nenhum arquivo é apagado antes da confirmação abaixo.",
  copyLabel: "Cópia",
  compareCopies: "Deslize para o lado para comparar todas as cópias.",
  formatLabel: "Formato",
  qualityLabel: "Qualidade",
  sizeLabel: "Tamanho",
  playsLabel: "Reproduções",
  favoriteLabel: "Favorita",
  playlistsLabel: "Playlists",
  favorite: "Sim",
  notFavorite: "Não",
  noPlaylists: "Nenhuma",
  unknown: "Desconhecida",
  copyLine: (format, kbps, size) =>
    [format, kbps === null ? null : `${count(kbps)} kbps`, size].filter(Boolean).join(" · "),
  plays: (n) =>
    n === 0
      ? "Nenhuma reprodução"
      : `${count(n)} ${plural("pt-BR", n, { one: "reprodução", other: "reproduções" })}`,
  inPlaylist: (name) => `em ${name}`,
  resolved: (n, size) =>
    `${count(n)} ${plural("pt-BR", n, { one: "duplicada resolvida", other: "duplicadas resolvidas" })} · ${size} liberados`,
  nothingDeleted: "Nenhum arquivo foi apagado",
  marksFull: "O Wave não consegue guardar mais músicas deixadas como estão.",
  playlists: {
    title: "Playlists",
    line: (entries, playlists) =>
      `${songs(entries)} em ${count(playlists)} ${plural("pt-BR", playlists, { one: "playlist", other: "playlists" })}`,
    problems: {
      notFound: "Não encontradas",
      unavailable: "Indisponíveis",
      repeated: "Repetidas",
      onlineOnly: "Só tocam online",
    },
    sources: {
      searchAgain: "Buscar de novo ou tirar",
      otherVersion: "Buscar outra versão",
      keepOne: "Manter uma",
      download: (size) => `Baixar · cerca de ${size}`,
      none: "Nenhuma",
      ytMusicOff: "YT Music desligado",
    },
    actions: {
      searchAgain: "Buscar",
      find: "Buscar",
      see: "Ver",
      download: "Baixar",
    },
    entryLine: (artist, playlist) => `${artistPtBr(artist)} · ${playlist}`,
    remove: "Tirar",
    removeFor: (title, playlist) => `Tirar “${title}” de ${playlist}`,
    searchAllAgain: (n) => `Buscar ${count(n)} de novo`,
    findAll: (n) => `Buscar ${count(n)}`,
    listLine: {
      notFound: (n) =>
        n === 0
          ? "Todas as músicas encontradas online"
          : `${songs(n)} não ${plural("pt-BR", n, { one: "encontrada", other: "encontradas" })} online`,
      unavailable: (n) => `${n === 0 ? "Nenhuma música" : songs(n)} cujo vídeo saiu do YouTube`,
      repeated: (n) => `${n === 0 ? "Nenhuma música" : songs(n)} mais de uma vez na mesma playlist`,
      onlineOnly: (n, playlists) =>
        n === 0
          ? "Nenhuma música só toca online"
          : `${songs(n)} em ${count(playlists)} ${plural("pt-BR", playlists, { one: "playlist", other: "playlists" })}`,
    },
    repeatedLine: (times, playlist) => `${count(times)} vezes em ${playlist}`,
    keepOne: "Manter uma",
    keepOneFor: (title, playlist) => `Manter uma “${title}” em ${playlist}`,
    keepOneInAll: "Manter uma em todas",
    repeatsRemoved: (n) =>
      `${count(n)} ${plural("pt-BR", n, { one: "repetição tirada", other: "repetições tiradas" })}`,
    playlistLine: (n, size) => `${songs(n)} · cerca de ${size}`,
    downloadFor: (playlist) => `Baixar ${playlist}`,
    downloadAll: (size) => `Baixar todas · cerca de ${size}`,
  },
  videos: {
    listLine: (n) =>
      n === 0
        ? "Nenhum videoclipe com a original encontrada"
        : `${count(n)} ${plural("pt-BR", n, { one: "videoclipe", other: "videoclipes" })} · original encontrada`,
    note: "O Wave baixa a original direto do YouTube Music, passa para ela as reproduções, a favorita e as playlists do videoclipe e manda o videoclipe para a lixeira.",
    line: (artist, video, original) =>
      `${artistPtBr(artist)} · videoclipe ${video} · original ${original}`,
    swap: "Trocar",
    swapFor: (title) => `Trocar “${title}” pela original`,
    swapAll: (n) => `Trocar ${count(n)} pela original`,
    progress: (done, total) => `Trocando… ${count(done)} de ${count(total)}`,
    downloading: "Baixando a original…",
    queued: "Na fila",
    swapped: (n) =>
      `${count(n)} ${plural("pt-BR", n, { one: "videoclipe trocado", other: "videoclipes trocados" })} pela original`,
    nothingSwapped: "Nenhum videoclipe foi trocado",
  },
  swapped: {
    title: "Trocadas sozinhas",
    count: (n) => (n === 0 ? "Nenhuma música" : songs(n)),
    note: "Entradas de playlist que tocavam um videoclipe agora tocam a original da música. Desfazer traz o videoclipe de volta, e ele não é trocado de novo.",
    line: (artist, playlist) => `${artistPtBr(artist)} · ${playlist}`,
    undoFor: (title) => `Desfazer a troca de “${title}”`,
  },
  genreUpdates: {
    title: "Gêneros atualizados",
    note: "O Wave achou um gênero que combina mais com estas músicas. Desfazer traz o gênero antigo de volta, e o Wave não o troca de novo.",
    becomes: (after) => ` → ${after}`,
    artist: (artist) => ` · ${artistPtBr(artist)}`,
    undoFor: (title) => `Desfazer a troca de gênero de “${title}”`,
    couldntUndo: "Não foi possível trazer o gênero antigo de volta",
  },
};
