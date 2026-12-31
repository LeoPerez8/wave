import { createSearchIndex } from "../../../packages/core/src/search.ts";
import { growingLibraryMatches } from "../../../packages/core/src/ytMusic.ts";
import { partyEn } from "../../../packages/core/src/catalogue/partyEn.ts";
import { partyPtBr } from "../../../packages/core/src/catalogue/partyPtBr.ts";
import { createCovers } from "./partyCovers.ts";
import { createPlane } from "./partyPlane.js";

/** Songs added to the list each time the guest nears its end. */
const PAGE = 30;
/** A pause in typing this long sends the online search. */
const PAUSE = 500;
/** The phone takes a guest's search every 3 s and 20 a minute. The rest is the network's delay. */
const SEARCH_GAP = 3300;
/** A request's states that still matter, most relevant first. */
const LIVE = ["playing", "queued", "waiting"];

const pt = navigator.language.toLowerCase().startsWith("pt");
const text = pt ? partyPtBr : partyEn;
document.documentElement.lang = pt ? "pt-BR" : "en";
document.documentElement.classList.toggle(
  "dark",
  matchMedia("(prefers-color-scheme: dark)").matches,
);
document.title = text.title;
const main = document.querySelector("main");
const root = location.pathname;

const node = (tag, value = "", style = "", ...children) => {
  const el = document.createElement(tag);
  if (value) el.textContent = value;
  el.className = style;
  el.append(...children);
  return el;
};
const write = (el, value) => {
  if (el.textContent !== value) el.textContent = value;
};
const live = (el) => {
  el.setAttribute("role", "status");
  return el;
};
const icon = (name) => {
  const el = node("i", "", "icon " + name);
  el.setAttribute("aria-hidden", "true");
  return el;
};

const storageKey = "wave-party:" + root;
let stored = null;
try {
  stored = localStorage.getItem(storageKey);
} catch {
  /* Storage can be disabled. */
}
let guest;
try {
  guest = JSON.parse(stored);
} catch {
  /* Join again. */
}
function save() {
  const next = JSON.stringify(guest);
  if (next === stored) return;
  stored = next;
  try {
    localStorage.setItem(storageKey, next);
  } catch {
    /* Tab only. */
  }
}

let songs = [];
let byId = new Map();
let index;
let state = {};
let receipts = {};
let waiting = new Set();
let ytMusic = false;
let ended = false;

