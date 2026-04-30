import argparse
from pathlib import Path

import torch
from diffusers import StableVideoDiffusionPipeline
from diffusers.utils import export_to_video, load_image


def fit_image(image, width, height):
    image = image.convert("RGB")
    src_w, src_h = image.size
    src_ratio = src_w / src_h
    dst_ratio = width / height
    if src_ratio > dst_ratio:
        new_w = int(src_h * dst_ratio)
        left = (src_w - new_w) // 2
        image = image.crop((left, 0, left + new_w, src_h))
    else:
        new_h = int(src_w / dst_ratio)
        top = (src_h - new_h) // 2
        image = image.crop((0, top, src_w, top + new_h))
    return image.resize((width, height))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--image", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--width", type=int, default=576)
    parser.add_argument("--height", type=int, default=1024)
    parser.add_argument("--frames", type=int, default=25)
    parser.add_argument("--fps", type=int, default=7)
    parser.add_argument("--seed", type=int, default=171198)
    parser.add_argument("--motion-bucket-id", type=int, default=96)
    parser.add_argument("--noise-aug-strength", type=float, default=0.04)
    parser.add_argument("--model", default="stabilityai/stable-video-diffusion-img2vid-xt-1-1")
    args = parser.parse_args()

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)

    pipe = StableVideoDiffusionPipeline.from_pretrained(
        args.model,
        torch_dtype=torch.float16,
        variant="fp16",
    )
    pipe.enable_model_cpu_offload()
    pipe.unet.enable_forward_chunking()

    image = fit_image(load_image(args.image), args.width, args.height)
    generator = torch.Generator(device="cuda").manual_seed(args.seed)

    result = pipe(
        image,
        width=args.width,
        height=args.height,
        num_frames=args.frames,
        decode_chunk_size=4,
        motion_bucket_id=args.motion_bucket_id,
        noise_aug_strength=args.noise_aug_strength,
        generator=generator,
    )
    export_to_video(result.frames[0], str(out), fps=args.fps)


if __name__ == "__main__":
    main()
