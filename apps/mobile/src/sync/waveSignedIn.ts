import type { WaveSession } from "@wave/core";
import { useSyncExternalStore } from "react";

import { makeExternalStore } from "@wave/client/externalStore";
import { WaveAccount } from "@/native/waveAccount";

/** Whether a Wave account is signed in; null until the native module has said. */
const signedIn = makeExternalStore<boolean | null>(null);

/** The signed-in account's email, which tells one account from another; null otherwise. */
const account = makeExternalStore<string | null>(null);

let listening = false;
let initial: Promise<void> | undefined;

const changed = (session: WaveSession): void => {
  account.set(session.status === "signedIn" ? session.account.email : null);
  signedIn.set(session.status === "signedIn");
};

/** Starts following the native module's session, the first time anything asks. */
const listen = (): void => {
  if (!listening) {
    listening = true;
    WaveAccount.addListener("onSessionChanged", changed);
  }
  if (initial || signedIn.get() !== null) return;
  // A change heard meanwhile is newer than this answer.
  initial = WaveAccount.session()
    .then((session) => {
      if (signedIn.get() === null) changed(session);
    })
    .catch(() => {})
    .finally(() => {
      initial = undefined;
    });
};

/** Calls [listener] whenever whether a Wave account is signed in changes; gives the function that stops it. */
export const subscribeWaveSignedIn = (listener: () => void): (() => void) => {
  listen();
  return signedIn.subscribe(listener);
};

/**
 * Whether a Wave account is signed in, live: a sign-in, a sign-out and the
 * service ending the session all change it. Null until the native module has
 * answered. The session token itself stays in the native module.
 */
export const useWaveSignedIn = (): boolean | null =>
  useSyncExternalStore(subscribeWaveSignedIn, signedIn.get);

/** Follow account switches even when the signed-in flag stays true. */
export const useWaveAccount = (): string | null =>
  useSyncExternalStore(account.subscribe, waveAccountNow);

/** Whether a Wave account is signed in now, outside React; null until the native module has said. */
export const waveSignedInNow = (): boolean | null => {
  listen();
  return signedIn.get();
};

/**
 * The Wave account signed in now, by its email, outside React: a read that
 * answers for one account checks it's still the one signed in. Null signed
 * out, and until the native module has said.
 */
export const waveAccountNow = (): string | null => {
  listen();
  return account.get();
};

/**
 * Whether a Wave account is signed in, once the native module has said
 * (outside React, for work that can wait for it); false when it can't say.
 */
export const waveSignedIn = async (): Promise<boolean> => {
  const known = waveSignedInNow();
  if (known !== null) return known;
  await initial;
  return signedIn.get() === true;
};
