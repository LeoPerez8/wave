// The guest's party page preview (#48, #2617), as the phone would serve it: every state with sample songs, without a party. The phone's page takes its styles from here. Run with Node from the mobile package; it works offline.
import { writeFileSync } from "node:fs";
import { partyEn } from "../../../../packages/core/src/catalogue/partyEn.ts";
import { partyPtBr } from "../../../../packages/core/src/catalogue/partyPtBr.ts";

const icon = (path) =>
  `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='${path}'/></svg>")`;
const css = `*{box-sizing:border-box}
[hidden]{display:none!important}
:root{--bg:#e0ecef;--fg:#121b1d;--dim:#454f52;--fill:#d3dfe2;--raised:#d3dfe2;--line:#c1cdd0;--accent:#006a5f;--on-accent:#e0ecef;color-scheme:light;scroll-padding:5.5rem 0 7rem}
.dark{--bg:black;--fg:#e0ecef;--dim:#a5b0b3;--fill:#121b1d;--raised:#1c2628;--line:#1c2628;--accent:#59c0ad;--on-accent:black;color-scheme:dark}
html:has(dialog[open]){overflow:hidden}
body{background:var(--bg);color:var(--fg);font:1rem/1.375 Inter,system-ui,sans-serif;margin:0;overflow-wrap:anywhere}
main{display:flex;flex-direction:column;min-height:100vh;min-height:100dvh;max-width:480px;margin:auto;padding:24px max(16px,env(safe-area-inset-right)) 0 max(16px,env(safe-area-inset-left))}
.party{padding-top:0}
::selection{background:var(--accent);color:var(--on-accent)}
h1,p{margin:0 0 16px}h1{font-size:1.625rem;font-weight:300;line-height:1.25}
h2{margin:16px 0 8px;font-size:.9375rem;line-height:1.33;font-weight:600}
p{color:var(--dim);font-size:.9375rem;line-height:1.33}p:empty{margin:0}
b{font-weight:500}small{color:var(--dim);font-size:.875rem}
ul{list-style:none;margin:0;padding:0}
.t{display:block;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sr{position:absolute;width:1px;height:1px;margin:0;overflow:hidden;clip-path:inset(50%)}
button,input{font:inherit;color:var(--accent);background:none;min-height:48px;min-width:48px;border:none;border-radius:24px;padding:8px 12px;font-weight:500;cursor:pointer}
button:focus-visible,input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
input{background:var(--fill);padding:12px 16px;width:100%;color:var(--fg);font-weight:400;cursor:text;caret-color:var(--accent)}input::placeholder{color:var(--dim);opacity:1}
label{display:block;color:var(--dim);margin-bottom:8px}label input{margin-top:8px}
.primary{background:var(--accent);color:var(--on-accent);padding:12px 24px}
.icon{flex:none;width:20px;height:20px;background:currentColor;-webkit-mask:var(--icon) center/contain no-repeat;mask:var(--icon) center/contain no-repeat}
.search{--icon:${icon("M10 4a6 6 0 1 0 0 12a6 6 0 0 0 0-12M15 15l5 5")}}
.up{--icon:${icon("M6 15l6-6l6 6")}}
.close,input::-webkit-search-cancel-button{--icon:${icon("M6 6l12 12M18 6L6 18")}}
input::-webkit-search-cancel-button{-webkit-appearance:none;width:20px;height:20px;background:var(--accent);-webkit-mask:var(--icon) center/contain no-repeat;cursor:pointer}
.art{display:grid;place-items:center;flex:none;width:52px;aspect-ratio:1;border-radius:6px;background:var(--fill) center/cover;color:var(--dim);font-style:normal}
.now{display:flex;align-items:center;gap:12px;padding:18px 0 8px}.now .art{width:3.75rem}
.now>div{flex:1;min-width:0;display:flex;flex-direction:column}
.now small{color:var(--accent);font-size:.75rem;font-weight:600}.now b{font-weight:600}.now span.t{color:var(--dim);font-size:.875rem}
.find{position:sticky;top:0;z-index:3;padding:8px 0;background:var(--bg)}
.find label{display:flex;align-items:center;gap:10px;margin:0;padding:0 16px;background:var(--fill);border-radius:24px}
.find label:focus-within{outline:2px solid var(--accent)}
.find input{flex:1;min-width:0;margin:0;padding:0;border-radius:0;background:none;outline:none;-webkit-appearance:none;appearance:none}
.row{display:flex;align-items:center;gap:12px;min-height:68px}
.row>div{flex:1;min-width:0}.row b{display:block}.row small{display:flex}.row small.t{display:block}
.row small>.t{flex:0 1000 auto;min-width:min(4em,100%)}.row small>.ago{flex-shrink:1;min-width:0}
.ask{flex:none;background:var(--fill);padding:8px 16px}
.st{flex:none;max-width:45%;color:var(--dim);font-size:.8125rem;text-align:right}.on{color:var(--accent);font-weight:600}
.sk{display:block;width:52px;height:52px;flex:none;background:var(--fill);border-radius:6px;animation:pulse 1s infinite alternate}
.row>div>.sk{width:auto;height:12px;margin:6px 0}.row>div>.sk+.sk{width:55%}@keyframes pulse{to{opacity:.45}}
.foot{position:sticky;bottom:0;z-index:4;margin:auto -6px 0;padding:8px 0 calc(12px + env(safe-area-inset-bottom));pointer-events:none}.foot>*{pointer-events:auto}
.say{margin:0;border-radius:18px;background:var(--fg);color:var(--bg);font-size:.875rem;font-weight:500}.say:not(:empty){margin-bottom:8px;padding:10px 16px}.say b,.say small{display:block;color:inherit}
.dock{display:flex;align-items:center;gap:8px;width:100%;padding:9px 13px;border:1px solid var(--line);border-radius:18px;background:var(--raised);color:var(--fg);text-align:left}
.dt{flex:1;min-width:0}.dt small{color:var(--accent);font-size:.8125rem}
.stack{display:flex}.stack .art{width:40px;outline:2px solid var(--raised)}.stack .art+.art{margin-left:-22px}
dialog{position:fixed;inset:auto 0 0;width:100%;max-width:480px;max-height:none;margin:0 auto;padding:0;border:0;border-radius:24px 24px 0 0;background:var(--fill);color:var(--fg);transform:translateY(100%);transition:transform .25s,overlay .25s allow-discrete,display .25s allow-discrete}
dialog[open]{transform:none}
dialog::backdrop{background:#0009;opacity:0;transition:opacity .2s,overlay .2s allow-discrete,display .2s allow-discrete}dialog[open]::backdrop{opacity:1}
@starting-style{dialog[open]{transform:translateY(100%)}dialog[open]::backdrop{opacity:0}}
.sheet{display:flex;flex-direction:column;max-height:80vh;max-height:80dvh;padding:16px max(20px,env(safe-area-inset-right)) calc(20px + env(safe-area-inset-bottom)) max(20px,env(safe-area-inset-left))}.sheet ul{overflow:auto;overscroll-behavior:contain}
.sheet .art,.stack .art{background-color:var(--bg)}
.sh{display:flex;align-items:center;justify-content:space-between}.sh h2{margin:0;font-size:1.125rem;font-weight:700}.sh button{display:grid;place-items:center}
@media(max-height:420px){main:has(input:focus) .foot{position:static}}
@media(prefers-reduced-motion:reduce){*,dialog::backdrop{transition:none!important;animation:none!important}}`;

