import { noteSoundRequest } from "@wave/client/db/soundRequests";
import { AppState } from "react-native";
import { online } from "@/native/waveNative";
import { lyricsAndGenreLookupsEnabled } from "@/settings/lyricsAndGenre";

export const moodOnline = () =>
  AppState.currentState === "active" && online() && lyricsAndGenreLookupsEnabled();

// Recheck after every wake: both workers share the same provider.
let next = 0;
export const paceMoodRequest = async (): Promise<void> => {
  while (Date.now() < next)
    await new Promise<void>((resolve) => setTimeout(resolve, next - Date.now()));
  next = Date.now() + 400;
};

export const moodRequest = async (url: string, enabled: () => boolean, signal?: AbortSignal) => {
  await paceMoodRequest();
  if (!enabled()) throw new Error("Mood lookup stopped");
  noteSoundRequest();
  const response = await fetch(url, { signal });
  if (response.status === 429 || response.status === 503) {
    const retry = response.headers.get("Retry-After");
    const delay = Number(retry) * 1000 || Date.parse(retry ?? "") - Date.now() || 60_000;
    next = Math.max(next, Date.now() + Math.max(400, delay));
  }
  return response;
};
