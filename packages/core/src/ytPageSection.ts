/**
 * Prototype for #1700 and #1701: the "YT Music" section at the end of a Library album or
 * artist page, which replaces their Library | Online toggle. Whether it loads by itself
 * follows Search online (`searchOnlineAlways`): Always, or Always on Wi-Fi off mobile data,
 * asks as the page opens; otherwise the section offers "See on YT Music", which asks.
 */

/** What the section's ask came back with, or that it's still on its way. */
export type YtPageSectionNote =
  | "loading"
  | "allInLibrary"
  | "noSongs"
  | "notFound"
  | "offline"
  | "failed";

/** What the section shows under its heading. */
export type YtPageSectionFace =
  /** Not asked yet: a quiet "See on YT Music" entry that asks. */
  | { readonly kind: "offer" }
  /** Asked: skeletons until the answer. */
  | { readonly kind: "loading" }
  /** YouTube Music's part, in the page's own rows. */
  | { readonly kind: "content" }
  /** A quiet line, with Try again where asking again can help. */
  | {
      readonly kind: "quiet";
      readonly note: Exclude<YtPageSectionNote, "loading">;
      readonly retry: boolean;
    };

/**
 * The section's face: [asks] is whether the page asks by itself (`searchOnlineAlways`),
 * [asked] whether it has asked this visit (by itself or from the offer), [note] the
 * answer's outcome, null once there's content to show.
 */
export const ytPageSectionFace = ({
  asks,
  asked,
  note,
}: {
  readonly asks: boolean;
  readonly asked: boolean;
  readonly note: YtPageSectionNote | null;
}): YtPageSectionFace => {
  if (!asks && !asked) return { kind: "offer" };
  if (note === "loading") return { kind: "loading" };
  if (note === null) return { kind: "content" };
  return { kind: "quiet", note, retry: note === "offline" || note === "failed" };
};
