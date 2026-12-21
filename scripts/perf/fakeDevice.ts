// A simulated phone running a simulated Wave, for `perf.ts run --dry-run` and the runner's
// tests. It answers every command the runner sends the way Android 14 prints it, keeps a
// virtual clock (sleeping costs no real time), and runs Core's perf recorder as the app
// does, so a dry run goes through target finding, logcat flushes, gfxinfo parsing and the
// metrics. It throws on any command it doesn't know, which catches a runner change that
// would send the phone something new. Its numbers are made up: never record them as results.
import { writeFileSync } from "node:fs";

import { createPerfRecorder, type PerfRecorder } from "../../packages/core/src/index.ts";
import type { Device } from "./runner.ts";

interface Frame {
  readonly start: number;
  readonly ms: number;
}

interface Node {
  readonly desc?: string;
  readonly text?: string;
  readonly bounds: readonly [number, number, number, number];
}

const INTERVAL = 1000 / 120;
/** A swipe quicker than this is a fling (the glass scenarios'); slower ones are drags. */
const FLING_MS = 200;
const ns = (ms: number): number => Math.round(ms * 1_000_000);
const TAB_ROUTES: Readonly<Record<string, string>> = {
  Home: "/",
  Library: "/library",
  Playlists: "/playlists",
  Search: "/search",
};

export interface FakeDeviceOptions {
  /** Whether the simulated app is a perf build. */
  readonly perfBuild?: boolean;
  /** The tabs on the simulated tab bar, by label. */
  readonly tabs?: readonly string[];
  /** The phone's API level. */
  readonly sdk?: number;
  /** Rules already in the app's saved ART profile. */
  readonly savedProfile?: readonly string[];
  /** What profileinstaller answers an install with (ProfileInstaller's result codes). */
  readonly installResult?: number;
  /** The artist on the simulated Library › Artists list. */
  readonly artist?: string;
  /** The named playlist on the simulated Library › Playlists list. */
  readonly playlist?: string;
  /** Draws its glass as shipped whatever probe the launch asks for (a build without #316). */
  readonly ignoresGlassProbe?: boolean;
  /**
   * `am start` with only the package can't resolve the launcher (an emulator's data with
   * several launcher-icon aliases enabled); naming the component still works.
   */
  readonly launcherByPackageFails?: boolean;
  /** A cold launch outlasts `am start -W`'s wait ("Status: timeout"), though the app comes up. */
  readonly coldLaunchTimesOut?: boolean;
  /**
   * Someone using the phone opens another app right after the nth tap reaches Wave; it stays
   * in front, taking the taps, until `monkey -p` brings Wave back (#1550).
   */
  readonly otherAppAfterTaps?: number;
  /**
   * After a launch, this many UI dumps find an empty screen: Home not yet drawn while startup
   * work holds a slow emulator (#2467's A/B, where no idle wait covers it).
   */
  readonly blankDumpsAfterLaunch?: number;
}

// The simulated app's code, as ART profile rules: what a launch runs, what its screens run.
const LAUNCH_RULES = [
  "HSPLdev/leoperez/wave/MainActivity;->onCreate(Landroid/os/Bundle;)V",
  "Ldev/leoperez/wave/MainActivity;",
  "HSPLcom/facebook/react/ReactInstanceManager;->createReactContext()V",
  "Lcom/facebook/react/ReactInstanceManager;",
];
const SCROLL_RULES = [
  "PLcom/facebook/react/views/scroll/ReactScrollView;->onTouchEvent(Landroid/view/MotionEvent;)Z",
  "Lcom/facebook/react/views/scroll/ReactScrollView;",
];
const NOW_PLAYING_RULES = [
  "HPLandroidx/media3/session/MediaController;->getCurrentPosition()J",
  "Landroidx/media3/session/MediaController;",
];
/** The AndroidX library profile the simulated APK ships in assets/dexopt. */
const APK_BASELINE = [
  "HSPLandroidx/appcompat/app/AppCompatDelegate;-><clinit>()V",
  "Landroidx/appcompat/app/AppCompatDelegate;",
];
const PROFILE_RESULT = (code: number): string =>
  `Broadcasting: Intent { flg=0x400000 cmp=dev.leoperez.wave/androidx.profileinstaller.ProfileInstallReceiver }\nBroadcast completed: result=${code}\n`;

