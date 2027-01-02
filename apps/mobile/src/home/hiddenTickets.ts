import { persistedSetting } from "@/lib/persistedSetting";

/** The tickets hidden on Home and in the Library. Artist pages still read every date. */
export const hiddenTickets = persistedSetting<ReadonlySet<string>>({
  key: "home.hiddenTickets",
  read(raw) {
    try {
      const ids: unknown = raw && JSON.parse(raw);
      if (Array.isArray(ids) && ids.every((id) => typeof id === "string")) return new Set(ids);
    } catch {
      // A damaged preference must not hide any tickets.
    }
    return new Set<string>();
  },
  write: (ids) => (ids.size ? JSON.stringify([...ids]) : null),
});
