import { useLocalisation } from "@/localisation/localisation";
import type { ErrorBoundaryProps } from "expo-router";
import { useEffect, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Pressable,
  ScrollView,
  ToastAndroid,
  View,
} from "react-native";
import { MOTION_MS } from "@wave/core";
import { Text } from "@/components/Text";

import { exportAppLog, saveAppLog } from "./appLog";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

function Action({
  label,
  onPress,
  reduceMotion,
}: {
  label: string;
  onPress: () => void;
  reduceMotion: boolean;
}) {
  const [opacity] = useState(() => new Animated.Value(1));
  const feedback = (value: number) => {
    Animated.timing(opacity, {
      toValue: value,
      duration: reduceMotion ? 0 : MOTION_MS.tap,
      useNativeDriver: true,
    }).start();
  };
  return (
    <AnimatedPressable
      accessibilityRole="button"
      onPress={onPress}
      onPressIn={() => feedback(0.65)}
      onPressOut={() => feedback(1)}
      className="justify-center"
      style={{ minHeight: 48, minWidth: 48, opacity }}
    >
      <Text variant="body" weight={500} tone="accent">
        {label}
      </Text>
    </AnimatedPressable>
  );
}

/**
 * What Wave shows when the app fails to render, instead of closing: React has
 * reported the error, so it's in the app log (src/log/appLog.ts). Save Logs works
 * here too, and Send to Leo shares the log as Version History's Export Logs does. Drawn
 * outside the app's providers, so it uses nothing but React Native's own views.
 */
export function ErrorScreen({ retry }: ErrorBoundaryProps) {
  const { strings } = useLocalisation();
  const [exportFailed, setExportFailed] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(
      (enabled) => {
        if (mounted) setReduceMotion(enabled);
      },
      () => {},
    );
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);
  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 24 }}
    >
      <Text variant="title3">{strings.settings.somethingWentWrong}</Text>
      <Text variant="subheadline" tone="secondary" className="mt-2">
        {strings.settings.waveNotedWhatHappenedSaveLogsKeeps}
      </Text>
      {exportFailed && (
        <Text
          accessibilityLiveRegion="polite"
          variant="subheadline"
          tone="secondary"
          className="mt-2"
        >
          {strings.settings.couldntSendTheLogsTryAgain}
        </Text>
      )}
      <View className="mt-4 flex-row flex-wrap" style={{ columnGap: 24 }}>
        <Action
          label={strings.settings.tryAgain}
          onPress={() => void retry()}
          reduceMotion={reduceMotion}
        />
        <Action
          label={strings.settings.saveLogs}
          reduceMotion={reduceMotion}
          onPress={() => {
            saveAppLog().then(
              () => ToastAndroid.show(strings.settings.savedToDownloadsWave, ToastAndroid.LONG),
              (error: unknown) => {
                console.warn("[wave] Couldn't save the logs", error);
                ToastAndroid.show(strings.settings.couldntSaveTheLogs, ToastAndroid.LONG);
              },
            );
          }}
        />
        <Action
          label={strings.settings.sendToLeo}
          reduceMotion={reduceMotion}
          onPress={() => {
            setExportFailed(false);
            exportAppLog().catch((error: unknown) => {
              console.warn("[wave] Couldn't send the logs", error);
              setExportFailed(true);
            });
          }}
        />
      </View>
    </ScrollView>
  );
}
