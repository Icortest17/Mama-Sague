import { fal } from "@fal-ai/client";
import { bundle } from "@remotion/bundler";
import { getCompositions, renderMedia } from "@remotion/renderer";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const I2V_MODEL = "fal-ai/minimax/hailuo-2.3-fast/standard/image-to-video";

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

function ffmpegBin() {
  return process.env.FFMPEG_BIN || "ffmpeg";
}

function ffprobeBin() {
  return process.env.FFPROBE_BIN || "ffprobe";
}

async function durationOf(file) {
  const raw = await output(ffprobeBin(), [
    "-v", "error",
    "-show_entries", "format=duration",
    "-of", "default=nw=1:nk=1",
    file
  ]);
  return Number(raw);
}

function mimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  return "image/jpeg";
}

async function generateSceneImage({ referencePath, outPath, script, style, sceneText, sceneNo }) {
  if (existsSync(outPath)) {
    console.log(`Reutilizando imagen de estilo: ${outPath}`);
    return;
  }
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("Falta GEMINI_API_KEY en .env.");
  const referenceBytes = await readFile(referencePath);
  const model = process.env.NANO_BANANA_MODEL || "gemini-3-pro-image-preview";
  const prompt = [
    "Create a photorealistic vertical 9:16 social video keyframe.",
    "Preserve Mama Sage from the attached reference exactly: same older woman, same warm dark-brown skin, same natural gray afro with the distinctive lighter curl, same gentle eyes, earrings, blouse/apron feeling, age and body type.",
    `Video style: ${style.label}.`,
    `Scene ${sceneNo}: ${sceneText}`,
    `Script context: ${script.slice(0, 900)}`,
    "The setting must naturally match the script topic, but do not add written text, labels, captions, logos, medical claims, or product branding.",
    "Composition must be usable for video: clean mouth area, relaxed closed or slightly neutral lips, face visible and symmetrical, hands visible only if the scene asks for them.",
    "Keep hands safe and realistic: five fingers, relaxed pose, no tight gripping, no cutting, no stirring, no pouring, no touching wet/slippery ingredients, no fingers crossing unnaturally.",
    "If ingredients or objects appear, place them on a table or shelf as still props. Do not put objects in her hands unless the scene explicitly says open-palm indication only.",
    "Include a very subtle United States flag detail in the background, small and slightly out of focus. It must not dominate the frame.",
    "Realistic phone-shot creator video, natural skin texture, coherent porch/kitchen-garden background, no extra people, no watermark, no distorted fingers, no warped teeth."
  ].join("\n");

  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: {
      "x-goog-api-key": apiKey,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      contents: [{
        role: "user",
        parts: [
          { text: prompt },
          {
            inline_data: {
              mime_type: mimeType(referencePath),
              data: referenceBytes.toString("base64")
            }
          }
        ]
      }],
      generationConfig: { responseModalities: ["TEXT", "IMAGE"] }
    })
  });
  const body = await response.json();
  if (!response.ok) throw new Error(JSON.stringify(body));
  const parts = body.candidates?.[0]?.content?.parts ?? [];
  const imagePart = parts.find((part) => part.inlineData?.data || part.inline_data?.data);
  const data = imagePart?.inlineData?.data ?? imagePart?.inline_data?.data;
  if (!data) throw new Error("Gemini/Nano Banana no devolvio imagen.");
  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, Buffer.from(data, "base64"));
  console.log(`Imagen de estilo: ${outPath}`);
}

