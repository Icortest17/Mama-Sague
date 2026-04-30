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

function mimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  return "image/jpeg";
}

async function main() {
  await loadEnv();
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("Falta GEMINI_API_KEY en .env.");

  const referencePath = path.resolve(process.argv[2] ?? "assets/mama-sage-base.jpeg");
  const outPath = path.resolve(process.argv[3] ?? "assets/scenes/guion-01-speaking/scene-001.png");
  const scriptPath = process.argv[4] ? path.resolve(process.argv[4]) : null;
  const scriptText = scriptPath ? await readFile(scriptPath, "utf8") : "";
  const topicHint = scriptText
    ? `The visual topic should naturally match this script without showing unsafe instructions or text: ${scriptText.slice(0, 700)}`
    : "The setting should match a bedtime herbal remedy about boiling spearmint leaves and drinking it warm before bed.";
  const model = process.env.NANO_BANANA_MODEL || "gemini-3-pro-image-preview";
  const referenceBytes = await readFile(referencePath);
  const prompt = [
    "Create a photorealistic vertical 9:16 social video keyframe.",
    "Subject: Mama Sage, the exact same older woman from the attached reference image. Preserve her face, age, warm dark-brown skin, natural gray afro with the distinctive lighter curl, gentle eyes, earrings, blouse/apron feeling, body type, and calm grandmother presence.",
    "Scene: a natural home herbal garden porch at dusk, with simple rustic details in the background. Make it feel like a real phone video, not a studio.",
    topicHint,
    "Composition: medium shot, head and torso visible, hands visible near her lap or chest making only small simple conversational gestures. She faces the camera directly as if speaking to the viewer.",
    "Do not put objects in her hands. Do not show her touching leaves, cups, jars, kettles, herbs, or tools. Keep the plants, porch, and background stable and coherent.",
    "Motion-readiness: clean mouth area, natural closed relaxed lips, symmetrical face, no teeth showing, no exaggerated expression, no distorted fingers.",
    "Environment: warm natural dusk light, porch or garden-room depth, relevant plants or kitchen-garden details visible but not being handled. Include a very subtle United States flag detail in the background, small and slightly out of focus, like a tiny porch decoration, muted cloth tag, or distant wall accent. It must not dominate the frame.",
    "Style: realistic phone-shot creator video, natural skin texture, believable hands, stable identity, no text, no subtitles, no watermark, no logo, no extra people.",
    "Avoid: holding objects, pouring, stirring, manipulating leaves, farm-field crop rows, warped teeth, open mouth, melted hands, changing ethnicity, changing hairstyle, cartoon or illustration look."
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
  if (!data) throw new Error("Gemini no devolvio imagen.");

  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, Buffer.from(data, "base64"));
  console.log(`Speaking still: ${outPath}`);
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
