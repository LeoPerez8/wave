/**
 * The tab bar while Search shows (#1936): Search's pill has become its field,
 * and the tabs pill has shrunk into a round pill leading back where the owner
 * came from.
 */
import type { TabBar, TabBarTab } from "./tabBar.ts";

export interface SearchBarInput {
  /** The tab bar as arranged. */
  readonly bar: TabBar;
  /** The tab shown before Search, or null when Search was reached from outside the bar. */
  readonly before: TabBarTab | null;
  /** Whether the keyboard is up. */
  readonly keyboard: boolean;
  /** Whether a track is loaded (the mini player would show). */
  readonly loaded: boolean;
}

export interface SearchBar {
  /** The tab the round pill shows and goes back to. */
  readonly back: TabBarTab;
  /** Whether the mini player shows over the filter pills. */
  readonly miniPlayer: boolean;
}

/**
 * The round pill leads to the tab shown before Search while it's still on the
 * bar, else Home. The mini player steps aside while the keyboard is up, so the
 * bottom isn't four strips tall, and comes back once it closes.
 */
export const searchBar = ({ bar, before, keyboard, loaded }: SearchBarInput): SearchBar => ({
  back: before !== null && before !== "search" && bar.includes(before) ? before : "index",
  miniPlayer: loaded && !keyboard,
});
