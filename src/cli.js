#!/usr/bin/env node
import { mkdir, readFile, writeFile, rm, stat, rename as renameFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { existsSync } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const PRICES_PER_1K = {
  eleven_flash_v2_5: 0.05,
  eleven_turbo_v2_5: 0.05,
  eleven_multilingual_v2: 0.1,
  eleven_v3: 0.1
};

const VOICE_PRESETS = {
  mama_celestine: {
    model: "eleven_multilingual_v2",
    stability: 0.62,
    similarityBoost: 0.78,
    style: 0.4,
    speed: 1,
    speakerBoost: true
  }
};

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});

async function main() {
  loadDotEnv();
  const [command, ...rawArgs] = process.argv.slice(2);
  const args = parseArgs(rawArgs);

  if (!command || command === "--help" || command === "-h") {
    printHelp();
    return;
  }

  if (command === "estimate") {
    const script = await readRequiredText(args.input ?? args.script ?? args._[0], "input");
    const preset = getVoicePreset(args);
    const model = args.model ?? args._[1] ?? process.env.ELEVENLABS_MODEL_ID ?? preset.model;
    printEstimate(script, model);
    return;
  }

  if (command === "storyboard") {
    await storyboard(args);
    return;
  }

  if (command === "generate-scenes") {
    await generateScenes(args);
    return;
  }

  if (command === "generate") {
    await generate(args);
    return;
  }

  throw new Error(`Comando no reconocido: ${command}`);
}

async function generate(args) {
  const config = loadProjectConfig();
  const scriptPath = requiredArg(args.input ?? args.script ?? args._[0], "input");
  const avatarPath = path.resolve(args.avatar ?? args._[1] ?? process.env.DEFAULT_AVATAR ?? config.defaultAvatar);
  const outPath = path.resolve(
    args.out ??
      args._[2] ??
      defaultOutputPath(scriptPath, process.env.DEFAULT_OUTPUT_DIR ?? config.defaultOutputDir)
  );
  const preset = getVoicePreset(args);
  const apiKey = process.env.ELEVENLABS_API_KEY;
  const voiceId = args.voice ?? process.env.ELEVENLABS_VOICE_ID ?? config.voiceId;
  const modelId = args.model ?? process.env.ELEVENLABS_MODEL_ID ?? preset.model;
  const engine = args.engine ?? process.env.AVATAR_ENGINE ?? "custom";
  const maxChars = Number(args["max-chars"] ?? process.env.MAX_SEGMENT_CHARS ?? 2500);
  const voiceSettings = buildVoiceSettings(args, preset);
  const videoSize = args.size ?? process.env.VIDEO_SIZE ?? config.videoSize ?? "1080x1920";
  const subtitlesEnabled = booleanSetting(args.subtitles, process.env.SUBTITLES, false);
  const sceneImageDir = args["scene-dir"] ?? process.env.SCENE_IMAGE_DIR;

  if (!apiKey) throw new Error("Falta ELEVENLABS_API_KEY en .env o entorno.");
  if (!voiceId) throw new Error("Falta ELEVENLABS_VOICE_ID o --voice.");
  if (!existsSync(avatarPath)) throw new Error(`No existe la imagen de avatar: ${avatarPath}`);

  const script = await readRequiredText(scriptPath, "--script");
  if (engine === "cinematic" || engine === "ltx" || engine === "svd" || engine === "framepack") {
    await generateCinematic({
      args,
      config,
      script,
      scriptPath,
      avatarPath,
      outPath,
      apiKey,
      voiceId,
      modelId,
      voiceSettings,
      videoSize,
      sceneImageDir,
      engine
    });
    return;
  }

  const segments = splitScript(script, maxChars);
  if (segments.length === 0) throw new Error("El guion esta vacio.");

  const runId = new Date().toISOString().replace(/[:.]/g, "-");
  const outDir = path.dirname(outPath);
  const workRoot = path.resolve("./tmp", runId);
  await mkdir(outDir, { recursive: true });
  await mkdir(workRoot, { recursive: true });

  console.log(`Segmentos: ${segments.length}`);
  printEstimate(script, modelId);

  let currentImage = avatarPath;
  const videos = [];
  const subtitleSegments = [];
  let timeline = 0;

  for (let index = 0; index < segments.length; index += 1) {
    const segmentNo = index + 1;
    const segmentDir = path.join(workRoot, `segment-${String(segmentNo).padStart(3, "0")}`);
    await mkdir(segmentDir, { recursive: true });

    const textPath = path.join(segmentDir, "script.txt");
    const audioPath = path.join(segmentDir, "voice.mp3");
    const videoPath = path.join(segmentDir, "video.mp4");
    const lastFramePath = path.join(segmentDir, "last-frame.png");
    await writeFile(textPath, segments[index], "utf8");

    console.log(`\n[${segmentNo}/${segments.length}] Generando voz...`);
    await generateElevenLabsAudio({
      apiKey,
      voiceId,
      modelId,
      text: segments[index],
      outPath: audioPath,
      voiceSettings,
      previousText: segments[index - 1],
      nextText: segments[index + 1],
      languageCode: args.language ?? process.env.ELEVENLABS_LANGUAGE_CODE,
      seed: args.seed ?? process.env.ELEVENLABS_SEED
    });

    const sceneImage = await findSceneImage(sceneImageDir, scriptPath, segmentNo);
    const segmentImage = sceneImage ?? currentImage;
    if (sceneImage) {
      console.log(`[${segmentNo}/${segments.length}] Usando escena visual: ${sceneImage}`);
    }

    console.log(`[${segmentNo}/${segments.length}] Animando escena con ${engine}...`);
    await renderAvatarSegment({
      engine,
      imagePath: segmentImage,
      audioPath,
      textPath,
      outPath: videoPath,
      segmentNo,
      workdir: segmentDir,
      videoSize
    });

    await assertFile(videoPath, `El motor no genero el video esperado: ${videoPath}`);
    const duration = await getMediaDuration(videoPath);
    subtitleSegments.push({
      text: stripSpeechMarkup(segments[index]),
      start: timeline,
      duration
    });
    timeline += duration;

    console.log(`[${segmentNo}/${segments.length}] Extrayendo ultimo frame...`);
    await extractLastFrame(videoPath, lastFramePath);

    currentImage = lastFramePath;
    videos.push(videoPath);
  }

  console.log("\nConcatenando segmentos...");
  const joinedPath = subtitlesEnabled ? path.join(workRoot, "joined.mp4") : outPath;
  await concatVideos(videos, joinedPath, workRoot);

  if (subtitlesEnabled) {
    console.log("Aplicando subtitulos...");
    const subtitlePath = path.join(workRoot, "subtitles.ass");
    await writeFile(subtitlePath, buildAssSubtitles(subtitleSegments, config.subtitleStyle), "utf8");
    await burnSubtitles(joinedPath, subtitlePath, outPath, workRoot);
  }

  if (!subtitlesEnabled) {
    await masterFinalVideo(outPath, outPath, videoSize, workRoot);
  }

  if (!args.keep) {
    await rm(workRoot, { recursive: true, force: true });
  }

  console.log(`\nVideo final: ${outPath}`);
}

