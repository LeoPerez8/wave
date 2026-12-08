/**
 * Keeps the focused field focused while a canvas scenario's simulated
 * keyboard is up, as the phone does: a tap on a button (the first-run
 * notice's OK) leaves a TextInput focused there, while a press in the browser
 * hands focus to what was pressed. Pressing another field ([isField]) still
 * focuses it, as the phone moves the keyboard to it. [page] is the document;
 * returns how to stop holding the focus.
 */
export function holdFieldFocus(
  page: EventTarget,
  isField: (target: unknown) => boolean,
): () => void {
  const pressed = (event: Event): void => {
    // A press that isn't on a field still clicks; it only doesn't take the focus.
    if (!isField(event.target)) event.preventDefault();
  };
  page.addEventListener("mousedown", pressed, { capture: true });
  return () => page.removeEventListener("mousedown", pressed, { capture: true });
}
