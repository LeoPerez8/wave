import { artistInitial } from "@wave/core";
import IconUser from "@tabler/icons-react-native/IconUser";
import { Image } from "expo-image";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { useThemeColor } from "@/theme/useThemeColor";

/** The account picture's size: a row's leading circle, like an artist's. */
const ACCOUNT_PHOTO = CELL * 5;
/** The placeholder person's line: drawn art scaled to the photo, not an icon role. */
const PLACEHOLDER_STROKE = 1.25;

/**
 * An account's picture as a circle (people, like artists, are round), else its initial.
 * [size]: its diameter, a row's leading circle by default.
 */
export function AccountPhoto({
  name,
  photoUrl,
  size = ACCOUNT_PHOTO,
  ground = "fill",
}: {
  name: string;
  photoUrl: string | null;
  size?: number;
  /** The circle's ground: a step up (`separator`) where it sits on a card's fill. */
  ground?: "fill" | "separator";
}) {
  const secondary = useThemeColor("secondary");
  const fill = useThemeColor("fill");
  const circle = { width: size, height: size, borderRadius: size / 2 };
  if (photoUrl !== null)
    return (
      <Image
        source={{ uri: photoUrl }}
        style={[circle, { backgroundColor: fill }]}
        contentFit="cover"
        accessibilityIgnoresInvertColors
      />
    );
  const initial = artistInitial(name);
  return (
    <View
      className={`items-center justify-center ${ground === "fill" ? "bg-fill" : "bg-separator"}`}
      style={circle}
    >
      {initial === "" ? (
        <IconUser size={size / 3} color={secondary} strokeWidth={PLACEHOLDER_STROKE} />
      ) : (
        <Text
          variant={size < ACCOUNT_PHOTO ? "caption" : size >= CELL * 10 ? "largeTitle" : "body"}
          tone="secondary"
        >
          {initial}
        </Text>
      )}
    </View>
  );
}
