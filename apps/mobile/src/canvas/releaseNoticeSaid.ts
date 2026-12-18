import { waitForControl } from "./waitFor";

const waitFor = <T>(read: () => T | null | undefined): Promise<T> =>
  waitForControl(read, "Release dates' notice");

/** The OK of an alert on screen, if one shows. */
const alertOk = async (): Promise<() => HTMLElement | undefined> => {
  const { currentLocalisation } = await import("@/localisation/localisation");
  const { ok } = currentLocalisation().strings.alert;
  return () =>
    [...document.querySelectorAll<HTMLElement>('[role="button"]')].find((node) => {
      const rect = node.getBoundingClientRect();
      // The alert's buttons are named by their text alone.
      return node.textContent?.trim() === ok && rect.width > 0 && rect.height > 0;
    });
};

/**
 * The release dates' one-time notice is said: it would cover the page. Stored before it's first
 * read, it never shows; read already (the Library's own lookup may have asked for it as the app
 * opened), it shows or is showing, and its OK is pressed and the card waited out.
 */
export const releaseNoticeSaid = async (): Promise<void> => {
  const { Storage } = await import("./kvStore");
  const { ensureReleaseNotice } = await import("@/library/releaseDates");
  Storage.setItemSync("releaseDates.notice", "true");
  const okButton = await alertOk();
  let said = false;
  const saying = ensureReleaseNotice().then(() => {
    said = true;
  });
  const ok = await waitFor(() => (said ? "said" : okButton()));
  if (ok !== "said") ok.click();
  await saying;
  await waitFor(() => (okButton() === undefined ? true : null));
};
