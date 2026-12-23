import { accountsSummary, type SpotifySession, type WaveSession, type YtSession } from "@wave/core";
import * as Result from "effect/Result";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";

import { WaveAccount } from "@/native/waveAccount";
import { WaveSpotify } from "@/native/waveSpotify";
import { WaveYtMusic } from "@/native/waveYtMusic";
import { askSpotify } from "@/spotify/askSpotify";
import { askYtMusic } from "@/ytmusic/askYtMusic";

interface AccountSessions {
  yt: YtSession;
  wave: WaveSession;
  spotify: SpotifySession;
}

const SIGNED_OUT: AccountSessions = {
  yt: { status: "signedOut" },
  wave: { status: "signedOut" },
  spotify: { status: "signedOut" },
};

/** Which accounts are signed in, for what shows only with one. */
export interface SignedIn {
  readonly yt: boolean;
  readonly wave: boolean;
}

/** The Accounts row's line, null with none signed in, and the accounts it names. */
interface AccountsSummary {
  readonly line: string | null;
  readonly signedIn: SignedIn;
}

const summaryOf = ({ yt, wave, spotify }: AccountSessions): AccountsSummary => ({
  line: accountsSummary(yt, wave, spotify),
  signedIn: { yt: yt.status === "signedIn", wave: wave.status === "signedIn" },
});

/**
 * The accounts this phone is signed into (Core's `accountsSummary`), from the
 * sessions the native modules hold, without asking YouTube or Wave's server.
 * Read again each time Settings shows, so a sign-in on Accounts is there on
 * the way back. The state changes with the line only (#1558), which names every
 * account signed in: the three reads answer one by one during a push's
 * transition, each with a new object, and a session that leaves the line as
 * it was renders nothing.
 */
export const useAccountsSummary = (): AccountsSummary => {
  const sessions = useRef<AccountSessions>(SIGNED_OUT);
  const [summary, setSummary] = useState(() => summaryOf(SIGNED_OUT));
  // The line last set: React runs a component again for a state set to what it holds.
  const shown = useRef(summary.line);
  const heard = useCallback((change: Partial<AccountSessions>) => {
    const next = { ...sessions.current, ...change };
    sessions.current = next;
    const nextSummary = summaryOf(next);
    if (nextSummary.line === shown.current) return;
    shown.current = nextSummary.line;
    setSummary(nextSummary);
  }, []);

  useEffect(() => {
    const ytChanged = WaveYtMusic.addListener("onSessionChanged", (yt) => heard({ yt }));
    const waveChanged = WaveAccount.addListener("onSessionChanged", (wave) => heard({ wave }));
    const spotifyChanged = WaveSpotify.addListener("onSessionChanged", (spotify) =>
      heard({ spotify }),
    );
    return () => {
      ytChanged.remove();
      waveChanged.remove();
      spotifyChanged.remove();
    };
  }, [heard]);

  useFocusEffect(
    useCallback(() => {
      let current = true;
      void askYtMusic((ytMusic) => ytMusic.session).then((result) => {
        if (current && Result.isSuccess(result)) heard({ yt: result.success });
      });
      void WaveAccount.session().then(
        (wave) => {
          if (current) heard({ wave });
        },
        () => {},
      );
      void askSpotify((account) => account.session).then((result) => {
        if (current && Result.isSuccess(result)) heard({ spotify: result.success });
      });
      return () => {
        current = false;
      };
    }, [heard]),
  );

  return summary;
};