async function generateCinematic({
  args,
  script,
  scriptPath,
  avatarPath,
  outPath,
  apiKey,
  voiceId,
  modelId,
  voiceSettings,
  videoSize,
  sceneImageDir,
  engine
}) {
  const visualMaxChars = Number(args["visual-chars"] ?? process.env.VISUAL_SCENE_CHARS ?? 160);
  const visualScenes = splitVisualScenes(script, visualMaxChars);
  if (visualScenes.length === 0) throw new Error("El guion esta vacio.");

  const runId = new Date().toISOString().replace(/[:.]/g, "-");
  const outDir = path.dirname(outPath);
  const workRoot = path.resolve("./tmp", runId);
  await mkdir(outDir, { recursive: true });
  await mkdir(workRoot, { recursive: true });

  const audioPath = path.join(workRoot, "voice.mp3");
  console.log(`Escenas visuales: ${visualScenes.length}`);
  printEstimate(script, modelId);

  const sceneDir = path.resolve(sceneImageDir ?? path.join("assets", "scenes", path.basename(scriptPath, path.extname(scriptPath))));
  await ensureSceneImages({
    args,
    avatarPath,
    sceneDir,
    scriptPath,
    scenes: visualScenes
  });

  console.log("\nGenerando voz completa...");
  await generateElevenLabsAudio({
    apiKey,
    voiceId,
    modelId,
    text: script,
    outPath: audioPath,
    voiceSettings,
    languageCode: args.language ?? process.env.ELEVENLABS_LANGUAGE_CODE,
    seed: args.seed ?? process.env.ELEVENLABS_SEED
  });

  const duration = await getMediaDuration(audioPath);
  const totalChars = visualScenes.reduce((sum, scene) => sum + scene.length, 0) || 1;
  const clips = [];
  let allocated = 0;
  for (let index = 0; index < visualScenes.length; index += 1) {
    const segmentNo = index + 1;
    const scenePath = await findSceneImage(sceneDir, scriptPath, segmentNo);
    if (!scenePath) throw new Error(`Falta imagen de escena ${segmentNo} en ${sceneDir}`);

    const isLast = index === visualScenes.length - 1;
    const sceneDuration = isLast
      ? Math.max(0.5, duration - allocated)
      : Math.max(1.5, (visualScenes[index].length / totalChars) * duration);
    allocated += sceneDuration;

    const clipPath = path.join(workRoot, `scene-${String(segmentNo).padStart(3, "0")}.mp4`);
    if (engine === "ltx" || engine === "svd" || engine === "framepack") {
      console.log(`[${segmentNo}/${visualScenes.length}] Animando cuerpo/escena con ${engine.toUpperCase()} (${sceneDuration.toFixed(2)}s)...`);
      await makeLocalI2vClip({
        engine,
        imagePath: scenePath,
        outPath: clipPath,
        prompt: buildMotionPrompt(visualScenes[index], segmentNo, visualScenes.length),
        segmentNo,
        duration: sceneDuration,
        workdir: path.join(workRoot, `${engine}-${String(segmentNo).padStart(3, "0")}`),
        videoSize
      });
    } else {
      console.log(`[${segmentNo}/${visualScenes.length}] Montando escena cinematic (${sceneDuration.toFixed(2)}s)...`);
      await makeCinematicSilentClip(scenePath, clipPath, videoSize, segmentNo, sceneDuration);
    }
    clips.push(clipPath);
  }

  const silentPath = path.join(workRoot, "visuals.mp4");
  await concatVideos(clips, silentPath, workRoot);
  await muxAudio(silentPath, audioPath, outPath, videoSize, workRoot);

  if (!args.keep) {
    await rm(workRoot, { recursive: true, force: true });
  }

  console.log(`\nVideo final: ${outPath}`);
}

