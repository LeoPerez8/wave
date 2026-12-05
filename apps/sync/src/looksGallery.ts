/**
 * The community gallery (docs/spec.md, Looks): the published, live Looks of every account,
 * for anyone, with no session. Each carries its name, its snapshot and its author's name and
 * photo from `accounts`, never the email or the account id; a deleted account's rows are gone
 * with it. A Look's gallery id is a hash of its account and row id, the same each time.
 */

import type { Client } from "@libsql/client";
import { type GalleryLook, type LookGallerySort, sha256Hex } from "@wave/core";

/** Looks on one page of the gallery. */
export const GALLERY_PAGE_SIZE = 24;

/** The furthest a cursor may reach into the gallery. */
export const GALLERY_MAX_OFFSET = 10_000;

/** The sorts the gallery answers; #1792 adds `popular`. */
const SORTS: readonly LookGallerySort[] = ["new"];

/** The query's sort (`new` when none is given), or null when it names one the gallery doesn't have. */
export const gallerySort = (asked: string | null): LookGallerySort | null =>
  asked === null ? "new" : (SORTS.find((sort) => sort === asked) ?? null);

/** The query's cursor as an offset (0 when none is given), or null when it isn't one. */
export const galleryOffset = (asked: string | null): number | null => {
  if (asked === null) return 0;
  if (!/^\d{1,6}$/.test(asked)) return null;
  const offset = Number(asked);
  return offset <= GALLERY_MAX_OFFSET ? offset : null;
};

/** The gallery's opaque id for row [id] of account [accountId]. */
const galleryId = async (accountId: string, id: string): Promise<string> =>
  (await sha256Hex(`look\n${accountId}\n${id}`)).slice(0, 32);

/** One page of the gallery from [offset], newest change first, and the next page's cursor. */
export const listGallery = async (
  db: Client,
  _sort: LookGallerySort,
  offset: number,
): Promise<{ readonly looks: readonly GalleryLook[]; readonly next: string | null }> => {
  const result = await db.execute({
    sql: `SELECT l.account_id, l.id, l.name, l.snapshot, a.name AS author_name,
                 a.photo_url AS author_photo
          FROM looks l JOIN accounts a ON a.id = l.account_id
          WHERE l.deleted = 0 AND l.published = 1
          ORDER BY l.changed_at DESC, l.account_id, l.id
          LIMIT ? OFFSET ?`,
    args: [GALLERY_PAGE_SIZE + 1, offset],
  });
  const rows = result.rows.slice(0, GALLERY_PAGE_SIZE);
  const looks = await Promise.all(
    rows.map(async (row) => ({
      id: await galleryId(String(row.account_id), String(row.id)),
      name: String(row.name ?? ""),
      snapshot: String(row.snapshot ?? "{}"),
      author: {
        name: typeof row.author_name === "string" ? row.author_name : null,
        photoUrl: typeof row.author_photo === "string" ? row.author_photo : null,
      },
    })),
  );
  const more = result.rows.length > GALLERY_PAGE_SIZE;
  const next = offset + GALLERY_PAGE_SIZE;
  return { looks, next: more && next <= GALLERY_MAX_OFFSET ? String(next) : null };
};
