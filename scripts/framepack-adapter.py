import argparse
import os
import shutil
import sys
from pathlib import Path

import numpy as np
from PIL import Image


def parse_args():
    parser = argparse.ArgumentParser(description="Generate an image-to-video clip with local FramePack.")
    parser.add_argument("--image", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--prompt", required=True)
    parser.add_argument("--workdir", required=True)
    parser.add_argument("--seconds", type=float, default=3.0)
    parser.add_argument("--seed", type=int, default=171199)
    parser.add_argument("--steps", type=int, default=25)
    parser.add_argument("--preserve-gb", type=float, default=7.0)
    parser.add_argument("--crf", type=int, default=16)
    parser.add_argument("--teacache", action=argparse.BooleanOptionalAction, default=True)
    return parser.parse_args()


def main():
    args = parse_args()
    repo_root = Path(__file__).resolve().parents[1]
    framepack_dir = repo_root / "tools" / "FramePack"
    image_path = Path(args.image).resolve()
    out_path = Path(args.out).resolve()
    workdir = Path(args.workdir).resolve()
    workdir.mkdir(parents=True, exist_ok=True)
    out_path.parent.mkdir(parents=True, exist_ok=True)

    if not framepack_dir.exists():
        raise FileNotFoundError(f"FramePack not found: {framepack_dir}")

    os.chdir(framepack_dir)
    sys.path.insert(0, str(framepack_dir))
    sys.argv = ["demo_gradio_f1.py", "--server", "127.0.0.1"]

    import demo_gradio_f1 as framepack
    from diffusers_helper.thread_utils import AsyncStream

    framepack.stream = AsyncStream()
    image = np.array(Image.open(image_path).convert("RGB"))

    framepack.worker(
        image,
        args.prompt,
        "",
        args.seed,
        args.seconds,
        9,
        args.steps,
        1.0,
        10.0,
        0.0,
        args.preserve_gb,
        args.teacache,
        args.crf,
    )

    output_file = None
    while True:
        item = framepack.stream.output_queue.pop()
        if item is None:
            break
        flag, data = item
        if flag == "file":
            output_file = Path(data).resolve()

    if output_file is None or not output_file.exists():
        raise RuntimeError("FramePack did not produce a video file.")

    shutil.copy2(output_file, out_path)
    print(f"FramePack output: {out_path}")


if __name__ == "__main__":
    main()
