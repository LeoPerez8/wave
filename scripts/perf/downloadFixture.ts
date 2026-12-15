// Lab only. Serve a single generated M4A through adb reverse tcp:22254 tcp:22254.
// Every request names two inclusive byte offsets as signed 64-bit integers, network order.
// -1,-1 asks for the content length. No client-selected file names or upstream addresses.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

export function downloadOrigin(audio: Buffer) {
  return createServer((socket) => {
    socket.on("error", () => socket.destroy());
    socket.setTimeout(20_000, () => socket.destroy());
    const request = Buffer.alloc(16);
    let bytes = 0;
    const receive = (chunk: Buffer) => {
      bytes += chunk.copy(request, bytes);
      if (bytes < 16) return;
      socket.off("data", receive);
      const start = Number(request.readBigInt64BE());
      const end = Number(request.readBigInt64BE(8));
      if (start === -1 && end === -1) {
        const length = Buffer.alloc(8);
        length.writeBigInt64BE(BigInt(audio.length));
        socket.end(length);
        return;
      }
      if (start < 0 || end < start || end >= audio.length) {
        socket.end();
        return;
      }
      // Deliver 32 KiB/s in regular chunks to keep progress flowing across the sample.
      let at = start;
      const timer = setInterval(() => {
        const next = Math.min(at + 4096, end + 1);
        socket.write(audio.subarray(at, next));
        at = next;
        if (at > end) {
          clearInterval(timer);
          socket.end();
        }
      }, 125);
      socket.once("close", () => clearInterval(timer));
    };
    socket.on("data", receive);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = process.argv[2];
  if (!path) throw new Error("Supply the generated M4A");
  const audio = readFileSync(path);
  if (audio.toString("ascii", 4, 8) !== "ftyp") throw new Error("Expected an M4A file");
  downloadOrigin(audio).listen(22254, "127.0.0.1", () => {
    console.log(
      JSON.stringify({
        bytes: audio.length,
        sha256: createHash("sha256").update(audio).digest("hex"),
      }),
    );
  });
}
