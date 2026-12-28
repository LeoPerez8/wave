import { makeExternalStore } from "@wave/client/externalStore";
import { storageUsage, type PhoneStorage } from "@wave/core";
import { useFocusEffect } from "expo-router";
import { useCallback, useState, useSyncExternalStore } from "react";
import { AppState, View } from "react-native";
import { onLibraryChange, onScanFinished } from "@/library/libraryChanges";
import { readLocalStorage, readPhoneStorage } from "@/settings/storageReadings";
import { SECTION_GAP, SettingsPageRow } from "@/settings/SettingsPage";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { CardHeading } from "@/overlay/CardHeading";
import { openOverlay } from "@/overlay/overlay";

const makeReadings = () =>
  makeExternalStore<{
    phone: PhoneStorage | null;
    files: { count: number; bytes: number } | null;
  }>({ phone: null, files: null });
type Readings = ReturnType<typeof makeReadings>;

/** Wait for the page to open. Group writes and stop paging on blur or a newer read. */
function followStorage(readings: Readings) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let reader: AbortController | undefined;
  let active = AppState.currentState == null || AppState.currentState === "active";
  function pause() {
    reader?.abort();
    reader = undefined;
    clearTimeout(timer);
    timer = undefined;
  }
  function schedule() {
    if (!active || timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      reader?.abort();
      reader = new AbortController();
      const { signal } = reader;
      void readPhoneStorage()
        .catch(() => null)
        .then((phone) => {
          if (!signal.aborted) readings.update((previous) => ({ ...previous, phone }));
        });
      void readLocalStorage(signal)
        .catch(() => null)
        .then((files) => {
          if (!signal.aborted) readings.update((previous) => ({ ...previous, files }));
        });
    }, 250);
  }
  schedule();
  const stop = onLibraryChange(({ kind }) => {
    if (kind === "tracks") schedule();
  });
  const stopScan = onScanFinished(schedule);
  const subscription = AppState.addEventListener("change", (state) => {
    active = state === "active";
    if (active) schedule();
    else pause();
  });
  return () => {
    pause();
    stop();
    stopScan();
    subscription.remove();
  };
}

function useUsage(readings: Readings) {
  const { language, strings } = useLocalisation();
  const { phone, files } = useSyncExternalStore(readings.subscribe, readings.get);
  return { s: strings.library.storage, usage: storageUsage(phone, files, language) };
}

function StorageSheet({ readings }: { readings: Readings }) {
  const { s, usage } = useUsage(readings);
  function row(label: string, value: string, sub = false) {
    return (
      <View
        className="flex-row items-center justify-between"
        style={{ minHeight: sub ? 34 : 48, paddingLeft: sub ? 16 : 0, gap: 8 }}
      >
        <Text
          style={{ flexShrink: 1 }}
          variant={sub ? "subheadline" : "body"}
          tone={sub ? "secondary" : "foreground"}
        >
          {label}
        </Text>
        <Text
          variant={sub ? "subheadline" : "body"}
          tone={sub ? "secondary" : "foreground"}
          tabular
          weight={500}
        >
          {value}
        </Text>
      </View>
    );
  }
  return (
    <>
      <CardHeading always>
        <Text variant="title3" weight={500}>
          {s.title}
        </Text>
      </CardHeading>
      {row(s.wave, usage.wave)}
      <View style={{ paddingBottom: 12 }}>
        {row(s.app, usage.app, true)}
        {row(s.data, usage.data, true)}
        {row(s.cache, usage.cache, true)}
      </View>
      <Hairline />
      {row(usage.local, usage.songs)}
      <Hairline />
      {row(s.free, usage.free)}
      {row(s.capacity, usage.capacity)}
    </>
  );
}

export function StorageRow() {
  const [readings] = useState(makeReadings);
  useFocusEffect(useCallback(() => followStorage(readings), [readings]));
  const { s, usage } = useUsage(readings);
  const show = () =>
    openOverlay({
      sheet: true,
      label: s.title,
      render: () => <StorageSheet readings={readings} />,
    });
  return (
    <View style={{ marginTop: SECTION_GAP }}>
      <Hairline />
      <SettingsPageRow
        title={s.title}
        summary={usage.summary}
        wrapSummary
        animateSummary
        onPress={show}
      />
    </View>
  );
}