export class FakeDevice implements Device {
  readonly serial = "DRYRUN0001";
  readonly commands: string[] = [];
  private clock = 81_000_000;
  /** Flushes so far, which the made-up counters grow with. */
  private flushes = 0;
  private readonly perfBuild: boolean;
  private readonly tabs: readonly string[];
  private readonly artist: string;
  private readonly playlist: string;
  private readonly ignoresGlassProbe: boolean;
  private readonly launcherByPackageFails: boolean;
  private readonly coldLaunchTimesOut: boolean;
  private readonly otherAppAfterTaps: number | null;
  private readonly blankDumpsAfterLaunch: number;
  /** Dumps left that find the screen not yet drawn. */
  private blankDumps = 0;
  private tapsSeen = 0;
  /** Another app is in front of Wave. */
  private otherApp = false;
  private glassProbe = "live";
  private running = false;
  private recorder: PerfRecorder | null = null;
  private routes: string[] = ["/"];
  /** The tabs visited since the launch: a first visit builds the tab. */
  private visited = new Set<string>(["Home"]);
  private nowPlaying = false;
  private queue = false;
  private related = false;
  private keyboard = false;
  /** What is typed in Search's field. */
  private searchQuery = "";
  private importCard = false;
  private importing = false;
  private frames: Frame[] = [];
  private framesSinceReset = 0;
  private logcat: string[] = [];
  private nextTick = 0;
  private readonly sdk: number;
  private readonly installResult: number;
  /** ART's profile: what ran since the last save, and what is saved on disk. */
  private pendingRules = new Set<string>();
  private savedRules: Set<string>;
  private skipFile = false;
  private compilation = { status: "speed-profile", reason: "install-dm" };
  /** The songs in the queue: the fixture's, until Songs' Play queues the whole Library. */
  queueLength = 2_000;
  playing = false;
  screenOn = true;
  /** What Now Playing shows: the player, or its lyrics. */
  nowPlayingView: "player" | "lyrics" = "player";
  /** The running sleep timer's menu entry, if any. */
  sleepTimer: string | null = null;
  private sleepMenu = false;
  /** Home's menu (its ⋯): Edit Home and Settings (#1696). */
  private homeMenu = false;
  private playlistMenu = false;
  /** The JS thread's voluntary context switches since the launch: how often it woke. */
  private jsSwitches = 0;
  /** When the screen went off, while it is. */
  private offSince: number | null = null;

  constructor(options: FakeDeviceOptions = {}) {
    this.perfBuild = options.perfBuild ?? true;
    this.tabs = options.tabs ?? ["Home", "Library", "Playlists", "Search"];
    this.sdk = options.sdk ?? 36;
    this.installResult = options.installResult ?? 1;
    this.savedRules = new Set(options.savedProfile ?? []);
    this.artist = options.artist ?? "Radiohead";
    this.playlist = options.playlist ?? "Favorites";
    this.ignoresGlassProbe = options.ignoresGlassProbe ?? false;
    this.launcherByPackageFails = options.launcherByPackageFails ?? false;
    this.coldLaunchTimesOut = options.coldLaunchTimesOut ?? false;
    this.otherAppAfterTaps = options.otherAppAfterTaps ?? null;
    this.blankDumpsAfterLaunch = options.blankDumpsAfterLaunch ?? 0;
  }

  async sleep(ms: number): Promise<void> {
    this.advance(ms);
  }

  async pull(_remote: string, local: string): Promise<void> {
    writeFileSync(local, "dry-run trace placeholder\n");
  }

  async shell(command: string, _input?: string): Promise<string> {
    this.commands.push(command);
    this.advance(30);
    for (const [pattern, answer] of this.answers) {
      const match = pattern.exec(command);
      if (match !== null) return answer(match);
    }
    throw new Error(`Dry run: the simulated phone doesn't know "${command}".`);
  }

  // ---------------------------------------------------------------------------
  // Time

  private advance(ms: number): void {
    const until = this.clock + ms;
    while (this.nextTick <= until) {
      this.clock = Math.max(this.clock, this.nextTick);
      this.tick();
      this.nextTick = this.clock + 500;
    }
    this.clock = until;
  }

