import { CELL } from "@/catalog/grid";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";

import type { InviteAnswer } from "./answerInvite";

const BUTTON = { paddingHorizontal: CELL * 1.5 };

/**
 * A received invite's Decline and Accept, in the order a dialog's buttons go, on its Library row
 * and its preview's bar; both wait while [busy] (an answer on its way).
 */
export function InviteAnswerButtons({
  busy,
  onAnswer,
}: {
  busy: boolean;
  onAnswer: (choice: InviteAnswer) => void;
}) {
  const t = useLocalisation().strings.collaboration;
  return (
    <>
      <TextButton
        label={t.decline}
        onPress={() => onAnswer("decline")}
        disabled={busy}
        style={BUTTON}
      />
      <TextButton
        label={t.accept}
        onPress={() => onAnswer("accept")}
        disabled={busy}
        style={BUTTON}
      />
    </>
  );
}
