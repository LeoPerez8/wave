import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { MotionSlot } from "@/motion/MotionSlot";

/**
 * Under an album's or an artist's songs: a quiet line about what couldn't be read online
 * (offline, not found…), and Try Again when it can be asked again ([retry]).
 */
export function QuietFooter({ line, retry }: { line: string | null; retry: (() => void) | null }) {
  const { strings } = useLocalisation();
  return (
    <MotionSlot swapKey={line ?? undefined}>
      {(line !== null || retry !== null) && (
        <View style={{ paddingTop: CELL * 2 }}>
          {line !== null && (
            <View className="justify-center" style={{ minHeight: CELL * 6 }}>
              <Text variant="footnote" tone="secondary">
                {line}
              </Text>
            </View>
          )}
          {retry !== null && <TextButton label={strings.library.tryAgain} onPress={retry} />}
        </View>
      )}
    </MotionSlot>
  );
}
