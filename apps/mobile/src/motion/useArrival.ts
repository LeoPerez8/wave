import { useState } from "react";

/**
 * Whether something [present] came after [owner] first drew without it: a photo found for an artist
 * already on screen, never the next artist's in a recycled row. An undefined owner never says so.
 */
export function useArrival(owner: string | undefined, present: boolean): boolean {
  const [first, setFirst] = useState({ owner, present });
  if (first.owner !== owner) setFirst({ owner, present });
  return present && owner !== undefined && first.owner === owner && !first.present;
}
