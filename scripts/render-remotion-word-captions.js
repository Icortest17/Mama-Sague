import { bundle } from "@remotion/bundler";
import { getCompositions, renderMedia } from "@remotion/renderer";
import { copyFile, mkdir, readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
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

async function mediaInfo(file) {
  const ffprobe = process.env.FFPROBE_BIN || "ffprobe";
  const raw = await output(ffprobe, [
    "-v", "error",
    "-select_streams", "v:0",
    "-show_entries", "stream=width,height:format=duration",
    "-of", "json",
    file
  ]);
  const info = JSON.parse(raw);
  return {
    width: info.streams?.[0]?.width ?? 768,
    height: info.streams?.[0]?.height ?? 1376,
    duration: Number(info.format?.duration ?? 0)
  };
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

async function main() {
  await loadEnv();
  const input = path.resolve(process.argv[2] ?? "tmp/fal-remotion-guion-01/lipsync.mp4");
  const output = path.resolve(process.argv[3] ?? "outputs/guion-01-fal-lipsync-remotion.mp4");
  const scriptPath = path.resolve(process.argv[4] ?? "Guiones/guion-01.txt");
  const script = await readFile(scriptPath, "utf8");
  const { width, height, duration } = await mediaInfo(input);
  const fps = 30;
  const publicDir = path.resolve("public");
  await mkdir(publicDir, { recursive: true });
  await copyFile(input, path.join(publicDir, "__word-caption-input.mp4"));

  const inputProps = {
    videoSrc: "__word-caption-input.mp4",
    width,
    height,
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
    outputLocation: output,
    inputProps
  });
  console.log(`Remotion word captions output: ${output}`);
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