async function storyboard(args) {
  loadProjectConfig();
  const scriptPath = requiredArg(args.input ?? args.script ?? args._[0], "input");
  const script = await readRequiredText(scriptPath, "--script");
  const maxChars = Number(args["visual-chars"] ?? process.env.VISUAL_SCENE_CHARS ?? 160);
  const segments = splitVisualScenes(script, maxChars);
  if (segments.length === 0) throw new Error("El guion esta vacio.");

  const base = path.basename(scriptPath, path.extname(scriptPath));
  const outDir = path.resolve(args.out ?? path.join("assets", "storyboards", base));
  await mkdir(outDir, { recursive: true });

  const prompts = segments.map((text, index) => {
    const segmentNo = index + 1;
    return {
      file: `scene-${String(segmentNo).padStart(3, "0")}.png`,
      segment: segmentNo,
      text,
      prompt: buildScenePrompt(text, segmentNo, segments.length)
    };
  });

  await writeFile(path.join(outDir, "storyboard.json"), JSON.stringify(prompts, null, 2), "utf8");
  await writeFile(
    path.join(outDir, "prompts.txt"),
    prompts.map((item) => `# ${item.file}\n${item.prompt}\n`).join("\n"),
    "utf8"
  );

  console.log(`Storyboard generado: ${outDir}`);
  console.log("Genera esas imagenes con Nano Banana y guardalas con los nombres scene-001.png, scene-002.png, etc.");
}

async function generateScenes(args) {
  const scriptPath = requiredArg(args.input ?? args.script ?? args._[0], "input");
  const avatarPath = path.resolve(args.avatar ?? args._[1] ?? process.env.DEFAULT_AVATAR ?? "assets/mama-sage-base.jpeg");
  const script = await readRequiredText(scriptPath, "--script");
  const maxChars = Number(args["visual-chars"] ?? process.env.VISUAL_SCENE_CHARS ?? 160);
  const scenes = splitVisualScenes(script, maxChars);
  if (scenes.length === 0) throw new Error("El guion esta vacio.");
  const outDir = path.resolve(
    args.out ??
      args["scene-dir"] ??
      process.env.SCENE_IMAGE_DIR ??
      path.join("assets", "scenes", path.basename(scriptPath, path.extname(scriptPath)))
  );
  await mkdir(outDir, { recursive: true });
  await ensureSceneImages({ args, avatarPath, sceneDir: outDir, scriptPath, scenes, force: booleanSetting(args.force, undefined, false) });
  console.log(`Escenas listas: ${outDir}`);
}

async function ensureSceneImages({ args, avatarPath, sceneDir, scriptPath, scenes, force = false }) {
  await mkdir(sceneDir, { recursive: true });
  const apiKey = process.env.GEMINI_API_KEY;
  const autoGenerate = booleanSetting(args["generate-scenes"], process.env.AUTO_GENERATE_SCENES, true);

  for (let index = 0; index < scenes.length; index += 1) {
    const segmentNo = index + 1;
    const existing = await findSceneImage(sceneDir, scriptPath, segmentNo);
    if (existing && !force) continue;

    if (!autoGenerate) {
      console.log(`[${segmentNo}/${scenes.length}] Falta scene-${String(segmentNo).padStart(3, "0")}.png; auto-generacion desactivada.`);
      continue;
    }
    if (!apiKey) {
      throw new Error("Falta GEMINI_API_KEY en .env para generar escenas con Nano Banana.");
    }

    const prompt = buildScenePrompt(scenes[index], segmentNo, scenes.length);
    const outPath = path.join(sceneDir, `scene-${String(segmentNo).padStart(3, "0")}.png`);
    console.log(`[${segmentNo}/${scenes.length}] Generando escena con Nano Banana...`);
    await generateNanoBananaImage({ apiKey, prompt, referenceImagePath: avatarPath, outPath });
  }
}

