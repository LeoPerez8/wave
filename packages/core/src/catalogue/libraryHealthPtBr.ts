import { formatNumber } from "../formatting.ts";
import { plural } from "../plural.ts";
import type { libraryHealthEn } from "./libraryHealthEn.ts";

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
  headerCounting: (total) => (total === null ? "Contando…" : `${songs(total)} · Contando…`),
  offline: "Sem conexão. Corrigir volta quando o celular estiver online.",
  problems: {
    cover: "Sem capa",
    genre: "Sem gênero",
    lyrics: "Sem letra",
    place: "Sem ano ou faixa",
    duplicates: "Duplicadas",
    videos: "Videoclipes",
  },
  sources: {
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
  actions: {
    fix: "Corrigir",
    see: "Ver",
    retry: "De novo",
  },
  fixAll: (n) => `Corrigir ${songs(n)}`,
  fixAllNote: "Capa, gênero, ano e número da faixa vêm do Deezer, letra vem do LRCLIB.",
  cancel: "Cancelar",
  lookupsOff: "Corrigir precisa de Corrigir músicas online, desligado em Letras e tags.",
  turnOn: "Ligar",
  allInOrderLine:
    "Toda música tem capa, gênero, letra, ano e número da faixa, nenhuma tem dois arquivos e nenhuma é um videoclipe no lugar da música.",
  left: "Deixadas como estão",
  leftCount: (n) => songs(n),
  undo: "Desfazer",
  undoFor: (title) => `Desfazer Deixar como está de “${title}”`,
  leftLine: (problems, artist) =>
    [...problems.map((problem) => libraryHealthPtBr.problems[problem]), artist].join(" · "),
  listLine: {
    cover: (n, albums) =>
      `${songs(n)} em ${count(albums)} ${plural("pt-BR", albums, { one: "álbum", other: "álbuns" })}`,
    songs: (n) => songs(n),
    notFound: (n) => `${songs(n)} · nada encontrado`,
    duplicates: (n) =>
      `${count(n)} ${plural("pt-BR", n, { one: "música", other: "músicas" })} com mais de um arquivo`,
  },
  fixCount: (n) => `Corrigir ${count(n)}`,
  albumLine: (artist, n) => `${artist} · ${songs(n)}`,
  leaveAsIs: "Deixar como está",
  leaveAlbumAsIs: "Deixar como está no álbum",
  mergeNote:
    "A cópia que fica leva as reproduções, a favorita e as playlists das outras. As outras vão para a lixeira.",
  keepBestInAll: "Manter a melhor em todas",
  keepChosen: "Manter estas cópias",
  stays: "Fica",
  goes: "Sai",
  copyLine: (format, kbps, size) =>
    [format, kbps === null ? null : `${count(kbps)} kbps`, size].filter(Boolean).join(" · "),
  plays: (n) =>
    n === 0
      ? "Nenhuma reprodução"
      : `${count(n)} ${plural("pt-BR", n, { one: "reprodução", other: "reproduções" })}`,
  favorite: "favorita",
  inPlaylist: (name) => `em ${name}`,
  keepThisInstead: "Mantém esta cópia no lugar",
  resolved: (n, size) =>
    `${count(n)} ${plural("pt-BR", n, { one: "duplicada resolvida", other: "duplicadas resolvidas" })} · ${size} liberados`,
  nothingDeleted: "Nenhum arquivo foi apagado",
  marksFull: "O Wave não consegue guardar mais músicas deixadas como estão.",
  videos: {
    listLine: (n) =>
      `${count(n)} ${plural("pt-BR", n, { one: "videoclipe", other: "videoclipes" })} · original encontrada`,
    note: "O Wave baixa a original (no Soulseek com Baixar na melhor qualidade ligado, senão no YouTube Music), passa para ela as reproduções, a favorita e as playlists do videoclipe e manda o videoclipe para a lixeira.",
    line: (artist, video, original) => `${artist} · videoclipe ${video} · original ${original}`,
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
    count: (n) => songs(n),
    note: "Entradas de playlist que tocavam um videoclipe agora tocam a original da música. Desfazer traz o videoclipe de volta, e ele não é trocado de novo.",
    line: (artist, playlist) => `${artist} · ${playlist}`,
    undoFor: (title) => `Desfazer a troca de “${title}”`,
  },
};
