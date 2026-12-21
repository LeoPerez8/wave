// The guest's party page preview (#48), as the phone would serve it. Run with Node from the mobile package; it works offline.
import { writeFileSync } from "node:fs";
import { partyEn } from "../../../../packages/core/src/catalogue/partyEn.ts";
import { partyPtBr } from "../../../../packages/core/src/catalogue/partyPtBr.ts";

const css = `*{box-sizing:border-box}
:root{--bg:#e0ecef;--fg:#121b1d;--dim:#454f52;--fill:#d3dfe2;--line:#bccdd0;--accent:#006a5f;--on-accent:#e0ecef}
.dark{--bg:black;--fg:#e0ecef;--dim:#a5b0b3;--fill:#121b1d;--line:#263336;--accent:#59c0ad;--on-accent:black}
body{background:var(--bg);color:var(--fg);font:1rem/1.375 Inter,system-ui,sans-serif;margin:auto;max-width:480px;padding:24px 24px 40px;overflow-wrap:anywhere}
::selection{background:var(--accent);color:var(--on-accent)}
h1,h2,p{margin:0 0 16px}h1{font-size:1.625rem;font-weight:300;line-height:1.25}
h2{margin:32px 0 8px;font-size:.75rem;line-height:1.33;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--dim)}
p{color:var(--dim);font-size:.9375rem;line-height:1.33}
small{color:var(--dim);display:block;font-size:1rem}
button,input{font:inherit;color:var(--accent);background:none;min-height:48px;min-width:48px;border:none;border-radius:24px;padding:8px 12px;font-weight:500;cursor:pointer}
button:focus-visible,input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
input{background:var(--fill);padding:12px 16px;width:100%;color:var(--fg);font-weight:400;cursor:text;caret-color:var(--accent)}input::placeholder{color:var(--dim)}
.primary{background:var(--accent);color:var(--on-accent);padding:12px 24px}
.ask{background:var(--fill)}section>.ask{display:block;margin:12px auto 20px}i.art{display:grid;place-items:center;color:var(--dim);font-style:normal}
button:disabled{color:var(--dim);background:none;cursor:default}
.status{color:var(--dim);font-weight:400;padding:0 4px;white-space:nowrap}
.row,nav{display:flex;align-items:center;gap:12px;justify-content:space-between}
nav{margin-bottom:24px;flex-wrap:wrap}
label{display:block;color:var(--dim);margin-bottom:8px}label input{margin-top:8px}
.row{border-bottom:1px solid var(--line);min-height:64px;padding:8px 0}
.row>div{flex:1;min-width:0}.row strong{font-weight:500;display:block}
.row>:last-child{flex:none;max-width:45%;text-align:right}
footer{margin-top:24px;display:flex;justify-content:flex-end;gap:12px;flex-wrap:wrap}
.name{color:var(--dim)}
.art{background:var(--fill);border-radius:4px;width:48px;aspect-ratio:1;flex:none}
[aria-pressed=true]{color:var(--fg);border-bottom:3px solid var(--accent);border-radius:0}
.tabs{display:flex;justify-content:space-around;margin:8px auto}
@media(max-width:360px){body{padding:16px}.art{display:none}}`;
function guest(t, state, yt, b, row, draw) {
  const songs = [
    ["Bad Romance", "Lady Gaga"],
    ["Poker Face", "Lady Gaga"],
    ["Telephone", "Lady Gaga"],
    ["Born This Way", "Lady Gaga"],
    ["Paparazzi", "Lady Gaga"],
    ["Sina", "Djavan"],
    ["Abracadabra", "Lady Gaga"],
    ["Disease", "Lady Gaga"],
    ["Houdini", "Dua Lipa"],
    ["Levitating", "Dua Lipa"],
  ];
  let online = yt && ["yt", "quota"].includes(state);
  let query = ["results", "offline", "yt", "quota"].includes(state) ? "Lady Gaga" : "";
  let name = t.guest(3);
  const pending = new Set(state === "limit" ? [0, 1, 4] : state === "join" ? [] : [5]);
  const status = [t.ask, "+1", t.queuedAt(2), t.playing, t.ask, t.ask, t.ask, t.ask, t.ask, t.ask];
  const history = () =>
    [
      ...[...pending].map((i) => [i, t.waiting]),
      [2, t.queuedAt(2)],
      [3, t.playing],
      [4, t.played],
      [7, t.missed],
    ]
      .map(([i, s]) => row(...songs[i], `<span class="status">${s}</span>`))
      .join("");
  function results() {
    const full = pending.size >= 3;
    return (
      (online ? b(t.searchOnline, "submit", "ask") : "") +
      (full ? `<p>${t.limit(3)}</p>` : "") +
      (online && state === "quota"
        ? `<p>${t.quota}</p>`
        : songs
            .map(([title, artist], i) => {
              if (
                i >= 6 !== online ||
                !(title + " " + artist).toLowerCase().includes(query.toLowerCase().trim())
              )
                return "";
              const done = pending.has(i) || [2, 3].includes(i);
              return row(
                title,
                artist + (i === 4 ? " · " + t.playedAgo(12) : ""),
                done
                  ? `<span class="status">${pending.has(i) ? t.waiting : status[i]}</span>`
                  : b(status[i], String(i), "ask", i === 1 ? t.addVote : "", full),
              );
            })
            .join("") || `<p>${t.empty}</p>`)
    );
  }
  function render() {
    const brand = `<nav><span class="name">Wave</span></nav>`;
    switch (state) {
      case "join":
        return (
          brand +
          `<h1>${t.title}</h1><p>${t.intro}</p><label style="display:block">${t.name}<input maxlength=24 autocomplete=given-name placeholder="${t.guest(3)}"></label><footer>${b(t.join, "search", "primary")}</footer>`
        );
      case "invalid":
        return brand + `<h1>${t.invalid}</h1><p>${t.scan}</p>`;
      case "closed":
        return brand + `<h1>${t.closed}</h1><h2>${t.mine}</h2>` + history();
      case "mine":
        return (
          `<nav>${b(`<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-4px;margin-right:4px"><path d="M15 6l-6 6l6 6"/></svg>` + t.back, "search")}</nav><h1>${t.mine}</h1>` +
          history()
        );
      default:
        return (
          `<nav><span class="name" id="name"></span>${b(t.mine, "mine")}</nav><h1>${state === "offline" ? t.offline : t.title}</h1>${state === "offline" ? `<p>${t.retry}</p>` : ""}<input type=search aria-label="${t.search}" placeholder="${t.search}">` +
          (state === "offline"
            ? ""
            : (yt
                ? `<div class="tabs"><button data-action=library aria-pressed="${!online}">${t.library}</button><button data-action=yt aria-pressed="${online}">${t.ytMusic}</button></div>`
                : `<h2>${t.library}</h2>`) + `<section>${results()}</section>`)
        );
    }
  }
  function update() {
    draw(render());
    const field = document.querySelector("input[type=search]");
    if (field) {
      field.value = query;
      document.querySelector("#name").textContent = name;
    }
  }
  document.oninput = (e) => {
    if (e.target.type === "search") {
      query = e.target.value;
      const el = document.querySelector("section");
      if (el) el.innerHTML = results();
    } else name = e.target.value.trim() || t.guest(3);
  };
  document.onclick = (e) => {
    const a = e.target.closest("button")?.dataset.action;
    if (!a) return;
    if (a === "library" || a === "yt") online = a === "yt";
    else if (a === "submit") state = "yt";
    else if (/^\d+$/.test(a)) pending.add(Number(a));
    else state = a;
    update();
  };
  update();
}

