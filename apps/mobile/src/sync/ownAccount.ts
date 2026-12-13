/**
 * The signed-in Wave account's name and photo, for where the owner shows
 * among other people: DJ Jam's grid, Home's DJ card left in Jam, and Up
 * Next's cells over a Jam.
 */
import { useEffect, useState } from "react";

import { WaveAccount } from "@/native/waveAccount";

/** The signed-in account as the owner shows. */
export interface OwnAccount {
  readonly name: string | null;
  readonly photoUrl: string | null;
}

/**
 * The signed-in account's name and photo; null signed out, or until known.
 * The native module is asked only while [wanted], so a screen that may not
 * show the owner reads nothing until it does.
 */
export const useOwnAccount = (wanted: boolean): OwnAccount | null => {
  const [account, setAccount] = useState<OwnAccount | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void WaveAccount.session().then(
      (session) => {
        if (live && session.status === "signedIn")
          setAccount({ name: session.account.name, photoUrl: session.account.photoUrl });
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [wanted]);
  return account;
};
