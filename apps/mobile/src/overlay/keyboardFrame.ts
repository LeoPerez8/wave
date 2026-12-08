import { useAnimatedKeyboard, type AnimatedKeyboardInfo } from "react-native-reanimated";

/**
 * The on-screen keyboard frame by frame, on the UI thread (Reanimated's
 * animated keyboard): its height in dp, the navigation bar included (Wave
 * draws edge to edge), and whether it's opening, open, closing or closed.
 * It listens for as long as the caller is mounted, so only a view that rides
 * the keyboard (Search's field on the tab bar's row, #1946) calls it.
 */
export const useKeyboardFrame = (): AnimatedKeyboardInfo => useAnimatedKeyboard();
