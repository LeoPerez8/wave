/**
 * Search in Settings (#2664): every setting by name, with the page it is on. A new setting gets a
 * line under its page in `PAGE_SETTINGS`; a new page needs an entry there to compile, and
 * `settings/settingsSearch.test.ts` in the app fails for a Settings route no entry opens.
 *
 * It matches as Find does (`findInPlaylist.ts`), by the name in either language and a few words
 * that aren't in it.
 */

import { en, type Catalogue } from "./catalogueEn.ts";
import { ptBR } from "./cataloguePtBr.ts";
import type { PlaylistFindText } from "./findInPlaylist.ts";
import { SETTINGS_PAGES, type SettingsIcon, type SettingsPage } from "./settingsPages.ts";

/** Where a found setting leads. */
export type SettingRoute = `/settings/${string}` | "/music-folders";

/** A setting as Search in Settings lists it. */
export interface SettingEntry {
  readonly key: string;
  /** What its page calls it. */
  readonly title: string;
  /** The page it is on; null for a page itself. */
  readonly pageTitle: string | null;
  /** Its page's glyph. */
  readonly icon: SettingsIcon;
  /** Its page's screen, or its own when it has one. */
  readonly route: SettingRoute;
  /** What finds it: its name in both languages, then its extra words. */
  readonly text: PlaylistFindText;
}

/**
 * What a setting's row needs to be on its page: YT Music on, its account or the Wave account signed
 * in, a build with Wave's service, an APK that can say which song links open Wave, and one that
 * can tell a link was copied. A row that only gives way to another as a switch changes (either
 * Crossfade) needs nothing: its page says how to bring it back.
 */
export const SETTING_NEEDS = [
  "ytMusic",
  "ytAccount",
  "waveAccount",
  "waveService",
  "songLinks",
  "copiedLinks",
] as const;
export type SettingNeed = (typeof SETTING_NEEDS)[number];

interface Setting {
  readonly name: (catalogue: Catalogue) => string;
  /** Extra words that find it, in either language; never shown. */
  readonly words?: string;
  /** Its own screen, for a setting that opens one. */
  readonly route?: SettingRoute;
  /** Its page hides its row unless it has each of these. */
  readonly needs?: readonly SettingNeed[];
}

/** Each page's extra words and the settings on it, pages and settings in the order they show. */
const PAGE_SETTINGS: Readonly<
  Record<SettingsPage, { readonly words?: string; readonly settings: readonly Setting[] }>
