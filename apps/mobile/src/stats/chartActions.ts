import type { AccessibilityActionEvent } from "react-native";

/** TalkBack can open each dated bucket, with the latest playable one as the default. */
export function chartActions(
  bars: readonly { readonly openLabel?: string | undefined }[],
  open: (index: number) => void,
) {
  const actions = bars.flatMap(({ openLabel }, index) =>
    openLabel === undefined ? [] : [{ name: "bar-" + index, label: openLabel, index }],
  );
  const last = actions.at(-1);
  if (!last) return undefined;
  return {
    accessibilityActions: [
      { name: "activate", label: last.label },
      ...actions.map(({ name, label }) => ({ name, label })),
    ],
    onAccessibilityAction: ({ nativeEvent: { actionName } }: AccessibilityActionEvent) => {
      const action = actionName === "activate" ? last : actions.find((a) => a.name === actionName);
      if (action) open(action.index);
    },
  };
}
