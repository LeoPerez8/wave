const {chromium}=require('./node_modules/.pnpm/playwright@1.65.1/node_modules/playwright'),fs=require('fs');
const dir='C:/Users/Administrator/wave-mocks/ideas-round-3/canvas/favoritas-esquecidas/';
fs.mkdirSync(dir,{recursive:true});
(async()=>{let b=await chromium.launch(),q=[];
for(let lang of ['pt-BR','en'])for(let theme of ['light','dark'])for(let fontScale of [1.3,1])for(let s of ['sort-card-open','last-played-oldest','last-played-files','last-played-never','last-played-search','last-played-imported','last-played-newest','last-played-just-now','sort-card-last-played'])q.push([lang,theme,fontScale,s]);
if(process.argv[2])q=q.slice(0,1);
async function run(){while(q.length){let [lang,theme,fontScale,s]=q.shift(),p=await b.newPage({viewport:{width:384,height:832}});p.on('pageerror',e=>console.log(e.message.slice(0,150)));try{await p.goto('http://localhost:8517/library/favorites?state=favorites-'+s+'&lang='+lang+'&theme='+theme+'&fontScale='+fontScale,{timeout:180000});await p.waitForSelector('[role=button]',{timeout:90000});await p.waitForTimeout(s.endsWith('now')?3400:3200)}catch(e){console.log(e.message)}let id=[lang,theme,fontScale,s].join('_');console.log(id,(await p.locator('body').innerText()).slice(0,150));await p.screenshot({path:dir+id+'.png'});await p.close()}}
await Promise.all([run(),run(),run()]);await b.close()})()
