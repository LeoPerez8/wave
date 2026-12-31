import { useEffect, useState } from "react";

import { backgroundTransition } from "./backgroundWork";

/**
 * Whether the transition that brought the caller has ended: what a page has out of sight is mounted
 * then, not in its first frame or while it moves (#3358).
 */
export const useTransitionOver = (): boolean => {
  const [over, setOver] = useState(false);
  useEffect(() => backgroundTransition.after(() => setOver(true)), []);
  return over;
};
