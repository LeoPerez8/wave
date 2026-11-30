import { useEffect } from "react";

import { useDrawnScreenSight } from "@/lib/screenSight";

import { homeWork } from "./homeWork";
// On a weak phone, Home's work also waits for the owner to stop navigating (#1593).
import "./homeWorkQuiet";

/**
 * Home's screen opens Home's work while it's in sight (`homeWork`, #1351): on a
 * return, once Home's first frame is drawn, so none of its mix work starts
 * inside the switch (#1554).
 */
export const useHomeWorkSight = (): void => {
  const sight = useDrawnScreenSight();
  useEffect(() => homeWork.follow(sight), [sight]);
};