function preview(t, show, initial) {
  const params = new URLSearchParams(location.search);
  const lang = params.get("lang") || params.get("locale") || navigator.language;
  const root = document.documentElement;
  root.lang = lang;
  root.className =
    params.get("theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  root.style.fontSize = 16 * Number(params.get("fontScale") || 1) + "px";
  const strings = lang.startsWith("pt") ? t.pt : t.en;
  document.title = strings.title;
  const button = (label, action, kind = "", aria = "", disabled = false) =>
    `<button class="${kind}" data-action="${action}" ${aria ? 'aria-label="' + aria + '"' : ""} ${disabled ? "disabled" : ""}>${label}</button>`;
  const row = (title, credit, end) =>
    `<div class="row"><i class="art"></i><div><strong>${title}</strong><small>${credit}</small></div>${end}</div>`;
  show(
    strings,
    params.get("state") || initial,
    params.get("yt") !== "off",
    button,
    row,
    (html) => (document.querySelector("main").innerHTML = html),
  );
}
// Only trusted, local catalogue entries are embedded in the script.
const catalogue = (t) =>
  "{" +
  Object.entries(t)
    .map(
      ([key, value]) =>
        key + ":" + (typeof value === "function" ? value.toString() : JSON.stringify(value)),
    )
    .join(",") +
  "}";
writeFileSync(
  new URL("../../public/guest.html", import.meta.url),
  `<!doctype html><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><main></main><script>(${preview})({en:${catalogue(partyEn)},pt:${catalogue(partyPtBr)}},${guest},"join")</script>`,
);
