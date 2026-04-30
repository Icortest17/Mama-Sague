import React from "react";
import { AbsoluteFill, Composition, OffthreadVideo, registerRoot, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

const defaultCaptions = [
  { start: 0, end: 180, text: "if you don't want parasites" }
];

function currentCaption(captions, frame) {
  return captions.find((caption) => frame >= caption.start && frame < caption.end) ?? null;
}

function CaptionedVideo({ videoSrc, captions = defaultCaptions }) {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const caption = currentCaption(captions, frame);
  const fontSize = Math.round(width * 0.07);
  const stroke = Math.max(4, Math.round(width * 0.007));

  const src = /^https?:\/\//i.test(videoSrc) ? videoSrc : staticFile(videoSrc);

  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      <OffthreadVideo src={src} style={{ width, height, objectFit: "cover" }} />
      {caption ? (
        <div
          style={{
            position: "absolute",
            top: Math.round(height * 0.455),
            left: "50%",
            transform: "translateX(-50%)",
            width: "88%",
            textAlign: "center",
            color: "white",
            fontFamily: "Arial, Helvetica, sans-serif",
            fontSize,
            fontWeight: 800,
            lineHeight: 1.08,
            letterSpacing: 0,
            WebkitTextStroke: `${stroke}px black`,
            paintOrder: "stroke fill",
            textShadow: "0 2px 0 #000, 0 0 8px #000",
            whiteSpace: "normal",
            textTransform: caption.uppercase ? "uppercase" : "none"
          }}
        >
          {caption.text}
        </div>
      ) : null}
    </AbsoluteFill>
  );
}

function RemotionRoot() {
  return (
    <Composition
      id="CaptionedVideo"
      component={CaptionedVideo}
      durationInFrames={180}
      fps={30}
      width={768}
      height={1376}
      defaultProps={{
        videoSrc: "",
        captions: defaultCaptions
      }}
      calculateMetadata={({ props }) => ({
        durationInFrames: props.durationInFrames ?? 180,
        fps: props.fps ?? 30,
        width: props.width ?? 768,
        height: props.height ?? 1376
      })}
    />
  );
}

registerRoot(RemotionRoot);