async function generateNanoBananaImage({ apiKey, prompt, referenceImagePath, outPath }) {
  const models = uniqueList([
    process.env.NANO_BANANA_MODEL,
    "gemini-3-pro-image-preview",
    "gemini-3.1-flash-image-preview",
    "gemini-2.5-flash-image"
  ].filter(Boolean));

  const imageBytes = await readFile(referenceImagePath);
  const mimeType = mimeTypeForPath(referenceImagePath);
  const parts = [
    { text: `${prompt}\n\nUse the attached reference image only to preserve Mama Sage's character identity, face, age, wardrobe feeling, and warm presence. Do not copy the exact pose; create the requested scene with natural hands and environment.` },
    {
      inline_data: {
        mime_type: mimeType,
        data: imageBytes.toString("base64")
      }
    }
  ];

  let lastError = null;
  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "x-goog-api-key": apiKey,
          "content-type": "application/json"
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: { responseModalities: ["TEXT", "IMAGE"] }
        })
      });

      const body = await response.text();
      if (!response.ok) {
        lastError = new Error(`Gemini/Nano Banana fallo (${response.status}) con ${model}: ${body}`);
        continue;
      }

      const json = JSON.parse(body);
      const responseParts = json.candidates?.[0]?.content?.parts ?? [];
      const imagePart = responseParts.find((part) => part.inlineData?.data || part.inline_data?.data);
      const inlineData = imagePart?.inlineData ?? imagePart?.inline_data;
      if (!inlineData?.data) {
        lastError = new Error(`Gemini/Nano Banana no devolvio imagen con ${model}: ${body}`);
        continue;
      }

      await writeFile(outPath, Buffer.from(inlineData.data, "base64"));
      return;
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError ?? new Error("Gemini/Nano Banana no pudo generar la imagen.");
}

