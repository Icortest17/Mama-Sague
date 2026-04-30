import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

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

async function main() {
  await loadEnv();
  const scriptPath = path.resolve(process.argv[2] ?? "Guiones/guion-02.txt");
  const outPath = path.resolve(process.argv[3] ?? "tmp/voice.mp3");
  const text = await readFile(scriptPath, "utf8");
  const preset = VOICE_PRESETS[process.env.VOICE_PRESET] ?? VOICE_PRESETS.mama_celestine;
  const apiKey = process.env.ELEVENLABS_API_KEY;
  const voiceId = process.env.ELEVENLABS_VOICE_ID;
  const modelId = process.env.ELEVENLABS_MODEL_ID || preset.model;
  if (!apiKey) throw new Error("Falta ELEVENLABS_API_KEY en .env.");
  if (!voiceId) throw new Error("Falta ELEVENLABS_VOICE_ID en .env.");

  const body = {
    text,
    model_id: modelId,
    voice_settings: {
      stability: Number(process.env.ELEVENLABS_STABILITY ?? preset.stability),
      similarity_boost: Number(process.env.ELEVENLABS_SIMILARITY_BOOST ?? preset.similarityBoost),
      style: Number(process.env.ELEVENLABS_STYLE ?? preset.style),
      speed: Number(process.env.ELEVENLABS_SPEED ?? preset.speed),
      use_speaker_boost: String(process.env.ELEVENLABS_SPEAKER_BOOST ?? preset.speakerBoost) === "true"
    }
  };
  if (process.env.ELEVENLABS_LANGUAGE_CODE) body.language_code = process.env.ELEVENLABS_LANGUAGE_CODE;
  if (process.env.ELEVENLABS_SEED) body.seed = Number(process.env.ELEVENLABS_SEED);

  const response = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`,
    {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "content-type": "application/json",
        accept: "audio/mpeg"
      },
      body: JSON.stringify(body)
    }
  );

  if (!response.ok) {
    throw new Error(`ElevenLabs fallo (${response.status}): ${await response.text()}`);
  }
  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, Buffer.from(await response.arrayBuffer()));
  console.log(`Audio ElevenLabs: ${outPath}`);
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
