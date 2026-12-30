import { Image } from "expo-image";
import { useState } from "react";
import { fullRadius } from "@wave/core";
import { View } from "react-native";

import { Text } from "@/components/Text";

import { CELL } from "./grid";

/** The row circle's side: an Up Next row keeps a cell this wide where it shows no one. */
export const MEMBER_CIRCLE_ROW = CELL * 2.75;
/** The circle's side on a line of the Members sheet, and at the end of an invite's bar. */
export const MEMBER_CIRCLE_SHEET = CELL * 4.5;

/**
 * The circle's two sizes: "row", 22dp, a row's end cell and the size under a playlist's name;
 * "sheet", 36dp, a line of the Members sheet.
 */
const SIZES = {
  row: {
    side: MEMBER_CIRCLE_ROW,
    circle: "border bg-surface",
    letter: "caption",
  },
  sheet: {
    side: MEMBER_CIRCLE_SHEET,
    circle: "bg-fill",
    letter: "body",
  },
} as const;

/**
 * A collaborative playlist member in a small circle (docs/spec.md, "Collaborative playlists",
 * What it shows): their Google photo ([photoUrl]), else their [initial], also once the photo
 * fails to load. At a row's end, who added the song; under a playlist's name, one of its
 * members, [stacked] over the one before; in the Members sheet ([size] "sheet"), each member.
 * Drawn for sight only: the row's menu, the members' line and the sheet say the names.
 */
export function MemberCircle({
  initial,
  photoUrl = null,
  stacked = false,
  size = "row",
}: {
  initial: string;
  photoUrl?: string | null | undefined;
  stacked?: boolean;
  size?: keyof typeof SIZES;
}) {
  // The address that failed to load: it shows the initial until another address comes or the
  // circle is drawn anew, and is not tried again before.
  const [failed, setFailed] = useState<string | null>(null);
  const photo = photoUrl !== null && photoUrl !== failed ? photoUrl : null;
  const { side, circle, letter } = SIZES[size];
  const border = size === "row" ? (stacked ? "border-background" : "border-separator") : "";
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      className={`items-center justify-center overflow-hidden ${circle} ${border}`}
      style={{
        width: side,
        height: side,
        borderRadius: fullRadius(side),
        marginLeft: stacked ? -CELL * 0.75 : 0,
      }}
    >
      {photo === null ? (
        <Text
          numberOfLines={1}
          allowFontScaling={false}
          variant={letter}
          weight={600}
          tone="secondary"
        >
          {initial}
        </Text>
      ) : (
        <Image
          source={{ uri: photo }}
          recyclingKey={photo}
          style={{ width: "100%", height: "100%" }}
          contentFit="cover"
          accessibilityIgnoresInvertColors
          onError={() => setFailed(photo)}
        />
      )}
    </View>
  );
}