async function generateElevenLabsAudio({
  apiKey,
  voiceId,
  modelId,
  text,
  outPath,
  voiceSettings,
  previousText,
  nextText,
  languageCode,
  seed
}) {
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`;
  const body = {
    text,
    model_id: modelId,
    voice_settings: voiceSettings
  };

  if (previousText) body.previous_text = previousText;
  if (nextText) body.next_text = nextText;
  if (languageCode) body.language_code = languageCode;
  if (seed) body.seed = Number(seed);

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "xi-api-key": apiKey,
      "content-type": "application/json",
      accept: "audio/mpeg"
    },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`ElevenLabs fallo (${response.status}): ${body}`);
  }

  const bytes = Buffer.from(await response.arrayBuffer());
  await writeFile(outPath, bytes);
}

async function renderAvatarSegment({ engine, imagePath, audioPath, textPath, outPath, segmentNo, workdir, videoSize }) {
  if (engine === "cinematic") {
    await makeCinematicVideo(imagePath, audioPath, outPath, videoSize, segmentNo);
    return;
  }

  const template = process.env.AVATAR_COMMAND;
  if (template) {
    const command = fillTemplate(template, {
      image: imagePath,
      audio: audioPath,
      out: outPath,
      text: textPath,
      segment: String(segmentNo),
      workdir
    });

    await runShell(command, { cwd: process.cwd() });
    return;
  }

  if (engine !== "custom") {
    throw new Error(`Falta AVATAR_COMMAND para ejecutar el motor '${engine}'.`);
  }

  await makeFallbackVideo(imagePath, audioPath, outPath, videoSize);
}

async function makeCinematicVideo(imagePath, audioPath, outPath, videoSize, segmentNo) {
  const ffmpeg = process.env.FFMPEG_BIN ?? "ffmpeg";
  const [width, height] = parseVideoSize(videoSize);
  const duration = await getMediaDuration(audioPath);
  await makeCinematicSilentClip(imagePath, outPath, videoSize, segmentNo, duration, audioPath);
}

async function makeCinematicSilentClip(imagePath, outPath, videoSize, segmentNo, duration, audioPath = null) {
  const ffmpeg = process.env.FFMPEG_BIN ?? "ffmpeg";
  const [width, height] = parseVideoSize(videoSize);
  const fps = 30;
  const frames = Math.max(1, Math.ceil(duration * fps));
  const direction = segmentNo % 3;
  const x = direction === 0 ? "0" : direction === 1 ? "iw-(iw/zoom)" : "iw/2-(iw/zoom/2)";
  const y = direction === 0 ? "ih/2-(ih/zoom/2)" : direction === 1 ? "ih/2-(ih/zoom/2)" : "0";

  const command = [
    "-y",
    "-loop",
    "1",
    "-framerate",
    String(fps),
    "-i",
    imagePath
  ];
  if (audioPath) {
    command.push("-i", audioPath);
  }
  command.push(
    "-vf",
    `scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase,crop=${width * 2}:${height * 2},zoompan=z='min(zoom+0.00065,1.08)':x='${x}':y='${y}':d=${frames}:s=${width}x${height}:fps=${fps},format=yuv420p`,
    "-t",
    String(duration),
    "-c:v",
    "libx264",
    "-preset",
    "slow",
    "-crf",
    "18"
  );
  if (audioPath) {
    command.push("-c:a", "aac", "-b:a", "192k", "-shortest");
  } else {
    command.push("-an");
  }
  command.push("-movflags", "+faststart", outPath);
  await run(ffmpeg, command);
}

async function makeLocalI2vClip({ engine, imagePath, outPath, prompt, segmentNo, duration, workdir, videoSize }) {
  const commandEnv = {
    framepack: "FRAMEPACK_COMMAND",
    ltx: "LTX_COMMAND",
    svd: "SVD_COMMAND"
  }[engine];
  const template = process.env[commandEnv];
  if (!template) {
    throw new Error(`Falta ${commandEnv} en .env.`);
  }
  await mkdir(workdir, { recursive: true });
  const [masterWidth, masterHeight] = parseVideoSize(videoSize);
  const prefix = {
    framepack: "FRAMEPACK",
    ltx: "LTX",
    svd: "SVD"
  }[engine];
  const width = Number(process.env[`${prefix}_WIDTH`] ?? 512);
  const height = Number(process.env[`${prefix}_HEIGHT`] ?? 896);
  const fps = Number(process.env[`${prefix}_FPS`] ?? 24);
  const maxFrames = Number(process.env[`${prefix}_MAX_FRAMES`] ?? 97);
  const targetFrames = Math.max(17, Math.min(maxFrames, Math.round(duration * fps)));
  const frames = engine === "svd" || engine === "framepack" ? Math.min(maxFrames, targetFrames) : frameCount8nPlus1(targetFrames);
  const seed = Number(process.env[`${prefix}_SEED`] ?? 171198) + segmentNo;
  const rawPath = path.join(workdir, `${engine}-raw.mp4`);
  const seconds = engine === "framepack"
    ? String(Number(process.env.FRAMEPACK_SECONDS ?? Math.min(Math.max(duration, 2), 5)))
    : String(duration);
  const steps = process.env[`${prefix}_STEPS`] ?? "";
  const preserveGb = process.env[`${prefix}_PRESERVE_GB`] ?? "";
  const crf = process.env[`${prefix}_CRF`] ?? "";

  const command = fillTemplate(template, {
    image: imagePath,
    out: rawPath,
    prompt,
    segment: String(segmentNo),
    workdir,
    width: String(width),
    height: String(height),
    master_width: String(masterWidth),
    master_height: String(masterHeight),
    fps: String(fps),
    frames: String(frames),
    seconds,
    steps,
    preserve_gb: preserveGb,
    crf,
    seed: String(seed)
  });

  await runShell(command, { cwd: process.cwd() });
  await assertFile(rawPath, `${engine.toUpperCase()} no genero el video esperado: ${rawPath}`);
  await fitClipToDuration(rawPath, outPath, duration, videoSize);
}

async function fitClipToDuration(inputPath, outPath, duration, videoSize) {
  const ffmpeg = process.env.FFMPEG_BIN ?? "ffmpeg";
  const [width, height] = parseVideoSize(videoSize);
  await run(ffmpeg, [
    "-y",
    "-stream_loop",
    "-1",
    "-i",
    inputPath,
    "-t",
    String(duration),
    "-vf",
    `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},format=yuv420p`,
    "-an",
    "-c:v",
    "libx264",
    "-preset",
    "slow",
    "-crf",
    "18",
    "-movflags",
    "+faststart",
    outPath
  ]);
}

async function makeFallbackVideo(imagePath, audioPath, outPath, videoSize) {
  const ffmpeg = process.env.FFMPEG_BIN ?? "ffmpeg";
  const [width, height] = parseVideoSize(videoSize);
  await run(ffmpeg, [
    "-y",
    "-loop",
    "1",
    "-i",
    imagePath,
    "-i",
    audioPath,
    "-vf",
    `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},format=yuv420p`,
    "-c:v",
    "libx264",
    "-c:a",
    "aac",
    "-shortest",
    outPath
  ]);
}

async function burnSubtitles(inputPath, subtitlePath, outPath, workRoot) {
  const ffmpeg = process.env.FFMPEG_BIN ?? "ffmpeg";
  const tmpOut = inputPath === outPath ? path.join(workRoot, "subtitled.mp4") : outPath;
  await run(
    ffmpeg,
    [
      "-y",
      "-i",
      inputPath,
      "-vf",
      `ass=${path.basename(subtitlePath)}`,
      "-c:v",
      "libx264",
      "-c:a",
      "copy",
      "-movflags",
      "+faststart",
      tmpOut
    ],
    { cwd: workRoot }
  );
  if (tmpOut !== outPath) {
    await rm(outPath, { force: true });
    await renameFile(tmpOut, outPath);
  }
}

async function masterFinalVideo(inputPath, outPath, videoSize, workRoot) {
  const ffmpeg = process.env.FFMPEG_BIN ?? "ffmpeg";
  const [width, height] = parseVideoSize(videoSize);
  const tmpOut = inputPath === outPath ? path.join(workRoot, "master.mp4") : outPath;
  await run(ffmpeg, [
    "-y",
    "-i",
    inputPath,
    "-vf",
    `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},format=yuv420p`,
    "-c:v",
    "libx264",
    "-preset",
    "slow",
    "-crf",
    "18",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-movflags",
    "+faststart",
    tmpOut
  ]);
  if (tmpOut !== outPath) {
    await rm(outPath, { force: true });
    await renameFile(tmpOut, outPath);
  }
}

async function getMediaDuration(filePath) {
  const ffprobe = process.env.FFPROBE_BIN ?? "ffprobe";
  const output = await capture(ffprobe, [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    filePath
  ]);
  const duration = Number(output.trim());
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  return duration;
}

async function extractLastFrame(videoPath, framePath) {
  const ffmpeg = process.env.FFMPEG_BIN ?? "ffmpeg";
  await run(ffmpeg, [
    "-y",
    "-sseof",
    "-0.05",
    "-i",
    videoPath,
    "-update",
    "1",
    "-q:v",
    "2",
    framePath
  ]);
}

async function concatVideos(videos, outPath, workRoot) {
  const listPath = path.join(workRoot, "concat.txt");
  const content = videos.map((video) => `file '${video.replaceAll("'", "'\\''")}'`).join("\n");
  await writeFile(listPath, content, "utf8");

  const ffmpeg = process.env.FFMPEG_BIN ?? "ffmpeg";
  await run(ffmpeg, ["-y", "-f", "concat", "-safe", "0", "-i", listPath, "-c", "copy", outPath]);
}

async function muxAudio(videoPath, audioPath, outPath, videoSize, workRoot) {
  const ffmpeg = process.env.FFMPEG_BIN ?? "ffmpeg";
  const [width, height] = parseVideoSize(videoSize);
  const tmpOut = path.join(workRoot, "muxed.mp4");
  await run(ffmpeg, [
    "-y",
    "-i",
    videoPath,
    "-i",
    audioPath,
    "-vf",
    `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},format=yuv420p`,
    "-map",
    "0:v:0",
    "-map",
    "1:a:0",
    "-c:v",
    "libx264",
    "-preset",
    "slow",
    "-crf",
    "18",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-shortest",
    "-movflags",
    "+faststart",
    tmpOut
  ]);
  await rm(outPath, { force: true });
  await renameFile(tmpOut, outPath);
}

function splitVisualScenes(script, maxChars) {
  const clean = stripSpeechMarkup(script).replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map((item) => item.trim()).filter(Boolean) ?? [clean];
  const scenes = [];
  let current = "";

  for (const sentence of sentences) {
    if ((current + " " + sentence).trim().length <= maxChars) {
      current = (current + " " + sentence).trim();
      continue;
    }
    if (current) scenes.push(current);
    if (sentence.length <= maxChars) {
      current = sentence;
    } else {
      scenes.push(...hardSplit(sentence, maxChars));
      current = "";
    }
  }

  if (current) scenes.push(current);
  return scenes;
}

async function findSceneImage(sceneImageDir, scriptPath, segmentNo) {
  const dirs = [];
  if (sceneImageDir) dirs.push(path.resolve(sceneImageDir));
  const base = path.basename(scriptPath, path.extname(scriptPath));
  dirs.push(path.resolve("assets", "scenes", base));

  const names = [
    `scene-${String(segmentNo).padStart(3, "0")}`,
    `segment-${String(segmentNo).padStart(3, "0")}`,
    String(segmentNo).padStart(3, "0")
  ];
  const extensions = [".png", ".jpg", ".jpeg", ".webp"];

  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const name of names) {
      for (const extension of extensions) {
        const candidate = path.join(dir, `${name}${extension}`);
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

function buildScenePrompt(text, segmentNo, totalSegments) {
  const cleanText = stripSpeechMarkup(text);
  return [
    "Use case: illustration-story",
    "Asset type: vertical video keyframe, 9:16.",
    `Primary request: create scene ${segmentNo} of ${totalSegments} for this narration: \"${cleanText}\"`,
    "Subject: Mama Sage, the exact same older woman from the attached reference image: warm dark-brown skin, rounded kind face, expressive brown eyes, voluminous natural gray afro with a distinctive lighter curl near the forehead, small earrings, patterned brown blouse, muted green apron, gentle grandmother presence. Preserve her facial identity, age, hair shape, skin tone, wardrobe feeling, and body type across every scene.",
    "Scene/backdrop: choose a concrete environment that supports the narration, with visible depth and practical objects, not a generic studio background.",
    "Style/medium: photorealistic cinematic still frame, polished premium social video keyframe, detailed real skin, fabric, hands, herbs, steam, and environment; not cartoon, not painterly.",
    "Composition/framing: vertical portrait frame, waist-up or medium shot unless the scene clearly needs a close-up; leave clean headroom and avoid cropping fingers.",
    "Lighting/mood: warm, compassionate, dramatic but believable lighting.",
    "Constraints: same exact character identity in every image, same hair and face, natural hands visible when useful, no subtitles, no text, no watermark, no logo, no distorted hands, no extra characters unless the narration requires them.",
    "Avoid: changing ethnicity, changing hairstyle, changing face shape, younger appearance, uncanny face, melted fingers, warped jewelry, low-resolution texture, over-smoothed plastic skin, illustration/comic look."
  ].join("\n");
}