async function generateFalClip({ imagePath, outPath, style, script, sceneText, sceneNo }) {
  if (existsSync(outPath)) {
    console.log(`Reutilizando clip: ${outPath}`);
    return;
  }
  const image = await readFile(imagePath);
  const imageUrl = `data:image/png;base64,${image.toString("base64")}`;
  const prompt = [
    style.motionPrompt,
    `Scene ${sceneNo}: ${sceneText}`,
    "Herbal lifestyle creator video. Use restrained movement. Avoid hand distortion, object melting, background morphing, sudden camera motion, identity drift, extra people, text and watermark."
  ].join("\n");
  console.log(`Generando clip ${sceneNo}/${style.sceneCount} (${style.clipSeconds}s): ${path.basename(outPath)}`);
  const start = Date.now();
  const result = await fal.subscribe(I2V_MODEL, {
    input: {
      prompt,
      prompt_optimizer: true,
      image_url: imageUrl,
      duration: String(style.clipSeconds)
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
  console.log(`Clip listo (${((Date.now() - start) / 1000).toFixed(2)}s): ${outPath}`);
}

async function ensureAudio(scriptPath, baseName, work) {
  const sourceAudioVideo = path.resolve("outputs", `${baseName}.mp4`);
  const audioPath = path.join(work, existsSync(sourceAudioVideo) ? "voice.m4a" : "voice.mp3");
  if (existsSync(audioPath)) return audioPath;
  if (existsSync(sourceAudioVideo)) {
    await run(ffmpegBin(), ["-y", "-i", sourceAudioVideo, "-vn", "-acodec", "copy", audioPath]);
  } else {
    await run("node", ["scripts/generate-elevenlabs-audio.js", scriptPath, audioPath]);
  }
  return audioPath;
}

async function lipsync(videoPath, audioPath, outPath, style) {
  if (!process.env.FAL_KEY) throw new Error("Falta FAL_KEY en .env.");
  fal.config({ credentials: process.env.FAL_KEY });
  const videoFile = new File([await readFile(videoPath)], "video.mp4", { type: "video/mp4" });
  const audioFile = new File([await readFile(audioPath)], path.basename(audioPath), { type: audioPath.endsWith(".mp3") ? "audio/mpeg" : "audio/mp4" });
  const videoUrl = await fal.storage.upload(videoFile);
  const audioUrl = await fal.storage.upload(audioFile);
  console.log(`Lip-sync con ${style.lipsyncModel}...`);
  const start = Date.now();
  const result = await fal.subscribe(style.lipsyncModel, {
    input: {
      video_url: videoUrl,
      audio_url: audioUrl,
      loop_mode: "loop"
    },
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
  await copyFile(inputVideo, path.join(publicDir, "__styled-input.mp4"));
  const inputProps = {
    videoSrc: "__styled-input.mp4",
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

async function createVisuals({ scriptPath, script, baseName, style, work }) {
  const referencePath = path.resolve(process.env.DEFAULT_AVATAR || "assets/mama-sage-base.jpeg");
  const sceneDir = path.resolve("assets", "scenes", `${baseName}-${style.outputSuffix}`);
  const scenePlan = buildScenePlan(script, style);
  const rawClips = [];
  for (let index = 0; index < scenePlan.length; index += 1) {
    const sceneNo = index + 1;
    const sceneText = scenePlan[index].prompt;
    const imagePath = path.join(sceneDir, `scene-${String(sceneNo).padStart(3, "0")}.png`);
    const clipPath = path.join(work, `raw-${String(sceneNo).padStart(3, "0")}.mp4`);
    await generateSceneImage({ referencePath, outPath: imagePath, script, style, sceneText, sceneNo });
    await generateFalClip({ imagePath, outPath: clipPath, style, script, sceneText, sceneNo });
    rawClips.push({ path: clipPath, weight: scenePlan[index].weight });
  }
  return rawClips;
}

function buildScenePlan(script, style) {
  if (!style.directorMode) {
    return Array.from({ length: style.sceneCount }, (_, index) => ({
      prompt: style.scenePrompts[index] ?? style.scenePrompts.at(-1),
      weight: style.durationWeights?.[index] ?? (1 / style.sceneCount)
    }));
  }

  const lower = script.toLowerCase();
  const ingredients = [];
  if (lower.includes("hierbabuena") || lower.includes("mint")) ingredients.push("fresh hierbabuena leaves");
  if (lower.includes("honey")) ingredients.push("raw honey");
  if (lower.includes("water")) ingredients.push("a cup of hot water");
  if (lower.includes("lemon")) ingredients.push("lemon");
  if (lower.includes("aloe")) ingredients.push("aloe vera");
  if (lower.includes("oregano")) ingredients.push("dried oregano leaves");
  const props = ingredients.length ? ingredients.join(", ") : "the relevant herbal ingredients";

  return [
    {
      weight: style.durationWeights?.[0] ?? 0.24,
      prompt: `Hook close portrait. Mama Sage is framed chest-up, looking directly into the camera with calm authority. The same rustic porch/kitchen-garden is behind her, and ${props} are visible softly out of focus on a side table. Hands remain low or lightly clasped, no object handling.`
    },
    {
      weight: style.durationWeights?.[1] ?? 0.26,
      prompt: `Medium table shot. Mama Sage stands beside a small wooden table where ${props} are arranged neatly as still props. She makes one safe open-palm presentation gesture near the table without touching or lifting anything. Same outfit, same hair, same background, subtle United States flag visible.`
    },
    {
      weight: style.durationWeights?.[2] ?? 0.24,
      prompt: `Ingredient detail with person still present. The camera is slightly closer to the table and Mama Sage's torso/hands; ${props} are clearly visible. Her hands rest relaxed at the edge of the table or make a small open-palm indication. No pouring, no stirring, no gripping, no steam covering the face, no hand distortion.`
    },
    {
      weight: style.durationWeights?.[3] ?? 0.26,
      prompt: "Closing portrait. Mama Sage returns to direct eye contact in a closer stable shot, hands loosely clasped near chest or resting calmly. She gives a subtle nod as if finishing the advice. Same porch, same clothing, same hair, same flag detail, no objects in hands."
    }
  ].slice(0, style.sceneCount);
}

async function fitAndMux({ rawClips, audioPath, audioDuration, work }) {
  const fittedClips = [];
  const totalWeight = rawClips.reduce((sum, clip) => sum + (clip.weight || 0), 0) || rawClips.length;
  for (let index = 0; index < rawClips.length; index += 1) {
    const clipPath = typeof rawClips[index] === "string" ? rawClips[index] : rawClips[index].path;
    const targetDuration = audioDuration * ((rawClips[index].weight || 1) / totalWeight);
    const clipDuration = await durationOf(clipPath);
    const ratio = targetDuration / clipDuration;
    const fitted = path.join(work, `fit-${String(index + 1).padStart(3, "0")}.mp4`);
    await run(ffmpegBin(), [
      "-y",
      "-i", clipPath,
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
  return muxedPath;
}

async function main() {
  await loadEnv();
  if (!process.env.FAL_KEY) throw new Error("Falta FAL_KEY en .env.");
  fal.config({ credentials: process.env.FAL_KEY });

  const scriptPath = path.resolve(process.argv[2] ?? "Guiones/guion-02.txt");
  const styleName = process.argv[3] ?? "stable-talk";
  const styles = JSON.parse(await readFile(path.resolve("config/video-styles.json"), "utf8"));
  const style = styles[styleName];
  if (!style) throw new Error(`Estilo no encontrado: ${styleName}. Disponibles: ${Object.keys(styles).join(", ")}`);

  const script = await readFile(scriptPath, "utf8");
  const baseName = path.basename(scriptPath, path.extname(scriptPath));
  const work = path.resolve("tmp", `${style.outputSuffix}-${baseName}`);
  await mkdir(work, { recursive: true });
  await mkdir("outputs", { recursive: true });

  const audioPath = await ensureAudio(scriptPath, baseName, work);
  const audioDuration = await durationOf(audioPath);
  console.log(`Estilo: ${styleName}`);
  console.log(`Duracion audio: ${audioDuration.toFixed(2)}s`);

  const rawClips = await createVisuals({ scriptPath, script, baseName, style, work });
  const muxedPath = await fitAndMux({ rawClips, audioPath, audioDuration, work });
  const lipsyncPath = path.join(work, "lipsync.mp4");
  await lipsync(muxedPath, audioPath, lipsyncPath, style);

  const finalPath = path.resolve("outputs", `${baseName}-${style.outputSuffix}.mp4`);
  await renderCaptions(lipsyncPath, finalPath, script, await durationOf(lipsyncPath));

  const estimatedI2v = rawClips.length * style.clipSeconds * 0.19;
  const estimatedLip = Math.max(0.2, audioDuration * 0.005);
  console.log(`Video final: ${finalPath}`);
  console.log(`Coste estimado: Hailuo ~$${estimatedI2v.toFixed(2)} + LatentSync ~$${estimatedLip.toFixed(2)} + ElevenLabs.`);
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
