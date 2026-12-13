/**
 * How a person of DJ Jam shows (docs/spec.md, DJ Jam): their name and photo,
 * the owner as You with the signed-in account's photo. DJ's Jam grid and
 * Home's DJ card draw people with it.
 */
import type { JamPerson } from "@wave/core";
import { useEffect, useState } from "react";

import { useLocalisation } from "@/localisation/localisation";
import { WaveAccount } from "@/native/waveAccount";

/** The signed-in account's photo, for the owner; null without one, or until known. */
const useOwnPhoto = (): string | null => {
  const [photo, setPhoto] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void WaveAccount.session().then(
      (session) => {
        if (live && session.status === "signedIn") setPhoto(session.account.photoUrl);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  return photo;
};

/** How a person shows: their name (You for the owner) and photo. */
export const usePersonLook = () => {
  const { strings } = useLocalisation();
  const own = useOwnPhoto();
  return (person: JamPerson): { readonly name: string; readonly photo: string | null } =>
    person.owner
      ? { name: strings.dj.you, photo: own }
      : { name: person.orbit.name, photo: person.orbit.photo };
};
