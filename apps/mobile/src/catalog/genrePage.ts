/** What the flight to genre [id]'s page is called (`startPageFlight`, `withFlight`). */
export const genrePageSubject = (id: number): string => `genre:${id}`;

/** The genre page comes in under its title once the list's rows have stepped aside. */
export const PAGE_WINDOW = [0.22, 0.85] as const;
/** The word after the count shows as the number lands beside it. */
export const COUNT_WINDOW = [0.7, 1] as const;
