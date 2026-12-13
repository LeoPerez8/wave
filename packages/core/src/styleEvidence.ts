import { songStyles } from "./genreMixes.ts";

/** Scope of a style label before it is considered for a recording. */
export type StyleEvidenceScope = "recording" | "albumEdition" | "artist";

/** One original style label and the provenance needed to audit it. */
export interface StyleEvidenceClaim {
  readonly source: string;
  readonly origin: string;
  readonly version: string;
  readonly rights: string;
  readonly scope: StyleEvidenceScope;
  readonly label: string;
  readonly confidence: number;
}

export type ListenerStyleChoice =
  { readonly kind: "set"; readonly label: string } | { readonly kind: "clear" };

export interface StyleEvidenceInput {
  /** Exact edition key after recording resolution. */
  readonly recordingVersion: string;
  readonly claims: readonly StyleEvidenceClaim[];
  /** A local choice overrides catalog evidence; clear is an explicit abstention. */
  readonly listenerChoice?: ListenerStyleChoice | null | undefined;
}

export interface StyleEvidenceProvenance {
  readonly source: string;
  readonly origin: string;
  readonly version: string;
  readonly rights: string;
  readonly scope: StyleEvidenceScope | "listener";
  readonly originalLabel: string;
  readonly confidence: number;
}

export interface RankedStyleClaim {
  readonly style: string;
  readonly confidence: number;
  readonly evidence: readonly StyleEvidenceProvenance[];
}

export interface StyleEvidenceHint extends StyleEvidenceProvenance {
  readonly style: string | null;
}

export interface StyleEvidenceDecision {
  readonly primary: RankedStyleClaim | null;
  readonly additional: readonly RankedStyleClaim[];
  /** Claims that are broad, non-recording, or not in Wave's supported style vocabulary. */
  readonly hints: readonly StyleEvidenceHint[];
  /** Equal top confidence for distinct styles means no primary can be chosen safely. */
  readonly conflicting: boolean;
  readonly cleared: boolean;
}

const validConfidence = (confidence: number): boolean =>
  Number.isFinite(confidence) && confidence >= 0 && confidence <= 1;

const asStyle = (label: string): string | null => songStyles({ genre: label })[0] ?? null;

/**
 * Ranks only exact-recording claims. It preserves every source label and its provenance,
 * collapses multilingual aliases to one style, and never turns album or artist hints into claims.
 */
export const decideStyleEvidence = (input: StyleEvidenceInput): StyleEvidenceDecision => {
  const listenerChoice = input.listenerChoice;
  if (listenerChoice?.kind === "clear")
    return { primary: null, additional: [], hints: [], conflicting: false, cleared: true };
  if (listenerChoice?.kind === "set") {
    const style = asStyle(listenerChoice.label);
    if (style === null)
      return {
        primary: null,
        additional: [],
        hints: [
          {
            source: "listener",
            origin: "listener",
            version: "local",
            rights: "listener choice",
            scope: "listener",
            originalLabel: listenerChoice.label,
            confidence: 1,
            style: null,
          },
        ],
        conflicting: false,
        cleared: false,
      };
    return {
      primary: {
        style,
        confidence: 1,
        evidence: [
          {
            source: "listener",
            origin: "listener",
            version: "local",
            rights: "listener choice",
            scope: "listener",
            originalLabel: listenerChoice.label,
            confidence: 1,
          },
        ],
      },
      additional: [],
      hints: [],
      conflicting: false,
      cleared: false,
    };
  }

  const ranked = new Map<
    string,
    { confidence: number; evidence: StyleEvidenceProvenance[]; at: number }
  >();
  const hints: StyleEvidenceHint[] = [];
  for (const claim of input.claims) {
    if (!validConfidence(claim.confidence)) continue;
    const style = asStyle(claim.label);
    const provenance: StyleEvidenceProvenance = {
      source: claim.source,
      origin: claim.origin,
      version: claim.version,
      rights: claim.rights,
      scope: claim.scope,
      originalLabel: claim.label,
      confidence: claim.confidence,
    };
    if (
      claim.scope !== "recording" ||
      !input.recordingVersion.trim() ||
      claim.version !== input.recordingVersion ||
      style === null
    ) {
      hints.push({ ...provenance, style });
      continue;
    }
    const existing = ranked.get(style);
    if (existing === undefined) {
      ranked.set(style, { confidence: claim.confidence, evidence: [provenance], at: ranked.size });
    } else {
      existing.confidence = Math.max(existing.confidence, claim.confidence);
      existing.evidence.push(provenance);
    }
  }

  const ordered = [...ranked.entries()]
    .map(([style, value]) => ({ style, ...value }))
    // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh array; Hermes lacks toSorted
    .sort((a, b) => b.confidence - a.confidence || a.at - b.at)
    .map(({ style, confidence, evidence }) => ({ style, confidence, evidence }));
  const conflicting = ordered.length > 1 && ordered[0]!.confidence === ordered[1]!.confidence;
  return {
    primary: conflicting ? null : (ordered[0] ?? null),
    additional: conflicting ? ordered : ordered.slice(1),
    hints,
    conflicting,
    cleared: false,
  };
};
