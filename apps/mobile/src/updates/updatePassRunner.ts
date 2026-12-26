import {
  UPDATE_PASS_HEADER,
  UPDATE_PASS_PLACEHOLDER,
  WAVE_UPDATES_ORIGIN,
  readUpdatePass,
  updatePassHeaders,
  updatePassNeedsRenewal,
  updateRequestHeaders,
  type UpdatePass,
} from "@wave/core";

interface KeptPass {
  readonly account: string;
  readonly pass: UpdatePass;
}

interface UpdatePassRunnerOptions {
  readonly now: () => number;
  readonly requestPass: () => Promise<unknown>;
  readonly kept: {
    readonly get: () => KeptPass | null;
    readonly set: (value: KeptPass | null) => void;
  };
  readonly apkChannel: string | null;
  /** The channel this phone follows, which can differ from the APK's. */
  readonly followedChannel: () => string | null;
  /** Whether someone chose that channel with Beta tester. */
  readonly channelChosen: () => boolean;
  /** The manifest comes from Wave's own service, so Expo's requests to it carry the pass. */
  readonly passesAccepted: boolean;
  readonly setExpoHeaders: (headers: Readonly<Record<string, string>> | null) => void;
  readonly warn: (message: string) => void;
}

export const createUpdatePassRunner = ({
  now,
  requestPass,
  kept,
  apkChannel,
  followedChannel,
  channelChosen,
  passesAccepted,
  setExpoHeaders,
  warn,
}: UpdatePassRunnerOptions) => {
  let account: string | null | undefined;
  let pass: UpdatePass | null = null;
  let lastAttemptAt: number | null = null;
  let pending: Promise<void> | undefined;
  let canOverride: boolean | undefined;
  let overrideOwner: symbol | undefined;

  const setOverride = (headers: Readonly<Record<string, string>> | null): boolean => {
    try {
      setExpoHeaders(headers);
      return true;
    } catch {
      // Expo can include the complete header map in the exception.
      warn("Could not set Expo update request headers");
      return false;
    }
  };

  const expoHeaders = (kept: UpdatePass | null) =>
    updateRequestHeaders({
      channel: followedChannel(),
      chosen: channelChosen(),
      apkChannel,
      kept,
      now: now(),
    });

  /**
   * Between requests Expo keeps the followed channel, never the pass: the next cold start picks
   * which downloaded bundle may open by it. False when it couldn't be named.
   */
  const settleOverride = (): boolean => {
    overrideOwner = undefined;
    return setOverride(expoHeaders(null));
  };

  const accountChanged = (next: string | null): void => {
    const stored = account === undefined && next !== null ? kept.get() : null;
    account = next;
    pending = undefined;
    lastAttemptAt = null;
    settleOverride();
    pass = stored?.account === next && stored.pass.expiresAt > now() ? stored.pass : null;
    if (pass === null) kept.set(null);
  };

  const refresh = async (): Promise<void> => {
    const owner = account;
    if (owner == null) return;
    const at = now();
    if (pass !== null && pass.expiresAt <= at) {
      pass = null;
      kept.set(null);
    }
    if (pending !== undefined) return pending;
    if (!updatePassNeedsRenewal({ kept: pass, lastAttemptAt, now: at })) return;
    lastAttemptAt = at;

    const ask = async () => {
      try {
        return readUpdatePass(await requestPass());
      } catch {
        return null;
      }
    };
    const current = ask().then((answer) => {
      if (pending !== current) return;
      pending = undefined;
      if (answer === null || answer.expiresAt <= Math.max(now(), pass?.expiresAt ?? 0)) return;
      pass = answer;
      lastAttemptAt = null;
      kept.set({ account: owner, pass: answer });
    });
    pending = current;
    return current;
  };

  const headersFor = (url: string): Readonly<Record<string, string>> => {
    if (
      !url.startsWith(`${WAVE_UPDATES_ORIGIN}/v1/apk?`) &&
      !url.startsWith(`${WAVE_UPDATES_ORIGIN}/v1/notes?`)
    ) {
      return {};
    }
    return updatePassHeaders(pass, now());
  };

  const withExpoHeaders = async <T>(request: () => Promise<T>): Promise<T> => {
    const headers = expoHeaders(passesAccepted ? pass : null);
    if (headers === null) return request();
    // Probe with the placeholder so an older APK never receives the pass in an invalid override.
    canOverride ??= setOverride({ ...headers, [UPDATE_PASS_HEADER]: UPDATE_PASS_PLACEHOLDER });
    if (!canOverride || !setOverride(headers)) {
      // The APK's own headers only do while they name the followed channel.
      if (canOverride ? !settleOverride() : followedChannel() !== apkChannel) {
        throw new Error("This APK can't ask for the followed update channel");
      }
      return request();
    }
    const owner = Symbol();
    overrideOwner = owner;
    try {
      return await request();
    } catch (error) {
      const code =
        error && typeof error === "object" && "code" in error && typeof error.code === "string"
          ? error.code
          : null;
      const safeCode = code !== null && /^[A-Z0-9_.-]{1,64}$/.test(code) ? code : null;
      const wrapped = new Error(
        safeCode ? `Expo update request failed (${safeCode})` : "Expo update request failed",
      );
      if (safeCode !== null) Object.assign(wrapped, { code: safeCode });
      throw wrapped;
    } finally {
      if (overrideOwner === owner) settleOverride();
    }
  };

  const hasPass = (): boolean => pass !== null && pass.expiresAt > now();

  return {
    accountChanged,
    /** Beta tester changed, or a new JS runtime starts: Expo is told the followed channel. */
    channelChanged: (): void => void settleOverride(),
    refresh,
    hasPass,
    headersFor,
    withExpoHeaders,
  };
};
