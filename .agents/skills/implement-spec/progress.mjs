import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const [, , file, ...changes] = process.argv;
const plan = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
const { releases, lang = "en", states = {} } = plan;
const pt = lang.startsWith("pt");
const release = pt ? "Entrega" : "Release";
const labels = pt
  ? { pending: "Pendente", active: "Em andamento", done: "Concluído", blocked: "Bloqueado" }
  : { pending: "Pending", active: "In progress", done: "Done", blocked: "Blocked" };
const items = releases.flatMap(([, ...tickets]) => tickets);
const ids = new Set(items.map(String));
if (releases.some(([n]) => !Number.isInteger(n)) || !items.length || ids.size !== items.length || releases.some(r => r.length < 2))
  throw Error("Use distinct tickets and at least one per release");

const stages = ["review", "main"];
if (["current", ...stages, "__proto__"].some(key => ids.has(key))) throw Error("Reserved ticket label");
for (const change of changes) {
  if (change === "--full" || change === "--text") continue;
  const split = change.lastIndexOf("=");
  const key = change.slice(0, split);
  const value = change.slice(split + 1);
  if (key === "current") {
    if (!releases.some(([name]) => String(name) === value)) throw Error(change);
    plan.current = value;
  } else {
    if ((!ids.has(key) && !stages.includes(key)) || !Object.hasOwn(labels, value)) throw Error(change);
    if (stages.includes(key)) {
      const all = plan.stages ??= {};
      const stage = all[Number(plan.current ?? releases[0][0])] ??= {};
      stage[key] = value;
    } else states[key] = value;
  }
}
const current = releases.find(([name]) => String(name) === String(plan.current ?? releases[0][0]));
if (!current) throw Error("Unknown release");
const stage = plan.stages?.[current[0]] ?? {};
const state = id => Object.hasOwn(states, id) ? states[id] : "pending";
for (const status of [...Object.values(states), ...Object.values(stage)])
  if (!Object.hasOwn(labels, status)) throw Error("Invalid status");
const ratio = list => list.filter(id => state(id) === "done").length + "/" + list.length;
const total = ratio(items);
const here = release + " " + current[0] + " · " + ratio(current.slice(1));
const escape = s => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const link = id => typeof id === "number"
  ? `<a href="https://github.com/LeoPerez8/wave/issues/${id}" target="_blank" rel="noopener">#${id}</a>`
  : escape(id);
const groups = releases.map(([, ...tickets]) =>
  `<div style="flex:${tickets.length}">${tickets.map(id => `<i class="${state(id)}"></i>`).join("")}</div>`).join("");
const steps = stages.map(key => {
  const status = stage[key] ?? "pending";
  const name = key === "review" ? "Code review" : "main";
  return `<span title="${name} · ${labels[status]}"><i class="${status}"></i>${name}</span>`;
}).join("");
const details = releases.map(group => {
  const [name, ...tickets] = group;
  const rows = tickets.map(id =>
    `<p>${link(id)}<span><i class="${state(id)}"></i>${labels[state(id)]}</span></p>`).join("");
  return `<details ${group === current ? "open" : ""}><summary>${release} ${escape(name)}<b>${ratio(tickets)}</b></summary>${rows}</details>`;
}).join("");
const full = changes.includes("--full");
const summary = `<div class="track"><section><div class="bar" aria-hidden="true">${groups}</div><b>${total}</b> ${pt ? "no total" : "overall"} &nbsp; ${escape(here)}</section>${steps}</div>`;
const html = readFileSync(new URL("./progress.html", import.meta.url), "utf8")
  .replace('lang="en"', pt ? 'lang="pt-BR"' : 'lang="en"')
  .replace("<!--report-->", () => `<details ${full ? "open" : ""}><summary>${summary}</summary>${details}</details>`);
const path = resolve(file + ".html");
writeFileSync(path, html);
writeFileSync(file, JSON.stringify({ ...plan, states }));
console.log(path);
console.log([total, here, ...stages.map(k => k + " " + labels[stage[k] ?? "pending"])].join(" · "));
if (full && changes.includes("--text")) for (const [name, ...tickets] of releases)
  console.log(release, name, ratio(tickets), ...tickets.map(id =>
    (typeof id === "number" ? `[#${id}](https://github.com/LeoPerez8/wave/issues/${id})` : id) + " " + labels[state(id)]));
