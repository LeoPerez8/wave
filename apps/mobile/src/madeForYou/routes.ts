import { router } from "expo-router";

/** Opens the smart playlist [id]'s page. */
export const openSmartPlaylist = (id: string): void => {
  router.push({ pathname: "/library/smart/[id]", params: { id } });
};
