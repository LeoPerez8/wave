import { formatNumber } from "../formatting.ts";
import { plural } from "../plural.ts";
import type { libraryHealthEn } from "./libraryHealthEn.ts";

const count = (n: number): string => formatNumber("pt-BR", n);
const songs = (n: number): string =>
  `${count(n)} ${plural("pt-BR", n, { one: "música", other: "músicas" })}`;

export const libraryHealthPtBr: typeof libraryHealthEn = {
  title: "Saúde da biblioteca",
  progress: "Corrigindo músicas · 342 de 784",
  result: "712 corrigidas · 72 não encontradas · 0 falharam",
  trash: (n) =>
    n === 1
      ? "Permitir que o Wave mova 1 arquivo para a lixeira?"
      : `Permitir que o Wave mova ${n} arquivos para a lixeira?`,
  merge: "Reproduções, favoritas e playlists passam para as cópias que ficam.",
  allow: "Permitir",
  deny: "Não permitir",
  keep: "Manter cópias escolhidas",
  menu: "Mais opções",
  summary: (percent, toSee) => `${percent}% em ordem · ${songs(toSee)} para ver`,
  allInOrder: "Tudo em ordem",
  waitingForScan: "Esperando a verificação",
  header: (total, percent) => `${songs(total)} · ${percent}% em ordem`,
  headerCounting: (total) => `${songs(total)} · Contando…`,
  headerAllInOrder: (total) => `${songs(total)} · tudo em ordem`,
  offline: "Sem conexão. Corrigir volta quando o celular estiver online.",
  problems: {
    cover: "Sem capa",
    genre: "Sem gênero",
    lyrics: "Sem letra",
    place: "Sem ano ou número da faixa",
    duplicates: "Duplicadas",
  },
  sources: {
    deezer: "Buscar no Deezer",
    lrclib: "Buscar no LRCLIB",
    bestCopy: "Manter a melhor cópia",
    none: "Nenhuma",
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
    "Toda música tem capa, gênero, letra, ano e número da faixa, e nenhuma tem dois arquivos.",
  left: "Deixadas como estão",
  leftCount: (n) => songs(n),
  undo: "Desfazer",
  listLine: {
    cover: (n, albums) =>
      `${songs(n)} em ${count(albums)} ${plural("pt-BR", albums, { one: "álbum", other: "álbuns" })}`,
    songs: (n) => songs(n),
    notFound: (n) => `${songs(n)} · nada encontrado`,
    duplicates: (n) =>
      `${count(n)} ${plural("pt-BR", n, { one: "música", other: "músicas" })} com mais de um arquivo`,
  },
  fixCount: (n) => `Corrigir ${count(n)}`,
  albumSongs: (n) => songs(n),
  leaveAsIs: "Deixar como está",
  leaveAlbumAsIs: "Deixar como está no álbum",
  leaveAlbumDetail: (n) => songs(n),
  keepBestInAll: "Manter a melhor em todas",
  stays: "Fica",
  goes: "Sai",
  plays: (n) => (n === 0 ? "nenhuma reprodução" : `${count(n)}×`),
  favorite: "favorita",
  inPlaylist: (name) => `em ${name}`,
  resolved: (n, size) =>
    `${count(n)} ${plural("pt-BR", n, { one: "duplicada resolvida", other: "duplicadas resolvidas" })} · ${size} liberados`,
  nothingDeleted: "Nenhum arquivo foi apagado",
};