function buildMotionPrompt(text, segmentNo, totalSegments) {
  const cleanText = stripSpeechMarkup(text);
  return [
    `Scene ${segmentNo} of ${totalSegments}.`,
    `Narration beat: ${cleanText}`,
    "Animate the exact woman in the reference frame as a real person, preserving face, hair, skin tone, clothing, apron, body shape, and environment.",
    "Natural full-body and upper-body motion: subtle breathing, shoulders shifting, hands moving realistically, fingers adjusting objects, eyes blinking, gentle head turns, calm grandmother gestures.",
    "If she is holding herbs, a cup, lid, jar, or kettle, animate that action physically and gently.",
    "Keep the camera stable with a small cinematic handheld drift, no sudden cuts, no morphing, no identity changes.",
    "Photorealistic motion, coherent hands, coherent steam and fabric, warm kitchen lighting."
  ].join(" ");
}

function frameCount8nPlus1(value) {
  const safe = Math.max(9, Math.round(value));
  return Math.max(9, Math.floor((safe - 1) / 8) * 8 + 1);
}

function mimeTypeForPath(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  if (extension === ".png") return "image/png";
  if (extension === ".webp") return "image/webp";
  return "image/jpeg";
}

function uniqueList(items) {
  return [...new Set(items)];
}

function splitScript(script, maxChars) {
  const paragraphs = script
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);

  const chunks = [];
  let current = "";

  for (const paragraph of paragraphs.length ? paragraphs : [script.trim()]) {
    const sentences = paragraph.includes("<")
      ? [paragraph]
      : paragraph.match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? [paragraph];
    for (const sentence of sentences.map((item) => item.trim()).filter(Boolean)) {
      if ((current + " " + sentence).trim().length <= maxChars) {
        current = (current + " " + sentence).trim();
        continue;
      }
      if (current) chunks.push(current);
      if (sentence.length <= maxChars) {
        current = sentence;
      } else {
        chunks.push(...hardSplit(sentence, maxChars));
        current = "";
      }
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

function buildAssSubtitles(segments, style = {}) {
  const font = style.font ?? "Georgia";
  const fontSize = style.fontSize ?? 64;
  const primaryColor = style.primaryColor ?? "&HF4EDD8&";
  const outlineColor = style.outlineColor ?? "&H1A2E4A&";
  const backColor = style.backColor ?? "&H000000&";
  const outline = style.outline ?? 4;
  const shadow = style.shadow ?? 1;
  const marginV = style.marginV ?? 132;
  const cues = [];

  for (const segment of segments) {
    cues.push(...makeSubtitleCues(segment.text, segment.start, segment.duration));
  }

  return `[Script Info]
ScriptType: v4.00+
WrapStyle: 0
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding
Style: Default,${font},${fontSize},${primaryColor},&H000000FF&,${outlineColor},${backColor},-1,0,0,0,100,100,0,0,1,${outline},${shadow},2,80,80,${marginV},1

[Events]
Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text
${cues.map((cue) => `Dialogue: 0,${formatAssTime(cue.start)},${formatAssTime(cue.end)},Default,,0,0,0,,${escapeAss(cue.text)}`).join("\n")}
`;
}

function makeSubtitleCues(text, start, duration) {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (words.length === 0 || duration <= 0) return [];

  const groups = [];
  for (let index = 0; index < words.length; index += 6) {
    groups.push(words.slice(index, index + 6).join(" "));
  }

  const totalChars = groups.reduce((sum, group) => sum + group.length, 0) || 1;
  const cues = [];
  let cursor = start;

  for (const group of groups) {
    const share = Math.max(1.15, (group.length / totalChars) * duration);
    const end = Math.min(start + duration, cursor + share);
    cues.push({ start: cursor, end, text: group });
    cursor = end;
  }

  return cues;
}

function stripSpeechMarkup(text) {
  return text
    .replace(/<break[^>]*\/?>/gi, " ")
    .replace(/<\/?(prosody|emphasis)[^>]*>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeAss(text) {
  return text.replace(/[{}]/g, "").replace(/\n/g, "\\N");
}

function formatAssTime(seconds) {
  const safe = Math.max(0, seconds);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const centis = Math.floor((safe - Math.floor(safe)) * 100);
  return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(centis).padStart(2, "0")}`;
}

function parseVideoSize(value) {
  const match = String(value).match(/^(\d+)x(\d+)$/);
  if (!match) return [1080, 1920];
  return [Number(match[1]), Number(match[2])];
}

function defaultOutputPath(scriptPath, outDir) {
  const base = path.basename(scriptPath, path.extname(scriptPath));
  const slug = base
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return path.join(outDir, `${slug || "mama-sage-video"}.mp4`);
}

function loadProjectConfig() {
  const configPath = path.resolve("config/mama-sage.json");
  if (!existsSync(configPath)) return {};
  return JSON.parse(readFileSync(configPath, "utf8"));
}

function hardSplit(text, maxChars) {
  const words = text.split(/\s+/);
  const chunks = [];
  let current = "";

  for (const word of words) {
    if ((current + " " + word).trim().length <= maxChars) {
      current = (current + " " + word).trim();
    } else {
      if (current) chunks.push(current);
      current = word;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

function getVoicePreset(args) {
  const presetName = args.preset ?? process.env.VOICE_PRESET ?? "mama_celestine";
  return VOICE_PRESETS[presetName] ?? VOICE_PRESETS.mama_celestine;
}

function buildVoiceSettings(args, preset) {
  return {
    stability: numberSetting(args.stability, process.env.ELEVENLABS_STABILITY, preset.stability),
    similarity_boost: numberSetting(args.similarity, process.env.ELEVENLABS_SIMILARITY_BOOST, preset.similarityBoost),
    style: numberSetting(args.style, process.env.ELEVENLABS_STYLE, preset.style),
    speed: numberSetting(args.speed, process.env.ELEVENLABS_SPEED, preset.speed),
    use_speaker_boost: booleanSetting(args["speaker-boost"], process.env.ELEVENLABS_SPEAKER_BOOST, preset.speakerBoost)
  };
}

function numberSetting(cliValue, envValue, fallback) {
  const value = cliValue ?? envValue;
  if (value === undefined || value === "") return fallback;
  return Number(value);
}

function booleanSetting(cliValue, envValue, fallback) {
  const value = cliValue ?? envValue;
  if (value === undefined || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(String(value).toLowerCase());
}

function printEstimate(script, model) {
  const chars = script.length;
  const price = PRICES_PER_1K[model] ?? PRICES_PER_1K.eleven_flash_v2_5;
  const estimated = (chars / 1000) * price;
  console.log(`Caracteres: ${chars}`);
  console.log(`Modelo: ${model}`);
  console.log(`Coste TTS estimado: $${estimated.toFixed(4)} USD`);
  console.log("Coste visual estimado: $0 si el motor se ejecuta localmente.");
}

function fillTemplate(template, values) {
  return template.replace(/\{(\w+)\}/g, (match, key) => {
    if (!(key in values)) return match;
    return quote(values[key]);
  });
}

function quote(value) {
  return `"${String(value).replaceAll('"', '\\"')}"`;
}

async function runShell(command, options = {}) {
  const shell = process.platform === "win32" ? "powershell.exe" : "sh";
  const args = process.platform === "win32" ? ["-NoProfile", "-Command", command] : ["-lc", command];
  await run(shell, args, options);
}

async function run(command, args, options = {}) {
  await new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit", ...options });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} termino con codigo ${code}`));
    });
  });
}

