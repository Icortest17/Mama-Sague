import { fal } from "@fal-ai/client";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

function parseEnv(text) {
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index === -1) continue;
    env[trimmed.slice(0, index)] = trimmed.slice(index + 1);
  }
  return env;
}

async function loadEnv() {
  const env = parseEnv(await readFile(path.resolve(".env"), "utf8"));
  for (const [key, value] of Object.entries(env)) {
    if (!process.env[key]) process.env[key] = value;
  }
}

async function uploadFile(filePath, type) {
  const bytes = await readFile(filePath);
  const file = new File([bytes], path.basename(filePath), { type });
  return fal.storage.upload(file);
}

async function main() {
  await loadEnv();
  if (!process.env.FAL_KEY) throw new Error("Falta FAL_KEY en .env.");
  fal.config({ credentials: process.env.FAL_KEY });

  const videoPath = path.resolve(process.argv[2] ?? "tmp/fal-remotion-guion-01/muxed.mp4");
  const audioPath = path.resolve(process.argv[3] ?? "tmp/fal-remotion-guion-01/voice.m4a");
  const outPath = path.resolve(process.argv[4] ?? "tmp/fal-remotion-guion-01/lipsync.mp4");
  const model = process.env.FAL_LIPSYNC_MODEL ?? "fal-ai/kling-video/lipsync/audio-to-video";

  console.log(`Subiendo video: ${videoPath}`);
  const videoUrl = await uploadFile(videoPath, "video/mp4");
  console.log("Video subido.");
  console.log(`Subiendo audio: ${audioPath}`);
  const audioUrl = await uploadFile(audioPath, "audio/mp4");
  console.log("Audio subido.");

  const start = Date.now();
  console.log(`Ejecutando lip-sync: ${model}`);
  const result = await fal.subscribe(model, {
    input: {
      video_url: videoUrl,
      audio_url: audioUrl
    },
    logs: true,
    onQueueUpdate(update) {
      if (update.status === "IN_PROGRESS" && update.logs) {
        for (const log of update.logs) console.log(log.message);
      }
    }
  });

  const resultUrl = result.data?.video?.url;
  if (!resultUrl) throw new Error("fal lip-sync no devolvio URL de video.");
  const response = await fetch(resultUrl);
  if (!response.ok) throw new Error(`No pude descargar lip-sync: HTTP ${response.status}`);
  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, Buffer.from(await response.arrayBuffer()));

  console.log(`Request ID: ${result.requestId}`);
  console.log(`Tiempo lip-sync: ${((Date.now() - start) / 1000).toFixed(2)}s`);
  console.log(`Salida lip-sync: ${outPath}`);
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