  /**
   * What the app does on its own: the perf build's flush check, which wakes the
   * JS thread every 500 ms while the app is in front and stops while it is away.
   * With the screen off and music playing, the simulated app's JS thread wakes
   * twice a minute, for a playback event.
   */
  private tick(): void {
    if (this.offSince !== null) {
      if (this.playing && (this.clock - this.offSince) % 30_000 < 500) {
        this.jsSwitches++;
        this.recorder?.render("js:player.playbackState");
      }
      return;
    }
    if (this.running) this.jsSwitches++;
    if (this.recorder?.dueForFlush() !== true) return;
    const meta = {
      perfBuild: true,
      commit: "0000000",
      "startup.startTime": 81_000_100,
      "startup.endTime": 81_000_900,
      "library.tracks": 12_345,
      "library.playlists": 40,
      "library.playlistItems": 6_000,
      "library.largestPlaylist": 2_500,
      "library.playEvents": 54_321,
      "glass.probe": this.glassProbe,
      "glass.blur": 24,
      "glass.refraction": 12,
      "glass.tint": 72,
      "glass.rim": true,
      ...(this.importing
        ? {
            "import.running": true,
            "import.done": 120,
            "import.total": 2_000,
            "import.progressShown": this.flushes * 4,
            // What the playlists cost (apps/mobile/src/library/db/playlistWork.ts), since launch.
            "playlistWork.listReads": this.flushes,
            "playlistWork.notifiedAll": 1,
            "playlistWork.decoded.affected": this.flushes * 20,
            "playlistWork.decoded.unrelated": 0,
            "playlistWork.summarized.affected": this.flushes,
            "playlistWork.summarized.unrelated": 0,
            "playlistWork.pageReads.affected": 0,
            "playlistWork.pageReads.unrelated": 0,
            "playlistWork.appends.affected": this.flushes * 4,
            "playlistWork.appends.unrelated": 0,
            "playlistWork.notified.affected": this.flushes * 4,
            "playlistWork.notified.unrelated": 0,
          }
        : {}),
      // The shared Library queries' counters (apps/mobile/src/library/sharedQueries.ts), since launch.
      "libraryQueries.entries": 9,
      "libraryQueries.retained": 1,
      "libraryQueries.consumers": 14,
      "libraryQueries.reads": 20 + this.flushes * 3,
      "libraryQueries.shared": 5 + this.flushes,
      "libraryQueries.paused": this.importing ? this.flushes * 4 : 0,
      "libraryQueries.discarded": 0,
      "libraryQueries.evicted": this.flushes,
      // Hermes's used heap, and the playback stores' subscribers (apps/mobile/src/perf/PerfProbe.tsx).
      "js.heapUsed": 48_000_000 + this.flushes * 1_000,
      "listeners.playback": 6,
      "listeners.queue": 3,
      "listeners.queueTracks": 2,
      "listeners.nowPlaying": 4,
      // Search's index counters (apps/mobile/src/search/searchIndex.ts), since launch.
      "search.entries": 13_000,
      "search.prepared": 13_000,
      "search.indexes": 1,
    };
    this.flushes++;
    this.logcat.push(...this.recorder.drain(meta));
  }

  // ---------------------------------------------------------------------------
  // The simulated app

  private get route(): string {
    return this.routes[this.routes.length - 1] ?? "/";
  }

  private launch(command: string): string {
    if (this.launcherByPackageFails && / -p \S+/.test(command))
      return "Starting: Intent { act=android.intent.action.MAIN }\nError: Activity not started, unable to resolve Intent\n";
    const probe = / --es wave\.perf\.glass (\S+)/.exec(command)?.[1];
    this.glassProbe = this.ignoresGlassProbe || probe === undefined ? "live" : probe;
    this.running = true;
    this.blankDumps = this.blankDumpsAfterLaunch;
    this.ran(LAUNCH_RULES);
    // profileinstaller writes the APK's profile once the app has started, unless told to skip.
    if (!this.skipFile && this.installResult === 1)
      for (const rule of APK_BASELINE) this.savedRules.add(rule);
    this.routes = ["/"];
    this.visited = new Set(["Home"]);
    this.nowPlaying =
      this.queue =
      this.related =
      this.keyboard =
      this.importCard =
      this.sleepMenu =
      this.homeMenu =
        false;
    this.nowPlayingView = "player";
    this.sleepTimer = null;
    this.jsSwitches = 0;
    this.searchQuery = "";
    this.frames = [];
    this.framesSinceReset = 0;
    this.recorder = this.perfBuild ? createPerfRecorder({ now: () => this.clock }) : null;
    this.render(this.clock + 200, 40);
    this.advance(750);
    if (this.coldLaunchTimesOut)
      return "Starting: Intent { act=android.intent.action.MAIN }\nStatus: timeout\nLaunchState: UNKNOWN (-1)\nActivity: dev.leoperez.wave/.MainActivity\nWaitTime: 10012\nComplete\n";
    return "Starting: Intent { act=android.intent.action.MAIN }\nStatus: ok\nLaunchState: COLD\nActivity: dev.leoperez.wave/.MainActivity\nTotalTime: 742\nWaitTime: 760\nComplete\n";
  }

  /** [count] frames from [start], one of them long, as a transition draws. */
  private render(start: number, count: number): void {
    for (let i = 0; i < count; i++) {
      this.frames.push({ start: start + i * INTERVAL, ms: i === 3 ? 21 : 6 });
    }
    this.framesSinceReset += count;
  }

  /** The sheet's trace for [event]: its step, spring, phase listeners and first motion. */
  private sheetStep(event: string, spring: string): void {
    this.advance(4);
    this.respond("nowPlaying.step", event);
    this.advance(1);
    this.respond("nowPlaying.spring", spring);
    this.advance(2);
    this.respond("nowPlaying.notified");
    this.advance(9);
    this.respond("nowPlaying.motion", "3");
  }

  /** A mark at the simulated clock's time, as the app's `perfMark`. */
  private respond(name: string, detail?: string): void {
    this.recorder?.mark(name, detail);
  }

