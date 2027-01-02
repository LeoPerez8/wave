import { useSyncExternalStore } from "react";
import { persistedSetting } from "@/lib/persistedSetting";
import { forgetCalendarCheck } from "@/library/calendarCheck";
import { useLocalisation } from "@/localisation/localisation";
import { WaveNative } from "@/native/waveNative";
/** The owner's country for shows, a code such as "BR"; null follows the phone's region. Never synced. */
export const followCountry = persistedSetting<string | null>({
  key: "settings.followCountry",
  read: (s) => s,
  write: (s) => s,
});
// Another country's show checks replace the saved shows, so the way back asks again.
followCountry.subscribe(forgetCalendarCheck);
const countries = new Map<string, { code: string; name: string }[]>();
export const showCountries = (language: string) => {
  let result = countries.get(language);
  if (!result) {
    result = WaveNative.showCountries?.(language) ?? [];
    countries.set(language, result);
  }
  return result;
};
export const currentFollowCountry = () => followCountry.get() ?? WaveNative.phoneCountry?.() ?? "";
/** `currentFollowCountry`; re-renders when the choice changes. */
export const useFollowCountry = (): string =>
  useSyncExternalStore(followCountry.subscribe, currentFollowCountry);
/** The country shows are looked for in, named in the app's language (its code when unnamed). */
export const useFollowCountryName = (): string => {
  const { language } = useLocalisation();
  const code = useFollowCountry();
  return showCountries(language).find((c) => c.code === code)?.name ?? code;
};
