import {chromium} from 'playwright'
import fs from 'node:fs'
const dir="C:/Users/Administrator/wave-mocks/ideas-round-3/canvas/pedidos-da-festa/"
fs.mkdirSync(dir,{recursive:true})
const browser=await chromium.launch()
try{
const page=await browser.newPage({viewport:{width:390,height:844}})
page.on('pageerror',e=>console.error(e.message))
for(const file of ['party','guest']) {
const states=(file==='party'?'menu slot start qr cover queue notification end ended wifi':'join results yt mine limit offline invalid closed quota search').split(' ')
const html=fs.readFileSync('public/'+file+'.html','utf8')
fs.writeFileSync(dir+file+'.html',html)
await page.route('**/'+file+'.html*',r=>r.fulfill({contentType:'text/html',body:html}))
for(const lang of ['pt-BR','en'])for(const theme of ['dark','light'])for(const fontScale of [1,1.3])for(const state of states){
const id=[file,state,lang,theme,fontScale].join('-')
await page.goto('http://localhost:8486/'+file+'.html?'+new URLSearchParams({state,lang,theme,fontScale,yt:state==='search'?'off':'on'}))
if(!await page.locator("main").innerText())throw Error(id)
if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))console.log('overflow',id)
await page.screenshot({path:dir+id+'.png',fullPage:true})
}
console.log(file,'done')
}
}finally{await browser.close()}
