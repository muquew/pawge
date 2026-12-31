"""Cut list to animated WebP (or MP4) and the held frame. Reads one JSON spec: {frames: [path], size, fade, border, quality, webp?, mp4?, still?}."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor

from PIL import Image, ImageDraw

spec = json.load(open(sys.argv[1], encoding="utf-8"))
W, H = spec["size"]
FPS = 30


def picture(path):
    im = Image.open(path).convert("RGB")
    im = im if im.size == (W, H) else im.resize((W, H), Image.LANCZOS)
    if spec.get("border"):  # an ink line round the browser window, so its white bar has an edge on a white page
        ImageDraw.Draw(im).rectangle((0, 0, W - 1, H - 1), outline="#16130f", width=spec["border"])
    return im


out = tempfile.mkdtemp(prefix="pawge-cut-")
try:
    frames = spec["frames"]
    first = picture(frames[0])
    fade = spec.get("fade", 0)

    def write(item):
        i, path = item
        im = picture(path)
        k = i - (len(frames) - fade)
        if k >= 0:  # the last frames melt into the first, so the loop has no jump
            im = Image.blend(im, first, (k + 1) / (fade + 1))
        im.save(f"{out}/{i:05d}.png", compress_level=1)

    with ThreadPoolExecutor(4) as pool:
        list(pool.map(write, enumerate(frames)))
    names = [f"{out}/{i:05d}.png" for i in range(len(frames))]
    if spec.get("webp"):
        made = subprocess.run(["img2webp", "-loop", "0", "-min_size", "-d", "33", "-lossy", "-q", str(spec["quality"]), "-m", "4", *names, "-o", spec["webp"]], capture_output=True, text=True)
        if made.returncode:
            sys.exit(made.stderr or "img2webp failed")
        print(f"{os.path.basename(spec['webp'])}  {len(frames) / FPS:.1f} s  {os.path.getsize(spec['webp']) // 1024} KB")
    if spec.get("mp4"):
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-framerate", str(FPS), "-i", f"{out}/%05d.png", "-c:v", "libx264", "-crf", "17", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart", spec["mp4"]], check=True)
        print(f"{os.path.basename(spec['mp4'])}  {len(frames) / FPS:.1f} s  {os.path.getsize(spec['mp4']) // 1024} KB")
    if spec.get("still"):
        out_still = spec["still"]["out"]
        picture(spec["still"]["src"]).save(out_still, **({"optimize": True} if out_still.endswith(".png") else {"quality": 90, "method": 6}))
        print(f"{os.path.basename(out_still)}  {os.path.getsize(out_still) // 1024} KB")
finally:
    shutil.rmtree(out)
