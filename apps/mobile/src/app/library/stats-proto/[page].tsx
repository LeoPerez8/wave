import { StatsPrototype } from "@/stats/StatsPrototype";
import { useLocalSearchParams } from "expo-router";

/** Prototype for the owner's approval (canvas only), never merged. */
export default function StatsPrototypeRoute() {
  const { page } = useLocalSearchParams<{ page: string }>();
  return <StatsPrototype page={page} />;
}