async function capture(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(`${command} termino con codigo ${code}: ${stderr}`));
    });
  });
}

async function assertFile(filePath, message) {
  try {
    const info = await stat(filePath);
    if (info.size > 0) return;
  } catch {
    // handled below
  }
  throw new Error(message);
}

async function readRequiredText(filePath, label) {
  const resolved = path.resolve(requiredArg(filePath, label));
  return readFile(resolved, "utf8");
}

function requiredArg(value, label) {
  if (!value) throw new Error(`Falta ${label}.`);
  return value;
}

function parseArgs(rawArgs) {
  const args = { _: [] };
  for (let index = 0; index < rawArgs.length; index += 1) {
    const item = rawArgs[index];
    if (!item.startsWith("--")) {
      args._.push(item);
      continue;
    }
    const key = item.slice(2);
    const next = rawArgs[index + 1];
    if (!next || next.startsWith("--")) {
      args[key] = true;
    } else {
      args[key] = next;
      index += 1;
    }
  }
  return args;
}

function loadDotEnv() {
  const envPath = path.resolve(".env");
  if (!existsSync(envPath)) return;
  const raw = readFileSyncSafe(envPath);
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const equals = trimmed.indexOf("=");
    if (equals === -1) continue;
    const key = trimmed.slice(0, equals).trim();
    const value = trimmed.slice(equals + 1).trim().replace(/^["']|["']$/g, "");
    if (!(key in process.env)) process.env[key] = value;
  }
}

function readFileSyncSafe(filePath) {
  return readFileSync(filePath, "utf8");
}

function printHelp() {
  console.log(`Uso:
  npm run estimate -- ./guion.txt eleven_flash_v2_5
  npm run storyboard -- ./guion.txt
  npm run generate-scenes -- ./guion.txt
  npm run video -- ./guion.txt
  npm run generate -- ./guion.txt ./avatar.png ./outputs/final.mp4

Tambien funciona directo con node:
  node src/cli.js estimate --input ./guion.txt --model eleven_flash_v2_5
  node src/cli.js generate --input ./guion.txt --avatar ./avatar.png --out ./outputs/final.mp4

Opciones:
  --voice VOICE_ID
  --model MODEL_ID
  --preset mama_celestine
  --max-chars 2500
  --stability 0.62
  --similarity 0.78
  --style 0.40
  --speaker-boost true
  --engine custom
  --scene-dir assets/scenes/guion-01
  --subtitles true
  --keep
`);
}
