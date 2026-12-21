import { createSearchIndex } from "../../../packages/core/src/search.ts";
import { partyEn } from "../../../packages/core/src/catalogue/partyEn.ts";
import { partyPtBr } from "../../../packages/core/src/catalogue/partyPtBr.ts";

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
const node = (tag, value = "", style = "") => {
  const el = document.createElement(tag);
  el.textContent = value;
  el.className = style;
  return el;
};
const notice = node("section");
notice.setAttribute("role", "status");
const name = node("input");
name.maxLength = 24;
name.autocomplete = "nickname";
const search = node("input");
search.type = "search";
search.placeholder = text.search;
search.setAttribute("aria-label", text.search);
const results = node("section");
const playing = node("section");
const join = node("form");
const nameLabel = node("label", text.name);
nameLabel.append(name);
join.append(node("h1", text.title), nameLabel, node("button", text.join, "primary"));
main.append(notice, join);
const storageKey = "wave-party:" + root;
let guest;
try {
  guest = JSON.parse(localStorage.getItem(storageKey));
} catch {
  /* Storage can be disabled. */
}
const mine = node("section");
const feedback = node("p");
feedback.setAttribute("role", "status");
let requests = {};
let waiting = new Set();
let sending = false;
let lastRequest = -Infinity;
function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(guest));
  } catch {
    /* Tab only. */
  }
}
function history(ended = false) {
  mine.replaceChildren();
  if (!guest?.history?.length) return;
  mine.append(node("h2", text.mine));
  for (const item of guest.history) {
    const receipt = requests[item.id];
    if (receipt) {
      item.status = receipt.status;
      item.position = receipt.position;
    }
    if (ended && item.status === "waiting") item.status = "missed";
    const row = node("div", "", "row");
    row.append(
      node("strong", item.title),
      node(
        "small",
        item.status === "queued" ? text.queuedAt(item.position) : text[item.status],
        "status",
      ),
    );
    mine.append(row);
  }
  save();
}
async function request(song) {
  if (sending) return;
  if (Date.now() - lastRequest < 5000) {
    feedback.textContent = text.cooldown;
    return;
  }
  lastRequest = Date.now();
  sending = true;
  feedback.textContent = "";
  try {
    const response = await fetch(root + "/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: song.id, guest: guest.id, name: guest.name }),
      signal: AbortSignal.timeout(12000),
    });
    if (response.status === 429) {
      feedback.textContent = text.cooldown;
      return;
    }
    if (!response.ok) throw new Error();
    const result = await response.json();
    if (result.request) {
      guest.history ??= [];
      if (!guest.history.some((item) => item.id === result.request))
        guest.history.unshift({
          id: result.request,
          token: song.id,
          title: song.title,
          status: "waiting",
        });
      history();
      render();
    } else {
      feedback.textContent =
        result.kind === "guestLimit"
          ? text.limit(result.limit)
          : result.kind === "queued"
            ? text.queuedAt(result.position)
            : text[result.kind];
    }
  } catch {
    feedback.textContent = text.offline;
  } finally {
    sending = false;
  }
}
function enter() {
  main.replaceChildren(notice, playing, search, results, mine);
  history();
  search.addEventListener("input", render);
  render();
}
join.addEventListener("submit", (event) => {
  event.preventDefault();
  guest = {
    name: name.value.trim(),
    id: Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join(""),
  };
  try {
    localStorage.setItem(storageKey, JSON.stringify(guest));
  } catch {
    /* Keep the tab's id. */
  }
  enter();
});
let songs;
let index;
let state = {};
let revision = -1;
// Leave room for state, catalogue and guest actions in the same 60/minute allowance.
// Reuse image elements across searches and only load visible artwork.
const artwork = new Map();
const coverTimes = [];
const visible = new Map();
function loadVisible() {
  const now = Date.now();
  while (coverTimes.length && coverTimes[0] <= now - 60000) coverTimes.shift();
  for (const [image, id] of visible) {
    if (coverTimes.length >= 24) break;
    visible.delete(image);
    observer?.unobserve(image);
    if (image.loaded) continue;
    coverTimes.push(now);
    image.loaded = true;
    image.src = root + "/cover/" + encodeURIComponent(id);
  }
}
const observer =
  typeof IntersectionObserver === "undefined"
    ? null
    : new IntersectionObserver((entries) => {
        for (const { target, isIntersecting } of entries) {
          if (isIntersecting && target.isConnected) visible.set(target, target.songId);
          else visible.delete(target);
        }
        loadVisible();
      });
