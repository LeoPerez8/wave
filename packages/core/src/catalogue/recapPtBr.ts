import { formatNumber } from "../formatting.ts";
import { plural } from "../plural.ts";
import type { RecapPeriod } from "../recap.ts";
import type { recapEn } from "./recapEn.ts";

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

const WEEKDAYS = [
  "domingos",
  "segundas-feiras",
  "terças-feiras",
  "quartas-feiras",
  "quintas-feiras",
  "sextas-feiras",
  "sábados",
];

/** "outubro de 2026", or "2026" for the year; a title capitalises it. */
const inSentence = (period: RecapPeriod) =>
  period.kind === "month" ? `${MONTHS[period.month - 1]} de ${period.year}` : String(period.year);

const capitalised = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const title = (period: RecapPeriod) => capitalised(inSentence(period));

const hour = (value: number) => `${value}h`;

export const recapPtBr: typeof recapEn = {
  title,
  tileLines: (period: RecapPeriod) =>
    period.kind === "month"
      ? [capitalised(MONTHS[period.month - 1]!), String(period.year)]
      : [String(period.year)],
  kinds: { month: "Retrospectiva", year: "Ano na música" },
  tileLabel: (period: RecapPeriod) =>
    period.kind === "month"
      ? `Retrospectiva de ${inSentence(period)}`
      : `Seu ano na música, ${period.year}`,
  ready: {
    month: "Sua Retrospectiva está pronta",
    year: "Seu ano na música está pronto",
  },
  posterTitles: [
    "Seu ano na música",
    "Seu artista do ano",
    "Sua faixa mais ouvida",
    "Seu ritmo",
    "Sua idade musical",
    "Seu álbum do ano",
  ],
  monthlyPosterTitles: [
    "Seu mês na música",
    "Seu artista do mês",
    "Sua faixa mais ouvida",
    "Seu ritmo",
    "Sua idade musical",
    "Seu álbum do mês",
  ],
  sharePoster: "Compartilhar",
  fullscreen: "Tela cheia",
  exitFullscreen: "Sair da tela cheia",
  expandCover: "Ampliar capa",
  daysWithMusic: "Dias com música",
  listeningTime: "Tempo ouvindo",
  discoveriesList: "Entre as suas descobertas",
  peakDay: "Dia favorito",
  dayNames: [
    "Domingo",
    "Segunda-feira",
    "Terça-feira",
    "Quarta-feira",
    "Quinta-feira",
    "Sexta-feira",
    "Sábado",
  ],
  streak: "Maior sequência",
  days: (n) => (n === 1 ? "1 dia" : `${n} dias`),
  monthlyMinutes: "Minutos por mês",
  monthInitials: MONTHS.map((name) => name.charAt(0).toUpperCase()),
  peakMonth: (month, minutes) =>
    `${capitalised(MONTHS[month]!)} liderou com ${formatNumber("pt-BR", minutes)} ${minutes === 1 ? "minuto" : "minutos"}.`,
  byDecade: "Reproduções por década",
  peakDecade: (percent, decade) =>
    `${percent}% das reproduções com data conhecida são de músicas dos anos ${decade}.`,
  datedPlays: (plays) => `${plays} com ano de lançamento`,
  posterPlays: "Reproduções",
  posterDiscoveries: "Novos artistas",
  posterHour: "Horário favorito",
  posterTime: (minutes: number) =>
    minutes < 60
      ? `Você ouviu por ${minutes} min.`
      : `Você ouviu por ${Math.floor(minutes / 60)} h e ${minutes % 60} min.`,
  tapToWatch: "Toque para assistir",
  listenedIn: (period: RecapPeriod) => `Em ${inSentence(period)}, você ouviu por`,
  minutes: (count: number) =>
    plural("pt-BR", count, { zero: "minutos", one: "minuto", other: "minutos" }),
  topSongs: "Suas músicas mais tocadas",
  topArtists: "Seus artistas mais tocados",
  topAlbum: "Seu álbum mais tocado",
  topGenres: "Seus gêneros mais tocados",
  shareOfPlays: (percent: string) => `${percent} das suas reproduções`,
  listenedMost: "Você ouviu mais",
  weekdays: WEEKDAYS,
  hour,
  // Saturdays and Sundays are masculine: "aos sábados", "às sextas-feiras".
  onWeekday: (weekday: number) =>
    `${weekday === 0 || weekday === 6 ? "aos" : "às"} ${WEEKDAYS[weekday]}`,
  aroundHour: (value: number) =>
    value === 0
      ? "por volta da meia-noite"
      : value === 12
        ? "por volta do meio-dia"
        : `por volta ${value === 1 ? "da" : "das"} ${hour(value)}`,
  longestStreak: "Sua maior sequência",
  streakDays: (count: number) =>
    plural("pt-BR", count, { zero: "dias seguidos", one: "dia", other: "dias seguidos" }),
  discovered: "Você descobriu",
  newArtists: (count: number) =>
    plural("pt-BR", count, {
      zero: "novos artistas",
      one: "novo artista",
      other: "novos artistas",
    }),
  summaryTopArtists: "Artistas mais tocados",
  summaryTopSongs: "Músicas mais tocadas",
  minutesListened: "Minutos ouvidos",
  topGenre: "Gênero mais tocado",
  slidePosition: (period: RecapPeriod, index: number, count: number) =>
    `${title(period)}, slide ${index} de ${count}`,
  recap: "Retrospectiva",
  previousSlide: "Slide anterior",
  nextSlide: "Próximo slide",
  shareSlide: "Compartilhar slide",
  muteMusic: "Silenciar música da Retrospectiva",
  unmuteMusic: "Ativar som da música da Retrospectiva",
  muteMusicHint: "Silencia a música da Retrospectiva sem pausar.",
  unmuteMusicHint: "Toca a música da Retrospectiva com som novamente.",
  close: "Fechar Retrospectiva",
  unavailable: "Esta Retrospectiva não está disponível.",
  loading: "Carregando Retrospectiva",
};
