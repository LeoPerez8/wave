import type { LookPreview, LookRow } from "@wave/core";

import { currentLocalisation } from "@/localisation/localisation";
import { WaveAccount } from "@/native/waveAccount";
import { showAlert } from "@/overlay/alert";
import { showToast } from "@/overlay/toast";

import { askLookName } from "./LookNameSheet";
import {
  applyLook,
  cancelLookPreview,
  deleteLook,
  previewLook,
  previewedLook,
  publishOffer,
  renameLook,
  restoreLook,
  saveLookCopy,
  setLookPublished,
  updateLook,
} from "./looks";
import { askPublish } from "./PublishSheet";
import { signInWaveAccount } from "./waveAccount";

/**
 * What a Look's menu, the Changed notice and the Save sheet do (#1838), outside React so a menu
 * opened anywhere (the preview bar's •••, #1839) runs the same flows.
 */

/** The Looks texts in the language shown now. */
const lookText = () => currentLocalisation().strings.looks;

/**
 * Publish for [look]: a published one is unpublished; signed out, sign in first; else the Publish
 * sheet, every time, which publishes on Publish (off at the limit).
 */
export const publishFlow = async (look: LookRow, signInAsked = false): Promise<void> => {
  const session = await WaveAccount.session().catch(() => null);
  const signedIn = session?.status === "signedIn" ? session.account : null;
  const offer = publishOffer(look.id, signedIn !== null);
  switch (offer.kind) {
    case "unpublish":
      setLookPublished(look.id, false);
      void showToast(lookText().unpublished(look.name));
      return;
    case "signIn": {
      if (signInAsked) return;
      const outcome = await signInWaveAccount();
      if (outcome.type === "signedIn") await publishFlow(look, true);
      return;
    }
    case "sheet":
      if (signedIn === null) return;
      // At the limit the sheet shows with Publish off, so its answer is always Cancel.
      if (!(await askPublish({ look, offer, account: signedIn })) || !offer.allowed) return;
      setLookPublished(look.id, true);
      void showToast(lookText().published(look.name));
  }
};

/** Update <name>: the Look takes the Appearance as it is kept now. */
export const updateFlow = (look: LookRow): void => {
  updateLook(look.id);
  void showToast(lookText().updated(look.name));
};

/** Rename: the Save sheet as a rename, prefilled with the name and without Publish Too. */
export const renameFlow = async (look: LookRow): Promise<void> => {
  const answer = await askLookName({
    heading: lookText().renameTitle,
    name: look.name,
    snapshot: look.snapshot,
    publishToo: false,
  });
  if (answer === null || answer.name === look.name) return;
  renameLook(look.id, answer.name);
};

/** Delete, with Undo on its toast while it shows: Undo puts the Look back as it was. */
export const deleteFlow = (look: LookRow): void => {
  const deleted = deleteLook(look.id);
  if (deleted === null) return;
  void showToast(lookText().deleted(look.name), {
    label: lookText().undo,
    run: () => restoreLook(deleted),
  });
};

/** Save to My Looks: an unpublished copy of a community Look among yours. */
export const saveCopyFlow = (look: LookRow): void => {
  const copy = saveLookCopy(look);
  void showToast(lookText().savedCopy(copy.name));
};

/**
 * Apply from a menu: keeps [look] at once, through the launcher icon prompt when its icon differs.
 * Dismissing the prompt keeps the Appearance as it was and shows again the preview [previewed]
 * that was showing before, if any.
 */
export const applyFlow = async (look: LookRow, previewed: LookPreview | null): Promise<void> => {
  // A community Look keeps its author while it shows (the bar's ••• applies the one previewed).
  previewLook(look, previewed?.look.id === look.id ? previewed : {});
  await applyLook(showAlert);
  if (previewedLook()?.id !== look.id) return;
  // Dismissed: the preview showing before the menu shows again, or none.
  if (previewed === null) cancelLookPreview();
  else if (previewed.look.id !== look.id) previewLook(previewed.look, previewed);
};
