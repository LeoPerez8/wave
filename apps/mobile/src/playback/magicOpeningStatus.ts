import { GENRE_FAMILIES, type GenreProfile } from "@wave/core";
import { makeExternalStore } from "@wave/client/externalStore";

/** Only live work has a status. A restored session has none until a new pass starts. */
export interface MagicOpeningStatus {
  /** Stable across search, refinement and a virtualized status row remount. */
  readonly generation?: object;
  readonly family?: string | undefined;
  readonly sessionId: string;
  readonly phase: "search" | "refining";
}

function strongestFamily(profile: GenreProfile | null) {
  let family: string | undefined;
  let best = 0;
  for (const { key } of GENRE_FAMILIES) {
    const weight = profile?.get(key) ?? 0;
    if (weight > best) {
      best = weight;
      family = key;
    }
  }
  return family;
}

export function startOpening(
  sessionId: string,
  seedProfile: Readonly<Record<string, number>> | null,
): MagicOpeningStatus {
  return {
    sessionId,
    phase: "search",
    generation: {},
    family: strongestFamily(seedProfile ? new Map(Object.entries(seedProfile)) : null),
  };
}

export function updateOpening(
  status: MagicOpeningStatus,
  phase: MagicOpeningStatus["phase"],
  profile: GenreProfile | null,
): MagicOpeningStatus {
  const family = strongestFamily(profile) ?? status.family;
  return status.phase === phase && status.family === family ? status : { ...status, phase, family };
}

export const magicOpeningStatus = makeExternalStore<MagicOpeningStatus | null>(null);
