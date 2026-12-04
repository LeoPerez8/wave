import { RADIUS } from "@wave/core";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";

import { openWaveAccount } from "./openWaveAccount";

/** A card's own surface, rounded like a menu's play choices; a row sits flat in its card. */
const CARD = { padding: CELL * 2, marginBottom: CELL * 2, borderRadius: RADIUS.choice };
const ROW = { paddingVertical: CELL };

/**
 * A signed-out invitation in place of what a Wave account brings (Genius
 * About, shows): [message] says what, and Sign In opens Settings › Accounts,
 * after [beforeOpen] (closing a card). As a `"card"` it stands on its own
 * surface under [heading]; as a `"row"` it sits inside another card.
 */
export function WaveSignInButton({
  message,
  heading,
  look,
  beforeOpen,
}: {
  readonly message: string;
  readonly heading?: string;
  readonly look: "card" | "row";
  readonly beforeOpen?: () => void;
}) {
  const { strings } = useLocalisation();
  const card = look === "card";
  return (
    <TextButton
      label={message}
      tone="primary"
      accessibilityHint={strings.settings.opensTheWaveAccountInSettings}
      onPress={() => {
        beforeOpen?.();
        openWaveAccount();
      }}
      className={card ? "bg-surface" : ""}
      style={card ? CARD : ROW}
    >
      <View>
        {heading === undefined ? null : (
          <Text variant="footnote" weight={500} tone="secondary">
            {heading}
          </Text>
        )}
        <Text
          variant={card ? "body" : "footnote"}
          tone={card ? "foreground" : "secondary"}
          style={heading === undefined ? undefined : { marginTop: CELL / 2 }}
        >
          {message}
        </Text>
        <Text
          variant="footnote"
          weight={500}
          tone="accent"
          style={{ marginTop: card ? CELL : CELL / 2 }}
        >
          {strings.settings.signIn}
        </Text>
      </View>
    </TextButton>
  );
}
