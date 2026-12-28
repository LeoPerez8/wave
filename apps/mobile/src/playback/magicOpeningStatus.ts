import { makeExternalStore } from "@wave/client/externalStore";

/** Only live work has a status. A restored session has none until a new pass starts. */
export interface MagicOpeningStatus {
  readonly sessionId: string;
  readonly phase: "search" | "refining";
}

export const magicOpeningStatus = makeExternalStore<MagicOpeningStatus | null>(null);
