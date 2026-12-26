/** Stats' Taste and Library page. */
export const statsTasteEn = {
  title: "Taste and Library",
  notEnough: "Not enough plays yet",
  age: "Your musical age",
  /** What stands after the age, a number alone. */
  yearsOld: "years old",
  decades: "Decades",
  /** A decade as a title, by its first year: "1990s". */
  decade: (first: number) => `${first}s`,
  mostHeard: (percent: number, first: number) =>
    `${percent}% of what you hear is from the ${first}s.`,
  decadesSummary: (from: number, to: number, percent: number, most: number) =>
    `Plays by decade, from the ${from}s to the ${to}s. The ${most}s have the most, ${percent}%.`,
  /** What a screen reader calls opening a decade's bar; [plays] is "12 plays". */
  openDecade: (first: number, plays: string) => `Open the ${first}s, ${plays}`,
};
