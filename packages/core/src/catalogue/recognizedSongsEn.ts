import { nativeEn } from "./nativeEn.ts";

/** Recognized songs: Recognize's matches kept on this phone, in the Library. */
export const recognizedSongsEn = {
  /** The Library entry and its screen's title: the name the match notifications' channel has. */
  title: nativeEn.recognizedSongs,
  /** A row's long-press menu: takes that match off the list. */
  remove: "Remove",
  /** The toast after a match was removed, offering Undo. */
  removed: "Removed from Recognized songs",
  /** The screen's options: takes every match off the list, once confirmed. */
  clearHistory: "Clear history",
  /** The toast after Clear history, offering Undo. */
  historyCleared: "History cleared",
  clearQuestion: "Clear recognized songs?",
  clearMessage:
    "Every song Wave recognized on this phone leaves this list. Your Library doesn't change.",
  /** The Recognize card's quiet link to this screen. */
  seeRecognizedSongs: "See recognized songs",
};
