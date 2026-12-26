/**
 * The What's New card (docs/spec.md, Build and CI): connects its runner to the update service, the
 * phone's state and Wave's overlays. A build with updates off shows nothing.
 */
import {
  mergeReleaseNotes,
  readPublishedNotes,
  releaseChannelOf,
  whatsNewNotesUrl,
  type PublishedRelease,
} from "@wave/core";
import * as Effect from "effect/Effect";
import Constants from "expo-constants";
import * as Updates from "expo-updates";
import { AppState, View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { persistedSetting } from "@/lib/persistedSetting";
import { router } from "@/lib/timingRouter";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { appLog } from "@/log/appLog";
import { isNowPlayingShown, onNowPlayingShownChange } from "@/nowPlaying/sheet";
import { CardEntries } from "@/overlay/CardEntries";
import { isOverlayOpen, onOverlaysChange, openOverlay } from "@/overlay/overlay";

import { followedChannel } from "./followedChannel";
import { RUNNING_VERSION } from "./runningVersion";
import { showWhatsNewOn } from "./showWhatsNew";
import { fetchUpdateService } from "./updatePass";
import { createWhatsNewRunner } from "./whatsNewRunner";
import { settleWhatsNew } from "./whatsNewPending";

/** How long the service gets to answer before it counts as a failure. */
const FETCH_TIMEOUT = "15 seconds";

const seenVersion = persistedSetting<string | null>({
  key: "updates.seenVersion",
  read: (stored) => stored,
  write: (version) => version,
});

const fetchNotes = (
  from: string,
  to: string,
): Effect.Effect<readonly PublishedRelease[], unknown> =>
  Effect.gen(function* () {
    const url = whatsNewNotesUrl({
      manifestUrl: Constants.expoConfig?.updates?.url,
      // The running version's own channel: a phone that left beta still says what its version brought.
      channel: followedChannel() === null ? null : releaseChannelOf(to),
      from,
      to,
    });
    if (url === null) return yield* Effect.fail(new Error("No address for the notes"));
    const answer = yield* Effect.tryPromise(async (signal) => {
      const response = await fetchUpdateService(url, signal);
      if (!response.ok) throw new Error(`The service answered ${response.status}`);
      return (await response.json()) as unknown;
    });
    const releases = readPublishedNotes(answer);
    if (releases === null) return yield* Effect.fail(new Error("Unreadable notes"));
    return releases;
  }).pipe(Effect.timeout(FETCH_TIMEOUT));

/** Room between the card's groups: 40dp between sections. */
const SECTION_GAP = CELL * 5;

/** One group of lines under its label, 8dp over them; an empty one isn't drawn. */
function NoteSection({ title, lines }: { title: string; lines: readonly string[] }) {
  if (lines.length === 0) return null;
  return (
    <View style={{ gap: CELL }}>
      <CatalogLine header>{title}</CatalogLine>
      {lines.map((line) => (
        <Text key={line} variant="body">
          {line}
        </Text>
      ))}
    </View>
  );
}

/** The card's text comes from Core's catalogue; the lines are the service's, as they come. */
function WhatsNewCard({
  releases,
  onDone,
  onSeeAll,
}: {
  releases: readonly PublishedRelease[];
  onDone: () => void;
  onSeeAll: () => void;
}) {
  const { language, strings } = useLocalisation();
  const notes = mergeReleaseNotes(releases, language);
  if (notes === null) return null;
  return (
    <>
      <View style={{ paddingBottom: CELL * 2 }}>
        <Text accessibilityRole="header" variant="title3">
          {strings.whatsNew.title}
        </Text>
        <Text variant="footnote" tone="secondary">
          {strings.appUpdates.version(RUNNING_VERSION ?? notes.version)}
        </Text>
      </View>
      <CardEntries>
        <View style={{ gap: SECTION_GAP, paddingBottom: CELL * 2 }}>
          <NoteSection title={strings.whatsNew.new} lines={notes.new} />
          <NoteSection title={strings.whatsNew.fixes} lines={notes.fixes} />
        </View>
      </CardEntries>
      <View className="flex-row flex-wrap items-center justify-end" style={{ columnGap: CELL * 3 }}>
        <TextButton label={strings.whatsNew.seeAll} onPress={onSeeAll} />
        <TextButton label={strings.whatsNew.done} onPress={onDone} />
      </View>
    </>
  );
}

let started = false;

/** Starts following the phone, once per JS runtime, until there's nothing more to say. */
export const startWhatsNew = (): void => {
  if (started) return;
  started = true;
  if (!Updates.isEnabled) {
    settleWhatsNew();
    return;
  }
  const stops: (() => void)[] = [];
  const runner = createWhatsNewRunner({
    runningVersion: RUNNING_VERSION,
    seenVersion: {
      get: seenVersion.get,
      set: seenVersion.set,
    },
    fetchNotes,
    surroundings: () => ({
      visible: AppState.currentState === "active",
      nowPlayingShown: isNowPlayingShown(),
      cardOpen: isOverlayOpen(),
      wanted: showWhatsNewOn(),
    }),
    show: (releases, dismissed, seeAll) => {
      const handle = openOverlay({
        label: currentLocalisation().strings.whatsNew.title,
        onDismiss: dismissed,
        render: (close) => (
          <WhatsNewCard
            releases={releases}
            onDone={() => {
              close();
              dismissed();
            }}
            onSeeAll={() => {
              close();
              seeAll();
            }}
          />
        ),
      });
      return handle.close;
    },
    now: Date.now,
    log: (level, message) => appLog(level, "WaveUpdates", message),
    onFinished: () => {
      for (const stop of stops.splice(0)) stop();
    },
    onReleased: settleWhatsNew,
    openVersionHistory: () => router.push("/settings/version-history"),
  });
  const appState = AppState.addEventListener("change", runner.reconsider);
  stops.push(
    () => appState.remove(),
    onNowPlayingShownChange(runner.reconsider),
    onOverlaysChange(runner.reconsider),
  );
  runner.reconsider();
};
