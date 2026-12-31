import { useState } from "react";

/** What was typed last, and the values its owner may still hand back from before it. */
interface Typed {
  readonly text: string;
  readonly before: readonly string[];
}

/**
 * A field's text as it was typed, over an owner whose [value] can come a commit late: a field in a
 * Legend List row gets it once the list has drawn its rows again. Until then React Native would
 * write the older value back into the field, a letter the owner had deleted (#3358). A value that
 * isn't one from before the typing is the owner's own, and shows.
 */
export const useTypedText = (
  value: string,
  onChange: (text: string) => void,
): readonly [string, (text: string) => void] => {
  const [typed, setTyped] = useState<Typed | null>(null);
  const late = typed !== null && typed.text !== value && typed.before.includes(value);
  if (typed !== null && !late) setTyped(null);
  const shown = late ? typed.text : value;
  const type = (text: string) => {
    setTyped((was) => ({ text, before: was === null ? [value] : [...was.before, was.text] }));
    onChange(text);
  };
  return [shown, type];
};
