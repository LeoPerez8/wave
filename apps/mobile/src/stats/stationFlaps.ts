/** One flap of the board: the faces it flips through, and its share of the board's time. */
export interface StationFlap {
  /** Blank first, what it stops at last. */
  readonly faces: readonly string[];
  readonly start: number;
  readonly length: number;
}

const BLANK = " ";
const LETTERS = "ABCDEFGHILMNOPRSTUVZ";

/** The digits before [digit], counting up to it, [flips] of them. */
const countTo = (digit: number, flips: number): string[] =>
  Array.from({ length: flips }, (_, at) => String((digit + 10 - flips + 1 + at) % 10));

/**
 * The strongest hour ("21h", "9 PM") and its weekday as a station board writes them: a flap a
 * digit, what follows the digits as it is, and a flap a letter of the day's own name ("Segunda" of
 * "Segunda-feira"). The digits stop first, then the letters from left to right.
 */
export const stationBoard = (hour: string, day: string) => {
  const digits = /^\d*/u.exec(hour)![0];
  const letters = [...day.split("-")[0]!.toUpperCase()];
  const apart = Math.min(0.03, 0.18 / Math.max(1, letters.length - 1));
  return {
    digits: [...digits].map((digit, at): StationFlap => {
      const last = at === digits.length - 1;
      return {
        faces: [BLANK, ...countTo(Number(digit), last ? 10 : 3)],
        start: 0,
        length: last ? 0.62 : 0.5,
      };
    }),
    suffix: hour.slice(digits.length).trim(),
    letters: letters.map((letter, at): StationFlap => ({
      faces: [
        BLANK,
        ...Array.from(
          { length: 4 + at },
          (_, flip) => LETTERS[(flip * 7 + at * 5) % LETTERS.length]!,
        ),
        letter,
      ],
      start: 0.3 + at * apart,
      length: 0.52,
    })),
  };
};

/**
 * Where a flap is with its board at [progress]: the face it leaves, the next one, and how far it
 * has turned from one to the other. It slows down as it nears the last.
 */
export const flapAt = (progress: number, faces: number, start: number, length: number) => {
  "worklet";
  const spent = Math.max(0, Math.min(1, (progress - start) / length));
  if (spent === 1) return { from: faces - 1, to: faces - 1, turn: 1 };
  const flips = (1 - (1 - spent) ** 1.9) * (faces - 1);
  const from = Math.min(faces - 2, Math.floor(flips));
  // Each one rests a moment before the next.
  const turn = Math.min(1, (flips - from) * 1.15);
  return { from, to: from + 1, turn: turn * turn * (3 - 2 * turn) };
};