function cover(id) {
  const image = artwork.get(id) ?? node("img", "", "art");
  artwork.delete(id);
  artwork.set(id, image);
  if (artwork.size > 100) artwork.delete(artwork.keys().next().value);
  if (!image.loaded) {
    image.alt = "";
    image.songId = id;
    if (observer) observer.observe(image);
    else visible.set(image, id);
  }
  return image;
}

let statuses = [];
function refreshMinutes() {
  const now = Date.now();
  for (const { label, played } of statuses) {
    const minutes = Math.max(0, Math.floor((now - played) / 60000));
    label.textContent = minutes < 30 ? text.playedAgo(minutes) : "";
  }
  loadVisible();
}

function render() {
  if (!guest || !index) return;
  const next = state.upNext ?? [];
  playing.replaceChildren();
  if (state.playing) playing.append(node("h2", text.playing), node("p", state.playing.title));
  if (next.length)
    playing.append(
      node("h2", text.next),
      node(
        "p",
        next
          .slice(0, 3)
          .map((item) => item.title)
          .join(" · "),
      ),
    );
  const query = search.value.trim();
  const matches = query
    ? (index.search(query, { limit: 40 }).groups[0]?.items ?? [])
    : songs.slice(0, 40);
  observer?.disconnect();
  visible.clear();
  statuses = [];
  results.replaceChildren(node("h2", text.library));
  playing.append(feedback);
  if (!matches.length) results.append(node("p", text.empty));
  for (const song of matches) {
    const row = node("div", "", "row");
    const art = cover(song.id);
    const details = node("div");
    details.append(node("strong", song.title), node("small", song.credit));
    const position = next.findIndex((item) => item.id === song.id);
    const played = state.played?.[song.id];
    const open = waiting.has(song.id);
    const own = guest.history?.find(
      (item) => item.token === song.id && ["waiting", "queued", "playing"].includes(item.status),
    );
    // Playback may still be buffering at the native queue cursor. The owner's receipt
    // is authoritative for this guest's own request.
    const status = own
      ? own.status === "queued"
        ? text.queuedAt(own.position)
        : text[own.status]
      : song.id === state.playing?.id
        ? text.playing
        : position >= 0
          ? text.queuedAt(position + 1)
          : "";
    const label = node("small", status, "status");
    row.append(art, details);
    if (status) row.append(label);
    else {
      if (played) {
        statuses.push({ label, played });
        details.append(label);
      }
      const button = node("button", open ? "+1" : text.ask, "ask");
      if (open) button.setAttribute("aria-label", text.addVote);
      button.addEventListener("click", () => request(song));
      row.append(button);
    }
    results.append(row);
  }
  refreshMinutes();
}
const read = async (route) => {
  const response = await fetch(root + route, {
    signal: AbortSignal.timeout(35000),
    headers: guest ? { "X-Wave-Guest": guest.id } : {},
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error();
  return response.json();
};
async function poll() {
  try {
    const update = await read("/state?since=" + revision);
    if (!update || update.ended) {
      main.replaceChildren(node("h1", update ? text.closed : text.invalid));
      if (!update) main.append(node("p", text.scan));
      else {
        requests = update.requests ?? {};
        history(true);
        main.append(mine);
      }
      return;
    }
    if (!index) {
      const tracks = await read("/catalogue");
      songs = tracks.map((track) => ({
        ...track,
        kind: "song",
        name: track.title,
        also: [track.credit, track.album],
      }));
      index = createSearchIndex(songs);
    }
    notice.replaceChildren();
    state = update.state;
    if (revision !== update.revision) {
      requests = update.requests ?? {};
      waiting = new Set(update.waiting ?? []);
      history();
      render();
    } else refreshMinutes();
    revision = update.revision;
    // At most 20 polls, 24 covers and 12 submissions per minute, plus initial assets.
    setTimeout(poll, 3000);
  } catch {
    notice.replaceChildren(node("h2", text.offline), node("p", text.retry));
    setTimeout(poll, 10000);
  }
}
if (guest) enter();
void poll();