  private navigate(to: string | null): void {
    this.render(this.clock + 8, 36);
    this.recorder?.render("TabBar");
    this.recorder?.render("MiniPlayer");
    if (to === null) this.routes.pop();
    else this.routes.push(to);
    this.advance(120);
    this.respond("route", this.route);
  }

  private tap(x: number, y: number): void {
    if (this.otherApp) return;
    this.tapsSeen++;
    this.tapAt(x, y);
    if (this.tapsSeen === this.otherAppAfterTaps) this.otherApp = true;
  }

  private tapAt(x: number, y: number): void {
    const node = this.nodes().find(
      ({ bounds: [left, top, right, bottom] }) =>
        x >= left && x <= right && y >= top && y <= bottom,
    );
    this.recorder?.touch(this.clock - 4);
    this.advance(12);
    if (node === undefined) return;
    const label = node.desc ?? node.text ?? "";
    const tabRoute = TAB_ROUTES[label];
    if (this.playlistMenu && label === "Select") {
      this.playlistMenu = false;
      this.respond("playlist.command", JSON.stringify({ gesture: 1, atMs: this.clock }));
      this.advance(15);
      this.respond("playlist.selected");
      return;
    }
    if (tabRoute !== undefined && node.desc !== undefined) {
      const first = !this.visited.has(label);
      this.visited.add(label);
      this.routes = [tabRoute];
      this.advance(first ? 60 : 20);
      this.respond("tab.commit", `${label} ${first ? "first" : "warm"}`);
      this.render(this.clock, 30);
      this.advance(10);
      this.respond("tab.layout", label);
      this.advance(70);
      this.respond("route", tabRoute);
      this.respond("tab.settled", label);
      if (label === "Search") {
        this.advance(180);
        this.keyboard = true;
        this.respond("keyboard.show");
      }
    } else if (label === "Clear search") {
      this.searchQuery = "";
      this.render(this.clock, 10);
    } else if (label === "Home options") {
      this.homeMenu = true;
      this.render(this.clock, 12);
    } else if (label === "Settings") {
      // The gear on Home's title line (#1932), or the entry in Home's older menu (#1696).
      this.homeMenu = false;
      this.navigate("/settings");
    } else if (label === "About Wave") this.navigate("/settings/version-history");
    else if (label === "Layout") this.navigate("/settings/layout");
    else if (label === "Albums") this.navigate("/library/albums");
    else if (label === "Songs") {
      this.navigate("/library/songs");
      // The list reads its songs after the screen commits, then shows its first rows.
      this.recorder?.render("SongsList");
      this.render(this.clock, 8);
      this.advance(40);
      this.respond("songs.rows", "page");
    } else if (label === "Artists") this.navigate("/library/artists");
    else if (label === this.artist && this.route === "/library/artists") {
      this.navigate("/library/artist/1");
      // The page's songs show on the frame after it's read.
      this.recorder?.render("ArtistContent");
      this.render(this.clock, 6);
      this.advance(30);
      this.respond("artist.page", "songs");
    } else if (label === "Playlists") this.navigate("/library/playlists");
    else if (label === this.playlist && ["/playlists", "/library/playlists"].includes(this.route)) {
      this.navigate("/library/playlist/1");
      if (this.playlist === "A Date Archive") this.respond("playlist.releaseAll");
      this.respond(
        "playlists.publish",
        JSON.stringify({
          source: "list",
          revision: 1,
          rows: 1000,
          bytes: 64000,
          deltaMs: 1,
          dispatchMs: 0.5,
        }),
      );
      this.advance(6);
      this.respond(
        "playlists.apply",
        JSON.stringify({ source: "list", revision: 1, decodeMs: 2, diffMs: 1, applyMs: 1 }),
      );
    } else if (label === "Back") this.navigate(null);
    else if (label.startsWith("Now playing:")) {
      this.ran(NOW_PLAYING_RULES);
      this.nowPlaying = true;
      this.sheetStep("tap", "rise");
      this.render(this.clock, 40);
      this.advance(16);
      this.respond("nowPlaying.shown");
    } else if (label === "Close Now Playing") {
      this.nowPlaying = this.queue = false;
      this.sheetStep("close", "closed");
      this.render(this.clock, 40);
      this.advance(16);
      this.respond("nowPlaying.hidden");
    } else if (label === "Queue" || label === "Show player") {
      this.queue = label === "Queue";
      this.related = false;
      this.render(this.clock, 24);
      this.recorder?.render("UpNextList");
      this.advance(90);
      if (this.queue) this.respond("visible", "queue");
    } else if (label === "Play" || label === "Pause") {
      this.playing = label === "Play";
      // Songs' Play queues the whole Library.
      if (this.route === "/library/songs" && !this.nowPlaying) this.queueLength = 12_345;
      this.render(this.clock, 4);
    } else if (label === "Lyrics") {
      this.nowPlayingView = "lyrics";
      this.recorder?.render("SyncedLyrics");
      this.render(this.clock, 20);
    } else if (label === "Sleep timer") {
      this.sleepMenu = true;
      this.render(this.clock, 12);
    } else if (label === "60 Minutes") {
      this.sleepMenu = false;
      this.sleepTimer = label;
      this.recorder?.render("SleepTimerLabel");
      this.render(this.clock, 12);
    } else if (label === "Next track") {
      this.render(this.clock, 12);
      this.advance(30);
      this.respond("queue.synced", `seek ${this.queueLength}`);
    } else if (label === "Import") {
      this.importCard = false;
      this.importing = true;
      this.render(this.clock, 20);
      this.advance(40);
      this.respond("import.done", "2000");
    }
  }

