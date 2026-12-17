// Run with Node from the mobile package. Both previews work offline.
import { writeFileSync } from "node:fs"
import {partyEn} from "../../../../packages/core/src/catalogue/partyEn.ts"
import {partyPtBr} from "../../../../packages/core/src/catalogue/partyPtBr.ts"
import {partyInsertIndex} from "../../../../packages/core/src/party.ts"
import {qrModules} from "../../../../packages/core/src/qrCode.ts"

const css=`*{box-sizing:border-box}
:root{--bg:#e0ecef;--fg:#121b1d;--dim:#454f52;--fill:#d3dfe2;--line:#bccdd0;--accent:#006a5f;--red:#b3261e}
.dark{--bg:black;--fg:#e0ecef;--dim:#a5b0b3;--fill:#121b1d;--line:#263336;--accent:#59c0ad;--red:#f2867a}
body{background:var(--bg);color:var(--fg);font:1rem/1.4 Inter,system-ui,sans-serif;margin:auto;max-width:480px;padding:24px 20px 40px;overflow-wrap:anywhere}
h1,h2,p{margin:0 0 14px}h1{font-size:2rem;font-weight:350;letter-spacing:-.04em;line-height:1.15}h2{margin-top:24px;font-size:1.17rem;font-weight:600}
small,p{color:var(--dim);display:block;font-size:.88rem}small{margin-top:3px}
button,input,select{font:inherit;color:var(--accent);background:none;min-height:46px;min-width:44px;border:none;border-radius:24px;padding:8px;font-weight:550;cursor:pointer}
input:not([type=checkbox]),.primary,select,.pill{background:var(--fill);padding:12px 16px}
input:not([type=checkbox]){width:100%;color:var(--fg);font-weight:400;cursor:text}input::placeholder{color:var(--dim)}
input[type=checkbox]{appearance:none;min-height:28px;width:48px;padding:0;background:var(--line);border:2px solid var(--dim)}
input:checked{background:var(--accent);border-color:var(--accent)}
input:before{content:"";display:block;background:var(--dim);border-radius:50%;width:20px;height:20px;margin:2px}
input:checked:before{margin-left:auto;background:var(--bg)}
.primary{background:var(--accent);color:var(--bg)}.danger{color:var(--red)}
button:disabled{color:var(--dim);background:none;cursor:default}
.row,nav,label{display:flex;align-items:center;gap:6px;justify-content:space-between}
nav{margin-bottom:20px;flex-wrap:wrap}
.row,label{border-bottom:1px solid var(--line);padding:12px 0}
.row>div,label>div{flex:1;min-width:0}
.row button{max-width:42%;font-size:.9rem}
footer{margin-top:22px;display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap}
.brand{color:var(--accent);font-weight:600;letter-spacing:.04em}
.art{background:radial-gradient(circle at 60% 40%,#fff3bc 0 11%,transparent 11.4%),linear-gradient(155deg,transparent 58%,#192636 58%),linear-gradient(26deg,#205268 38%,transparent 38%),linear-gradient(#6d3866,#ff7850 48%,#ffdb96);aspect-ratio:1;border-radius:6%;width:100%}
i.art{width:42px;flex:none;margin-right:6px}
.center{text-align:center}.center svg{display:block;width:min(100%,300px);margin:auto auto 12px;border-radius:16px}
.sheet{background:var(--fill);border-radius:28px;padding:22px;margin-top:-52px;position:relative}
.sheet select{background:var(--bg)}
progress{width:100%;height:6px;accent-color:var(--accent)}
.controls{font-size:2rem;text-align:center;word-spacing:1em;margin:28px auto}
[aria-pressed=true]{color:var(--fg);border-bottom:3px solid var(--accent);border-radius:0}
.tabs{display:flex;justify-content:space-around;margin:8px auto}
@media(max-width:375px){body{padding:18px 14px}.sheet{padding:16px}i.art{display:none}}`
function host(t,state,yt,button,row,draw,insert,qr){
let approval=true,limit=3
const waiting=state==='qr'?[]:[["Bad Romance","Lady Gaga","Marina"],["Sina","Djavan","Caio"],...(yt?[["Levitating","Dua Lipa · YouTube Music","Bia"]]:[])]
const next=[["Deixa Acontecer","Grupo Revelação","Ana"],["Oceano","Djavan",null]]
function render(){
const b=button
const art='<div class="art"></div>'
const song=`<h2>Tempo Perdido<small>Legião Urbana</small></h2><progress value="42" max="100"></progress><div class="controls">◂◂ Ⅱ ▸▸</div>`
const card=html=>art+`<section class="sheet">${html}</section>`
const actions=(a,c)=>`<footer>${a}${c}</footer>`
const top=`<nav>${b(t.pill(waiting.length),'qr','pill')}${b(t.end,'end','danger')}</nav>`
const decide=i=>b('✕','no'+i,'danger',t.declineRequest(waiting[i][0],waiting[i][2]))+b('✓','yes'+i,'primary',t.approveRequest(waiting[i][0],waiting[i][2]))
switch(state){
case "menu":return card(`<h2>Tempo Perdido<small>Legião Urbana</small></h2><div class="row">${t.timer}</div>${b(t.title,'start')}<small>${t.menuLine}</small><footer>${b(t.slot,'slot')}</footer>`)
case "slot":return card(`<h1>${t.slot}</h1><div class="row">${t.timer}</div><div class="row">${t.queue}</div>${b(t.title,'start')}`)
case "start":case "wifi":return card(`<h1>${t.title}</h1><p>${state==='wifi'?t.noWifi:t.startOnWifi("Casa",yt)}</p><p>${t.privacy}</p><label><div>${t.approveEach}<small>${approval?t.approveEachOn:t.approveEachOff}</small></div><input type=checkbox role=switch ${approval?'checked':''}></label><label><div>${t.perGuest}<small>${t.perGuestLine}</small></div><select>${[1,2,3].map(n=>`<option ${limit===n?'selected':''}>${n}</option>`).join("")}</select></label>${actions(b(t.cancel,'menu'),b(t.start,'begin','primary','',state==='wifi'))}`)
case "queue":return `<nav>${b('‹ '+t.back,'cover')}${b(t.end,'end','danger')}</nav><h1>${t.queue}</h1><h2>${waiting.length?t.waitingHead(waiting.length):t.none}</h2>`+waiting.map(([title,artist,name],i)=>row(title,artist+" · "+(name==="Caio"?t.requestedByMore(name,2):t.requestedBy(name)),decide(i))).join("")+`<h2>${t.next}</h2>`+next.map(([title,artist,name])=>row(title,artist,name?`<b class="brand" aria-label="${t.requestedSong(name)}">${name[0]}</b>`:"")).join("")
case "notification":return card(`<b class="brand">Wave</b><h2>${t.notification}</h2>${actions(b(t.decline,'no0','danger'),b(t.approve,'yes0','primary'))}`)+song
case "end":return card(`<h1>${t.endTitle}</h1><p>${t.endMessage(waiting.length,next.length-1)}</p>${actions(b(t.cancel,'cover'),b(t.end,'ended','danger'))}`)
case "ended":return art+song+`<div class="pill">${t.ended(16,14)}</div>`
default:return top+(state==='cover'?art:`<section class="center"><p>${t.qrLead}</p>${qr}<b>${t.onWifi("Casa")}</b><small>192.168.0.12:8417</small>${b(t.showCover,'cover')}</section>`)+`<nav><h2>Tempo Perdido<small>Legião Urbana</small></h2>${b(t.queue,'queue')}</nav><progress value="42" max="100"></progress><div class="controls">◂◂ Ⅱ ▸▸</div>`
}}
function update(){draw(render())}
document.onchange=e=>{if(e.target.type==='checkbox')approval=e.target.checked;else limit=Number(e.target.value);update()}
document.onclick=e=>{const a=e.target.closest("button")?.dataset.action;if(!a)return
if(/^(yes|no)\d/.test(a)){const [song]=waiting.splice(Number(a.at(-1)),1);if(a.startsWith("yes"))next.splice(insert(next.map(x=>x[2]),song[2]),0,song);state="queue"}
else if(a==="begin"){waiting.length=0;next.splice(0,1);state="qr"}else state=a
update()}
update()
}
function guest(t,state,yt,b,row,draw){
const songs=[["Bad Romance","Lady Gaga"],["Poker Face","Lady Gaga"],["Telephone","Lady Gaga"],["Born This Way","Lady Gaga"],["Paparazzi","Lady Gaga"],["Sina","Djavan"],["Abracadabra","Lady Gaga"],["Disease","Lady Gaga"],["Houdini","Dua Lipa"],["Levitating","Dua Lipa"]]
let online=yt&&["yt","quota"].includes(state)
let query=["results","offline"].includes(state)?"Lady Gaga":""
let name=t.guest(3)
const pending=new Set(state==="limit"?[0,1,4]:state==="join"?[]:[5])
const status=[t.ask,"+1",t.queued,t.playing,t.ask,t.ask,t.ask,t.ask,t.ask,t.ask]
const history=()=>[...[...pending].map(i=>[i,t.waiting]),[2,t.queued],[3,t.playing],[4,t.played],[7,t.missed]].map(([i,s])=>row(...songs[i],`<small>${s}</small>`)).join("")
function results(){
const full=pending.size>=3
return (full?`<p>${t.limit}</p>`:"")+(online&&state==="quota"?`<p>${t.quota}</p>`:songs.map(([title,artist],i)=>{
if((i>=6)!==online||!(title+" "+artist).toLowerCase().includes(query.toLowerCase().trim()))return ""
const done=pending.has(i)||[2,3].includes(i)
return row(title,artist+(i===4?" · "+t.playedAgo(12):""),b(pending.has(i)?t.waiting:status[i],String(i),"",i===1&&!done?t.addVote:"",done||full))
}).join("")||`<p>${t.empty}</p>`)
}
function render(){
const brand=`<nav><b class="brand">Wave</b></nav>`
switch(state){
case "join":return brand+`<h1>${t.title}</h1><p>${t.intro}</p><label style="display:block">${t.name}<input maxlength=24 autocomplete=given-name placeholder="${t.guest(3)}"></label><footer>${b(t.join,"search","primary")}</footer>`
case "invalid":return brand+`<h1>${t.invalid}</h1><p>${t.scan}</p>`
case "closed":return brand+`<h1>${t.closed}</h1><h2>${t.mine}</h2>`+history()
case "mine":return `<nav>${b("‹ "+t.back,"search")}</nav><h1>${t.mine}</h1>`+history()
default:return `<nav><b class="brand" id="name"></b>${b(t.mine,"mine")}</nav><h1>${state==="offline"?t.offline:t.title}</h1>${state==="offline"?`<p>${t.retry}</p>`:""}<input type=search aria-label="${t.search}" placeholder="${t.search}">`+(state==="offline"?"":(yt?`<div class="tabs"><button data-action=library aria-pressed="${!online}">${t.library}</button><button data-action=yt aria-pressed="${online}">${t.ytMusic}</button></div>`:`<h2>${t.library}</h2>`)+`<section>${results()}</section>`)
}}
function update(){draw(render());const field=document.querySelector("input[type=search]");if(field){field.value=query;document.querySelector("#name").textContent=name}}
document.oninput=e=>{if(e.target.type==="search"){query=e.target.value;const el=document.querySelector("section");if(el)el.innerHTML=results()}else name=e.target.value.trim()||t.guest(3)}
document.onclick=e=>{const a=e.target.dataset.action;if(!a)return
if(a==="library"||a==="yt")online=a==="yt"
else if(/^\d+$/.test(a))pending.add(Number(a))
else state=a
update()}
update()
}

