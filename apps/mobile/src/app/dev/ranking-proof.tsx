import { useScreenContent } from "@/lib/screenTiming";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ScrollView, Text } from "react-native";

import { fixtureInput, realInput, runRankingProof, type ProofInput } from "@/dev/rankingProof";

/**
 * #863's developer-only proof. Reached only by its link, in a Bundle Mode build:
 * `wave://dev/ranking-proof?run=real&playlist=<id>&runs=5` or `?run=2550` or `?run=30000`.
 * Results go to this screen, logcat (ReactNativeJS) and the app log (WaveTiming).
 */
export default function RankingProofScreen() {
  useScreenContent(true);
  const params = useLocalSearchParams<{ run?: string; playlist?: string; runs?: string }>();
  const [lines, setLines] = useState<readonly string[]>([]);
  const started = useRef<string | null>(null);
  const key = `${params.run}/${params.playlist}/${params.runs}`;
  useEffect(() => {
    if (params.run === undefined || started.current === key) return;
    started.current = key;
    const report = (line: string) => setLines((previous) => [...previous, line]);
    const runs = Number(params.runs ?? 5);
    const input = (): Promise<ProofInput> =>
      params.run === "real"
        ? realInput(params.playlist === undefined ? null : Number(params.playlist))
        : Promise.resolve(fixtureInput(Number(params.run)));
    input()
      .then((proofInput) => runRankingProof(proofInput, runs, report))
      .then(() => report("PROOF DONE"))
      .catch((error: unknown) => {
        const line = `PROOF FAILED ${String(error)}`;
        console.warn(`[wave-ranking-proof] ${line}`);
        report(line);
      });
  }, [key, params.playlist, params.run, params.runs]);
  return (
    <ScrollView className="flex-1 bg-background p-4">
      <Text className="font-sans text-footnote text-primary" selectable>
        {lines.length === 0 ? "Ranking proof: waiting for a run" : lines.join("\n\n")}
      </Text>
    </ScrollView>
  );
}
