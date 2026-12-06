/**
 * Uploading the app log to the sync service (docs/spec.md, "App log"): what
 * goes in the next upload, given the log's text and where the last successful
 * one ended, and whether Send logs to Leo is on.
 *
 * The log is trimmed from its start (`trimLog`), so a byte offset alone can't
 * say where the last upload ended. The cursor keeps the last entry sent as
 * well, and finds it again wherever the trim moved it: no entry is sent twice,
 * and none is skipped unless the trim took it before it was sent.
 */

/** The most one upload holds, in UTF-8 bytes of text, header included (the service's `maxLogBytesPerRequest`). */
export const LOG_UPLOAD_MAX_BYTES = 512 * 1024;

/** Where the last successful upload ended. */
export interface LogUploadCursor {
  /** The last entry it sent, whole, with its stack and final newline. */
  readonly last: string;
  /** Where that entry ended in the log then, in characters: trims since only move it back. */
  readonly end: number;
}

/** The next upload. */
export interface LogUpload {
  /** The header, then the entries: what's compressed and sent. */
  readonly body: string;
  /** Where this upload ends, to keep once the service has it. */
  readonly cursor: LogUploadCursor;
  /** Whether new entries are left for another upload. */
  readonly more: boolean;
  /** Whether it holds a fatal entry (a crash). */
  readonly fatal: boolean;
}

const utf8Bytes = (text: string, index: number): number => {
  const code = text.charCodeAt(index);
  if (code < 0x80) return 1;
  if (code < 0x800) return 2;
  if (code >= 0xd800 && code < 0xdc00) return 4;
  if (code >= 0xdc00 && code < 0xe000) return 0;
  return 3;
};

const utf8Length = (text: string, from = 0, to = text.length): number => {
  let total = 0;
  for (let i = from; i < to; i++) total += utf8Bytes(text, i);
  return total;
};

/** Whether an entry starts at [index]: the log's start, or a line that isn't a stack's indented one. */
const startsEntry = (text: string, index: number): boolean =>
  index === 0 || (text.charCodeAt(index - 1) === 10 && !/\s/.test(text[index] ?? " "));

/** Whether an entry ends at [index]: after a newline, at the log's end or before another entry. */
const endsEntry = (text: string, index: number): boolean =>
  index > 0 && text.charCodeAt(index - 1) === 10 && (index === text.length || startsEntry(text, index));

/** Where the entries after [cursor] start in [text]: 0 when its last entry is gone. */
const resumeAt = (text: string, cursor: LogUploadCursor | null): number => {
  if (cursor === null || cursor.last === "") return 0;
  let from = Math.min(cursor.end, text.length) - cursor.last.length;
  while (from >= 0) {
    const found = text.lastIndexOf(cursor.last, from);
    if (found < 0) return 0;
    const end = found + cursor.last.length;
    if (startsEntry(text, found) && endsEntry(text, end)) return end;
    from = found - 1;
  }
  return 0;
};

/** Where the entry starting at [start] ends: at the next entry's start, or the last newline. */
const entryEnd = (text: string, start: number): number => {
  let at = text.indexOf("\n", start);
  while (at >= 0) {
    if (endsEntry(text, at + 1)) return at + 1;
    at = text.indexOf("\n", at + 1);
  }
  return -1;
};

const FATAL = /^\S+ F /;

/** [text] cut to at most [maxBytes] UTF-8 bytes, whole characters, ending in a newline. */
const cutToFit = (text: string, maxBytes: number): string => {
  let used = 1;
  let end = 0;
  while (end < text.length) {
    const size = utf8Bytes(text, end);
    // A character outside the BMP is two code units, counted at the first.
    const width = size === 4 ? 2 : 1;
    if (used + size > maxBytes) break;
    used += size;
    end += width;
  }
  return `${text.slice(0, end).replace(/\n+$/, "")}\n`;
};

/**
 * The next upload of [text] (the log as the file holds it) after [cursor]
 * (null before the first): [header] then whole entries, at most [maxBytes]
 * UTF-8 bytes in all. Null when no entry is new. An unfinished last line
 * waits for the next upload; an entry too big for one upload on its own goes
 * cut to fit.
 */
export const nextLogUpload = (
  text: string,
  cursor: LogUploadCursor | null,
  header: string,
  maxBytes: number = LOG_UPLOAD_MAX_BYTES,
): LogUpload | null => {
  const start = resumeAt(text, cursor);
  const room = maxBytes - utf8Length(header);
  let end = start;
  let used = 0;
  let last = "";
  let fatal = false;
  let cut: string | null = null;
  while (end < text.length) {
    const next = entryEnd(text, end);
    if (next < 0) break;
    const size = utf8Length(text, end, next);
    if (used + size > room) {
      if (end === start) {
        // One entry bigger than an upload: it goes cut, and counts as sent.
        last = text.slice(end, next);
        cut = cutToFit(last, room);
        fatal = FATAL.test(last);
        end = next;
      }
      break;
    }
    last = text.slice(end, next);
    if (FATAL.test(last)) fatal = true;
    used += size;
    end = next;
  }
  if (end === start) return null;
  return {
    body: header + (cut ?? text.slice(start, end)),
    cursor: { last, end },
    more: entryEnd(text, end) >= 0,
    fatal,
  };
};

/** The cursor as kept on the phone. */
export const storedLogUploadCursor = (cursor: LogUploadCursor): string => JSON.stringify(cursor);

/** A kept cursor; null for none or anything unreadable (the next upload then sends the whole log). */
export const readLogUploadCursor = (stored: string | null): LogUploadCursor | null => {
  if (stored === null) return null;
  try {
    const value = JSON.parse(stored) as { last?: unknown; end?: unknown } | null;
    return typeof value?.last === "string" &&
      typeof value.end === "number" &&
      Number.isInteger(value.end) &&
      value.end >= 0
      ? { last: value.last, end: value.end }
      : null;
  } catch {
    return null;
  }
};

/**
 * Send logs to Leo (Settings › Developer): what the owner chose, else on in
 * the `ti` channel's builds and off in `main`'s and local ones ([channel] null).
 */
export const readSendLogs = (stored: string | null, channel: string | null): boolean =>
  stored === "on" ? true : stored === "off" ? false : channel === "ti";

export const storedSendLogs = (on: boolean): string => (on ? "on" : "off");
