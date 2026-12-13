/**
 * How a person of DJ Jam shows (docs/spec.md, DJ Jam): their name and photo,
 * the owner as You with the signed-in account's photo. DJ's Jam grid and
 * Home's DJ card draw people with it.
 */
import type { JamPerson } from "@wave/core";

import { useLocalisation } from "@/localisation/localisation";
import { useOwnAccount } from "@/sync/ownAccount";

/**
 * How a person shows: their name (You for the owner) and photo. The
 * account's photo is read only while [wanted]: Home's DJ card wants it only
 * when it's left in Jam, so Home's start reads nothing for it (#1607).
 */
export const usePersonLook = (wanted = true) => {
  const { strings } = useLocalisation();
  const own = useOwnAccount(wanted)?.photoUrl ?? null;
  return (person: JamPerson): { readonly name: string; readonly photo: string | null } =>
    person.owner
      ? { name: strings.dj.you, photo: own }
      : { name: person.orbit.name, photo: person.orbit.photo };
};
