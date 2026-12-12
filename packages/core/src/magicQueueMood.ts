/**
 * Magic Queue's Mood (#2088): DJ's moods (Energetic, Relaxing, Upbeat) on
 * Discover's card, for the Magic Queues DJ didn't start. They mean what they
 * mean in DJ and filter a batch the way DJ's do (`djMoodFiltered`), but they
 * are kept apart from DJ's own: a DJ session goes by the moods it started
 * with, and changing either leaves the other as it is. Kept on this phone
 * (not synced), like Discover's sliders.
 */
import { savedMoodList, type DjMood } from "./djSettings.ts";
import type { MagicSession } from "./magicQueue.ts";
import { readStoredRecord } from "./storedJson.ts";

/** Where Magic Queue's moods are kept, apart from DJ's settings. */
export const MAGIC_QUEUE_MOODS_SETTING = "home.magicQueueMoods";

/** The moods kept ([stored], null for none), in the order they were picked; none when unreadable. */
export const readMagicQueueMoods = (stored: string | null): readonly DjMood[] => {
  const { moods } = readStoredRecord(stored);
  return Array.isArray(moods) ? savedMoodList(moods) : [];
};

/** What to keep for [moods]: null (nothing) with none on. */
export const storedMagicQueueMoods = (moods: readonly DjMood[]): string | null =>
  moods.length === 0 ? null : JSON.stringify({ moods });

/**
 * The moods [session]'s batches and stand-ins go by: a DJ session's own,
 * whatever Magic Queue's [moods] say; none for a faithful session (Related,
 * from a tap on a song in Search or a link, and a continued queue), which
 * keeps to its seed whatever Discover's card says, its sliders included: its
 * short-batch fill takes only songs it knows fit, so a mood there would leave
 * out songs of unknown mood. Any other Magic Queue goes by [moods].
 */
export const magicSessionMoods = (
  session: MagicSession,
  moods: readonly DjMood[],
): readonly DjMood[] =>
  session.dj !== undefined ? session.dj.mood : session.faithful === true ? [] : moods;
