import { currentLocalisation } from "@/localisation/localisation";
import { confirmAction } from "@/overlay/alert";

import { setBetaTester } from "./betaTester";

/** Turning Beta tester on is immediate; turning it off asks before following stable updates. */
export const switchBetaTester = async (on: boolean): Promise<void> => {
  if (on) {
    setBetaTester(true);
    return;
  }
  const text = currentLocalisation().strings.versionHistory;
  const confirmed = await confirmAction({
    title: text.switchToStableTitle,
    message: text.switchToStableMessage,
    action: { label: text.switchToStableAction },
  });
  if (confirmed) setBetaTester(false);
};
