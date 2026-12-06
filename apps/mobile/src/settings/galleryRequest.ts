import type { WaveSession } from "@wave/core";

/** The sync service's answer to a gallery request. */
export interface GalleryAnswer {
  readonly status: number;
  readonly body: string;
}

/**
 * Asks the sync service for the gallery page at [path] (Core's `lookGalleryPath`) and gives the
 * answer's text (docs/spec.md, Looks). Signed in, it goes with the session, so the service
 * leaves out the account's own Looks (they show in Your Looks); signed out, or when the phone
 * can't tell, without one. Rejects when the service can't be reached or doesn't answer a page.
 */
export const galleryRequester =
  (ports: {
    readonly signedIn: () => Promise<boolean>;
    readonly withSession: (path: string) => Promise<GalleryAnswer>;
    readonly withoutSession: (path: string) => Promise<GalleryAnswer>;
  }) =>
  async (path: string): Promise<string> => {
    const signedIn = await ports.signedIn().catch(() => false);
    const answer = signedIn ? await ports.withSession(path) : await ports.withoutSession(path);
    if (answer.status < 200 || answer.status > 299) {
      throw new Error(`The gallery answered ${answer.status}`);
    }
    return answer.body;
  };

/** The account a gallery page is asked for: the signed-in one's email, else null. */
export const waveAccountKey = (session: WaveSession): string | null =>
  session.status === "signedIn" ? session.account.email : null;

/**
 * Calls [changed] each time the Wave account the gallery is asked for (`waveAccountKey`)
 * changes: a sign-in, a sign-out, an ended session or another account. [current] gives the
 * account at the start; a change heard before it answers wins over it. [known] hears the
 * account as soon as it is known and at each change, before [changed].
 */
export const watchWaveAccount = (ports: {
  readonly current: () => Promise<string | null>;
  readonly onChange: (listener: (key: string | null) => void) => unknown;
  readonly known?: (key: string | null) => void;
  readonly changed: () => void;
}): void => {
  let known: { readonly key: string | null } | null = null;
  ports.onChange((key) => {
    // Heard before the start was known, it counts: a page may have loaded for the old account.
    if (known !== null && known.key === key) return;
    known = { key };
    ports.known?.(key);
    ports.changed();
  });
  void ports
    .current()
    .then((key) => {
      if (known !== null) return;
      known = { key };
      ports.known?.(key);
    })
    .catch(() => {});
};
