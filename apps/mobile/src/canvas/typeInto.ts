/** Focuses [input] and types [text] in it, as the keyboard would: React hears the change. */
export const typeInto = (input: HTMLInputElement, text: string): void => {
  input.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};
