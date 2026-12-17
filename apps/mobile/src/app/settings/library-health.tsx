import { useLocalSearchParams } from "expo-router";
import { useState, useEffect } from "react";
import { View, ScrollView, Pressable } from "react-native";
import { Text } from "@/components/Text";
import { Hairline } from "@/catalog/Hairline";
import { useLocalisation } from "@/localisation/localisation";
import { router } from "@/lib/timingRouter";
import { useScreenContent } from "@/lib/screenTiming";

// Canvas cases stand in for the scan, online lookups and Android trash request.
const problems = ["cover", "genre", "lyrics", "place", "duplicates"] as const;
type Problem = (typeof problems)[number];
const records = [
  ["Wave", "Antônio Carlos Jobim", "Wave", 12],
  ["Corcovado", "João Gilberto", "O Amor, o Sorriso e a Flor", 10],
  ["Sina", "Djavan", "Luz", 9],
  ["Oceano", "Djavan", "Djavan", 8],
  ["Águas de Março", "Elis Regina & Tom Jobim", "Elis & Tom", 11],
  ["Aquele Abraço", "Gilberto Gil", "Gilberto Gil", 10],
  ["Triste", "Antônio Carlos Jobim", "Wave", 12],
] as const;

function Action({
  label,
  onPress,
  disabled = false,
  primary = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={{ minHeight: 48, justifyContent: "center", opacity: disabled ? 0.45 : 1 }}
      className={primary ? "bg-accent rounded-full px-4 items-center" : ""}
    >
      <Text variant="body" weight={500} tone={primary ? "onAccent" : "accent"}>
        {label}
      </Text>
    </Pressable>
  );
}

export default function LibraryHealth() {
  useScreenContent(true);
  const { example = "overview" } = useLocalSearchParams<{ example?: string }>();
  const [preview,setPreview]=useState(example)
  useEffect(()=>{
    if(typeof window==="undefined" || !window.location)return
    const change=()=>setPreview(window.location.hash.slice(1)||example)
    window.addEventListener("hashchange",change)
    change()
    return ()=>window.removeEventListener("hashchange",change)
  },[example])
  return <HealthPreview key={preview} example={preview}/>
}

