/**
 * Telling a Magic Queue's taste members apart (`MagicSession.tasteMembers`):
 * another account, or the owner's marker.
 */

/**
 * Whether a taste member is another account, not the owner's marker: for any
 * member shape that tells them apart the same way (`MagicTasteMember`, a
 * recorded session's).
 */
export const isTasteAccount = <Account extends { readonly accountId: string }>(
  member: Account | { readonly owner: true },
): member is Account => !("owner" in member);
