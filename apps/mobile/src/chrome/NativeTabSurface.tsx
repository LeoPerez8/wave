import type { LibraryChange } from "@wave/core";
import { onMemoryWarning } from "@/lib/memoryWarnings";
import { onLibraryChange } from "@/library/libraryChanges";
import { WaveAccount } from "@/native/waveAccount";
import { requireNativeView } from "expo";
import type { ViewProps } from "react-native";
import Animated, {
  createAnimatedComponent,
  useAnimatedProps,
  useEvent,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { shownOnUi, tabSelection } from "./uiTabSwitch";

const Surface = createAnimatedComponent(
  requireNativeView<ViewProps & { presented?: boolean; tabRoute?: string }>(
    "WaveNative",
    "TabSurface",
  ),
);

export function NativeTabSurface({ name, ...props }: ViewProps & { name: string }) {
  const animatedProps = useAnimatedProps(() => ({
    presented: shownOnUi(name, tabSelection),
  }));
  // The native playlist viewport restores its own place by row id, including after eviction.
  const savesOffset =
    name === "index" ||
    name === "library" ||
    name === "artists" ||
    (name === "playlists" && process.env.EXPO_PUBLIC_WAVE_NATIVE_PLAYLIST_VIEWPORT !== "1");
  return (
    <Surface
      {...(savesOffset ? { tabRoute: name } : {})}
      {...props}
      animatedProps={animatedProps}
    />
  );
}

/** Android maps activate to ACTION_CLICK. Its delegate consumes the action, so
 * TalkBack and a physical lift each deliver exactly one UI-thread activation. */
export function NativeTabTarget({
  name,
  activate,
  action,
  ...props
}: ViewProps & {
  name: string;
  activate: () => void;
  action: (name: string) => void;
}) {
  const accessibility = useEvent<object>(
    (event) => {
      "worklet";
      if (!("actionName" in event) || typeof event.actionName !== "string") return;
      if (event.actionName === "activate") activate();
      else scheduleOnRN(action, event.actionName);
    },
    ["onAccessibilityAction", "topAccessibilityAction"],
    true,
  );
  const state = useAnimatedProps(() => ({
    accessibilityState: { selected: shownOnUi(name, tabSelection) },
  }));
  return (
    <Animated.View
      {...props}
      accessible
      style={{ flex: 1 }}
      animatedProps={state}
      onAccessibilityAction={accessibility}
    />
  );
}

export function followTabLifetime(
  notify: (kind: LibraryChange["kind"] | "memory" | "session") => void,
) {
  const memory = onMemoryWarning(() => notify("memory"));
  const change = onLibraryChange(({ kind }) => notify(kind));
  const session = WaveAccount.addListener("onSessionChanged", () => notify("session"));
  return () => {
    memory();
    change();
    session.remove();
  };
}
