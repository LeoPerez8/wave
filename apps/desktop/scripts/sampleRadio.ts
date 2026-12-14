/** Opt-in, signed-out development capture only. Never launch Electron or the JVM. */
import { appendFileSync, mkdirSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { DISCOVER_SLIDERS_SETTING, readMixSliders } from "@wave/core";
import { desktopSampledSeeds, developmentFile } from "../src/main/yt/queueCaptureStore.ts";
import { developmentBatch, signedOutRadio, validRadioVideo } from "./development.ts";

const count = Number(process.argv[3]);
if (
  process.argv[2] !== "--development" ||
  !Number.isInteger(count) ||
  count < 1 ||
  count > 25 ||
  !process.env.APPDATA
)
  throw Error("Use --development <1-25> on the Wave desktop");
const root = join(process.env.APPDATA, "Wave");
const db = new DatabaseSync(join(root, "wave.db"), { readOnly: true });
try {
  const preference = db.prepare("SELECT value FROM desktop_settings WHERE key=?");
  const enabled = () =>
    preference.get("settings.ytMusic")?.value !== "off" &&
    Object.values(networkInterfaces())
      .flat()
      .some((address) => address && !address.internal);
  if (!enabled()) throw Error("YT Music disabled or offline");
  const sliders = readMixSliders(
    (preference.get(DISCOVER_SLIDERS_SETTING)?.value as string) ?? null,
  );
  db.exec("BEGIN");
  const artists = db.prepare("SELECT id,name FROM artists").all() as { id: number; name: string }[];
  const songs = db
    .prepare(
      `SELECT t.id,t.title,coalesce(t.artist_credit,a.name,'') artist,
coalesce(t.duration_ms,0) durationMs,g.name genre,t.video_id videoId,
(SELECT json_group_array(artist_id ORDER BY position) FROM track_artists WHERE track_id=t.id) credits
FROM tracks t LEFT JOIN artists a ON a.id=t.artist_id LEFT JOIN genres g ON g.id=t.genre_id
WHERE t.path IS NOT NULL ORDER BY t.id`,
    )
    .all()
    .map((row) => ({
      id: Number(row.id),
      title: String(row.title),
      artist: String(row.artist),
      durationMs: Number(row.durationMs),
      genre: row.genre as string | null,
      artistIds: JSON.parse(String(row.credits)) as number[],
      videoId: (row.videoId as string | null) ?? undefined,
    }));
  db.exec("COMMIT");
  const file = developmentFile(root);
  const used = new Set(desktopSampledSeeds(root));
  const videos = new Set(
    songs.filter((song) => used.has(String(song.id))).map((song) => song.videoId),
  );
  const byVideo = new Map<string, string>();
  for (const song of songs) {
    const id = String(song.id);
    if (
      !song.videoId ||
      !validRadioVideo(song.videoId) ||
      videos.has(song.videoId) ||
      used.has("video:" + song.videoId)
    )
      used.add(id);
    else if (!byVideo.has(song.videoId)) byVideo.set(song.videoId, id);
  }
  let requests = 0,
    captured = 0,
    failures = 0;
  for (let i = 0; i < count && enabled(); i++) {
    if (i) await delay(750);
    const batch = await developmentBatch(
      { songs, artists },
      used,
      enabled,
      async (video) => {
        if (!enabled() || requests >= count) return [];
        used.add(byVideo.get(video)!);
        requests++;
        try {
          return await signedOutRadio(video);
        } catch {
          failures++;
          return [];
        }
      },
      () => sliders,
    );
    if (batch) {
      mkdirSync(dirname(file), { recursive: true });
      appendFileSync(file, JSON.stringify(batch) + "\n", { mode: 0o600 });
      captured++;
    }
    if (failures || requests <= i) break;
  }
  console.log(
    JSON.stringify({ files: songs.length, available: byVideo.size, requests, failures, captured }),
  );
  if (failures) process.exitCode = 1;
} finally {
  db.close();
}
