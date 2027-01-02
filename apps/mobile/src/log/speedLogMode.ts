/**
 * How much the speed log does (#3390), so a perf build can measure what it costs: `off` times and
 * writes nothing of its own; `today` keeps what Wave 3.14 wrote, a line for each block, read and
 * thread, written two seconds later whatever the finger does; `new` is every other build's.
 * `EXPO_PUBLIC_WAVE_SPEED_LOG` says it, in a perf build alone. Expo inlines both.
 */
const asked =
  process.env.EXPO_PUBLIC_WAVE_PERF === "1" ? process.env.EXPO_PUBLIC_WAVE_SPEED_LOG : undefined;

export const SPEED_LOG: "off" | "today" | "new" =
  asked === "off" || asked === "today" ? asked : "new";