/** Runs in the browser: the page's own markup for one state, over sample songs. */
function preview(t) {
  const params = new URLSearchParams(location.search);
  const lang = params.get("lang") || params.get("locale") || navigator.language;
  const root = document.documentElement;
  root.lang = lang;
  root.className =
    params.get("theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  root.style.fontSize = 16 * Number(params.get("fontScale") || 1) + "px";
  const s = lang.startsWith("pt") ? t.pt : t.en;
  document.title = s.title;
  const main = document.querySelector("main");
  const yt = params.get("yt") !== "off";
  const state = params.get("state") || "join";
  const songs = [
    ["Bad Romance", "Lady Gaga"],
    ["Poker Face", "Lady Gaga"],
    ["Houdini", "Dua Lipa"],
    ["Levitating", "Dua Lipa"],
    ["Sina", "Djavan"],
    ["Get Lucky", "Daft Punk"],
    ["Paparazzi", "Lady Gaga"],
    ["Crazy In Love", "Beyoncé"],
    ["Blinding Lights", "The Weeknd"],
    ["O Descobridor Dos Sete Mares", "Tim Maia"],
    // Only on YouTube Music.
    ["Abracadabra", "Lady Gaga"],
    ["Disease", "Lady Gaga"],
  ];
  const LOCAL = 10;
  const mine = new Map([
    [4, s.queuedAt(2)],
    [5, s.waiting],
    [8, s.played],
  ]);
  const art = `<i class="art" aria-hidden="true">\u266b</i>`;
  const status = (label) =>
    `<span class="st ${[s.playing, s.queuedAt(2)].includes(label) ? "on" : ""}">${label}</span>`;
  const row = ([title, credit], end, ago = "") =>
    `<li class="row">${art}<div><b class="t">${title}</b><small><span class="t">${credit}</span><span class="t ago">${ago && "\u00a0· " + ago}</span></small></div>${end}</li>`;
  const songRow = (i) => {
    const label = i === 0 ? s.playing : mine.get(i);
    if (label && label !== s.played) return row(songs[i], status(label));
    const [title] = songs[i];
    const vote = i === 1;
    return row(
      songs[i],
      `<button class="ask" data-ask="${i}" aria-label="${vote ? s.voteSong(title) : s.askSong(title)}">${vote ? "+1" : s.ask}</button>`,
      i === 6 ? s.playedAgo(12) : "",
    );
  };
  const requests = () => [...mine].map(([i, label]) => row(songs[i], status(label))).join("");
  const skeleton = `<div class="row"><i class="sk"></i><div><i class="sk"></i><i class="sk"></i></div></div>`;
  const say = (html) => `<div class="say" role="status">${html}</div>`;

  if (state === "join")
    main.innerHTML = `<h1>${s.title}</h1><p>${s.intro}</p><form><label>${s.name}<input maxlength=24 autocomplete=nickname></label><button class="primary">${s.join}</button></form>`;
  else if (state === "invalid") main.innerHTML = `<h1>${s.invalid}</h1><p>${s.scan}</p>`;
  else if (state === "closed")
    main.innerHTML = `<h1>${s.closed}</h1><h2>${s.mine}</h2><ul>${requests()}</ul>`;
  else {
    main.className = "party";
    main.innerHTML = `<section class="now">${art}<div><small>${s.playing}</small><b class="t">Bad Romance</b><span class="t">${s.nextSong("Levitating")}</span></div></section><form class="find" role="search"><label><i class="icon search" aria-hidden="true"></i><input type="search" placeholder="${s.search}" aria-label="${s.search}"></label></form><h2></h2><ul id="list"></ul><div class="loading" aria-hidden="true">${skeleton.repeat(3)}</div><p id="note" role="status"></p><footer class="foot">${state === "offline" ? say(`<b>${s.offline}</b><small>${s.retry}</small>`) : ""}${state === "limit" ? say(s.limit(3)) : ""}<button class="dock" aria-haspopup="dialog"><span class="stack"></span><span class="dt"><b class="t"></b><small class="t"></small></span><i class="icon up" aria-hidden="true"></i></button></footer><dialog aria-labelledby="mine"><div class="sheet"><div class="sh"><h2 id="mine">${s.mine}</h2><button data-close aria-label="${s.close}"><i class="icon close" aria-hidden="true"></i></button></div><ul id="all"></ul></div></dialog>`;
    const $ = (selector) => main.querySelector(selector);
    const field = $("input");
    const sheet = $("dialog");
    if (["results", "searching", "quota"].includes(state)) field.value = "Lady Gaga";
    const draw = () => {
      const query = field.value.trim().toLowerCase();
      const online = yt && query !== "" && !["searching", "quota"].includes(state);
      const found = [...songs.keys()]
        .filter((i) => i < LOCAL || online)
        .filter((i) => songs[i].join(" ").toLowerCase().includes(query));
      const busy = yt && query !== "" && state === "searching";
      $("h2").textContent = query ? s.results : s.suggestions;
      $("#list").innerHTML = found.map(songRow).join("");
      $(".loading").hidden = !busy;
      $("#note").textContent =
        yt && query && state === "quota" ? s.quota : found.length || busy ? "" : s.empty;
      const live = [...mine].filter(([, label]) => label !== s.played);
      $(".dock").hidden = !mine.size;
      $(".stack").innerHTML = art.repeat(Math.min(live.length, 3));
      $(".dt b").textContent = s.mineCount(mine.size);
      if (live.length)
        $(".dt small").textContent = songs[live[0][0]][0] + " · " + live[0][1].toLowerCase();
      $("#all").innerHTML = requests();
    };
    draw();
    field.oninput = draw;
    main.onclick = (event) => {
      const ask = event.target.closest("[data-ask]");
      if (ask) {
        mine.set(Number(ask.dataset.ask), s.waiting);
        draw();
      } else if (event.target.closest(".dock")) sheet.showModal();
      else if (event.target === sheet || event.target.closest("[data-close]")) sheet.close();
    };
    if (state === "mine") sheet.showModal();
  }
  main.onsubmit = (event) => {
    event.preventDefault();
    if (state === "join")
      location.search = "?" + new URLSearchParams([...params, ["state", "browse"]]);
  };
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
  `<!doctype html><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>${css}</style><main></main><script>(${preview})({en:${catalogue(partyEn)},pt:${catalogue(partyPtBr)}})</script>`,
);