  /** Keys typed into the focused field: Search narrows its results with each one. */
  private type(text: string): void {
    if (!this.keyboard || this.route !== "/search") return;
    for (const key of text) {
      this.searchQuery += key;
      this.advance(8);
      this.respond("search.typed", this.searchQuery);
      this.respond(
        "input.load",
        JSON.stringify({ playing: this.playing, scan: false, downloads: 0 }),
      );
      this.render(this.clock, 4);
      this.advance(40);
      this.respond("search.results", this.searchQuery);
    }
  }

  private ran(rules: readonly string[]): void {
    for (const rule of rules) this.pendingRules.add(rule);
  }

  /** What profileinstaller's receiver does with a broadcast; answers its result code. */
  private profileInstaller(action: string, extra: string | undefined): string {
    switch (action) {
      case "SAVE_PROFILE":
        if (!this.running) return PROFILE_RESULT(13);
        for (const rule of this.pendingRules) this.savedRules.add(rule);
        this.pendingRules.clear();
        return PROFILE_RESULT(12);
      case "SKIP_FILE":
        this.skipFile = extra === "WRITE_SKIP_FILE";
        return PROFILE_RESULT(this.skipFile ? 10 : 11);
      case "INSTALL_PROFILE":
        if (this.installResult === 1) for (const rule of APK_BASELINE) this.savedRules.add(rule);
        return PROFILE_RESULT(this.installResult);
      default:
        throw new Error(`Dry run: profileinstaller has no action ${action}.`);
    }
  }

  /**
   * A finger dragged for [durationMs]: the app draws a frame per refresh while it moves. A
   * quick one is a fling: the list scrolls on for about 1.5 s, more frames than gfxinfo keeps.
   */
  private swipe(x: number, y: number, endX: number, endY: number, durationMs: number): void {
    if (this.route === "/playlists" && durationMs === 800) this.playlistMenu = true;
    this.ran(SCROLL_RULES);
    this.recorder?.touch(this.clock - 4);
    this.respond(
      "input.load",
      JSON.stringify({ playing: this.playing, scan: false, downloads: 0 }),
    );
    this.render(this.clock + 8, durationMs < FLING_MS ? 180 : Math.round(durationMs / INTERVAL));
    this.recorder?.render("js:drag.end");
    this.advance(durationMs);
    if (this.nowPlaying && !this.queue && !this.related) {
      if (endX < x && endY === y) {
        this.queue = true;
        this.respond("visible", "queue");
      } else if (endY < y && endX === x) this.related = true;
    }
  }

  private back(): void {
    this.playlistMenu = false;
    if (this.keyboard) this.keyboard = false;
    else if (this.nowPlaying) this.nowPlaying = this.queue = false;
    else if (this.routes.length > 1) this.routes.pop();
    this.render(this.clock + 8, 20);
  }