function preview(t,show,initial,insert,qr){
const params=new URLSearchParams(location.search)
const lang=params.get("lang")||params.get("locale")||navigator.language
const root=document.documentElement
root.lang=lang
root.className=params.get("theme")|| (matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")
root.style.fontSize=16*Number(params.get("fontScale")||1)+"px"
const strings=lang.startsWith("pt")?t.pt:t.en
document.title=strings.title
const button=(label,action,kind="",aria="",disabled=false)=>`<button class="${kind}" data-action="${action}" ${aria?'aria-label="'+aria+'"':""} ${disabled?"disabled":""}>${label}</button>`
const row=(title,credit,end)=>`<div class="row"><i class="art"></i><div><strong>${title}</strong><small>${credit}</small></div>${end}</div>`
show(strings,params.get("state")||initial,params.get("yt")!=="off",button,row,html=>document.querySelector("main").innerHTML=html,insert,qr)
}
// Only trusted, local catalogue entries are embedded in the script.
const catalogue=t=>"{"+Object.entries(t).map(([key,value])=>key+":"+(typeof value==="function"?value.toString():JSON.stringify(value))).join(",")+"}"
const address="http://192.168.0.12:8417/f/m5WQ8sb"
const matrix=qrModules(address)
const side=matrix.length+8
const qr=`<svg role="img" aria-label="${address}" viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="${matrix.flatMap((line,y)=>line.map((on,x)=>on?'M'+(x+4)+' '+(y+4)+'h1v1h-1z':'')).join("")}"/></svg>`
for(const [file,show,initial] of [["party",host,"menu"],["guest",guest,"join"]]){
writeFileSync(new URL("../../public/"+file+".html",import.meta.url),`<!doctype html><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><main></main><script>(${preview})({en:${catalogue(partyEn)},pt:${catalogue(partyPtBr)}},${show},"${initial}",${show===host?partyInsertIndex:"null"},${JSON.stringify(show===host?qr:"")})</script>`)
}
