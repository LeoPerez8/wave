import {
  HOME_ARRANGEMENT_SETTING,
  parseMobileHome,
  storedMobileHome,
  type MobileHome,
} from "@wave/core";
import { persistedSetting } from "@/lib/persistedSetting";

const homeArrangement = persistedSetting<MobileHome>({
  key: HOME_ARRANGEMENT_SETTING,
  read: parseMobileHome,
  write: storedMobileHome,
  equals: (a, b) => storedMobileHome(a) === storedMobileHome(b),
});

export const currentHomeArrangement = homeArrangement.get;
export const setHomeArrangement = homeArrangement.set;
export const useHomeArrangement = homeArrangement.useValue;
