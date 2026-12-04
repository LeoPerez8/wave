import { SqliteDriver, DatabaseError, type LibraryDatabase } from "@wave/client";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { canvasDatabase } from "@/canvas/canvasDatabase";

/** Web canvas: the Library store on sql.js, over a copy of the owner's database (index.web.ts). */
export const sqliteDriverLayer = Layer.effect(
  SqliteDriver,
  Effect.try({
    try: () => {
      const { db, exec, reads } = canvasDatabase();
      return { db: db as unknown as LibraryDatabase, exec, ...(reads ? { reads } : {}) };
    },
    catch: (cause) => new DatabaseError({ cause }),
  }),
);