const read = async (route, timeout = 35000) => {
  const response = await fetch(root + route, {
    signal: AbortSignal.timeout(timeout),
    headers: guest ? { "X-Wave-Guest": guest.id } : {},
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error();
  return response.json();
};
const post = (route, body) =>
  fetch(root + route, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
// State, catalogue and guest actions share the same 60/minute allowance.
const covers = createCovers(
  (ids) => read("/covers?ids=" + ids.join(","), 12000),
  () => (ytMusic ? 10 : 24),
);

// Playing now.
const nowCover = node("span");
const nowLabel = node("small");
const nowTitle = node("b", "", "t");
const nowNext = node("span", "", "t");
const now = node("section", "", "now", nowCover, node("div", "", "", nowLabel, nowTitle, nowNext));
let nowId;
function showPlaying() {
  const { playing, upNext } = state;
  // A song the party doesn't offer has an id for its cover alone.
  const id = playing?.id ?? playing?.cover ?? null;
  if (id !== nowId) nowCover.replaceChildren(covers.art(id, "now"));
  nowId = id;
  write(nowLabel, playing ? text.playing : "");
  write(nowTitle, playing ? playing.title : text.title);
  write(nowNext, upNext?.length ? text.nextSong(upNext[0].title) : "");
}

// The guest's requests: the bar at the bottom and the sheet it opens.
const statusOf = (item) =>
  item.status === "queued" ? text.queuedAt(item.position) : (text[item.status] ?? "");
const statusStyle = (status) => (status === "playing" || status === "queued" ? "st on" : "st");
const rank = (item) => (LIVE.includes(item.status) ? LIVE.indexOf(item.status) : LIVE.length);
const stack = node("span", "", "stack");
const mineCount = node("b", "", "t");
const mineFirst = node("small", "", "t");
const dock = node("button", "", "dock", stack, node("span", "", "dt", mineCount, mineFirst));
dock.append(icon("up"));
dock.setAttribute("aria-haspopup", "dialog");
dock.hidden = true;
const mine = node("ul");
const close = node("button", "", "", icon("close"));
close.setAttribute("aria-label", text.close);
const sheetTitle = node("h2", text.mine);
sheetTitle.id = "mine";
const sheet = node(
  "dialog",
  "",
  "",
  node("div", "", "sheet", node("div", "", "sh", sheetTitle, close), mine),
);
sheet.setAttribute("aria-labelledby", "mine");
dock.addEventListener("click", () => sheet.showModal());
close.addEventListener("click", () => sheet.close());
sheet.addEventListener("click", (event) => {
  if (event.target === sheet) sheet.close();
});
// Safari doesn't focus a tapped button, so the dialog alone wouldn't give the focus back.
sheet.addEventListener("close", () => dock.focus());

const requestRows = new Map();
let mineOrder = "";
let stacked = "";
function requestRow(item) {
  const credit = node("small", "", "t");
  const label = node("span");
  const el = node(
    "li",
    "",
    "row",
    covers.art(item.token, "mine " + item.id),
    node("div", "", "", node("b", item.title, "t"), credit),
    label,
  );
  return {
    el,
    patch() {
      write(credit, item.credit ?? byId.get(item.token)?.credit ?? "");
      write(label, statusOf(item));
      label.className = statusStyle(item.status);
    },
  };
}
function showRequests() {
  const all = guest?.history ?? [];
  if (!all.length) return;
  const answers = [];
  for (const item of all) {
    const receipt = receipts[item.id];
    if (receipt) {
      if (item.status === "waiting" && receipt.status !== "waiting") answers.push(item);
      item.status = receipt.status;
      item.position = receipt.position;
    }
    if (ended && item.status === "waiting") item.status = "missed";
  }
  if (answers.length)
    write(answered, answers.map((item) => item.title + " · " + statusOf(item)).join(". "));
  save();
  const sorted = [...all].sort(
    (a, b) => rank(a) - rank(b) || (a.status === "queued" ? a.position - b.position : 0),
  );
  const rows = sorted.map((item) => {
    if (!requestRows.has(item.id)) requestRows.set(item.id, requestRow(item));
    const row = requestRows.get(item.id);
    row.patch();
    return row.el;
  });
  const order = sorted.map((item) => item.id).join();
  if (order !== mineOrder) mine.replaceChildren(...rows);
  mineOrder = order;

  const [first] = sorted;
  dock.hidden = false;
  write(mineCount, text.mineCount(all.length));
  write(mineFirst, first.title + " · " + statusOf(first).toLowerCase());
  const open = sorted.filter((item) => LIVE.includes(item.status));
  const tokens = [...new Set((open.length ? open : sorted).map((item) => item.token))].slice(0, 3);
  if (tokens.join() !== stacked)
    stack.replaceChildren(...tokens.map((token) => covers.art(token, "dock")));
  stacked = tokens.join();
}

// What the page has to say, over the bar so it's seen wherever the list is.
const notice = live(node("div", "", "say"));
const toast = live(node("p", "", "say"));
let toastTimer;
function say(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  if (message) toastTimer = setTimeout(() => say(""), 6000);
}
/** The host's answers in words, for whoever doesn't see the planes. */
const answered = live(node("p", "", "sr"));
const foot = node("footer", "", "foot", notice, toast, answered, dock);

// The planes. An answer from while the guest was away is only shown: nobody saw it leave.
/** The page hears of what it missed within a poll of coming back. */
const CATCH_UP = 5000;
let offline = false;
let backAt = -Infinity;
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "hidden") backAt = Date.now();
});
const calm = matchMedia("(prefers-reduced-motion: reduce)");
function canMove(row) {
  if (document.visibilityState === "hidden" || Date.now() - backAt < CATCH_UP) return false;
  if (offline || calm.matches || sheet.open || !row.isConnected || !row.animate) return false;
  const { top, bottom } = row.getBoundingClientRect();
  return bottom > 0 && top < innerHeight;
}

// Requesting a song.
/** The song whose request is on its way to the phone. */
let sending = null;
let lastRequest = -Infinity;
async function request(song) {
  // iOS keeps the keyboard open over the bar and its messages.
  search.blur();
  if (sending !== null) return;
  if (Date.now() - lastRequest < 5000) return say(text.cooldown);
  lastRequest = Date.now();
  sending = song.id;
  say("");
  patchRows();
  try {
    const response = await post("/request", { id: song.id, guest: guest.id, name: guest.name });
    if (response.status === 429) return say(text.cooldown);
    if (!response.ok) throw new Error();
    const result = await response.json();
    if (result.request) {
      guest.history ??= [];
      if (!guest.history.some((item) => item.id === result.request))
        guest.history.unshift({
          id: result.request,
          token: song.id,
          title: song.title,
          credit: song.credit,
          status: "waiting",
        });
      showRequests();
    } else if (result.kind === "guestLimit") say(text.limit(result.limit));
    else say(result.kind === "queued" ? text.queuedAt(result.position) : text[result.kind]);
  } catch {
    say(text.offline);
  } finally {
    sending = null;
    patchRows();
  }
}

