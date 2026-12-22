import { songCardFileName } from "@wave/core";
import { Platform } from "react-native";

import { currentLocalisation } from "@/localisation/localisation";
import { appLog } from "@/log/appLog";
import { WaveNative } from "@/native/waveNative";
import { showToast } from "@/overlay/toast";
import { openImageShareSheet, writePng } from "@/share/shareImage";

import { partyState } from "./party";
import { qrPng } from "./qrImage";

/** Logs why [action] failed without the party's [address], whose code lets anyone in. */
const logFailure = (action: string, address: string, error: unknown): void =>
  appLog("warn", "Party", `Couldn't ${action}: ${String(error).replaceAll(address, "[link]")}`);

/** Android 13 and later show their own confirmation of a copy. */
const systemConfirmsCopy = (): boolean =>
  Platform.OS === "android" && Number(Platform.Version) >= 33;

/** Copies the party's [address] and confirms it once. */
export const copyPartyLink = async (address: string): Promise<void> => {
  const { strings } = currentLocalisation();
  try {
    await WaveNative.writeClipboardText(strings.party.title, address);
    if (!systemConfirmsCopy()) void showToast(strings.share.linkCopied);
  } catch (error) {
    logFailure("copy the party's link", address, error);
    void showToast(strings.share.copyFailed);
  }
};

/** Two taps before the sheet opens would open two. */
let sharing = false;

/** Opens Android's share sheet with the QR code for [address] as an image and the link as text. */
export const sharePartyQr = async (address: string): Promise<void> => {
  if (sharing) return;
  sharing = true;
  const { strings } = currentLocalisation();
  try {
    const path = await writePng(qrPng(address), songCardFileName(strings.party.title, new Date()));
    // The party can end while the image is written, and its link with it.
    if (partyState.get()?.address !== address) return;
    await openImageShareSheet(path, strings.party.title, address);
  } catch (error) {
    logFailure("share the party's QR code", address, error);
    void showToast(strings.share.shareImageFailed);
  } finally {
    sharing = false;
  }
};
