import type { PeriodUnit as Unit } from "../smartRuleKinds.ts";
import type { smartRulesEn } from "./smartRulesEn.ts";
import { namePtBr } from "./untaggedPtBr.ts";
import { smartSongRulesPtBr } from "./smartSongRulesPtBr.ts";

const NOMES: Readonly<Record<Unit, readonly [string, string]>> = {
  day: ["dia", "dias"],
  week: ["semana", "semanas"],
  month: ["mês", "meses"],
  year: ["ano", "anos"],
};

/** "1 semana", "3 meses", "30 dias": um período, junto. */
const periodo = (count: number, unit: Unit): string =>
  `${count}\u00a0${NOMES[unit][count === 1 ? 0 : 1]}`;

/** "na última semana", "no último mês", "nas últimas 2 semanas", "nos últimos 30 dias". */
const ultimos = (count: number, unit: Unit): string => {
  const feminino = unit === "week";
  if (count === 1) return feminino ? "na última semana" : `no último ${NOMES[unit][0]}`;
  return `${feminino ? "nas últimas" : "nos últimos"} ${periodo(count, unit)}`;
};

export const smartRulesPtBr: typeof smartRulesEn = {
  editRules: "Editar regras",
  restoreOriginal: "Voltar ao original",
  lineHint: "Mostra os critérios",
  showCriteria: "Ver critérios",
  hideCriteria: "Ocultar critérios",
  cancel: "Cancelar",
  save: "Salvar",
  matchLead: "Entram as músicas que atendem a",
  match: { all: "Todas as regras", any: "Qualquer uma" },
  addRule: "Adicionar regra",
  limit: "Limite",
  noLimit: "Sem limite",
  keep: {
    mostPlayed: "Mais tocadas",
    leastPlayed: "Menos tocadas",
    newestAdded: "Adicionadas mais recentemente",
    playedLongestAgo: "Tocadas há mais tempo",
    random: "Aleatórias",
  },
  keepLead: "Ficam as",
  limitCount: (count) => `${count}`,
  limitValue: (count, keep) => `${count} · ${keep}`,
  now: (songs) => `Agora: ${songs}`,
  removeRule: (field) => `Remover a regra ${field}`,
  leave: {
    title: "Descartar as alterações?",
    message: "As regras ficam como estavam.",
    discard: "Descartar",
    keepEditing: "Continuar editando",
  },
  groups: { song: "A música", listening: "Seu uso" },
  fields: {
    genre: "Gênero",
    artist: "Artista",
    album: "Álbum",
    released: "Data de lançamento",
    duration: "Duração",
    quality: "Qualidade do arquivo",
    favorite: "Favorita",
    plays: "Reproduções",
    lastPlayed: "Última reprodução",
    added: "Data de adição",
  },
  favorite: {
    is: "Sim",
    isNot: "Não",
    choose: { is: "É favorita", isNot: "Não é favorita" },
  },
  ops: {
    lastPlayed: { moreThan: "Há mais de", inTheLast: "Nos últimos", never: "Nunca tocada" },
    added: { inTheLast: "Nos últimos", moreThan: "Há mais de" },
    list: { is: "É", isNot: "Não é" },
  },
  listed: (names, more) => {
    // An untagged song's artist or album, in a genre, artist or album rule.
    const shown = names.map(namePtBr).join(", ");
    return more === 0 ? shown : `${shown} e mais ${more}`;
  },
  period: periodo,
  value: {
    moreThan: (count, unit) => `há mais de ${periodo(count, unit)}`,
    inTheLast: (count, unit) => ultimos(count, unit),
    never: "nunca",
    is: (values) => `é ${values}`,
    isNot: (values) => `não é ${values}`,
  },
  ok: "OK",
  line: {
    favorite: { is: "favorita", isNot: "não favorita" },
    lastPlayed: {
      moreThan: (count, unit) => `tocada há mais de ${periodo(count, unit)}`,
      inTheLast: (count, unit) => `tocada ${ultimos(count, unit)}`,
      never: "nunca tocada",
    },
    added: {
      inTheLast: (count, unit) => `adicionada ${ultimos(count, unit)}`,
      moreThan: (count, unit) => `adicionada há mais de ${periodo(count, unit)}`,
    },
    genre: { is: (values) => `gênero é ${values}`, isNot: (values) => `gênero não é ${values}` },
    artist: {
      is: (values) => `artista é ${values}`,
      isNot: (values) => `artista não é ${values}`,
    },
    album: { is: (values) => `álbum é ${values}`, isNot: (values) => `álbum não é ${values}` },
    all: " · ",
    any: " ou ",
  },
  song: smartSongRulesPtBr,
  newer: "Esta playlist usa uma regra mais nova",
  empty: {
    sentence: (rules) => `Não há na Biblioteca nenhuma música ${rules}.`,
    all: " e ",
    any: " ou ",
    rule: {
      favorite: { is: "favorita", isNot: "não favorita" },
      lastPlayed: { never: "nunca tocada" },
    },
  },
  updating: "Atualizando…",
  updateWave: "Atualize o Wave para tocar as músicas dela.",
  seeUpdates: "Ver atualizações",
};