// The list: suggestions, or the results of the search.
const search = node("input");
search.type = "search";
search.maxLength = 120;
search.placeholder = text.search;
search.enterKeyHint = "search";
search.setAttribute("aria-label", text.search);
const find = node("form", "", "find", node("label", "", "", icon("search"), search));
find.setAttribute("role", "search");
const heading = node("h2");
const list = node("ul");
const loading = node(
  "div",
  "",
  "loading",
  ...[1, 2, 3].map(() =>
    node(
      "div",
      "",
      "row",
      node("i", "", "sk"),
      node("div", "", "", node("i", "", "sk"), node("i", "", "sk")),
    ),
  ),
);
loading.setAttribute("aria-hidden", "true");
const note = live(node("p"));
const end = node("div", "", "end");

let query = "";
let items = [];
/** How many of `items` are the Library's. The online ones come after them. */
let local = 0;
let rows = [];

/** What a song's row says, or null when the guest can request it. */
function standing(song) {
  // Playback may still be buffering at the native queue cursor. The owner's receipt
  // is authoritative for this guest's own request.
  const own = guest.history?.find((item) => item.token === song.id && LIVE.includes(item.status));
  if (own) return own;
  if (song.id === sending) return { status: "waiting" };
  if (song.id === state.playing?.id) return { status: "playing" };
  const position = state.queued?.[song.id];
  return position > 0 ? { status: "queued", position } : null;
}
function songRow(song) {
  const ago = node("span", "", "t ago");
  const button = node("button", "", "ask");
  button.addEventListener("click", () => request(song));
  const label = node("span");
  label.tabIndex = -1;
  const plane = icon("plane");
  const el = node(
    "li",
    "",
    "row",
    covers.art(song.id),
    node(
      "div",
      "",
      "",
      node("b", song.title, "t"),
      node("small", "", "", node("span", song.credit, "t"), ago),
    ),
    button,
    plane,
    label,
  );
  const show = createPlane({
    row: el,
    button,
    plane,
    label,
    dock,
    sky: foot,
    copy: (style, value) => node("i", value, style),
    canMove,
  });
  return {
    el,
    patch() {
      const status = standing(song);
      const played = state.played?.[song.id];
      const minutes = played ? Math.max(0, Math.floor((Date.now() - played) / 60000)) : 30;
      write(ago, !status && minutes < 30 ? "\u00a0· " + text.playedAgo(minutes) : "");
      show(status ? (status.status === "waiting" ? "wait" : "set") : "ask", () => {
        const { activeElement } = document;
        button.hidden = !!status;
        label.hidden = !status;
        plane.hidden = status?.status !== "waiting";
        // The guest may have scrolled away since.
        const pass = (from, to) => activeElement === from && to.focus({ preventScroll: true });
        if (status) {
          write(label, statusOf(status));
          label.className = statusStyle(status.status);
          return pass(button, label);
        }
        const vote = waiting.has(song.id);
        write(button, vote ? "+1" : text.ask);
        button.setAttribute(
          "aria-label",
          vote ? text.voteSong(song.title) : text.askSong(song.title),
        );
        pass(label, button);
      });
    },
  };
}
const patchRows = () => rows.forEach((row) => row.patch());
function more() {
  for (const song of items.slice(rows.length, rows.length + PAGE)) {
    const row = songRow(song);
    row.patch();
    rows.push(row);
    list.append(row.el);
  }
  // Observing it again reports whether the page just added was enough.
  pager.unobserve(end);
  if (rows.length < items.length) pager.observe(end);
}
const pager = new IntersectionObserver(
  (entries) => {
    if (entries.some((entry) => entry.isIntersecting)) more();
  },
  { rootMargin: "600px" },
);

