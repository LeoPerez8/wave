/** Printable ASCII in the order ICU's root collation gives it, letters without their case. */
const ORDER = " _-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$0123456789abcdefghijklmnopqrstuvwxyz";
const RANK = new Map([...ORDER].map((char, rank) => [char.charCodeAt(0), rank]));
for (let code = 65; code <= 90; code++) RANK.set(code, RANK.get(code + 32)!);

/**
 * Orders names as `localeCompare` does. Between plain ASCII ones it asks nothing of ICU: on
 * Android's Hermes each `localeCompare` builds a collator in Java (#2705).
 */
export const compareNames = (a: string, b: string): number => {
  const length = Math.max(a.length, b.length);
  let order = 0;
  // Case decides only between names that are otherwise the same: lower case first.
  let byCase = 0;
  for (let at = 0; at < length; at++) {
    const [left, right] = [a.charCodeAt(at), b.charCodeAt(at)];
    const leftRank = at < a.length ? RANK.get(left) : -1;
    const rightRank = at < b.length ? RANK.get(right) : -1;
    // An accent further on can still count, so the whole of both must be plain.
    if (leftRank === undefined || rightRank === undefined) return a.localeCompare(b);
    if (order === 0) order = leftRank - rightRank;
    if (byCase === 0) byCase = right - left;
  }
  return Math.sign(order || byCase);
};
