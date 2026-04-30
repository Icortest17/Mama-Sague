import { bundle } from "@remotion/bundler";
import { getCompositions, renderMedia } from "@remotion/renderer";
import path from "node:path";
import { copyFile, mkdir } from "node:fs/promises";

async function main() {
  const input = path.resolve(process.argv[2] ?? "tmp/fal-hailuo-test.mp4");
  const output = path.resolve(process.argv[3] ?? "outputs/fal-hailuo-test-subtitled.mp4");
  const text = process.argv[4] ?? "if you don't want parasites";
  const width = Number(process.argv[5] ?? 768);
  const height = Number(process.argv[6] ?? 1376);
  const fps = 30;
  const durationInFrames = Number(process.argv[7] ?? 176);
  const publicDir = path.resolve("public");
  const publicVideoName = "__remotion-input.mp4";
  await mkdir(publicDir, { recursive: true });
  await copyFile(input, path.join(publicDir, publicVideoName));

  const inputProps = {
    videoSrc: publicVideoName,
    width,
    height,
    fps,
    durationInFrames,
    captions: [{ start: 0, end: durationInFrames, text }]
  };

  const serveUrl = await bundle({
    entryPoint: path.resolve("src/remotion-entry.jsx")
  });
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

  console.log(`Remotion output: ${output}`);
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