// The online half of a search: "" (none), "turn" (waiting to ask), "asking", "done", "unavailable".
let online = "";
let turn;
let lastSearch = -Infinity;
let searchVersion = 0;
function setOnline(next) {
  online = next;
  const busy = !index || online === "turn" || online === "asking";
  loading.hidden = !busy;
  note.className = busy ? "sr" : "";
  write(
    note,
    busy ? text.searching : online === "unavailable" ? text.quota : items.length ? "" : text.empty,
  );
}
function stopOnline() {
  clearTimeout(turn);
  searchVersion++;
}
function askOnline(delay) {
  stopOnline();
  turn = setTimeout(findOnline, Math.max(delay, lastSearch + SEARCH_GAP - Date.now()));
  setOnline("turn");
}
async function findOnline() {
  const version = searchVersion;
  lastSearch = Date.now();
  setOnline("asking");
  let found = null;
  try {
    const response = await post("/search", { guest: guest.id, query });
    if (response.ok) found = (await response.json()).songs ?? null;
  } catch {
    /* Unavailable, as a spent allowance is. */
  }
  if (searchVersion !== version) return;
  if (found) {
    items = [...items, ...notListed(found)];
    more();
  }
  setOnline(found ? "done" : "unavailable");
}
function notListed(found) {
  const known = growingLibraryMatches();
  const add = ({ title, credit, durationMs }) => known.add({ title, artist: credit, durationMs });
  items.forEach(add);
  return found.filter((song) => {
    if (known.matches({ ...song, artists: [song.credit] }).length) return false;
    add(song);
    return true;
  });
}
function allowOnline(allowed) {
  if (allowed === ytMusic) return;
  ytMusic = allowed;
  if (!guest || !index || !query) return;
  if (allowed) return askOnline(PAUSE);
  stopOnline();
  items = items.slice(0, local);
  for (const row of rows.splice(local)) row.el.remove();
  setOnline("");
}

function showList() {
  stopOnline();
  heading.textContent = query ? text.results : text.suggestions;
  items = !index ? [] : query ? (index.search(query).groups[0]?.items ?? []) : songs;
  local = items.length;
  rows = [];
  list.replaceChildren();
  more();
  if (index && query && ytMusic) askOnline(PAUSE);
  else setOnline("");
  // A new search starts at its first result, just under the field.
  const top = now.offsetTop + now.offsetHeight;
  if (globalThis.scrollY > top) scrollTo(0, top);
}
search.addEventListener("input", () => {
  const next = search.value.trim();
  if (next === query) return;
  query = next;
  showList();
});
find.addEventListener("submit", (event) => {
  event.preventDefault();
  if (online === "turn" || online === "unavailable") askOnline(0);
  // Puts a phone's keyboard away, off the results. A computer's guest keeps typing.
  if (matchMedia("(pointer: coarse)").matches) search.blur();
});

function enter() {
  main.className = "party";
  main.replaceChildren(now, find, heading, list, loading, note, end, foot, sheet);
  showPlaying();
  showRequests();
  showList();
}

const name = node("input");
name.maxLength = 24;
name.autocomplete = "nickname";
const join = node(
  "form",
  "",
  "",
  node("h1", text.title),
  node("label", text.name, "", name),
  node("button", text.join, "primary"),
);
join.addEventListener("submit", (event) => {
  event.preventDefault();
  guest = {
    name: name.value.trim(),
    id: Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join(""),
  };
  save();
  enter();
});

function finish(update) {
  ended = true;
  stopOnline();
  main.className = "";
  main.replaceChildren(node("h1", update ? text.closed : text.invalid));
  if (!update) return main.append(node("p", text.scan));
  receipts = update.requests ?? {};
  showRequests();
  if (guest?.history?.length) main.append(node("h2", text.mine), mine);
}

let revision = -1;
async function poll() {
  try {
    const update = await read("/state?since=" + revision);
    if (!update || update.ended) return finish(update);
    const first = !index;
    if (first) {
      const tracks = await read("/catalogue");
      songs = tracks.map((track) => ({
        ...track,
        kind: "song",
        name: track.title,
        also: [track.credit, track.album],
      }));
      byId = new Map(songs.map((song) => [song.id, song]));
      index = createSearchIndex(songs);
    }
    state = { ...update.state, queued: update.queued };
    receipts = update.requests ?? {};
    waiting = new Set(update.waiting ?? []);
    revision = update.revision;
    allowOnline(update.yt === true);
    if (update.covers) covers.allowed();
    if (guest) {
      showPlaying();
      showRequests();
      if (first) showList();
      else patchRows();
    }
    // With online search: 15 polls, 10 cover batches, 12 requests, 19 searches, plus initial assets.
    setTimeout(poll, ytMusic ? 4000 : 3000);
    if (offline) {
      covers.retry();
      notice.replaceChildren();
    }
    offline = false;
  } catch {
    if (!offline) notice.replaceChildren(node("b", text.offline), node("small", text.retry));
    offline = true;
    setTimeout(poll, 10000);
  }
}
if (guest) enter();
else main.append(join, foot);
void poll();
