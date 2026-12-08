import { View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";

import { openWaveAccount } from "./openWaveAccount";

/** A section stands flat on the screen, closed by a hairline (#1691); a row sits in its card. */
const SECTION = { paddingBottom: CELL * 2 };
const ROW = { paddingVertical: CELL };
/** Under a head, the message sits 8dp below it, as a label sits on its group. */
const HEADED_SECTION = { paddingTop: CELL, paddingBottom: CELL * 2 };

/**
 * A signed-out invitation in place of what a Wave account brings (Genius
 * About, shows): [message] says what, and Sign In opens Settings › Accounts,
 * after [beforeOpen] (closing a card). As a `"section"` it stands flat on the
 * screen under [heading], a TalkBack heading outside the button; as a `"row"` it sits
 * inside another card.
 */
export function WaveSignInButton({
  message,
  heading,
  look,
  beforeOpen,
}: {
  readonly message: string;
  readonly heading?: string;
  readonly look: "section" | "row";
  readonly beforeOpen?: () => void;
}) {
  const { strings } = useLocalisation();
  const section = look === "section";
  const button = (
    <TextButton
      label={message}
      tone="primary"
      accessibilityHint={strings.settings.opensTheWaveAccountInSettings}
      onPress={() => {
        beforeOpen?.();
        openWaveAccount();
      }}
      style={section ? (heading === undefined ? SECTION : HEADED_SECTION) : ROW}
    >
      <View>
        <Text variant={section ? "body" : "footnote"} tone={section ? "foreground" : "secondary"}>
          {message}
        </Text>
        <Text
          variant="body"
          weight={500}
          tone="accent"
          style={{ marginTop: section ? CELL : CELL / 2 }}
        >
          {strings.settings.signIn}
        </Text>
      </View>
    </TextButton>
  );
  if (!section) return button;
  return (
    <View style={{ marginBottom: CELL * 2, paddingTop: heading === undefined ? 0 : CELL }}>
      {/* The head stands outside the button, so TalkBack reaches it as a heading. */}
      {heading === undefined ? null : <CatalogLine header>{heading}</CatalogLine>}
      {button}
      <Hairline />
    </View>
  );
}