  private nodes(): Node[] {
    if (!this.running) return [];
    if (this.importCard) return [{ text: "Import", bounds: [900, 2400, 1300, 2520] }];
    if (this.playlistMenu) return [{ text: "Select", bounds: [50, 1000, 1000, 1200] }];
    if (this.homeMenu)
      return [
        { text: "Edit Home", desc: "Edit Home", bounds: [700, 330, 1400, 450] },
        { text: "Settings", desc: "Settings", bounds: [700, 450, 1400, 570] },
      ];
    if (this.nowPlaying && this.sleepMenu)
      return [{ text: "60 Minutes", desc: "60 Minutes", bounds: [800, 1800, 1300, 1900] }];
    if (this.nowPlaying)
      return [
        { desc: "Close Now Playing", bounds: [640, 120, 800, 260] },
        { desc: this.playing ? "Pause" : "Play", bounds: [640, 2500, 800, 2640] },
        { desc: "Lyrics", bounds: [100, 2800, 240, 2940] },
        { desc: "Sleep timer", bounds: [400, 2800, 540, 2940] },
        ...(this.queue
          ? [{ desc: "Remove Airbag from Up Next", bounds: [1128, 828, 1272, 972] } as Node]
          : [{ desc: "Playback position", bounds: [96, 2200, 1344, 2296] } as Node]),
        // The player's edge handle opens the Queue; the Queue's header goes back to the player.
        this.queue || this.related
          ? { desc: "Show player", bounds: [96, 300, 1000, 450] }
          : { desc: "Queue", bounds: [1100, 2800, 1240, 2940] },
      ];
    const route = this.route;
    if (route.startsWith("/settings") || route.startsWith("/library/"))
      return [
        { desc: "Back", bounds: [40, 140, 180, 280] },
        ...(route === "/settings"
          ? [
              { text: "Layout", bounds: [80, 700, 600, 800] } as Node,
              { text: "About Wave", bounds: [80, 1500, 600, 1600] } as Node,
            ]
          : []),
        ...(route === "/library/artists"
          ? [{ text: this.artist, bounds: [80, 700, 900, 800] } as Node]
          : []),
        ...(route === "/library/playlists"
          ? [{ text: this.playlist, bounds: [80, 700, 900, 800] } as Node]
          : []),
        ...(route === "/library/songs"
          ? [
              { desc: "Play", bounds: [80, 500, 400, 600] } as Node,
              { desc: "Airbag, Radiohead, OK Computer", bounds: [80, 700, 1400, 820] } as Node,
              { desc: "Next track", bounds: [1260, 2720, 1380, 2840] } as Node,
            ]
          : []),
      ];
    const tabs = this.tabs.map((label, i): Node => ({
      desc: label,
      bounds: [80 + i * 300, 2900, 340 + i * 300, 3040],
    }));
    const mini: Node = { desc: "Now playing: Airbag, Radiohead", bounds: [40, 2700, 1400, 2860] };
    if (route === "/playlists")
      return [{ text: this.playlist, bounds: [80, 700, 900, 800] }, mini, ...tabs];
    if (route === "/search")
      return [
        ...(this.searchQuery === ""
          ? []
          : [{ desc: "Clear search", bounds: [1260, 400, 1400, 540] } as Node]),
        mini,
        ...tabs,
      ];
    if (route === "/library")
      return [
        { text: "Albums", bounds: [80, 700, 600, 800] },
        { text: "Songs", bounds: [80, 900, 600, 1000] },
        { text: "Artists", bounds: [80, 1100, 600, 1200] },
        { text: "Playlists", bounds: [80, 1300, 600, 1400] },
        mini,
        ...tabs,
      ];
    return [
      { desc: "Settings", bounds: [1120, 180, 1260, 320] },
      { desc: "Home options", bounds: [1260, 180, 1400, 320] },
      { desc: "Next track", bounds: [1260, 2720, 1380, 2840] },
      mini,
      ...tabs,
    ];
  }

  private uiDump(): string {
    if (this.blankDumps > 0) {
      this.blankDumps -= 1;
      return "";
    }
    const nodes = this.nodes()
      .map(
        (node, i) =>
          `<node index="${i}" text="${node.text ?? ""}" class="android.view.ViewGroup" package="dev.leoperez.wave" content-desc="${
            node.desc ?? ""
          }" bounds="[${node.bounds[0]},${node.bounds[1]}][${node.bounds[2]},${node.bounds[3]}]" />`,
      )
      .join("");
    return `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0"><node index="0" text="" class="android.widget.FrameLayout" content-desc="" bounds="[0,0][1440,3120]">${nodes}</node></hierarchy>`;
  }

