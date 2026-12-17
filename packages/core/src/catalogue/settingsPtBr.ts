import { formatNumber } from "../formatting.ts";
import { plural } from "../plural.ts";
import type { settingsEn } from "./settingsEn.ts";

export const settingsPtBr: typeof settingsEn = {
  pages: {
    library: "Biblioteca",
    appearance: "Aparência",
    touchAndMotion: "Toque e movimento",
    layout: "Layout",
    swipeActions: "Ações de deslizar",
    playback: "Reprodução",
    history: "Histórico de ouvidas",
    followedArtists: "Artistas seguidos",
    dislikedSongs: "Músicas de que não gostei",
    lyricsAndTags: "Letras e tags",
    downloads: "Downloads",
    accounts: "Contas",
    versionHistory: "Histórico de versões",
    about: "Sobre o Wave",
  },
  groups: { listening: "Escuta", appearance: "Interface", account: "Conta" },
  layoutCustomizeHead: "Personalizar",
  layoutPages: {
    home: "Início",
    library: "Biblioteca",
    playlists: "Playlists",
    tabBar: "Barra de abas",
    nowPlaying: "Tocando agora",
  },
  layoutPageSummaries: {
    home: "Seções e ordem",
    library: "Seções e ordem",
    playlists: "Seções e ordem",
    tabBar: "Botões e ordem",
    nowPlaying: "Botões e ordem",
  },
  layoutSearchHead: "Busca",
  appearanceModeHead: "Modo",
  ytMusicAccountHead: "Conta",
  followSuggestionsHead: "Sugestões",
  followedArtistsListHead: "Seguindo",
  followSettingsHead: "Ajustes de acompanhamento",
  fixWholeLibraryHead: "Corrigir toda a Biblioteca",
  clearPhotosHead: "Limpar fotos",
  exportHead: "Exportação",
  missingSongsHead: "Músicas ausentes",
  playbackTransitionsHead: "Transições",
  playbackSongFiltersHead: "Filtros de músicas",
  playbackVolumeHead: "Volume",
  playbackQueueHead: "Fila",
  playbackRecommendationsHead: "Recomendações",
  downloadSourceHead: "Fonte do download",
  downloadNetworkHead: "Rede",
  appearances: { system: "Sistema", light: "Claro", dark: "Escuro" },
  swatches: {
    white: "Padrão",
    fog: "Névoa",
    sand: "Areia",
    sage: "Sálvia",
    blush: "Rosado",
    lilac: "Lilás",
    paper: "Papel",
    black: "Preto puro",
    slate: "Ardósia",
    graphite: "Grafite",
    navy: "Azul-marinho",
    forest: "Floresta",
    plum: "Ameixa",
    teal: "Verde-azulado",
    blue: "Azul",
    violet: "Violeta",
    green: "Verde",
    rose: "Rosa",
    lime: "Lima",
    ember: "Brasa",
    gold: "Dourado",
    coral: "Coral",
    magenta: "Magenta",
    sky: "Céu",
    lemon: "Limão",
  },
  waveAccountCard: {
    title: "O que vai para o Wave",
    message:
      "Com a sessão iniciada, sua lista de músicas, playlists, favoritas, histórico de ouvidas e preferências vão para o " +
      "servidor do Wave, assim como a conta do Soulseek criada por Baixar na melhor qualidade. Áudio, " +
      "caminhos de arquivos e sua sessão do YouTube nunca vão.",
    action: "Continuar",
  },
  deleteWaveAccount: {
    title: "Apagar sua Conta Wave?",
    message:
      "O servidor do Wave apaga tudo o que tem da conta, e a sessão deste celular é finalizada. " +
      "Nada neste celular é apagado. Depois, o Google pede que você escolha a conta, para " +
      "confirmar que é você.",
    action: "Apagar conta",
  },
  signOutEverywhere: {
    title: "Finalizar sessão em todos os celulares?",
    message:
      "Todos os celulares com sessão iniciada nesta Conta Wave têm a sessão finalizada, inclusive " +
      "este. Nada nos celulares é apagado. Inicie sessão novamente nos celulares que você usa.",
    action: "Finalizar sessão em todos os celulares",
  },
  turnOffYtMusic: {
    title: "Desativar o YT Music?",
    message:
      "O Wave para de fazer pedidos ao YouTube. Você perde:\n" +
      "• Busca online e músicas por streaming\n" +
      "• DJ, Descobrir e playlists da comunidade no Início\n" +
      "• Fila Mágica e sugestões nas playlists\n" +
      "• Downloads, importações e exportar pelo YT Music\n" +
      "As músicas baixadas continuam tocando e nada é apagado.",
    everyPhone: "Vale para todos os seus celulares com a Conta Wave.",
    action: "Desativar",
  },
  launcherIcon: {
    title: "Alterar também o ícone do app?",
    dropsFromHomeScreen:
      "O ícone do Wave fica com estas cores quando você sai do app, e o launcher o remove da tela inicial quando ele muda. Adicione-o de novo pela gaveta de apps.",
    message: "O ícone do Wave fica com estas cores quando você sai do app.",
    yes: "Sim",
    no: "Não",
  },
  blackPlayerImport: {
    nothingNew: "Nada novo importado",
    imported: "Estatísticas do BlackPlayer importadas",
    newPlays: (n) =>
      `${formatNumber("pt-BR", n)} ${plural("pt-BR", n, { one: "reprodução nova", other: "reproduções novas" })}`,
    allInHistory: "Todas as reproduções destes arquivos já estão no seu histórico",
    from: (songs, snapshots) =>
      `De ${formatNumber("pt-BR", songs)} ${plural("pt-BR", songs, { one: "música", other: "músicas" })}, em ${formatNumber("pt-BR", snapshots)} ${plural("pt-BR", snapshots, { one: "registro", other: "registros" })}`,
    notInLibrary: (n) =>
      `${formatNumber("pt-BR", n)} ${plural("pt-BR", n, { one: "música não está", other: "músicas não estão" })} na sua Biblioteca`,
    notImported: (songs, plays) =>
      `${plural("pt-BR", plays, { one: `${formatNumber("pt-BR", plays)} reprodução`, other: `${formatNumber("pt-BR", plays)} reproduções` })} ${songs === 1 ? "dela" : "delas"} ${plural("pt-BR", plays, { one: "não foi importada", other: "não foram importadas" })}`,
    unreadable: "Não foi possível ler",
    notStats: "Não é um arquivo de estatísticas do BlackPlayer",
  },
  spotifySignInFailures: {
    offline: "Não foi possível iniciar sessão sem conexão.",
    failed: "O Spotify não confirmou o início de sessão. Tente novamente.",
    changed: "O Spotify mudou algo. Tente novamente depois de atualizar o Wave.",
  },
  missingSongs: {
    downloadAll: "Baixar tudo",
    retryFailed: "Tentar falhas novamente",
    cancel: "Cancelar",
    downloading: (saved, total) =>
      `Baixando · ${formatNumber("pt-BR", saved)} de ${formatNumber("pt-BR", total)}`,
    missing: (n) =>
      `${formatNumber("pt-BR", n)} ${plural("pt-BR", n, { one: "música não está", other: "músicas não estão" })} neste telefone`,
    notFound: (n) =>
      `${formatNumber("pt-BR", n)} ${plural("pt-BR", n, { one: "música não foi encontrada", other: "músicas não foram encontradas" })}`,
  },
  internalStorage: "Armazenamento interno",
  sdCard: "Cartão SD",
  hexPlaceholder: "rrggbb",
  tryAgain: "Tentar novamente",
  moveUp: "Mover para cima",
  moveDown: "Mover para baixo",
  done: "OK",
  back: "Voltar",
  couldntScanYourMusic: "Não foi possível verificar suas músicas",
  tryAgainText: "Tentar novamente",
  updatingYourLibrary: "Atualizando sua Biblioteca",
  addingSongsToYourLibrary: "Adicionando músicas à sua Biblioteca",
  lookingForMusic: "Procurando músicas",
  waveIsScanning: "O Wave está verificando",
  youCanExcludeAFolderOnceThe: "Você pode excluir uma pasta quando a verificação terminar.",
  youCanAddAFolderOnceThe: "Você pode adicionar uma pasta quando a verificação terminar.",
  couldntAddFolder: "Não foi possível adicionar a pasta",
  couldntExcludeFolder: "Não foi possível excluir a pasta",
  alreadyInYourLibrary: "Já está na sua Biblioteca",
  waveCantReadThisFolder: "O Wave não consegue ler esta pasta",
  pickItFromYourPhonesStorageOr:
    "Escolha uma pasta no armazenamento do telefone ou no cartão SD, em vez de um atalho como Downloads ou um serviço na nuvem.",
  glass: "Vidro",
  blur: "Desfoque",
  refraction: "Refração",
  off: "Desativado",
  tint: "Tonalidade",
  rim: "Borda",
  fullGlass: {
    label: "Vidro completo",
    simplified: (date: string) =>
      `O Wave simplificou o vidro em ${date}: este celular perdeu quadros na maioria das animações, então o vidro fica com a superfície simples e as abas e as telas aparecem sem deslizar por enquanto.`,
    simplifiedFullOn: (date: string) =>
      `O Wave simplificou o vidro e o deslize das abas e das telas em ${date} porque este celular perdeu quadros na maioria das animações. O Vidro completo traz de volta o vidro e o deslize das telas; as abas continuam aparecendo sem deslizar.`,
    confirmTitle: "Ativar o vidro completo?",
    confirmMessage:
      "Neste celular, o vidro completo deixa as animações menos suaves e as trocas de tela mais lentas, e gasta mais bateria.",
    turnOn: "Ativar",
    slowsTabSwitches: "Neste celular, o Vidro completo deixa a troca de abas mais lenta.",
  },
  howTheTabBarMiniPlayerMenus:
    "Como a barra de abas, o miniplayer, os menus e os diálogos mostram o que está atrás. O desfoque suaviza, a refração curva as bordas, a tonalidade mantém o texto legível e a borda dá brilho ao contorno. Desativar a refração mantém os outros efeitos; desativar a borda remove o contorno. A amostra mostra cada alteração; o vidro do app muda quando você sai de Aparência.",
  resetToDefaults: "Restaurar padrões",
  sampleSong: "Música de exemplo",
  sampleSongRow: "Linha de música de exemplo",
  retryAll: "Tentar todas novamente",
  clearAll: "Limpar tudo",
  hideSongs: "Ocultar músicas",
  showSongs: "Mostrar músicas",
  hideFailedSongs: "Ocultar músicas que falharam",
  showFailedSongs: "Mostrar músicas que falharam",
  retry: "Tentar novamente",
  remove: "Remover",
  removeFromFailedDownloads: "Remover dos downloads que falharam",
  yourYouTubeSessionEndedSoYTMusic:
    "Sua sessão do YouTube terminou. Inicie sessão novamente para usar sua conta no YT Music.",
  couldntSignInWithoutAConnection: "Não foi possível iniciar sessão sem conexão.",
  youtubeDidntConfirmTheSigninTryAgain:
    "O YouTube não confirmou o início de sessão. Tente novamente.",
  signOut: "Finalizar sessão",
  searchPlaybackAndHomesMixesUseThis:
    "Buscar, a reprodução e os mixes do Início usam esta conta. Finalizar sessão esquece a conta neste telefone.",
  useYTMusic: "Usar YT Music",
  searchAlsoFindsSongsOnYouTubeMusic:
    "Buscar também encontra músicas no YouTube Music e envia o que você digita ao YouTube. Nada da sua Biblioteca é enviado. Desativado, o Wave não faz solicitações ao YT Music.",
  useMobileDataForYtMusic: "Usar dados móveis no YT Music",
  useMobileDataForYtMusicNote:
    "No Wi-Fi, Buscar e as páginas de álbuns e artistas também procuram no YouTube Music, e o Wave busca datas de lançamento para músicas da Biblioteca e músicas do YT Music em playlists. Ativado, fazem isso também nos dados móveis.",
  findingReleaseDates: (done: number, total: number): string =>
    `Buscando datas de lançamento: ${formatNumber("pt-BR", done)} de ${formatNumber("pt-BR", total)}`,
  clearArtistPhotos: "Limpar fotos de artistas?",
  couldntClearArtistPhotos: "Não foi possível limpar as fotos de artistas",
  clear: "Limpar",
  artistPhotos: "Fotos de artistas",
  downloadArtistPhotos: "Baixar fotos de artistas",
  waveLooksUpAPhotoOfEach:
    "O Wave busca uma foto de cada artista no Deezer, enviando os nomes dos artistas, e guarda as fotos no telefone. Desativado, os artistas mostram as capas dos álbuns e o Wave não faz solicitações.",
  clearArtistPhotosText: "Limpar fotos de artistas",
  clearArtistPhotosNote:
    "Remove as fotos baixadas pelo Wave. Os artistas mostram as capas dos álbuns até as fotos serem baixadas novamente.",
  swipeLeft: "Deslizar para a esquerda",
  swipeRight: "Deslizar para a direita",
  removeTakesASongOutOfThe:
    "Remover tira a música da playlist atual. Em outros lugares, pede confirmação para apagá-la. Uma música sem a ação escolhida, como Baixar para uma música já no telefone, não desliza nessa direção.",
  appearance: "Aparência",
  systemFollowsAndroidsLightOrDarkSetting:
    "Sistema segue o modo claro ou escuro do Android. Claro e Escuro mantêm o Wave no modo escolhido, independentemente do Android.",
  spotifyEndedYourSessionSoWaveIs:
    "O Spotify encerrou sua sessão. Inicie sessão novamente para usar sua conta.",
  signingOutForgetsThisAccountOnThis: "Finalizar sessão esquece esta conta neste telefone.",
  alwaysSearchOnline: "Buscar sempre online",
  onlyOnDemand: "Só quando solicitado",
  searchOnline: "Buscar online",
  cancel: "Cancelar",
  downloading: "Baixando",
  buffer: "Buffer",
  scanning: "Verificando…",
  soulseeksServerIsntAnsweringTryAgainLater:
    "O servidor do Soulseek não está respondendo. Tente mais tarde.",
  couldntMakeASoulseekAccountTryAgain:
    "Não foi possível criar uma conta do Soulseek. Tente novamente.",
  couldntConnectToSoulseekTryAgainWhen:
    "Não foi possível conectar ao Soulseek. Tente quando estiver online.",
  couldntReadTheSettingReopenSettingsTo:
    "Não foi possível ler a configuração. Abra Ajustes novamente para tentar.",
  couldntTurnItOffTryAgain: "Não foi possível desativar. Tente novamente.",
  downloadInBestQuality: "Baixar na melhor qualidade",
  downloadOnlyOnWifi: "Baixar só no Wi-Fi",
  downloadOnlyOnWifiFootnote:
    "Nos dados móveis, num roteador do celular ou num Wi-Fi limitado, os downloads aguardam e começam no Wi-Fi. Uma música que você toca baixa na hora, exceto uma cópia na melhor qualidade.",
  bestQualityIsMP3320KbpsFrom:
    "A melhor qualidade é MP3 a 320 kbps, obtido de músicas compartilhadas por outras pessoas. É mais lento que o YouTube Music. Se uma música não for encontrada, ela vem do YouTube Music. Desativado, os downloads vêm do YouTube Music enquanto o YT Music estiver ativado.",
  theQuickBrownFoxJumpsOverThe: "Um pequeno jabuti xereta viu dez cegonhas felizes",
  sphinxOfBlackQuartzJudgeMyVow: "Gazeta publica hoje breve nota de faxina na quermesse",
  sampleGlassCardOverColouredStripesDrawn:
    "Cartão de vidro de exemplo sobre faixas coloridas, com os ajustes abaixo",
  nowPlayingsBottomRowLeftToRight:
    "As posições 1 a 5 são o rodapé de Tocando agora, da esquerda para a direita; as outras duas ficam ao lado de Anterior e Próxima. Nenhum deixa a posição sem botão, e os botões do rodapé se distribuem.",
  slotLeftOfPrevious: "À esquerda de Anterior",
  slotRightOfNext: "À direita de Próxima",
  slotInFooter: "No rodapé",
  slotBesidePrevious: "Ao lado de Anterior",
  slotBesideNext: "Ao lado de Próxima",
  aButtonAnotherSlotHoldsSwapsPlaces:
    "Um botão que já ocupa outra posição troca de lugar com o desta posição.",
  signIn: "Iniciar sessão",
  opensTheWaveAccountInSettings: "Abre a Conta Wave nos Ajustes",
  signInAgain: "Iniciar sessão novamente",
  signingIn: "Iniciando sessão…",
  lightBackground: "Fundo claro",
  darkBackground: "Fundo escuro",
  primary: "Primária",
  secondary: "Secundária",
  longpressToCopyOrRemoveIt: "Mantenha pressionado para copiar o hex ou remover",
  copyHex: "Copiar hex",
  hexCopied: "Hex copiado",
  couldntCopyTheHex: "Não foi possível copiar o hex",
  customColour: "Cor personalizada",
  opensTheColourPicker: "Abre o seletor de cores",
  theme: "Tema",
  custom: "Personalizada",
  saved: "Salvas",
  cardsGroupsSeparatorsAndTextFollowThe:
    "Cartões, grupos, separadores e texto seguem o fundo escolhido para cada modo. A cor primária aparece no progresso, nos controles e no que está ativo; a secundária marca favoritas e a reprodução atual. Padrão usa branco no modo escuro e a cor do texto no claro. A última amostra aceita qualquer cor. Salvar guarda até quatro cores na linha; mantenha uma cor salva pressionada para removê-la. Cores sem contraste suficiente são ajustadas. Se as cores alterarem o ícone do app, o Wave pede confirmação. O ícone muda quando você sai do Wave, usando as cores escolhidas ou as mais próximas disponíveis.",
  primaryColour: "Cor primária",
  secondaryColour: "Cor secundária",
  save: "Salvar",
  paste: "Colar",
  usesTheColourYouCopied: "Usa a cor que você copiou",
  noColourCopied: "Nenhuma cor copiada",
  addsThisColourToTheSavedColours: "Adiciona esta cor às cores salvas sem aplicá-la",
  fourColoursAreSavedToSaveThis:
    "Já há quatro cores salvas. Para salvar esta, mantenha uma cor salva pressionada e remova-a.",
  thisColourIsSaved: "Esta cor está salva.",
  hexColour: "Cor hexadecimal",
  light: "Claro",
  dark: "Escuro",
  enterA3Or6digitHexColour: "Digite uma cor hexadecimal de 3 ou 6 dígitos.",
  lightBackgroundRangeError: "Escolha uma cor clara com um tom suave.",
  darkBackgroundRangeError: "Escolha uma cor escura com um tom suave.",
  hue: "Matiz",
  pickerTint: "Tom",
  pickerBrightness: "Brilho",
  dragTheRingForTheHueAnd:
    "Arraste o anel para escolher o matiz e o quadrado para escolher o tom, ou digite uma cor hexadecimal",
  fixSongsOnline: "Corrigir músicas online",
  lyricsAndGenre: "Letra e gênero",
  fixSongInTheMenuOfA:
    "Corrigir música, no menu de uma música sem letra, gênero, ano, número da faixa, marcação de conteúdo explícito ou capa, busca apenas o que falta: a letra no LRCLIB e os outros dados no Deezer. O título, artista, álbum e duração são enviados a esses serviços. O que for encontrado é gravado no arquivo, sem substituir os dados existentes. Desativado, o Wave não faz buscas.",
  fixSongsInTheWholeLibrary: "Corrigir músicas em toda a Biblioteca",
  fixSongsInTheWholeLibraryNote:
    "Busca letras e gênero para cada música da sua Biblioteca. Você pode cancelar durante a execução.",
  couldntSignIn: "Não foi possível iniciar sessão",
  demoItemItOnlyClosesTheMenu: "Item de exemplo. Apenas fecha o menu.",
  sampleMenu: "Menu de exemplo",
  showsTheLongpressDelayWhenHeldOpens:
    "Mostra a duração do toque longo ao manter pressionado. Abre um menu de exemplo.",
  openTheSampleMenu: "Abrir o menu de exemplo",
  yourWaveSessionEndedSoThisPhone:
    "Sua sessão do Wave terminou. Inicie sessão novamente para manter seu backup.",
  yourWaveAccountWasDeletedEverythingOn:
    "Sua Conta Wave foi apagada. Tudo neste telefone permanece.",
  addAGoogleAccountToThisPhone:
    "Adicione uma conta do Google nos ajustes do Android e inicie sessão.",
  thisGoogleAccountCantUseWavesServer: "Esta conta do Google não pode usar o servidor do Wave.",
  wavesServerHasNoRoomForNewAccounts:
    "O servidor do Wave não tem espaço para novas Contas Wave. Tudo neste celular continua funcionando.",
  wavesServerMadeAllTheNewAccountsItCanToday:
    "O servidor do Wave já criou hoje todas as novas Contas Wave que podia. Tente novamente amanhã. Tudo neste celular continua funcionando.",
  tooManyPhonesSignedInToThisWaveAccount:
    "Há celulares demais com sessão iniciada nesta Conta Wave. Finalize a sessão em um que você não usa mais e tente novamente. Tudo neste celular continua funcionando.",
  couldntSignInTryAgain: "Não foi possível iniciar sessão. Tente novamente.",
  signInWithGoogle: "Iniciar sessão com o Google",
  couldntDeleteTheAccountWithoutAConnection: "Não foi possível apagar a conta sem conexão.",
  wavesServerDidntDeleteTheAccountTry: "O servidor do Wave não apagou a conta. Tente novamente.",
  signingOut: "Finalizando sessão…",
  deleting: "Apagando…",
  deleteAccount: "Apagar conta",
  signOutOnAllPhones: "Finalizar sessão em todos os celulares",
  everyPhoneOnThisWaveAccountSignedOut:
    "A sessão de todos os celulares nesta Conta Wave foi finalizada. Inicie sessão novamente para manter seu backup.",
  couldntSignOutOnAllPhonesWithoutAConnection:
    "Não foi possível finalizar a sessão em todos os celulares sem conexão.",
  wavesServerDidntSignOutThePhonesTry:
    "O servidor do Wave não finalizou a sessão dos celulares. Tente novamente.",
  googleDidntConfirmThisAccountPick:
    "O Google não confirmou esta conta. Escolha a conta do Google com que você iniciou sessão no Wave e tente novamente.",
  waveAccount: "Conta Wave",
  waveAccountsArentSetUpOnThis: "As Contas Wave não estão configuradas nesta versão.",
  touch: "Toque",
  longpressDelay: "Duração do toque longo",
  coverGestures: "Gestos na capa",
  coverGesturesNote:
    "Toque na capa para tocar ou pausar, toque duas vezes para favoritar e segure para ver o menu da música.",
  androidsRemoveAnimationsIsOnSoThe:
    "Remover animações está ativado no Android, então a amostra não preenche.",
  showsTheBounceWhenSwipedItPlays: "Mostra a elasticidade ao deslizar. Não reproduz nada.",
  motion: "Movimento",
  bounceAmount: "Elasticidade",
  androidsRemoveAnimationsIsOnSoNothing:
    "Remover animações está ativado no Android, então não há elasticidade.",
  importing: "Importando…",
  importBlackPlayerStats: "Importar Estatísticas do BlackPlayer",
  addsThePlaysInBlackPlayersTrackStats:
    "Adiciona as reproduções dos arquivos de estatísticas do BlackPlayer ao seu histórico. Escolha todos os registros que tiver: compará-los permite datar as reproduções. Importar novamente só adiciona reproduções novas.",
  musicFolders: "Pastas de música",
  theFoldersOnYourPhoneThatWave:
    "As pastas do telefone cujas músicas o Wave mostra, e as pastas dentro delas que ele ignora.",
  rescanLibrary: "Verificar Biblioteca de novo",
  songLinks: "Links de música",
  openSongLinksInWave: "Abrir links de música no Wave",
  songLinksAll:
    "Ativado: links do YouTube Music, de playlist do YouTube, do Spotify, do Deezer e de páginas de lançamento abrem no Wave.",
  songLinksSome:
    "Ativado para alguns links. Toque para ativar os outros na página Abrir por padrão do Android.",
  songLinksNone:
    "Desativado: os links abrem no próprio app ou no navegador. Toque para ativá-los na página Abrir por padrão do Android.",
  offerCopiedLinks: "Oferecer links copiados",
  copiedLinksHead: "Links copiados",
  offerCopiedLinksLine:
    "Quando você volta ao Wave com um link de música copiado, ele pergunta se quer abri-lo.",
  wavePicksUpNewChangedAndRemoved:
    "O Wave detecta arquivos novos, alterados e removidos sempre que você o abre e quando você puxa a Biblioteca para baixo.",
  skipVoiceNotesAndRecordings: "Ignorar mensagens de voz e gravações",
  leavesWhatsAppVoiceNotesOutOfTheLibrary:
    "Deixa fora da Biblioteca as mensagens de voz do WhatsApp, as gravações do celular e de chamadas e os áudios de menos de 30 segundos sem artista.",
  geniusInsights: "Informações do Genius",
  openingLyricsOnASongWithLyrics:
    "Abrir letra em uma música com letra mostra as informações do Genius e destaca os versos com anotações. Buscar letras também envia a frase ao Genius. Desativado, o Wave não faz solicitações ao Genius.",
  notInYourMusicFolders: "Fora das suas pastas de música",
  waveOnlyShowsSongsFromYourMusic:
    "O Wave só mostra músicas das suas pastas de música. Não há nada para excluir aqui.",
  thisIsAMusicFolder: "Esta é uma pasta de música",
  toStopWaveShowingItsSongsRemove:
    "Para não mostrar mais suas músicas, remova-a das pastas de música.",
  alreadyExcluded: "Já excluída",
  couldntFixSongs: "Não foi possível corrigir as músicas",
  somethingWentWrong: "Algo deu errado",
  waveNotedWhatHappenedSaveLogsKeeps:
    "O Wave registrou o que aconteceu. Salvar logs guarda o registro em Downloads/Wave. Enviar para o Leo compartilha o registro com ele.",
  couldntSendTheLogsTryAgain: "Não foi possível enviar os logs. Tente novamente.",
  saveLogs: "Salvar logs",
  savedToDownloadsWave: "Salvo em Downloads/Wave",
  couldntSaveTheLogs: "Não foi possível salvar os logs",
  sendToLeo: "Enviar para o Leo",
  waveCantSeeYourMusicYet: "O Wave ainda não pode ver suas músicas",
  allowAccessToYourMusic: "Permita o acesso às suas músicas",
  allFilesAccessIsStillOffTurn:
    "O acesso a todos os arquivos está desativado. Ative “Permitir acesso para gerenciar todos os arquivos” para o Wave e volte.",
  wavePlaysTheAudioFilesOnThis:
    "O Wave reproduz os arquivos de áudio deste telefone. Para encontrá-los, precisa do acesso a todos os arquivos, ativado nos ajustes do Android.",
  couldntOpenAndroidSettingsTryAgainOr:
    "Não foi possível abrir os ajustes do Android. Tente novamente ou procure o Wave em Acesso a todos os arquivos nos ajustes do Android.",
  openSettings: "Abrir ajustes",
  signInInvitation: {
    title: "Faça mais com uma Conta Wave",
    libraryTitle: "Sua Biblioteca em todo celular",
    library:
      "Playlists, favoritas, histórico de ouvidas e preferências em todo celular em que você iniciar sessão.",
    geniusTitle: "O que o Genius diz",
    genius: "As notas do Genius sobre a música tocando, acima da letra.",
    showsTitle: "Shows perto de você",
    shows: "Próximos shows dos artistas que você segue, no seu país.",
    note: "Opcional. Todo o resto do Wave funciona sem ela.",
    notNow: "Agora não",
  },
  publicProfile: {
    label: "Perfil público",
    line: "Quem tem Conta Wave vê seu nome, foto, órbita e a música que você está ouvindo, e pode tocar uma Fila Mágica guiada pelo seu gosto.",
    noticeTitle: "Seu perfil agora é público",
    noticeLine: "Contas Wave agora podem ouvir pelo gosto umas das outras. Os outros veem:",
    nameTitle: "Seu nome e foto",
    name: "Da sua conta Google, como em Conta Wave.",
    orbitTitle: "Sua órbita",
    orbit: "As 9 músicas que você mais ouviu nos últimos 14 dias, e a que está ouvindo agora.",
    tasteTitle: "Seu gosto",
    taste: "O que guia sua Fila Mágica, para a deles escolher músicas como a sua escolhe.",
    noticeNote:
      "Ninguém fica sabendo quem ouviu pela sua órbita. Mude quando quiser em Conta Wave.",
    keep: "Manter público",
    makePrivate: "Deixar privado",
  },
  bringYourMusic: {
    title: "Traga suas músicas",
    line: "Traga suas playlists e músicas curtidas do Spotify ou YouTube Music.",
    needsYtMusic:
      "Importar de qualquer um dos apps precisa do YT Music. Ative para trazer suas músicas.",
    turnOnYtMusic: "Ativar YT Music",
  },
  songLinksCard: {
    line: "Na página Abrir por padrão do Android, ative Abrir links compatíveis e depois:",
    steps: ["Toque em Adicionar link.", "Marque todos os links.", "Toque em Adicionar."],
    turnOn: "Ativar",
  },
  songLinkServices: {
    youtubeMusic: "YouTube Music",
    youtube: "YouTube",
    spotify: "Spotify",
    deezer: "Deezer",
  },
  songLinkKinds: {
    youtubeMusic: "os links do YouTube Music",
    youtube: "os links de playlist do YouTube",
    spotify: "os links do Spotify",
    deezer: "os links do Deezer",
  },
  songLinksHeldBy: (app: string, links: string) => `O ${app} ainda abre ${links}.`,
  songLinksTurnOffFirst: "Desative Abrir links compatíveis nele primeiro.",
  turnOffIn: (app: string) => `Desativar no ${app}`,
  itsSongsLeaveYourLibraryTheFiles:
    "Suas músicas saem da Biblioteca. Os arquivos ficam no telefone.",
  couldntRemoveTheFolder: "Não foi possível remover a pasta",
  loadingMusicFolders: "Carregando pastas de música",
  waveShowsSongsFrom: "O Wave mostra músicas de",
  addFolder: "Adicionar pasta",
  everyFolderInsideTheseIsIncludedWave:
    "Todas as subpastas estão incluídas. O Wave mantém pelo menos uma pasta. As pastas não podem mudar durante uma verificação.",
  waveIgnores: "O Wave ignora",
  stopExcluding: "Parar de excluir",
  couldntIncludeTheFolder: "Não foi possível incluir a pasta",
  excludeFolder: "Excluir pasta",
  songsInExcludedFoldersAndTheFolders:
    "As músicas das pastas excluídas e de suas subpastas saem da Biblioteca. Os arquivos ficam no telefone.",
  followedArtists: "Artistas seguidos",
  youArentFollowingAnyArtistsYet: "Você ainda não segue nenhum artista.",
  dislikedSongsAreLeftOut:
    "O Wave deixa estas músicas fora do que escolhe sozinho. Elas ainda tocam quando você escolhe.",
  youHaventDislikedAnySongs: "Você ainda não marcou nenhuma música como não gostei.",
  removeDislikeOf: (title) => `Remover não gostei, ${title}`,
  settings: "Ajustes",
  crossfade: "Crossfade",
  smartCrossfade: "Crossfade inteligente",
  smartCrossfadeLine: "Faixas seguidas do mesmo disco tocam sem intervalo. As outras entram na batida.",
  nextSongEnters: "Entrada da próxima",
  beatOffsetValue: (beats) =>
    beats === 0
      ? "Na batida"
      : `${Math.abs(beats)} ${plural("pt-BR", Math.abs(beats), { one: "tempo", other: "tempos" })} ${beats < 0 ? "antes" : "depois"}`,
  beatLanePlaying: "Tocando",
  beatLaneNext: "Próxima",
  smartCrossfadeNote: (beats) =>
    (beats < 0
      ? "Uma música diminui de volume enquanto a outra entra. "
      : beats > 0
        ? "Há uma pausa entre as músicas. "
        : "A próxima música entra na batida que viria a seguir. ") +
    "Sem batida clara ou com ritmos muito diferentes, cada tempo vale meio segundo. Ao pular, a troca é imediata.",
  asASongEndsOnItsOwn:
    "Quando uma música termina, a próxima entra gradualmente durante este período. Pular ou escolher uma música troca imediatamente. Desativado, as músicas tocam uma após a outra, sem intervalo.",
  dontPlayExplicit: "Não reproduzir conteúdo explícito",
  skipsSongsMarkedExplicitByYouTubeMusic:
    "Pula músicas marcadas como explícitas pelo YouTube Music ou Deezer.",
  normalizeVolume: "Normalizar volume",
  playsEverySongAtAboutTheSame:
    "Toca todas as músicas com um volume parecido, para você não precisar ajustar o volume entre elas. Seus arquivos de música não são alterados.",
  continueWithMagicQueue: "Continuar com a Fila Mágica",
  whenAQueueRunsOutWaveContinues:
    "Quando a fila acaba, o Wave continua tocando com uma Fila Mágica baseada no que estava tocando. Desativado, a fila para na última música.",
  adjustRecommendationsSummary: "Músicas novas, variedade de artistas e popularidade",
  howWaveChoosesForYou:
    "Como a Fila Mágica e os Mixes de artistas escolhem músicas para você. Um toque longo no título do Início também abre esses ajustes.",
  howMuchOfAStreamedSongWave:
    "Quanto de uma música online o Wave carrega com antecedência, incluindo as próximas músicas em A seguir, para continuar tocando sem sinal. Períodos maiores usam mais memória: cerca de 50 MB para 30 minutos. Músicas baixadas tocam do telefone.",
  swipeActions: "Ações de deslizar",
  swipeASongSidewaysInAList:
    "Deslize uma música para executar uma ação. A seguir não aceita esse gesto.",
  songRowsDontSwipeEveryActionIs:
    "As linhas de músicas não deslizam. Todas as ações continuam no menu de toque longo.",
  colourAtTheTopOfPages: "Cor no topo das páginas",
  pageGradientModes: { off: "Nenhuma cor", cover: "Cor do álbum", custom: "Cor personalizada" },
  aSubtleTintFadesInAtTheTop:
    "Um leve tom de cor aparece no topo de cada página. Sem cor no topo, o Tocando agora também deixa de usar as cores da capa. Com a cor do álbum, álbum, playlist e artista usam as cores da capa, e as outras páginas usam as da música que está tocando. Com uma cor personalizada, as páginas sem capa própria usam a cor que você escolher para cada modo.",
  pageTopRows: { topLight: "Modo claro", topDark: "Modo escuro" },
  pageTopPickerTitles: {
    topLight: "Cor do topo no modo claro",
    topDark: "Cor do topo no modo escuro",
  },
  keepFindFieldVisible: "Manter campo de busca visível",
  theFindFieldStaysUnderThePages:
    "O campo de busca fica sob o cabeçalho enquanto a lista rola, em vez de aparecer apenas ao puxar a lista para baixo.",
  oneOfHomesSectionsShownUnderThe:
    "Uma seção do Início, mostrada abaixo das linhas da Biblioteca quando há conteúdo.",
  everyShuffleUsesItALongPress:
    "Vale para todos os botões Aleatório. Mantenha um botão pressionado para escolher; em uma posição de Tocando agora, isso altera o botão.",
  backAgainToExit: "Voltar de novo para sair",
  dismisses: "Fecha",
  close: "Fechar",
  selectionActions: "Ações de seleção",
  more: "Mais",
  moreActions: "Mais ações",
  selectAll: "Selecionar tudo",
  ytMusicNote:
    "Iniciar sessão é opcional. Buscar, a reprodução e os mixes do Início usam sua conta. A sessão fica neste telefone. Com Baixar na melhor qualidade desativado, ou quando o Soulseek não encontra uma música, o download vem do YouTube Music: AAC a 256 kbps com Premium, cerca de 128 kbps sem Premium.",
  spotifyNote:
    "Iniciar sessão permite ao Wave ler suas playlists do Spotify e compartilhar as suas lá. Use seu e-mail e senha ou um código recebido por e-mail: Continuar com o Google pode não funcionar aqui. A sessão fica neste telefone, e o Wave se comunica com o Spotify como o player da web.",
  waveAccountNote:
    "Opcional. Guarda sua lista de músicas, playlists, favoritas, histórico de ouvidas e preferências para recuperá-los em outro telefone com a mesma conta.",
  waveAccountSignOutNote:
    "Finalizar sessão mantém tudo neste telefone. Apagar a conta remove o que o servidor do Wave guarda, sem apagar nada deste telefone.",
  longPressFootnote: (ms) =>
    `Mantenha a música de exemplo pressionada para sentir a duração. O padrão é ${formatNumber("pt-BR", ms)} ms.`,
  bounceFootnote: (percent) =>
    `Deslize a música de exemplo para sentir a elasticidade. O padrão é ${formatNumber("pt-BR", percent)}%.`,
  signedIn: (name, email) => `Sessão iniciada como ${name}${email === null ? "" : `, ${email}`}`,
  spotifySignedIn: (name) => `Sessão iniciada no Spotify como ${name}`,
  retryLine: (line) => `Tentar novamente ${line}`,
  removeFailure: (line) => `Remover ${line} dos downloads que falharam`,
  slot: (n) => `Posição ${n}`,
  moveButtonToSlot: (slot) => `Mover botão para ${slot}`,
  swipeHint: (side) =>
    `Escolhe a ação de deslizar para a ${side === "left" ? "esquerda" : "direita"}`,
  minutes: (n) =>
    `${formatNumber("pt-BR", n)} ${plural("pt-BR", n, { zero: "minutos", one: "minuto", other: "minutos" })}`,
  seconds: (n) => `${formatNumber("pt-BR", n)} s`,
  downloadedLine: (count, line) => `${count} baixadas, ${line}`,
  colourMode: (mode, colour) => `Modo ${mode.toLowerCase()}: ${colour}`,
  adjustedColour: (light, dark) =>
    `Ajustada para ficar legível ${light && dark ? "nos seus fundos" : light ? "no seu fundo claro" : "no seu fundo escuro"}, como na amostra.`,
  clearPhotos: (n) =>
    `${plural("pt-BR", n, { zero: "Nenhuma foto baixada pelo Wave será apagada", one: "A foto que o Wave baixou será apagada", other: `As ${formatNumber("pt-BR", n)} fotos que o Wave baixou serão apagadas` })}. Os artistas mostram as capas dos álbuns até as fotos serem baixadas de novo.`,
  newFiles: (read, total) => `${read} de ${total} arquivos novos ou alterados lidos`,
  indexedFiles: (read, total) => `${read} de ${total} arquivos indexados`,
  foundFiles: (n, count) =>
    `${n} ${plural("pt-BR", count, { zero: "arquivos encontrados", one: "arquivo encontrado", other: "arquivos encontrados" })}`,
  selected: (n, count) =>
    `${n} ${plural("pt-BR", count, { zero: "selecionados", one: "selecionado", other: "selecionados" })}`,
  folderCovered: (name) => `O Wave já mostra as músicas de ${name}, que inclui esta pasta.`,
  folderIgnored: (name) => `O Wave já ignora ${name}, que inclui esta pasta.`,
  savedColour: (n, hex) => `Cor salva ${n}, ${hex}`,
  removeSavedColour: (name) => `Remover ${name}`,
  removeFolder: (name) => `Remover ${name}?`,
  couldntFixSongsToast: (message) => `Não foi possível corrigir as músicas: ${message}`,
  musicFolderCount: (n) =>
    `${formatNumber("pt-BR", n)} ${plural("pt-BR", n, { one: "pasta de música", other: "pastas de música" })}`,
  artistCount: (n) =>
    `${formatNumber("pt-BR", n)} ${plural("pt-BR", n, { one: "artista", other: "artistas" })}`,
  // Only the first letter drops: feature names inside keep their capital ("editar Início").
  titleLongPressHint: (label) =>
    `Toque e segure para ${label.charAt(0).toLowerCase()}${label.slice(1)}`,
};
