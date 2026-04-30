import { fal } from "@fal-ai/client";
import { bundle } from "@remotion/bundler";
import { getCompositions, renderMedia } from "@remotion/renderer";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const MODEL = "fal-ai/minimax/hailuo-2.3-fast/standard/image-to-video";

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

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code) => code === 0 ? resolve() : reject(new Error(`${command} exited with code ${code}`)));
  });
}

function output(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (data) => stdout += data);
    child.stderr.on("data", (data) => stderr += data);
    child.on("error", reject);
    child.on("exit", (code) => code === 0 ? resolve(stdout.trim()) : reject(new Error(stderr || `${command} exited with code ${code}`)));
  });
}

async function durationOf(file) {
  const raw = await output(process.env.FFPROBE_BIN || "ffprobe", [
    "-v", "error",
    "-show_entries", "format=duration",
    "-of", "default=nw=1:nk=1",
    file
  ]);
  return Number(raw);
}

async function generateFalClip(imagePath, outPath) {
  if (existsSync(outPath)) {
    console.log(`Reutilizando clip: ${outPath}`);
    return;
  }
  const image = await readFile(imagePath);
  const imageUrl = `data:image/png;base64,${image.toString("base64")}`;
  const prompt = [
    "Vertical 9:16 realistic herbal remedy social video.",
    "The same elderly herbalist woman stands or sits on a natural home herbal garden porch at dusk and talks calmly to camera.",
    "Only simple natural gestures: subtle blinking, breathing, tiny head nods, tiny hand shifts while her hands remain clasped or resting near her lap.",
    "Do not manipulate any object. Do not touch leaves, cups, jars, herbs, kettle, tools or background objects.",
    "Keep hands stable and realistic, keep spearmint plants and porch background stable, keep identity and background stable, no scene change, no text, no watermark.",
    "A very subtle small United States flag detail remains in the far background, barely noticeable."
  ].join(" ");

  console.log("Generando clip unico Hailuo 10s...");
  const start = Date.now();
  const result = await fal.subscribe(MODEL, {
    input: {
      prompt,
      prompt_optimizer: true,
      image_url: imageUrl,
      duration: "10"
    },
    logs: true,
    onQueueUpdate(update) {
      if (update.status === "IN_PROGRESS" && update.logs) {
        for (const log of update.logs) console.log(log.message);
      }
    }
  });
  const videoUrl = result.data?.video?.url;
  if (!videoUrl) throw new Error("fal no devolvio URL de video.");
  const response = await fetch(videoUrl);
  if (!response.ok) throw new Error(`No pude descargar clip: HTTP ${response.status}`);
  await writeFile(outPath, Buffer.from(await response.arrayBuffer()));
  console.log(`Clip Hailuo listo (${((Date.now() - start) / 1000).toFixed(2)}s): ${outPath}`);
}

async function lipsync(videoPath, audioPath, outPath) {
  if (!process.env.FAL_KEY) throw new Error("Falta FAL_KEY en .env.");
  fal.config({ credentials: process.env.FAL_KEY });
  console.log("Subiendo video/audio para lip-sync...");
  const videoFile = new File([await readFile(videoPath)], "video.mp4", { type: "video/mp4" });
  const audioFile = new File([await readFile(audioPath)], path.basename(audioPath), { type: audioPath.endsWith(".mp3") ? "audio/mpeg" : "audio/mp4" });
  const videoUrl = await fal.storage.upload(videoFile);
  const audioUrl = await fal.storage.upload(audioFile);
  const start = Date.now();
  const result = await fal.subscribe(process.env.FAL_LIPSYNC_MODEL || "fal-ai/kling-video/lipsync/audio-to-video", {
    input: { video_url: videoUrl, audio_url: audioUrl },
    logs: true
  });
  const resultUrl = result.data?.video?.url;
  if (!resultUrl) throw new Error("fal lip-sync no devolvio URL.");
  const response = await fetch(resultUrl);
  if (!response.ok) throw new Error(`No pude descargar lip-sync: HTTP ${response.status}`);
  await writeFile(outPath, Buffer.from(await response.arrayBuffer()));
  console.log(`Lip-sync listo (${((Date.now() - start) / 1000).toFixed(2)}s): ${outPath}`);
}

