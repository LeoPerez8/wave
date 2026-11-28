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

/**
 * The accounts this phone is signed into (Core's `accountsSummary`), from the
 * sessions the native modules hold, without asking YouTube or Wave's server.
 * Read again each time Settings shows, so a sign-in on Accounts is there on
 * the way back. Only the line is state (#1558): the three reads answer one by
 * one during a push's transition, each with a new object, and a session that
 * leaves the line as it was renders nothing.
 */
export const useAccountsSummary = (): string | null => {
  const sessions = useRef<AccountSessions>(SIGNED_OUT);
  const [line, setLine] = useState(() =>
    accountsSummary(SIGNED_OUT.yt, SIGNED_OUT.wave, SIGNED_OUT.spotify),
  );
  // The line last set: React runs a component again for a state set to what it holds.
  const shown = useRef(line);
  const heard = useCallback((change: Partial<AccountSessions>) => {
    const next = { ...sessions.current, ...change };
    sessions.current = next;
    const nextLine = accountsSummary(next.yt, next.wave, next.spotify);
    if (nextLine === shown.current) return;
    shown.current = nextLine;
    setLine(nextLine);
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

  return line;
};