function HealthPreview({example}:{example:string}){
  const { strings } = useLocalisation();
  const h = strings.libraryHealth;
  const [mode, setMode] = useState(example);
  const [selected, setSelected] = useState(0);
  const [swapped, setSwapped] = useState<number[]>([]);
  const [ignored, setIgnored] = useState<{ index: number; problem: Problem }[]>(
    ["clean", "left"].includes(example)
      ? [
          { index: 0, problem: "lyrics" },
          { index: 1, problem: "lyrics" },
        ]
      : [],
  );
  const [removed, setRemoved] = useState<number[]>([]);
  const [single, setSingle] = useState(example === "pair");
  const [menu, setMenu] = useState(example === "menu");
  const [trash, setTrash] = useState(example === "trash");
  const [notice, setNotice] = useState("");
  const [origin, setOrigin] = useState(example === "menu" ? "done" : "overview");
  const key = mode === "menu" ? "lyrics" : mode === "pair" || trash ? "duplicates" : mode;
  const problem = problems.find((p) => p === key);
  const left = mode === "left";
  const duplicates = problem === "duplicates";
  const counting = mode === "counting";
  const running = mode === "running";
  const done = mode === "done" || mode === "toast";
  const clean = mode === "clean";
  const offline = mode === "offline";
  const off = mode === "off";
  const stopped = mode === "stopped";
  const counts = clean
    ? [0, 0, 0, 0, 0]
    : done || (problem && ["toast","done"].includes(origin))
      ? [0, 8, 61, 3, 2]
      : running
        ? [0, 49, 431, 27, 2]
        : [212, 91, 507, 34, 2];
  const count = (p: Problem) =>
    Math.max(
      0,
      (counts[problems.indexOf(p)] ?? 0) -
        (p === "duplicates" ? removed.length : ignored.filter((i) => i.problem === p).length),
    );
  const show = (p: Problem | "left") => {
    setOrigin(mode);
    setMode(p);
    setNotice("");
  };
  const back = () => {
    if (single) {
      setSingle(false);
      setMode("duplicates");
    } else if (problem || left) {
      setMode(origin);
    } else if (router.canGoBack()) router.back();
    else router.replace("/settings/library");
  };
  const start = () => {
    setNotice("");
    setMode("running");
  };
  useEffect(() => {
    if (!running && !counting) return;
    const timer = setTimeout(() => setMode(running ? "toast" : "overview"), running ? 6000 : 3000);
    return () => clearTimeout(timer);
  }, [running, counting]);
  const title = left ? h.left : problem ? h.problems[problem] : h.title;
  const line = problem
    ? duplicates
      ? h.listLine.duplicates(count(problem))
      : problem === "cover"
        ? h.listLine.cover(count(problem), 23)
        : ["toast","done"].includes(origin)
          ? h.listLine.notFound(count(problem))
          : h.listLine.songs(count(problem))
    : left
      ? h.leftCount(ignored.length)
      : offline
        ? h.offline
        : running
          ? h.progress
          : clean
            ? h.headerAllInOrder(12480)
            : counting
              ? h.headerCounting(12480)
              : h.header(12480, done ? 99 : 94);
  const groups = [0, 1].filter((i) => !removed.includes(i) && (!single || selected === i));
  const leave = (album: boolean) => {
    if (!problem) return;
    const additions = records.flatMap((r, index) =>
      (index === selected || (album && r[2] === records[selected]?.[2])) && !ignored.some(x=>x.index===index&&x.problem===problem) ? [{ index, problem }] : [],
    );
    setIgnored([...ignored, ...additions]);
    setMenu(false);
  };
  const confirm = () => {
    setRemoved([...removed, ...groups]);
    setNotice(h.resolved(groups.length, groups.reduce((sum,i)=>sum+(swapped.includes(i)?10:8),0)+" MB"));
    setSingle(false);
    setTrash(false);
    setMode(origin);
  };
  return (
    <View className="flex-1 bg-background px-5" testID={"health-"+example}>
      <Pressable
        onPress={back}
        accessibilityRole="button"
        style={{ minHeight: 48, justifyContent: "center" }}
      >
        <Text variant="body" tone="accent">
          ‹ {single ? h.problems.duplicates : problem || left ? h.title : strings.tabs.library}
        </Text>
      </Pressable>
      <ScrollView key={key} contentContainerStyle={{ paddingBottom: 24 }}>
        <Text variant="largeTitle" accessibilityRole="header">
          {title}
        </Text>
        <Text variant="body" tone="secondary" className="mt-2 mb-4">
          {line}
        </Text>
        {!problem && !left ? (
          <>
            <View className="bg-fill rounded-full mb-4" style={{ height: 5 }}>
              <View
                className="bg-accent rounded-full"
                style={{
                  height: 5,
                  width: counting ? "0%" : running ? "44%" : clean ? "100%" : done ? "99%" : "94%",
                }}
              />
            </View>
            {off && (
              <>
                <Text variant="footnote" tone="secondary">
                  {h.lookupsOff}
                </Text>
                <Action label={h.turnOn} onPress={() => setMode("overview")} />
              </>
            )}
            {clean ? (
              <Text variant="body">{h.allInOrderLine}</Text>
            ) : (
              problems.map((p, i) => {
                const dup = p === "duplicates",
                  zero = !count(p),
                  failed = stopped && p === "genre";
                const source = zero
                  ? h.sources.none
                  : dup
                    ? h.sources.bestCopy
                    : failed
                      ? h.sources.stopped("Deezer")
                      : done
                        ? h.sources.notFound
                        : running
                          ? i === 1
                            ? h.sources.fixing
                            : h.sources.queued
                          : p === "lyrics"
                            ? h.sources.lrclib
                            : h.sources.deezer;
                return (
                  <View key={p}>
                    <Hairline />
                    <View className="flex-row items-center gap-2" style={{ minHeight: 78 }}>
                      <Pressable
                        disabled={zero || counting}
                        onPress={() => show(p)}
                        className="flex-1 flex-row items-center gap-3 py-3"
                      >
                        {counting ? (
                          <View className="bg-fill rounded-md" style={{ width: 58, height: 28 }} />
                        ) : (
                          <Text
                            variant="title1"
                            tabular
                            tone={zero ? "accent" : "foreground"}
                            style={{ minWidth: 54, textAlign: "right" }}
                          >
                            {count(p)}
                          </Text>
                        )}
                        <View className="flex-1">
                          <Text variant="body" weight={500}>
                            {h.problems[p]}
                          </Text>
                          {!counting && (
                            <Text variant="footnote" tone={failed ? "highlight" : "secondary"}>
                              {source}
                            </Text>
                          )}
                        </View>
                      </Pressable>
                      {!counting && !zero && (dup || (!running && !off)) && (
                        <Action
                          label={
                            dup || done ? h.actions.see : failed ? h.actions.retry : h.actions.fix
                          }
                          disabled={offline && !dup}
                          onPress={() => (dup || done ? show(p) : start())}
                        />
                      )}
                    </View>
                  </View>
                );
              })
            )}
            <Hairline />
            {ignored.length > 0 && (
              <Action label={h.left + " · " + ignored.length} onPress={() => show("left")} />
            )}
          </>
        ) : duplicates ? (
          <>
            <Text variant="footnote" tone="secondary" className="mb-4">
              {h.merge}
            </Text>
            {groups.map((i) => (
              <View key={i}>
                <Hairline />
                <Pressable
                  className="py-3"
                  onPress={() => {
                    setSelected(i);
                    setSingle(true);
                  }}
                >
                  <Text variant="title3">{records[i]?.[0]}</Text>
                  <Text variant="footnote" tone="secondary">
                    {records[i]?.[1]}
                  </Text>
                </Pressable>
                {[0, 1].map((j) => {
                  const keep = swapped.includes(i) === (j === 1);
                  return (
                    <Pressable
                      key={j}
                      className="flex-row items-center gap-3 pb-4"
                      onPress={() =>
                        setSwapped(
                          j
                            ? [...swapped.filter((n) => n !== i), i]
                            : swapped.filter((n) => n !== i),
                        )
                      }
                    >
                      <Text
                        variant="body"
                        weight={500}
                        tone={keep ? "accent" : "secondary"}
                        style={{ minWidth: 64 }}
                      >
                        {keep ? h.stays : h.goes}
                      </Text>
                      <View className="flex-1">
                        <Text variant="body">
                          {j ? "MP3 · 192 kbps · 8 MB" : "AAC · 256 kbps · 10 MB"}
                        </Text>
                        <Text variant="footnote" tone="secondary">
                          {j
                            ? h.plays(17) + " · " + h.favorite + " · " + h.inPlaylist("Bossa")
                            : h.plays(4)}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </>
        ) : (
          <>
            {problem && !["toast","done"].includes(origin) && origin !== "off" && (
              <Action
                label={h.fixCount(count(problem))}
                disabled={origin === "offline"}
                onPress={start}
              />
            )}
            {(left
              ? ignored
              : records
                  .map((_, index) => ({ index, problem }))
                  .filter((r)=>problem!=="cover"||r.index!==6)
                  .filter((r) => !ignored.some((x) => x.index === r.index && x.problem === problem))
            ).map(({ index, problem: p }) => {
              const record = records[index];
              if (!record || !p) return null;
              return (
                <View key={index + p}>
                  <Hairline />
                  <View className="flex-row items-center gap-3 py-3">
                    <View className="flex-1">
                      <Text variant="body" weight={500}>
                        {p === "cover" ? record[2] : record[0]}
                      </Text>
                      <Text variant="footnote" tone="secondary">
                        {record[1]}
                        {left
                          ? " · " + h.problems[p]
                          : p === "cover"
                            ? " · " + h.albumSongs(record[3])
                            : ""}
                      </Text>
                    </View>
                    {left ? (
                      <Action
                        label={h.undo}
                        onPress={() =>
                          setIgnored(ignored.filter((x) => x.index !== index || x.problem !== p))
                        }
                      />
                    ) : (
                      <Pressable
                        accessibilityLabel={h.menu}
                        style={{
                          width: 48,
                          height: 48,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                        onPress={() => {
                          setSelected(index);
                          setMenu(true);
                        }}
                      >
                        <Text variant="title2" tone="accent">
                          •••
                        </Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              );
            })}
          </>
        )}
      </ScrollView>
      <View className="pb-4 gap-2">
        {notice || mode === "toast" ? (
          <View className="bg-fill rounded-2xl px-4 py-2 flex-row items-center gap-2">
            <Text variant="footnote" className="flex-1">
              {notice || h.result}
            </Text>
            <Action
              label={h.actions.see}
              onPress={() => {
                setNotice("");
                setMode(notice ? "overview" : "done");
              }}
            />
          </View>
        ) : null}
        {duplicates ? (
          <Action
            primary
            label={swapped.length || single ? h.keep : h.keepBestInAll}
            onPress={() => setTrash(true)}
          />
        ) : (
          !problem &&
          !left &&
          !clean &&
          !off &&
          !done &&
          !counting && (
            <>
              {!running && (
                <Text variant="footnote" tone="secondary">
                  {h.fixAllNote}
                </Text>
              )}
              <Action
                primary
                disabled={offline}
                label={running ? h.cancel : h.fixAll(784-ignored.length)}
                onPress={() => (running ? setMode("overview") : start())}
              />
            </>
          )
        )}
      </View>
      {(menu || trash) && (
        <View className="absolute inset-0 justify-end bg-scrim/50 p-4">
          <View className="bg-fill rounded-3xl p-5">
            <Text variant="title3" className="mb-3">
              {trash ? h.trash(groups.length) : records[selected]?.[problem==="cover"?2:0]}
            </Text>
            {trash ? (
              <>
                <Action label={h.allow} onPress={confirm} />
                <Action
                  label={h.deny}
                  onPress={() => {
                    setTrash(false);
                    setMode("duplicates");
                    setNotice(h.nothingDeleted);
                  }}
                />
              </>
            ) : (
              <>
                <Action label={h.leaveAsIs} onPress={() => leave(false)} />
                {problem!=="cover" && records.some((r,i)=>i!==selected&&r[2]===records[selected]?.[2]) && <Action label={h.leaveAlbumAsIs} onPress={() => leave(true)} />}
                <Action label={h.cancel} onPress={() => setMenu(false)} />
              </>
            )}
          </View>
        </View>
      )}
    </View>
  );
}
