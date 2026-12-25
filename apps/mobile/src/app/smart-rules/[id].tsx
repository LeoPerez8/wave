import { isSmartRulesId } from "@wave/core";
import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { SmartRulesEditor } from "@/madeForYou/SmartRulesEditor";

/**
 * The rules editor of a smart playlist (`openSmartRules`), over the whole screen, mini player
 * and tab bar too: only Forgotten favorites, Just arrived and Never played have one.
 */
export default function SmartRulesScreen() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();
  if (!isSmartRulesId(id)) return <View className="flex-1 bg-background" />;
  return <SmartRulesEditor id={id} />;
}
