/**
 * The community gallery (docs/spec.md, Looks): the published, live Looks of every account,
 * for anyone, with no session. Asked with a session, it leaves out that account's own Looks. Each carries its name, its snapshot and its author's name and
 * photo from `accounts`, never the email or the account id; a deleted account's rows are gone
 * with it. A Look's gallery id is a hash of its account and row id, the same each time.
 *
 * Popular sorts by how many different appliers (Core's `lookApplierKey`) tapped Apply on each
 * Look, then newest. The count is only a sort key: no answer carries it.
 */

import type { Client, InStatement } from "@libsql/client";
import {
  type GalleryLook,
  type LookApplier,
  type LookGallerySort,
  lookApplierKey,
  lookApplyCounts,
  lookGallerySort,
  sha256Hex,
} from "@wave/core";

/** Looks on one page of the gallery. */
const GALLERY_PAGE_SIZE = 24;

/** The furthest a cursor may reach into the gallery. */
const GALLERY_MAX_OFFSET = 10_000;

/** The query's sort (Popular when none is given), or null when it names one the gallery doesn't have. */
export const gallerySort = lookGallerySort;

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

const ORDER: Readonly<Record<LookGallerySort, string>> = {
  popular: "appliers DESC, l.changed_at DESC, l.account_id, l.id",
  new: "l.changed_at DESC, l.account_id, l.id",
};

/**
 * One page of the gallery from [offset] in [sort]'s order, and the next page's cursor, leaving
 * out the Looks of [excludedAccountId] when one is given (the asking session's account), so
 * pages stay full. A Look listed for the first time keeps its gallery id in
 * `look_gallery_ids`, so Apply can find it.
 */
export const listGallery = async (
  db: Client,
  sort: LookGallerySort,
  offset: number,
  excludedAccountId: string | null = null,
): Promise<{ readonly looks: readonly GalleryLook[]; readonly next: string | null }> => {
  const appliers =
    sort === "popular"
      ? `(SELECT count(*) FROM look_applies p
           WHERE p.account_id = l.account_id AND p.look_id = l.id) AS appliers,`
      : "";
  const result = await db.execute({
    sql: `SELECT ${appliers} l.account_id, l.id, l.name, l.snapshot, a.name AS author_name,
                 a.photo_url AS author_photo, g.gallery_id
          FROM looks l JOIN accounts a ON a.id = l.account_id
          LEFT JOIN look_gallery_ids g ON g.account_id = l.account_id AND g.look_id = l.id
          WHERE l.deleted = 0 AND l.published = 1${excludedAccountId === null ? "" : " AND l.account_id <> ?"}
          ORDER BY ${ORDER[sort]}
          LIMIT ? OFFSET ?`,
    args: [
      ...(excludedAccountId === null ? [] : [excludedAccountId]),
      GALLERY_PAGE_SIZE + 1,
      offset,
    ],
  });
  const rows = result.rows.slice(0, GALLERY_PAGE_SIZE);
  const unmapped: InStatement[] = [];
  const looks = await Promise.all(
    rows.map(async (row) => {
      const accountId = String(row.account_id);
      const lookId = String(row.id);
      let id = typeof row.gallery_id === "string" ? row.gallery_id : null;
      if (id === null) {
        id = await galleryId(accountId, lookId);
        unmapped.push({
          sql: `INSERT OR IGNORE INTO look_gallery_ids (gallery_id, account_id, look_id)
                VALUES (?, ?, ?)`,
          args: [id, accountId, lookId],
        });
      }
      return {
        id,
        name: String(row.name ?? ""),
        snapshot: String(row.snapshot ?? "{}"),
        author: {
          name: typeof row.author_name === "string" ? row.author_name : null,
          photoUrl: typeof row.author_photo === "string" ? row.author_photo : null,
        },
      };
    }),
  );
  if (unmapped.length > 0) await db.batch(unmapped, "write");
  const more = result.rows.length > GALLERY_PAGE_SIZE;
  const next = offset + GALLERY_PAGE_SIZE;
  return { looks, next: more && next <= GALLERY_MAX_OFFSET ? String(next) : null };
};

/**
 * Records that [applier] applied the gallery Look [id], once per Look and applier, and never
 * the author's own. False when no published, live Look has that id.
 */
export const recordApply = async (
  db: Client,
  id: string,
  applier: LookApplier,
  at: number,
): Promise<boolean> => {
  const found = await db.execute({
    sql: `SELECT g.account_id, g.look_id FROM look_gallery_ids g
          JOIN looks l ON l.account_id = g.account_id AND l.id = g.look_id
          WHERE g.gallery_id = ? AND l.deleted = 0 AND l.published = 1`,
    args: [id],
  });
  const look = found.rows[0];
  if (look === undefined) return false;
  const author = String(look.account_id);
  if (!lookApplyCounts(applier, author)) return true;
  await db.execute({
    sql: `INSERT OR IGNORE INTO look_applies (account_id, look_id, applier, applied_at)
          VALUES (?, ?, ?, ?)`,
    args: [author, String(look.look_id), lookApplierKey(applier), at],
  });
  return true;
};

/** What deleting [accountId] removes here: its applies, and its Looks' applies and gallery ids. */
export const forgetLookAppliesStatements = (accountId: string): InStatement[] => [
  {
    sql: "DELETE FROM look_applies WHERE applier = ? OR account_id = ?",
    args: [lookApplierKey({ kind: "account", id: accountId }), accountId],
  },
  { sql: "DELETE FROM look_gallery_ids WHERE account_id = ?", args: [accountId] },
];
