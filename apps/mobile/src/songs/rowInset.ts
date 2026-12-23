import { createContext } from "react";

/**
 * How far short of the page's margin a list's song rows end, in dp: its A–Z spine's room, or the
 * controls beside a row. Given by what lays the rows out, so a title knows its width without
 * measuring (#2741). Only a title with a version note reads it, so it renders no other row.
 */
export const RowInsetContext = createContext(0);
