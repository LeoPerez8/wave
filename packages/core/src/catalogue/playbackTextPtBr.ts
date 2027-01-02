import { magicBanterPtBr } from "./magicBanterPtBr.ts";
import { plural } from "../plural.ts";
import { formatNumber } from "../formatting.ts";
import type { playbackTextEn } from "./playbackTextEn.ts";
import { artistPtBr, namePtBr, UNTAGGED_PT_BR } from "./untaggedPtBr.ts";

/** The sentence's article, unless the artist's name already starts with one. */
const withPtBrArticle = (name: string): string =>
  /^(?:o|a|os|as|the|an?)\s/iu.test(name) ? name : `o ${name}`;

export const playbackTextPtBr: typeof playbackTextEn = {
  aboutGenius: "Sobre · Genius",
  loadingGeniusInsights: "Carregando informações do Genius…",
  geniusAnnotations: "Genius",
  geniusHasNoInsightsForThisSong: "O Genius não tem informações sobre esta música",
  couldntLoadGeniusInsights: "Não foi possível carregar as informações do Genius",
  signInToSeeWhatGeniusSaysAboutThisSong:
    "Inicie sessão em uma Conta Wave para ver o que o Genius diz sobre esta música.",
  signInToWaveAccountToSearchLyricsOnline:
    "Inicie sessão em uma Conta Wave para buscar letras online",
  couldntSearchLyricsOnline: "Não foi possível buscar letras online",
  addLyricsToThisSongsTagsOrPutAnLrcFileWithTheSameNameBesideIt:
    "Adicione a letra às tags da música ou coloque um arquivo .lrc com o mesmo nome ao lado dela.",
  addToPlaylist: "Adicionar à playlist",
  addedToFavorites: "Adicionada às Favoritas",
  albums: "Álbuns",
  anyOrderEveryOneAsLikely: "Qualquer ordem, todas com a mesma chance",
  aroundMe: "Ao meu redor",
  youtubeMusic: "YouTube Music",
  artistYouTubeMusic: "Artista · YouTube Music",
  artists: "Artistas",
  artistsTakeTurnsNeverTwiceInARow: "Artistas se alternam, nunca duas vezes seguidas",
  backToCurrentSong: "Voltar à música atual",
  cancel: "Cancelar",
  changeButton: "Alterar botão",
  editButtons: "Editar botões",
  doneEditing: "Concluir",
  tapASlotToChooseItsAction: "Toque para escolher ou segure e arraste para mover",
  holdAButtonToEditThisScreen: "Segure um botão para editar esta tela",
  checkYourConnectionAndTryAgain: "Verifique sua conexão e tente novamente.",
  clear: "Limpar",
  clearSearch: "Limpar busca",
  completeWithValue: (name: string) => `Completar com ${artistPtBr(name)}`,
  /** Search's shelf of community playlists (docs/spec.md, Language). */
  communityPlaylists: "Playlists da comunidade",
  closeNowPlaying: "Fechar Tocando agora",
  thisSong: "Esta música",
  couldntDownloadTheSong: "Não foi possível baixar a música",
  couldntFindThisSong: "Não encontrei essa música",
  couldntOpenTheArtist: "Não foi possível abrir o artista",
  couldntPlayTheSong: "Não foi possível reproduzir a música",
  couldntPlayThisFile: "Não foi possível reproduzir este arquivo",
  couldntQueueTheSong: "Não foi possível adicionar a música à fila",
  couldntSearchForLyrics: "Não foi possível buscar a letra",
  couldntSearchOnline: "Não foi possível buscar online.",
  couldntTranslateTheLyrics: "Não foi possível traduzir a letra.",
  couldntUpdateTheSong: "Não foi possível atualizar a música",
  couldntLoadTheSong: "Não foi possível carregar a música",
  couldntLoadTheSongs: "Não foi possível carregar as músicas",
  couldntLoadTheRelatedSongs: "Não foi possível carregar as relacionadas",
  couldntRemoveTheSongs: "Não foi possível remover as músicas",
  couldntStartTheMagicQueue: "Não foi possível iniciar a Fila Mágica",
  cover: "Capa",
  currentSong: "Música atual",
  done: "OK",
  download: "Baixar",
  downloadFailed: "Falha no download",
  downloadedTapToDelete: "Baixada, toque para apagar",
  downloading: "Baixando",
  evenShuffle: "Aleatório equilibrado",
  everythingFoundOnlineIsAlreadyInYourLibrary:
    "Tudo que foi encontrado online já está na sua Biblioteca.",
  favorite: "Favoritar",
  findSongsAlbumsArtistsGenresAndPlaylists:
    "Encontre músicas, álbuns, artistas, gêneros e playlists.",
  genre: "Gênero · ",
  genres: "Gêneros",
  gettingYourLibraryReadyToSearch: "Preparando sua Biblioteca para a busca…",
  history: "Histórico",
  inFavorites: "Nas Favoritas",
  instrumental: "Instrumental",
  karaoke: "Karaokê",
  /** The pill over the lyrics while a pinch resizes them. */
  lyricsSizePercent: (percent: number) => `${percent}%`,
  /** Said by screen readers once a pinch ends. */
  lyricsSizeAnnouncement: (percent: number) => `Tamanho da letra ${percent}%`,
  loadingOnlineResults: "Carregando resultados online",
  longPressForGeniussAnnotations: "Mantenha pressionado para ver as anotações do Genius",
  lyrics: "Letra",
  lyricsSearchSection: "Letras",
  geniusLyricsResult: (title: string, artist: string) =>
    `${title}, ${artistPtBr(artist)}, no Genius`,
  playFromLyricTime: (time: string) => `Tocar a partir de ${time}`,
  openInGenius: "Abrir no Genius",
  more: "Mais",
  moreSongsArriveAsTheMagicQueueLearns:
    "Mais músicas chegam conforme a Fila Mágica aprende o que você curte nesta sessão.",
  moreInsights: "Mais informações",
  moveDown: "Mover para baixo",
  moveUp: "Mover para cima",
  next: "Seguinte",
  nextTrack: "Próxima música",
  noLyrics: "Sem letra",
  noLyricsFound: "Nenhuma letra encontrada",
  noResults: "Nenhum resultado",
  none: "Nenhum",
  nothingIsPlaying: "Nada está tocando.",
  nothingOnlineMatches: "Nenhum resultado online.",
  nothingUpNext: "Nenhuma música a seguir.",
  nowPlaying: "Tocando agora",
  playingCardShuffle: (state: "on" | "off") =>
    `Aleatório · ${state === "on" ? "Ativado" : "Desativado"}`,
  playingCardRepeat: (state: "off" | "all" | "one") =>
    `Repetir · ${state === "off" ? "Desativado" : state === "all" ? "Todas" : "Uma música"}`,
  opensNowPlaying: "Abre Tocando agora",
  opensTheAlbum: "Abre o álbum",
  opensTheArtist: "Abre o artista",
  pause: "Pausar",
  pausesTheSong: "Pausa a música",
  play: "Reproduzir",
  playbackPosition: "Posição da reprodução",
  playlists: "Playlists",
  playsFromThisLine: "Reproduz a partir deste verso",
  playsFromThisLineLongPressForGeniussAnnotations:
    "Reproduz a partir deste verso. Mantenha pressionado para ver as anotações do Genius",
  playsTheSong: "Reproduz a música",
  playsThisSongAgainLongPressForSongActions:
    "Reproduz esta música novamente. Mantenha pressionado para ver as ações da música",
  playsThisSongNowLongPressForSongActions:
    "Reproduz esta música agora. Mantenha pressionado para ver as ações da música",
  previousTrack: "Música anterior",
  queue: "Fila",
  realShuffle: "Aleatório real",
  shuffleKind: "Tipo de aleatório",
  recentSearches: "Buscas recentes",
  recentSearchesCleared: "Buscas recentes limpas",
  removeValueFromRecentSearches: (value0: string | number) =>
    `Remover ${namePtBr(String(value0))} das buscas recentes`,
  recognizeSong: "Reconhecer música",
  related: "Relacionadas",
  removeFromUpNext: "Remover de A seguir",
  repeat: "Repetir",
  repeatOne: "Repetir uma",
  search: "Buscar",
  searchYourLibrary: "Buscar na Biblioteca",
  searchSongs: "Buscar músicas",
  searchingForLyrics: "Buscando letra",
  selectsThisLineToShare: "Seleciona este verso para compartilhar",
  share: "Compartilhar",
  shareLyrics: "Compartilhar letra",
  shareSong: "Compartilhar música",
  showLess: "Mostrar menos",
  showPlayer: "Mostrar player",
  showsGeniussAnnotation: "Mostra a anotação do Genius",
  geniusDescriptionLabel: (description: string) => `Descrição do Genius, ${description}`,
  showsAllOfIt: "Mostra tudo",
  showsLessOfIt: "Mostra menos",
  shuffle: "Aleatório",
  smartShuffle: "Aleatório inteligente",
  song: "Música",
  songMenu: "Menu da música",
  songActions: "Ações da música",
  songs: "Músicas",
  coversAndRemixes: "Covers e remixes",
  searchFilters: "Filtros da busca",
  searchMusic: "Buscar música",
  startsListeningAgainFromThisSource: "Volta a ouvir a partir desta fonte",
  theSongIsNoLongerInTheLibrary: "A música não está mais na Biblioteca.",
  thisPhone: "Este celular",
  topResult: "Melhor resultado",
  translateLyrics: "Traduzir letra",
  triesTheDownloadAgain: "Tenta baixar novamente",
  tryAgain: "Tentar novamente",
  turnOnFixSongsOnlineInSettingsLyricsAndTagsToFindThisSongsLyrics:
    "Ative Corrigir músicas online em Ajustes › Letras e tags para encontrar a letra desta música.",
  unknownAlbum: UNTAGGED_PT_BR.album,
  unknownArtist: UNTAGGED_PT_BR.artist,
  unknownTitle: "Título desconhecido",
  unreviewed: "Não revisada",
  upNext: "A seguir",
  waitingToDownload: "Aguardando download",
  waveCouldntFindLyricsForThisSongOnline: "O Wave não encontrou a letra desta música online.",
  youreOfflineSoOnlyYourLibraryShows: "Você está offline, então só a sua Biblioteca aparece.",
  mobileDataIsOffForYtMusic:
    "Os dados móveis estão desativados para o YT Music, então só a sua Biblioteca aparece.",
  yourMostPlayedSpreadAmongTheRest: "Suas mais tocadas, distribuídas entre as demais",
  playNext: "Reproduzir a seguir",
  goToAlbum: "Ir para o álbum",
  cancelDownload: "Cancelar download",
  retryDownload: "Tentar baixar novamente",
  listenAgain: "Ouvir novamente",
  searchInWave: "Buscar no Wave",
  close: "Fechar",
  openSettings: "Abrir Ajustes",
  useMicrophone: "Usar microfone",
  theConnectionDroppedBeforeAnAnswerCame: "A conexão caiu antes de receber uma resposta.",
  theRecognitionServiceTurnedTheRequestDownTryAgainInAMinute:
    "O serviço de reconhecimento recusou o pedido. Tente novamente em um minuto.",
  theRecognitionServiceSentAnAnswerWaveCantRead:
    "O serviço de reconhecimento enviou uma resposta que o Wave não consegue ler.",
  theAudioCaptureStoppedSendingSound: "A captura de áudio parou de enviar som.",
  listening: "Ouvindo…",
  listeningToAudioFromThisPhone: "Ouvindo o áudio deste celular.",
  holdYourPhoneNearTheMusic: "Aproxime o celular da música.",
  noConnection: "Sem conexão",
  connectToTheInternetToRecognizeASong: "Conecte-se à internet para reconhecer uma música.",
  microphoneAccessIsOff: "Acesso ao microfone desativado",
  allowWaveToCaptureAudioInItsAndroidSettingsToRecognizeSongs:
    "Permita que o Wave capture áudio nos ajustes do Android para reconhecer músicas.",
  thisAppBlocksAudioCapture: "Este app bloqueia a captura de áudio",
  tryTheMicrophoneToRecognizeMusicAroundYou:
    "Use o microfone para reconhecer músicas ao seu redor.",
  phoneAudioAccessDeclined: "Acesso ao áudio do celular recusado",
  allowAndroidsCaptureRequestToRecognizeAudioFromThisPhone:
    "Permita a captura solicitada pelo Android para reconhecer o áudio deste celular.",
  noMatch: "Nenhum resultado",
  waveCouldntNameThisSongTryListeningAgain:
    "O Wave não reconheceu esta música. Tente ouvir novamente.",
  couldntRecognizeTheSong: "Não foi possível reconhecer a música",
  noInternet: "Sem internet",
  slowConnection: "Conexão lenta",
  backOnline: "De volta",
  internetsBackTapPlay: "A internet voltou · toque no play",
  noInternetTheSongContinuesWhenItsBack: "Sem internet. A música continua quando ela voltar.",
  internetsBackTapPlayToContinue: "A internet voltou. Toque no play para continuar.",
  youreOfflineYTMusicSongsNeedTheNetwork:
    "Você está offline. As músicas do YT Music precisam de conexão.",
  yTMusicIsOffInSettings: "O YT Music está desativado nos Ajustes.",
  yTMusicIsOffSoOnlyYourLibraryPlays:
    "O YT Music está desativado, então só tocam músicas da sua Biblioteca.",
  yTMusicWontStreamThisSong: "O YT Music não permite reproduzir esta música.",
  yTMusicDidntSendThisSongTryAgain: "O YT Music não enviou esta música. Tente novamente.",
  theseLyricsAreAlreadyInValue: (value0: string | number) => `Esta letra já está em ${value0}.`,
  selectUpToValueLines: (value0: string | number) => `Selecione até ${value0} versos`,
  valueOfValue: (value0: string | number, value1: string | number) => `${value0} de ${value1}`,
  pageValueOfValue: (value0: string | number, value1: string | number) =>
    `Página ${value0} de ${value1}`,
  removeValueFromFavorites: (value0: string | number) => `Remover ${value0} das Favoritas`,
  favoriteValue: (value0: string | number) => `Favoritar ${value0}`,
  removeValueFromUpNext: (value0: string | number) => `Remover ${value0} de A seguir`,
  addValueToQueue: (value0: string | number) => `Adicionar à fila, ${value0}`,
  noSongsFoundLikeValue: (value0: string | number) =>
    `Nenhuma música parecida com ${value0} foi encontrada.`,
  nothingInYourLibraryMatchesValue: (value0: string | number) =>
    `Nenhum resultado na sua Biblioteca para “${value0}”.`,
  nowPlayingValueValue: (value0: string | number, value1: string | number) =>
    `Tocando agora: ${value0}, ${artistPtBr(String(value1))}`,
  pauseValue: (value0: string | number) => `Pausar ${value0}`,
  playValue: (value0: string | number) => `Reproduzir ${value0}`,
  showAllValue: (value0: string | number) => `Ver tudo (${value0})`,
  theBestValueOfValueKeepTypingToNarrowThemDown: (
    value0: string | number,
    value1: string | number,
  ) => `Os melhores ${value0} de ${value1}. Continue digitando para refinar a busca.`,
  songCount: (count: number) =>
    plural("pt-BR", count, {
      zero: "Nenhuma música",
      one: `${formatNumber("pt-BR", count)} música`,
      other: `${formatNumber("pt-BR", count)} músicas`,
    }),
  longPressShuffle:
    "Mantenha pressionado para escolher Aleatório real, Aleatório inteligente ou Aleatório equilibrado",
  byAuthors: (authors: readonly string[]) =>
    authors.length === 0
      ? ""
      : `Por ${authors.length === 1 ? authors[0] : `${authors.slice(0, -1).join(", ")} e ${authors.at(-1)}`}`,
  annotationOn: (fragment: string) => `Anotação do Genius sobre ${fragment}`,
  ofTime: "de",
  couldntLoadRecommendations: "Não foi possível carregar as recomendações.",
  magicSearching: "Escolhendo as cinco primeiras músicas",
  magicRefining: "Refinando sua Fila Mágica",
  magicBanter: magicBanterPtBr,
  magicFollows: (artist: string) =>
    `Tentando descobrir quem ${withPtBrArticle(artistPtBr(artist))} segue`,
  magicSearchLines: {
    song: [
      (title: string) => `Pegando o clima de ${title}`,
      (title: string) => `Conferindo a lista de convidados de ${title}`,
      (title: string) => `Tentando não cantar junto com ${title}`,
    ],
    noTitle: "Pegando o clima da fila",
    act: (artist: string) =>
      artist
        ? `Trocando uma ideia com ${artistPtBr(artist)} pra ver quem combina com a fila`
        : "Vendo quem combina com a fila",
    generic: ["Montando o show de abertura"],
  },
  magicRefineLines: {
    song: [
      (title: string) => `Procurando companhia pra ${title}`,
      (title: string) => `Escolhendo o bis de ${title}`,
      (title: string) => `Guardando um lugar na primeira fila pra ${title}`,
    ],
    noTitle: "Procurando uma boa mistura",
    act: (artist: string) =>
      artist
        ? `Imaginando quem sairia em turnê com ${artistPtBr(artist)}`
        : "Montando a escalação do show",
    generic: [
      "Dando uma chance pra quem tá lá no fim da fila",
      "Garimpando uma pérola escondida",
      "Vendo quem mais entra nessa vibe",
      "Abrindo espaço pra uma surpresa",
      "Desempatando duas que juram que são a próxima",
    ],
  },
  magicQueueFrom: (title: string) => `Fila Mágica · a partir de ${title}`,
  fromSong: (title: string) => `de ${title}`,
  relatedFrom: (title: string) => `Relacionadas · de ${title}`,
  magicQueueOrbit: (name: string) => `Fila Mágica · órbita de ${name}`,
  magicQueueJam: (names: readonly string[]) => `Fila Mágica · Jam com ${names.join(", ")}`,
  jamYou: "você",
  fromOrbits: (names: readonly (string | null)[]) => {
    const others = names.flatMap((name) => (name === null ? [] : [name]));
    const list =
      others.length <= 1
        ? (others[0] ?? "")
        : `${others.slice(0, -1).join(", ")} e ${others[others.length - 1]!}`;
    const theirs = others.length > 1 ? `das de ${list}` : `da de ${list}`;
    if (others.length < names.length)
      return others.length === 0 ? "Da sua órbita" : `Da sua órbita e ${theirs}`;
    if (others.length === 0) return "";
    return others.length > 1 ? `Das órbitas de ${list}` : `Da órbita de ${list}`;
  },
  saveQueueAsPlaylist: "Salvar como playlist",
  jamPlaylistName: (names: readonly string[]) => `Jam · ${names.join(", ")}`,
  queuePlaylistName: (day: number, month: string) => `Fila · ${day} de ${month}`,
  magicQueuePlaylistName: (seed: string) => `Fila Mágica · ${seed}`,
  queueSaved: (name: string) => `${name} salva`,
  openSavedQueue: "Abrir",
  queueSaveFailed: "Não foi possível salvar a fila como playlist",
  jamSaveFailed: "Não foi possível salvar a Jam como playlist",
  upNextFrom: (title: string) => `A seguir · de ${title}`,
  newQueuePlaying: "Nova fila em reprodução",
  clearUpNext: "Limpar A seguir",
  queueCleared: "Fila limpa",
  playingFrom: "Tocando de",
  playingFromName: (name) => `Tocando de ${artistPtBr(name)}`,
  addedByYou: "Você colocou",
  clearAddedByYou: "Limpar as músicas que você colocou",
  removedFromQueue: (count) =>
    count === 1 ? "Removida da fila" : `${formatNumber("pt-BR", count)} músicas removidas da fila`,
  playDownloadedSongs: "Tocar músicas baixadas",
  undo: "Desfazer",
  actions: "Ações",
  skipped: (title: string, because: string) => `"${title}" foi pulada: ${because}.`,
  skippedSongs: (count: number, because: string) =>
    `${plural("pt-BR", count, { one: `${formatNumber("pt-BR", count)} música foi pulada`, other: `${formatNumber("pt-BR", count)} músicas foram puladas` })}: ${because}.`,
  skipReasons: {
    notFound: "não encontrada online",
    failed: "sem resposta online",
    offline: "você está offline",
    disabled: "o YT Music está desativado",
  },
  explicitSkipped: (title: string) => `"${title}" foi pulada: é explícita.`,
  explicitNotPlayed: (title: string) => `"${title}" não foi reproduzida: é explícita.`,
  explicitNotAdded: (title: string) => `"${title}" não foi adicionada: é explícita.`,
  allExplicitNotPlayed: "Nada foi reproduzido: todas as músicas são explícitas.",
  allExplicitNotAdded: "Nada foi adicionado: todas as músicas são explícitas.",
  lyricsOnline: "Letras online",
  showAll: "Ver tudo",
  restartTheSong: "Recomeçar",
  forwardFiveSeconds: "Avançar 5 segundos",
  backFiveSeconds: "Voltar 5 segundos",
  holdSkipForward: (seconds: number) => `+${seconds} s`,
  holdSkipBack: (seconds: number) => `−${seconds} s`,
};
