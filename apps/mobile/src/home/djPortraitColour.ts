// A single-component BlurHash stores just its mean colour, as four base-83
// digits after the two header characters. Expo Image samples it off the JS thread.
const DIGITS =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~";
export function portraitColour(hash: string | null): string | null {
  if (hash?.length !== 6) return null;
  let rgb = 0;
  for (const character of hash.slice(2)) {
    const digit = DIGITS.indexOf(character);
    if (digit < 0) return null;
    rgb = rgb * 83 + digit;
  }
  return rgb <= 0xffffff ? "#" + rgb.toString(16).padStart(6, "0") : null;
}
