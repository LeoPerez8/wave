import { View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { Text } from "@/components/Text";

import { AccountPhoto } from "./AccountPhoto";

/**
 * The signed-in account block shared by the Spotify, Wave account and YT Music
 * settings sections: its picture, name and optional secondary account text (an
 * email), at the same minimum row height and with one spoken label.
 */
export function AccountIdentity({
  name,
  email = null,
  photoUrl,
  accessibilityLabel,
}: {
  /** The account's display name (Wave uses its email as the name when it has no name). */
  name: string;
  /** The secondary account text, the email; none when the account shows it as [name]. */
  email?: string | null;
  photoUrl: string | null;
  /** The row's spoken accessibility label, as the section's language says it. */
  accessibilityLabel: string;
}) {
  return (
    <View
      accessible
      accessibilityLabel={accessibilityLabel}
      className="flex-row items-center"
      style={{ minHeight: grid.row, gap: CELL * 1.5 }}
    >
      <AccountPhoto name={name} photoUrl={photoUrl} />
      <View className="flex-1 justify-center">
        <Text numberOfLines={1} variant="body" weight={500}>
          {name}
        </Text>
        {email !== null && (
          <Text numberOfLines={1} variant="body" tone="secondary">
            {email}
          </Text>
        )}
      </View>
    </View>
  );
}