> = {
  playback: {
    words: "audio sound som reproducao",
    settings: [
      { name: (c) => c.settings.crossfade, words: "gapless transition fade transicao" },
      { name: (c) => c.settings.smartCrossfade, words: "gapless beat transition batida transicao" },
      { name: (c) => c.settings.nextSongEnters, words: "beat batida" },
      { name: (c) => c.settings.dontPlayExplicit, words: "clean filter filtro palavrao" },
      { name: (c) => c.settings.normalizeVolume, words: "loudness lufs altura" },
      { name: (c) => c.settings.continueWithMagicQueue, words: "autoplay radio automatica" },
      {
        name: (c) => c.home.adjustRecommendations,
        words: "magic queue mix mood fila humor",
        needs: ["ytMusic"],
      },
      { name: (c) => c.settings.buffer, words: "streaming preload offline carregar" },
    ],
  },
  lyricsAndTags: {
    words: "metadata metadados",
    settings: [
      { name: (c) => c.settings.fixSongsOnline, words: "lyrics genre lrclib letra genero" },
      { name: (c) => c.settings.fixSongsInTheWholeLibrary, words: "lyrics genre letra genero" },
      { name: (c) => c.settings.geniusInsights, words: "lyrics annotations letra anotacoes" },
      { name: (c) => c.settings.downloadArtistPhotos, words: "deezer pictures images imagens" },
      { name: (c) => c.settings.clearArtistPhotosText, words: "delete remove images imagens" },
    ],
  },
  downloads: {
    words: "failed quality space falhas qualidade espaco",
    settings: [
      { name: (c) => c.settings.downloadOnlyOnWifi, words: "wifi mobile data network dados rede" },
    ],
  },
  swipeActions: {
    words: "gestures gestos",
    settings: [
      { name: (c) => c.settings.swipeLeft, route: "/settings/swipe-actions/left" },
      { name: (c) => c.settings.swipeRight, route: "/settings/swipe-actions/right" },
    ],
  },
  dislikedSongs: { words: "blocked hidden bloqueadas", settings: [] },
  history: { words: "plays played recent tocadas recentes", settings: [] },
  appearance: {
    words: "dark light mode system escuro claro modo sistema",
    settings: [
      { name: (c) => c.looks.yourLooks, words: "style preset estilo" },
      {
        name: (c) => c.looks.communityLooks,
        words: "style gallery estilo galeria",
        route: "/settings/community-looks",
        needs: ["waveService"],
      },
      { name: (c) => c.settings.colourAtTheTopOfPages, words: "color gradient degrade gradiente" },
      {
        name: (c) => c.settings.theme,
        words: "color colour background primary secondary icon cor cores fundo primaria icone",
      },
      {
        name: (c) => c.settings.glass,
        words: "blur refraction tint rim transparency desfoque refracao transparencia",
      },
    ],
  },
  touchAndMotion: {
    words: "gestures animation gestos animacao",
    settings: [
      { name: (c) => c.settings.bounceAmount, words: "animation spring animacao" },
      { name: (c) => c.settings.longpressDelay, words: "hold press segurar pressionar" },
      { name: (c) => c.settings.coverGestures, words: "tap double artwork album toque duplo" },
    ],
  },
  layout: {
    words: "customize order buttons personalizar ordem botoes",
    settings: [
      { name: (c) => c.settings.layoutPages.home, words: "sections order secoes ordem" },
      { name: (c) => c.settings.layoutPages.library, words: "sections order secoes ordem" },
      { name: (c) => c.settings.layoutPages.playlists, words: "sections order secoes ordem" },
      { name: (c) => c.settings.layoutPages.tabBar, words: "buttons order botoes ordem" },
      { name: (c) => c.settings.layoutPages.nowPlaying, words: "buttons player botoes" },
      { name: (c) => c.playbackText.shuffle, words: "random real smart even mix" },
      { name: (c) => c.settings.keepFindFieldVisible, words: "search pesquisa" },
    ],
  },
  accounts: {
    words: "sign in login google entrar",
    settings: [
      { name: () => "YT Music", words: "youtube google account login conta" },
      { name: (c) => c.settings.useYTMusic, words: "youtube online" },
      {
        name: (c) => c.settings.useMobileDataForYtMusic,
        words: "youtube wifi network rede",
        needs: ["ytMusic"],
      },
      {
        name: (c) => c.imports.exportToYtMusic,
        words: "youtube playlists",
        needs: ["ytMusic", "ytAccount"],
      },
      { name: () => "Spotify", words: "account login import conta importar" },
      {
        name: (c) => c.settings.openSongLinksInWave,
        words: "default url padrao",
        needs: ["songLinks"],
      },
      {
        name: (c) => c.settings.offerCopiedLinks,
        words: "clipboard paste url colar",
        needs: ["songLinks", "copiedLinks"],
      },
      { name: (c) => c.settings.waveAccount, words: "sync backup login sincronizar" },
      {
        name: (c) => c.settings.publicProfile.label,
        words: "privacy orbit privacidade orbita",
        needs: ["waveAccount"],
      },
      {
        name: (c) => c.settings.missingSongsHead,
        words: "download sync baixar",
        needs: ["waveAccount"],
      },
      { name: (c) => c.settings.signOutOnAllPhones, words: "logout sair", needs: ["waveAccount"] },
      { name: (c) => c.settings.deleteAccount, words: "remove excluir", needs: ["waveAccount"] },
    ],
  },
  library: {
    settings: [
      {
        name: (c) => c.settings.musicFolders,
        words: "scan exclude storage sd card excluir armazenamento",
        route: "/music-folders",
      },
      { name: (c) => c.settings.skipVoiceNotesAndRecordings, words: "whatsapp audio" },
      {
        name: (c) => c.libraryHealth.title,
        words: "missing fix problems corrigir problemas",
        route: "/settings/library-health",
      },
      {
        name: (c) => c.libraryHealth.problems.duplicates,
        words: "repeated copies repetidas copias",
        route: "/settings/library-health/duplicates",
      },
      { name: (c) => c.settings.rescanLibrary, words: "refresh update atualizar escanear" },
      { name: (c) => c.settings.importBlackPlayerStats, words: "history plays historico" },
    ],
  },
  followedArtists: {
    words: "releases lancamentos",
    settings: [
      {
        name: (c) => c.shows.country,
        words: "shows concerts region regiao",
        needs: ["waveService"],
      },
    ],
  },
  versionHistory: {
    words: "changelog release update atualizacao",
    settings: [
      { name: (c) => c.versionHistory.showWhatsNew, words: "update atualizacao" },
      { name: (c) => c.versionHistory.sendLogs, words: "debug diagnostics diagnostico" },
      { name: (c) => c.settings.saveLogs, words: "debug diagnostics diagnostico" },
      { name: (c) => c.versionHistory.exportLogs, words: "debug share compartilhar" },
    ],
  },
  about: { words: "version update versao atualizacao", settings: [] },
};

const findText = (name: Setting["name"], words = ""): PlaylistFindText => ({
  title: name(en),
  artist: name(ptBR),
  album: words,
});

/** What finds [entry], for Find's list (`createFindableList`). */
export const settingFindText = (entry: SettingEntry): PlaylistFindText => entry.text;

/**
 * Every setting, named in [catalogue]'s language: each page, then the settings on it, without those
 * whose row the page hides now ([has] says what there is; everything by default).
 */
export const settingsIndex = (
  catalogue: Catalogue = en,
  has: (need: SettingNeed) => boolean = () => true,
): readonly SettingEntry[] =>
  (Object.keys(PAGE_SETTINGS) as SettingsPage[]).flatMap((page) => {
    const { words, settings } = PAGE_SETTINGS[page];
    const { icon, route } = SETTINGS_PAGES.find((entry) => entry.page === page)!;
    const pageName: Setting["name"] = (c) => c.settings.pages[page];
    const pageTitle = pageName(catalogue);
    return [
      {
        key: page,
        title: pageTitle,
        pageTitle: null,
        icon,
        route,
        text: findText(pageName, words),
      },
      ...settings
        .filter(({ needs = [] }) => needs.every(has))
        .map((setting) => ({
          key: `${page}/${setting.name(en)}`,
          title: setting.name(catalogue),
          pageTitle,
          icon,
          route: setting.route ?? route,
          text: findText(setting.name, setting.words),
        })),
    ];
  });