  private gfxinfo(): string {
    if (!this.running) return "No process found for: dev.leoperez.wave\n";
    const kept = this.frames.slice(-120);
    const sorted = this.frames.map((frame) => frame.ms).toSorted((a, b) => a - b);
    const at = (q: number) =>
      Math.round(sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)] ?? 0);
    const late = this.frames.filter((frame) => frame.ms > 2 * INTERVAL).length;
    const histogram = new Map<number, number>();
    for (const ms of sorted)
      histogram.set(Math.round(ms), (histogram.get(Math.round(ms)) ?? 0) + 1);
    const rows = kept.map((frame) => {
      const after = (ms: number): number => ns(frame.start + ms);
      // Pre-draw and layout 0.5 ms, draw 1 ms, sync 0.4 ms, then the RenderThread draws until
      // 1 ms before the frame completes, and the GPU finishes with it.
      return [
        0,
        1,
        after(0),
        after(0),
        0,
        after(0.5),
        after(0.5),
        after(0.5),
        after(1),
        after(2 * INTERVAL),
        ns(INTERVAL),
        after(0),
        after(2),
        after(2.1),
        after(2.5),
        after(frame.ms - 1),
        after(frame.ms),
        0,
        0,
        after(frame.ms),
        after(frame.ms),
        0,
        0,
        "",
      ].join(",");
    });
    return [
      "** Graphics info for pid 4242 [dev.leoperez.wave] **",
      `Total frames rendered: ${this.framesSinceReset}`,
      `Janky frames: ${late} (0.00%)`,
      `50th percentile: ${at(0.5)}ms`,
      `90th percentile: ${at(0.9)}ms`,
      `95th percentile: ${at(0.95)}ms`,
      `99th percentile: ${at(0.99)}ms`,
      "Number Missed Vsync: 0",
      "Number High input latency: 0",
      `Number Slow UI thread: ${late}`,
      "Number Slow bitmap uploads: 0",
      "Number Slow issue draw commands: 0",
      `Number Frame deadline missed: ${late}`,
      `HISTOGRAM: ${[...histogram].map(([ms, count]) => `${ms}ms=${count}`).join(" ")}`,
      "",
      "\tdev.leoperez.wave/dev.leoperez.wave.MainActivity/android.view.ViewRootImpl@1 (visibility=0)",
      "---PROFILEDATA---",
      "Flags,FrameTimelineVsyncId,IntendedVsync,Vsync,InputEventId,HandleInputStart,AnimationStart,PerformTraversalsStart,DrawStart,FrameDeadline,FrameInterval,FrameStartTime,SyncQueued,SyncStart,IssueDrawCommandsStart,SwapBuffers,FrameCompleted,DequeueBufferDuration,QueueBufferDuration,GpuCompleted,SwapBuffersCompleted,DisplayPresentTime,CommandSubmissionDuration,",
      ...rows,
      "---PROFILEDATA---",
      "",
    ].join("\n");
  }

  private readonly answers: readonly [RegExp, (match: RegExpExecArray) => string][] = [
    [
      /^input keyevent KEYCODE_WAKEUP$/,
      () => {
        if (this.offSince !== null) {
          this.offSince = null;
          this.recorder?.away(false);
          this.render(this.clock + 20, 30);
        }
        this.screenOn = true;
        return "";
      },
    ],
    [
      /^input keyevent KEYCODE_SLEEP$/,
      () => {
        this.screenOn = false;
        this.offSince = this.clock;
        this.recorder?.away(true);
        return "";
      },
    ],
    [/^wm dismiss-keyguard$/, () => ""],
    [
      /^p=\$\(pidof \S+\) && for t in \/proc\/\$p\/task\/\*; do /,
      () =>
        this.running
          ? `4242 ${2 * this.jsSwitches + 100} dev.leoperez.wave\n4300 ${this.jsSwitches} mqt_v_js\n4310 ${this.frames.length} RenderThread\n4320 7 AsyncTask #1\n`
          : "",
    ],
    [
      /^p=\$\(pidof \S+\) && echo "pid \$p" && read up rest < \/proc\/uptime/,
      // CPU time that grows with the frames drawn, as a touch's work would.
      () =>
        this.running
          ? `pid 4242\nup ${(this.clock / 1000).toFixed(2)}\n4242 ${this.frames.length * 4_000_000} dev.leoperez.wave\n4300 ${this.jsSwitches * 2_000_000} mqt_v_js\n4310 ${this.frames.length * 3_000_000} RenderThread\n`
          : "",
    ],
    [
      /^cmd package compile -m (\S+) -f \S+$/,
      (match) => {
        this.compilation = { status: match[1] ?? "?", reason: "cmdline" };
        return "Success\n";
      },
    ],
    [
      /^cmd package compile --reset \S+$/,
      () => {
        this.savedRules.clear();
        this.pendingRules.clear();
        this.compilation = { status: "verify", reason: "install" };
        return "Success\n";
      },
    ],
    [
      /^am broadcast -a androidx\.profileinstaller\.action\.(\w+)(?: -e EXTRA_SKIP_FILE_OPERATION (\w+))? --include-stopped-packages \S+\/androidx\.profileinstaller\.ProfileInstallReceiver$/,
      (match) => this.profileInstaller(match[1] ?? "", match[2]),
    ],
    [/^pm dump-profiles --dump-classes-and-methods \S+$/, () => ""],
    [
      /^cat \/data\/misc\/profman\/\S+-primary\.prof\.txt$/,
      () => [...this.savedRules].map((rule) => `${rule}\n`).join(""),
    ],
    [/^wm size$/, () => "Physical size: 1440x3120\n"],
    [
      /^getprop$/,
      () =>
        `[ro.product.manufacturer]: [samsung]\n[ro.product.model]: [SM-DRYRUN]\n[ro.build.version.release]: [16]\n[ro.build.version.sdk]: [${this.sdk}]\n[ro.build.fingerprint]: [samsung/dryrun/dryrun:16/DRY/1:user/release-keys]\n`,
    ],
    [
      /^dumpsys package \S+$/,
      () =>
        `  Package [dev.leoperez.wave] (1):\n    versionCode=503 minSdk=31 targetSdk=36\n    versionName=0.5.3-ti\n    lastUpdateTime=2026-10-16 09:00:00\nDexopt state:\n  [dev.leoperez.wave]\n    path: /data/app/base.apk\n      arm64: [status=${this.compilation.status}] [reason=${this.compilation.reason}]\n`,
    ],
    [
      /^dumpsys display$/,
      () =>
        "  mActiveSfDisplayMode=DisplayMode{id=1, width=1440, height=3120, refreshRate=120.0}\n",
    ],
    [
      /^settings get (system|secure|global) (\S+)$/,
      (match) => (match[2]?.includes("scale") ? "1.0\n" : "120.0\n"),
    ],
    [/^dumpsys thermalservice$/, () => "Thermal Status: 0\n"],
    [
      /^am force-stop \S+$/,
      () => {
        // A killed app loses what ART hadn't saved yet.
        this.pendingRules.clear();
        this.running = this.playing = false;
        this.offSince = null;
        this.recorder = null;
        return "";
      },
    ],
    [/^am start -W -S -a android\.intent\.action\.MAIN/, (match) => this.launch(match.input)],
    [
      /^am start -W -a android\.intent\.action\.MAIN/,
      (match) => {
        if (!this.running) return this.launch(match.input);
        this.render(this.clock + 20, 20);
        this.advance(180);
        return "Starting: Intent { act=android.intent.action.MAIN }\nStatus: ok\nLaunchState: HOT\nActivity: dev.leoperez.wave/.MainActivity\nTotalTime: 164\nWaitTime: 170\nComplete\n";
      },
    ],
    [
      /^cmd package resolve-activity --brief -a android\.intent\.action\.MAIN -c android\.intent\.category\.LAUNCHER (\S+)$/,
      (match) =>
        `priority=0 preferredOrder=0 match=0x108000 specificIndex=-1 isDefault=false\n${match[1]}/.LauncherIcon_teal_ember\n`,
    ],
    [/^input keyevent 3$/, () => ""],
    [
      /^am start -a android\.intent\.action\.SEND .* \S+$/,
      () => {
        this.importCard = true;
        this.render(this.clock + 30, 30);
        return "Starting: Intent { act=android.intent.action.SEND }\n";
      },
    ],
    [
      /^dumpsys activity activities \| grep/,
      () =>
        this.otherApp
          ? "  topResumedActivity=ActivityRecord{2 u0 com.android.settings/.SubSettings t10}\n"
          : this.running
            ? "  topResumedActivity=ActivityRecord{1 u0 dev.leoperez.wave/.MainActivity t9}\n"
            : "",
    ],
    [
      /^monkey -p \S+ 1$/,
      () => {
        this.otherApp = false;
        if (!this.running) this.launch("monkey");
        return "Events injected: 1\n";
      },
    ],
    [/^logcat -c$/, () => ((this.logcat = []), "")],
    [/^logcat -d -v raw -s ReactNativeJS:V$/, () => this.logcat.join("\n")],
    [
      /^rm -f \S+; uiautomator dump \S+ >\/dev\/null 2>&1; cat \S+ 2>\/dev\/null \|\| true$/,
      () => this.uiDump(),
    ],
    [/^dumpsys gfxinfo \S+ reset$/, () => ((this.frames = []), (this.framesSinceReset = 0), "")],
    [/^dumpsys gfxinfo \S+ framestats$/, () => this.gfxinfo()],
    [
      /^input tap \d+ \d+(; input tap \d+ \d+)*$/,
      (match) => {
        for (const tap of match[0].split("; ")) {
          const [, x, y] = tap.split(" ").slice(1);
          this.tap(Number(x), Number(y));
          this.advance(60);
        }
        return "";
      },
    ],
    [/^input keyevent 4$/, () => (this.back(), "")],
    [/^input text '([^']*)'$/, (match) => (this.type(match[1] ?? ""), "")],
    [
      /^input swipe (-?\d+) (-?\d+) (-?\d+) (-?\d+) (\d+)$/,
      (match) => {
        this.swipe(
          Number(match[1]),
          Number(match[2]),
          Number(match[3]),
          Number(match[4]),
          Number(match[5]),
        );
        return "";
      },
    ],
    [/^wm density$/, () => "Physical density: 480\n"],
    [
      /^dumpsys meminfo \S+$/,
      () =>
        this.running
          ? " App Summary\n           Java Heap:    20480                          40960\n         Native Heap:    61100                          62000\n            Graphics:    50000                          50000\n           TOTAL PSS:   245678            TOTAL RSS:   312345       TOTAL SWAP PSS:     1234\n\n Objects\n               Views:      542         ViewRootImpl:        2\n         AppContexts:        7           Activities:        1\n       Local Binders:       36        Proxy Binders:       52\n    Death Recipients:        2             WebViews:        0\n"
          : "No process found for: dev.leoperez.wave\n",
    ],
    [/^perfetto --txt -c - -o \S+ --background$/, () => "4321\n"],
    [/^kill -TERM \d+; while kill -0/, () => ""],
    [/^rm -f \S+$/, () => ""],
  ];
}