function wordCaptions(script, duration, fps) {
  const words = script.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const totalChars = words.reduce((sum, word) => sum + word.length + 1, 0) || 1;
  const captions = [];
  let cursor = 0;
  for (const word of words) {
    const share = Math.max(0.18, ((word.length + 1) / totalChars) * duration);
    const start = Math.round(cursor * fps);
    cursor = Math.min(duration, cursor + share);
    const end = Math.max(start + 4, Math.round(cursor * fps));
    captions.push({ start, end, text: word.replace(/[.,!?;:]+$/g, ""), uppercase: false });
  }
  return captions;
}

async function renderCaptions(inputVideo, outputVideo, script, duration) {
  const fps = 30;
  const publicDir = path.resolve("public");
  await mkdir(publicDir, { recursive: true });
  await copyFile(inputVideo, path.join(publicDir, "__single-speaking-input.mp4"));
  const inputProps = {
    videoSrc: "__single-speaking-input.mp4",
    width: 768,
    height: 1376,
    fps,
    durationInFrames: Math.round(duration * fps),
    captions: wordCaptions(script, duration, fps)
  };
  const serveUrl = await bundle({ entryPoint: path.resolve("src/remotion-entry.jsx") });
  const compositions = await getCompositions(serveUrl, { inputProps });
  const composition = compositions.find((item) => item.id === "CaptionedVideo");
  if (!composition) throw new Error("No existe CaptionedVideo.");
  await renderMedia({ composition, serveUrl, codec: "h264", outputLocation: outputVideo, inputProps });
}

async function main() {
  await loadEnv();
  if (!process.env.FAL_KEY) throw new Error("Falta FAL_KEY en .env.");
  fal.config({ credentials: process.env.FAL_KEY });

  const scriptPath = path.resolve(process.argv[2] ?? "Guiones/guion-01.txt");
  const script = await readFile(scriptPath, "utf8");
  const baseName = path.basename(scriptPath, path.extname(scriptPath));
  const work = path.resolve("tmp", `single-speaking-${baseName}`);
  await mkdir(work, { recursive: true });
  await mkdir("outputs", { recursive: true });

  const imagePath = path.resolve("assets", "scenes", `${baseName}-speaking`, "scene-001.png");
  const sourceAudioVideo = path.resolve("outputs", `${baseName}.mp4`);
  const audioPath = path.join(work, existsSync(sourceAudioVideo) ? "voice.m4a" : "voice.mp3");
  const rawPath = path.join(work, "raw-10s.mp4");
  const loopPath = path.join(work, "looped.mp4");
  const muxedPath = path.join(work, "muxed.mp4");
  const lipsyncPath = path.join(work, "lipsync.mp4");
  const modelLabel = (process.env.FAL_LIPSYNC_MODEL || "kling").split("/").pop()?.replace(/[^a-z0-9-]+/gi, "-").toLowerCase() || "lipsync";
  const finalPath = path.resolve("outputs", `${baseName}-single-speaking-${modelLabel}.mp4`);

  if (existsSync(sourceAudioVideo)) {
    await run(process.env.FFMPEG_BIN || "ffmpeg", ["-y", "-i", sourceAudioVideo, "-vn", "-acodec", "copy", audioPath]);
  } else {
    await run("node", ["scripts/generate-elevenlabs-audio.js", scriptPath, audioPath]);
  }
  const audioDuration = await durationOf(audioPath);
  await generateFalClip(imagePath, rawPath);
  await run(process.env.FFMPEG_BIN || "ffmpeg", [
    "-y",
    "-stream_loop", "-1",
    "-i", rawPath,
    "-t", String(audioDuration),
    "-vf", "scale=768:1376:force_original_aspect_ratio=increase,crop=768:1376,format=yuv420p",
    "-an",
    "-c:v", "libx264",
    "-preset", "slow",
    "-crf", "18",
    "-movflags", "+faststart",
    loopPath
  ]);
  await run(process.env.FFMPEG_BIN || "ffmpeg", [
    "-y",
    "-i", loopPath,
    "-i", audioPath,
    "-map", "0:v:0",
    "-map", "1:a:0",
    "-c:v", "copy",
    "-c:a", "aac",
    "-b:a", "192k",
    "-shortest",
    "-movflags", "+faststart",
    muxedPath
  ]);
  await lipsync(muxedPath, audioPath, lipsyncPath);
  await renderCaptions(lipsyncPath, finalPath, script, await durationOf(lipsyncPath));
  console.log(`Video final: ${finalPath}`);
  console.log("Coste estimado: Hailuo 10s ~$0.32 + lip-sync fal segun tarifa del modelo.");
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
