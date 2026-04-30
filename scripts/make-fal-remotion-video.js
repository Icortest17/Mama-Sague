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

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit", ...options });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} exited with code ${code}`));
    });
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
    child.on("exit", (code) => {
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(stderr || `${command} exited with code ${code}`));
    });
  });
}

function ffmpegBin() {
  return process.env.FFMPEG_BIN || "ffmpeg";
}

function ffprobeBin() {
  return process.env.FFPROBE_BIN || "ffprobe";
}

async function durationOf(file) {
  const value = await output(ffprobeBin(), [
    "-v", "error",
    "-show_entries", "format=duration",
    "-of", "default=nw=1:nk=1",
    file
  ]);
  return Number(value);
}

async function generateFalClip({ imagePath, outPath, prompt, duration }) {
  if (existsSync(outPath)) {
    console.log(`Reutilizando clip existente: ${outPath}`);
    return;
  }
  const image = await readFile(imagePath);
  const imageUrl = `data:image/png;base64,${image.toString("base64")}`;
  const start = Date.now();
  console.log(`Generando fal ${duration}s: ${path.basename(outPath)}`);
  const result = await fal.subscribe(MODEL, {
    input: {
      prompt,
      prompt_optimizer: true,
      image_url: imageUrl,
      duration: String(duration)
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
  if (!response.ok) throw new Error(`No pude descargar video fal: HTTP ${response.status}`);
  await writeFile(outPath, Buffer.from(await response.arrayBuffer()));
  console.log(`Clip listo (${((Date.now() - start) / 1000).toFixed(2)}s): ${outPath}`);
}

function splitScenes(script, count) {
  const clean = script.replace(/\s+/g, " ").trim();
  const sentences = clean.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map((item) => item.trim()).filter(Boolean) ?? [clean];
  const scenes = Array.from({ length: count }, () => []);
  for (let index = 0; index < sentences.length; index += 1) {
    scenes[Math.min(count - 1, Math.floor((index / sentences.length) * count))].push(sentences[index]);
  }
  return scenes.map((items) => items.join(" ")).filter(Boolean);
}

function motionPrompt(text, index) {
  return [
    `Vertical 9:16 social video, scene ${index}.`,
    `Narration: ${text}`,
    "The same elderly herbalist woman speaks gently to camera.",
    "Natural face movement, blinking, subtle breathing, soft hand gestures, small shoulder movement.",
    "Keep identity, face, hair, clothing and environment stable. No morphing, no extra people, no text, no watermark.",
    "Realistic motion, calm camera, natural lighting."
  ].join(" ");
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

async function renderSubtitles({ inputVideo, outputVideo, script, duration }) {
  const fps = 30;
  const publicDir = path.resolve("public");
  await mkdir(publicDir, { recursive: true });
  await copyFile(inputVideo, path.join(publicDir, "__daily-input.mp4"));
  const inputProps = {
    videoSrc: "__daily-input.mp4",
    width: 768,
    height: 1376,
    fps,
    durationInFrames: Math.round(duration * fps),
    captions: wordCaptions(script, duration, fps)
  };
  const serveUrl = await bundle({ entryPoint: path.resolve("src/remotion-entry.jsx") });
  const compositions = await getCompositions(serveUrl, { inputProps });
  const composition = compositions.find((item) => item.id === "CaptionedVideo");
  if (!composition) throw new Error("No existe la composicion CaptionedVideo.");
  await renderMedia({
    composition,
    serveUrl,
    codec: "h264",
    outputLocation: outputVideo,
    inputProps
  });
}

async function main() {
  await loadEnv();
  if (!process.env.FAL_KEY) throw new Error("Falta FAL_KEY en .env.");
  fal.config({ credentials: process.env.FAL_KEY });

  const scriptPath = path.resolve(process.argv[2] ?? "Guiones/guion-01.txt");
  const script = await readFile(scriptPath, "utf8");
  const baseName = path.basename(scriptPath, path.extname(scriptPath));
  const work = path.resolve("tmp", `fal-remotion-${baseName}`);
  const outDir = path.resolve("outputs");
  await mkdir(work, { recursive: true });
  await mkdir(outDir, { recursive: true });

  const sourceVideo = path.resolve("outputs", `${baseName}.mp4`);
  const audioPath = path.join(work, "voice.m4a");
  if (!existsSync(sourceVideo)) throw new Error(`Necesito audio existente en ${sourceVideo}`);
  await run(ffmpegBin(), ["-y", "-i", sourceVideo, "-vn", "-acodec", "copy", audioPath]);
  const audioDuration = await durationOf(audioPath);
  console.log(`Duracion audio: ${audioDuration.toFixed(2)}s`);

  const clipSeconds = Number(process.env.FAL_CLIP_SECONDS ?? 10);
  const availableImages = [1, 2, 3, 4, 5, 6]
    .map((number) => path.resolve("assets", "scenes", baseName, `scene-${String(number).padStart(3, "0")}.png`))
    .filter((file) => existsSync(file));
  const desiredClipCount = Math.max(2, Math.ceil(audioDuration / clipSeconds));
  const clipCount = Math.min(availableImages.length, desiredClipCount);
  const scenes = splitScenes(script, clipCount);
  const sceneImages = scenes.map((_, index) => path.resolve("assets", "scenes", baseName, `scene-${String(index + 1).padStart(3, "0")}.png`));
  const rawClips = [];
  for (let index = 0; index < scenes.length; index += 1) {
    const outPath = path.join(work, `raw-${String(index + 1).padStart(3, "0")}.mp4`);
    await generateFalClip({
      imagePath: sceneImages[index],
      outPath,
      prompt: motionPrompt(scenes[index], index + 1),
      duration: clipSeconds
    });
    rawClips.push(outPath);
  }

  const targetDurations = rawClips.map(() => audioDuration / rawClips.length);
  const fittedClips = [];
  for (let index = 0; index < rawClips.length; index += 1) {
    const clipDuration = await durationOf(rawClips[index]);
    const targetDuration = targetDurations[index] ?? (audioDuration / rawClips.length);
    const ratio = targetDuration / clipDuration;
    const fitted = path.join(work, `fit-${String(index + 1).padStart(3, "0")}.mp4`);
    await run(ffmpegBin(), [
      "-y",
      "-i", rawClips[index],
      "-vf", `setpts=${ratio.toFixed(6)}*PTS,scale=768:1376:force_original_aspect_ratio=increase,crop=768:1376,format=yuv420p`,
      "-an",
      "-c:v", "libx264",
      "-preset", "slow",
      "-crf", "18",
      "-movflags", "+faststart",
      fitted
    ]);
    fittedClips.push(fitted);
  }

  const concatPath = path.join(work, "concat.txt");
  await writeFile(concatPath, fittedClips.map((clip) => `file '${clip.replace(/\\/g, "/")}'`).join("\n"), "utf8");
  const visualsPath = path.join(work, "visuals.mp4");
  const muxedPath = path.join(work, "muxed.mp4");
  await run(ffmpegBin(), ["-y", "-f", "concat", "-safe", "0", "-i", concatPath, "-c", "copy", visualsPath]);
  await run(ffmpegBin(), [
    "-y",
    "-i", visualsPath,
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

  const finalPath = path.resolve(outDir, `${baseName}-fal-remotion.mp4`);
  await renderSubtitles({
    inputVideo: muxedPath,
    outputVideo: finalPath,
    script,
    duration: audioDuration
  });

  console.log(`Video final: ${finalPath}`);
  console.log(`Coste fal estimado: $${(rawClips.length * 0.32).toFixed(2)} USD`);
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
