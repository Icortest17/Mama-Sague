import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fal } from "@fal-ai/client";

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
  const envPath = path.resolve(".env");
  const env = parseEnv(await readFile(envPath, "utf8"));
  for (const [key, value] of Object.entries(env)) {
    if (!process.env[key]) process.env[key] = value;
  }
}

async function main() {
  await loadEnv();
  const imagePath = path.resolve(process.argv[2] ?? "assets/scenes/guion-01/scene-001.png");
  const outPath = path.resolve(process.argv[3] ?? "tmp/fal-hailuo-test.mp4");
  const model = process.env.FAL_I2V_MODEL ?? "fal-ai/minimax/hailuo-2.3-fast/standard/image-to-video";
  const prompt = process.env.FAL_I2V_TEST_PROMPT ??
    "A warm elderly herbalist woman speaks gently to camera in a cozy natural kitchen garden. Subtle facial expression, natural breathing, soft hand movement near the chest, stable identity, stable clothing, vertical social video, realistic motion, no sudden camera cut.";

  if (!process.env.FAL_KEY) {
    throw new Error("Falta FAL_KEY en .env.");
  }

  fal.config({ credentials: process.env.FAL_KEY });

  const image = await readFile(imagePath);
  const imageUrl = `data:image/png;base64,${image.toString("base64")}`;

  console.log(`Modelo fal: ${model}`);
  console.log(`Imagen: ${imagePath}`);
  console.log("Duracion: 6s");

  const start = Date.now();
  const result = await fal.subscribe(model, {
    input: {
      prompt,
      prompt_optimizer: true,
      image_url: imageUrl,
      duration: "6"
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
  if (!response.ok) throw new Error(`No pude descargar el video fal: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, bytes);

  const seconds = ((Date.now() - start) / 1000).toFixed(2);
  console.log(`Request ID: ${result.requestId}`);
  console.log(`Tiempo: ${seconds}s`);
  console.log(`Salida: ${outPath}`);
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
