import {madeForYouReleaseLine,MADE_FOR_YOU_FIXED, madeForYouName,madeForYouSummary,madeForYouEmpty,throwbackWindow,throwbackStepOf,switchSmartPlaylist,type MadeForYouId} from "@wave/core"
import type {SongRow} from "@wave/client"
import * as Effect from "effect/Effect"
import {useEffect,useState} from "react"
import {Pressable,ScrollView,View,Switch,Platform} from "react-native"
import {useLocalSearchParams,router} from "expo-router"
import {Text} from "@/components/Text"
import {useLocalisation} from "@/localisation/localisation"
import {Mosaic} from "@/catalog/Mosaic"
import {PlaylistCard} from "@/catalog/cards/PlaylistCard"
import {PlayShuffle} from "@/catalog/PlayShuffle"
import {songCount} from "@/library/TrackList"
import {LibraryStore} from "@/library/LibraryStore"
import {libraryQuery,useLibraryQuery} from "@/library/sharedQueries"
import {useThemeColor} from "@/theme/useThemeColor"
import {useMadeForYou} from "@/madeForYou/madeForYou"

const sample=libraryQuery("smartPreview",{tracks:true},Effect.gen(function*(){
 const store=yield* LibraryStore
 const songs=yield* store.listSongs
 const albums=new Map<number,SongRow>()
 for(const song of songs)if(song.artworkPath)albums.set(song.albumId,song)
 const stride=Math.max(1,Math.floor(albums.size/100))
 return [...albums.values()].filter((_,index)=>index%stride===0).slice(0,100)
}))
const ids:MadeForYouId[]=["throwback-1m","throwback-1y",...MADE_FOR_YOU_FIXED]
const frames=["home","local","first","throwback-1y",...MADE_FOR_YOU_FIXED,"menu","layout","choices","playlists","edit","empty","loading","offline","auto","choices-off","uncached","loading-chart","blank","short","releases-offline","defaults","grid","song"]
const counts=[16,25,12,50,18,32,50]
const saved=["throwback-1y","just-arrived"]
export default function SmartPreview(){
 const {frame,list,menu}=useLocalSearchParams<{frame?:string,list?:MadeForYouId,menu?:string}>()
 const [scene,setScene]=useState<string>(list??frame??"home")
 useEffect(()=>{
 if(Platform.OS!=="web")return
 const change=()=>{const next=location.hash.slice(1);if(frames.includes(next))setScene(next)}
 change()
 window.addEventListener("hashchange",change)
 return ()=>window.removeEventListener("hashchange",change)
 },[])
 const songs=useLibraryQuery<readonly SongRow[]|undefined>(sample,undefined)
 if(!songs)return null
 return <Flow key={scene} scene={scene} songs={songs} live={!!list} menu={menu==="yes"}/>
}
function Flow({scene,songs,live,menu}:{scene:string,songs:readonly SongRow[],live:boolean,menu:boolean}){
 const {strings:s,language}=useLocalisation()
 const t=s.madeForYou,p=t.preview,h=s.home.sections
 const accent=useThemeColor("accent")
 const real=useMadeForYou()
 const [shown,setShown]=useState<readonly string[]>(live||scene==="defaults"?[]:saved)
 const [grid,setGrid]=useState(scene==="grid")
 const [reverse,setReverse]=useState(false)
 const [page,setPage]=useState(["layout","choices","choices-off","defaults","grid"].includes(scene)?"playlists":scene)
 const [panel,setPanel]=useState(menu||scene==="menu"?"menu":scene==="layout"?"layout":["choices","choices-off","defaults"].includes(scene)?"choices":scene==="song"?"song":"")
 const [playing,setPlaying]=useState("")
 const [selected,setSelected]=useState<SongRow>()
 const [edit,setEdit]=useState(["artist-mixes","in-your-orbit","made-for-you","other-orbits","from-your-library","recently-added"] as (keyof typeof h)[])
 const off=scene==="local"||scene==="choices-off"
 const offline=["offline","releases-offline","uncached"].includes(page)
 const loading=page.startsWith("loading")
 const empty=page==="empty"||page==="uncached"
 const id:MadeForYouId=ids.includes(page as MadeForYouId)||throwbackStepOf(page)?page as MadeForYouId:page==="empty"?"forgotten-favorites":page==="loading"||page==="releases-offline"?"releases-for-you":offline||loading?"global-top":"throwback-1y"
 const step=throwbackStepOf(id)
 const now=Date.now()
 const info=step?{id,window:throwbackWindow(now,step)}:{id}
 const name=(key:string)=>madeForYouName(key,s)
 const rows=(key:string)=>{
 const match=live?real?.find(x=>x.id===key):null
 if(match)return match.songs.flatMap(x=>x.source==="library"?[x.track]:[])
 const i=ids.indexOf(key as MadeForYouId)
 const start=(i+1)*5
 return songs.slice(start,start+(page==="short"&&key===id?3:counts[i]??12))
 }
 const paths=(tracks:readonly SongRow[])=>tracks.slice(0,4).map(x=>x.artworkPath??"")
 const tracks=empty||loading?[]:rows(id)
 const duration=Math.round(tracks.reduce((total,x)=>total+x.durationMs,0)/60000)
 const count=(n:number)=>songCount(n,s)
 const stream=(i:number)=>["global-top","releases-for-you"].includes(id)&&i%4!==1
 const available=tracks.filter((_,i)=>!offline||!stream(i))
 const open=(key:string,long=false)=>{setPage(key);setPanel(long?"menu":"")}
 const close=()=>setPanel("")
 const back=()=>live&&router.canGoBack()?router.back():open("home")
 const action=(label:string,onPress:()=>void,detail="",disabled=false)=><Pressable disabled={disabled} onPress={onPress} className="min-h-12 flex-row items-center gap-3 py-2"><View className="flex-1"><Text variant="body">{label}</Text></View>{detail&&<Text variant="footnote" tone="secondary">{detail}</Text>}</Pressable>
 const toggle=(key:string,label:string)=>{
 const disabled=off&&key==="global-top"
 return <View key={key} className="min-h-14 flex-row items-center gap-3 py-2"><View className="flex-1"><Text variant="body" tone={disabled?"secondary":"foreground"}>{label}</Text>{disabled&&<Text variant="footnote" tone="secondary">{t.card.needsYtMusic}</Text>}</View><Switch accessibilityLabel={label} disabled={disabled} value={shown.includes(key)} trackColor={{true:accent}} onValueChange={v=>setShown(switchSmartPlaylist(shown,key,v))}/></View>
 }

 const header=(title:string,more:()=>void)=><View className="flex-row items-center justify-between pb-3"><Pressable accessibilityLabel={p.back} className="size-12 justify-center" onPress={back}><Text variant="largeTitle" tone="accent">‹</Text></Pressable><Text variant="body" weight={500}>{title}</Text><Pressable accessibilityLabel={t.actions} className="size-12 items-end justify-center" onPress={more}><Text variant="title1" tone="accent">⋯</Text></Pressable></View>
 const song=(x:SongRow,i:number,context=false)=>{
 const disabled=!context&&offline&&stream(i)
 return <View key={x.id}>
 {!context&&id==="releases-for-you"&&i%2===0&&<Text variant="footnote" tone="secondary" className="pb-1 pt-4">{madeForYouReleaseLine({type:"ep",releasedAt:now-(i+1)*86400000},s,language)}</Text>}
 <Pressable disabled={disabled} onPress={()=>setPlaying(x.title)} onLongPress={()=>{setSelected(x);setPanel("song")}} className="min-h-16 flex-row items-center gap-3 py-2" style={{opacity:disabled?0.48:1}}>
 {!context&&id==="global-top"&&<Text variant="body" className="w-6 text-center">{i+1}</Text>}
 <Mosaic paths={paths([x])} size={44} radius={6}/>
 <View className="flex-1"><Text variant="body" numberOfLines={1}>{x.title}</Text><Text variant="footnote" numberOfLines={1} tone="secondary">{!context&&stream(i)?"▷ ":""}{x.artist}</Text></View>
 {!context&&step&&<Text variant="subheadline" tone="secondary">{Math.max(1,9-i)}×</Text>}
 <Text variant="footnote" tone="secondary">{Math.floor(x.durationMs/60000)}:{String(Math.floor(x.durationMs/1000)%60).padStart(2,"0")}</Text>
 </Pressable></View>
 }
 const card=(key:MadeForYouId,marked=false)=><PlaylistCard key={key} name={name(key)} detail={(marked?t.mark+" ":"")+count(rows(key).length)} paths={paths(rows(key))} size={154} onPress={()=>open(key)} onLongPress={()=>open(key,true)}/>
 const visible=ids.filter(key=>!off||key!=="global-top"&&key!=="releases-for-you")
 const listed=visible.filter(key=>shown.includes(key))
 const home=["home","first","local","blank"].includes(page)
 const collection=["playlists","auto"].includes(page)
 const title=panel==="choices"?t.card.title:panel==="layout"?p.playlists:panel==="song"?(selected??tracks[0])?.title:name(id)
 return <View className="flex-1 bg-background pt-8" testID={"smart-"+scene}>
 <ScrollView key={page} contentContainerStyle={{paddingHorizontal:20,paddingBottom:100}}>
 {home?<View className="gap-4">
 <View className="flex-row items-center justify-between"><Text variant="largeTitle">{p.home}</Text><Pressable onPress={()=>open("edit")} className="py-3"><Text variant="body" tone="accent">{p.edit}</Text></Pressable></View>
 <Text variant="title2" weight={500}>{h["in-your-orbit"]}</Text>
 <View>{songs.slice(0,3).map((x,i)=>song(x,i,true))}</View>
 {page!=="blank"&&<><Text variant="title2" weight={500}>{h["made-for-you"]}</Text>
 <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{marginHorizontal:-20}} contentContainerStyle={{gap:14,paddingHorizontal:20}}>
 {page==="first"?[1,2,3].map(i=><View key={i} className="gap-2"><View className="rounded-xl bg-fill" style={{height:154,width:154}}/><View className="h-4 w-32 rounded bg-fill"/><View className="h-3 w-20 rounded bg-fill"/></View>):visible.map(key=>card(key))}
 </ScrollView></>}
 <Text variant="title2" weight={500}>{h["from-your-library"]}</Text>
 {action(p.playlists,()=>open("playlists"),"›")}
 </View>:page==="edit"?<>{header(p.edit,back)}{edit.map((key,i)=><View key={key} className="min-h-16 flex-row items-center gap-4">
 <Pressable onPress={()=>setEdit(edit.filter(x=>x!==key))}><Text variant="title2" tone="destructive">⊖</Text></Pressable><Text className="flex-1" variant="body">{h[key]}</Text>
 <Pressable onPress={()=>{const copy=edit.filter(x=>x!==key);copy.splice(Math.max(0,i-1),0,key);setEdit(copy)}}><Text variant="title2" tone="secondary">≡</Text></Pressable></View>)}
 {!edit.includes("made-for-you")&&action("+ "+h["made-for-you"],()=>setEdit([...edit,"made-for-you"]))}</>:collection?<>{header(page==="auto"?"Android Auto":"",()=>setPanel("layout"))}
 <Text variant="largeTitle" className="pb-5">{p.playlists}</Text>
 {grid?<View className="flex-row flex-wrap gap-4">{listed.map(key=>card(key,true))}</View>:listed.map(key=><Pressable key={key} onPress={()=>open(key)} onLongPress={()=>open(key,true)} className="flex-row items-center gap-4 py-3"><Mosaic paths={paths(rows(key))} size={56} radius={8}/><View className="flex-1"><Text variant={page==="auto"?"title2":"body"}>{name(key)}</Text><Text variant="subheadline" tone="secondary">{t.mark} {count(rows(key).length)}</Text></View></Pressable>)}
 {(reverse?[3,2,1,0]:[0,1,2,3]).map(i=><View key={i} className="flex-row items-center gap-4 py-3"><Mosaic paths={paths(songs.slice(60+i*4,64+i*4))} size={56} radius={8}/><View className="flex-1"><Text variant="body">{songs[60+i]?.artist}</Text><Text variant="subheadline" tone="secondary">{count(32+i*9)}</Text></View></View>)}</>:<>
 {header("",()=>setPanel("menu"))}
 <View className="items-center gap-2 pb-3">
 <Mosaic paths={paths(tracks)} size={184} radius={12}/>
 <Text variant="title1" className="pt-2 text-center">{name(id)}</Text>
 <Text variant="subheadline" className="text-center" tone="secondary"><Text variant="subheadline" tone="accent">{t.mark} </Text>{madeForYouSummary(info,now,s,language)}</Text>
 {!empty&&<Text variant="footnote" tone="secondary" className="text-center">{loading?id==="global-top"?t.loading.globalTop:t.loading.releasesForYou:offline?t.offlineCount(available.length):count(tracks.length)+" · "+(duration>=60?Math.floor(duration/60)+" h ":"")+duration%60+" min"}</Text>}
 {available.length>0&&<PlayShuffle centred onPlay={()=>setPlaying(available[0]!.title)} onShuffle={()=>setPlaying(available[Math.floor(Math.random()*available.length)]!.title)}/>}
 </View>
 {empty&&<Text variant="body" className="px-4 pt-10 text-center">{offline?p.offline:madeForYouEmpty(info,s,language)}</Text>}
 {tracks.map((x,i)=>song(x,i))}
 </>}
 </ScrollView>
 {playing&&<Pressable className="bg-fill p-4" onPress={()=>setPlaying("")}><Text variant="body" numberOfLines={1}>▶ {playing}</Text></Pressable>}
 {!!panel&&<View className="absolute inset-0 justify-end px-3 pb-6 pt-16"><Pressable className="absolute inset-0 bg-black/50" onPress={close}/><View className="max-h-full rounded-3xl bg-fill px-5 py-4"><ScrollView>
 <Text variant="title2" weight={500} className="pb-2">{title}</Text>
 {panel==="choices"?<><Text variant="subheadline" tone="secondary" className="pb-3">{t.card.lead}</Text>{ids.map(key=>toggle(key,name(key)))}</>:panel==="layout"?<>
 {action(s.playlists.showAs,()=>setGrid(!grid),grid?p.grid:p.list)}
 {action(s.playlists.sortBy,()=>setReverse(!reverse),reverse?p.recent:p.name)}
 <View className="border-t border-separator">{action(t.card.title,()=>setPanel("choices"),t.card.row(listed.length)+" ›")}</View></>:<>
 {[p.next,p.queue].map(label=><View key={label}>{action(label,()=>{setPlaying(label+" · "+title);close()})}</View>)}
 {panel==="menu"&&toggle(id,t.showInPlaylists)}</>}
 </ScrollView></View></View>}
 </View>
}
